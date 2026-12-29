import { describe, expect, it, vi } from 'vitest';
import { cursorDashboardQuota, cursorSessionCookie, readCursorAccountQuota, readCursorDashboard } from '../src/providers/cursor-dashboard';

const now = Date.parse('2026-12-25T00:00:00Z'), end = '2027-01-06T01:44:41.000Z';
const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const token = jwt({ sub: 'auth0|user_1', exp: 4_000_000_000 });
const summary = { billingCycleEnd: end, membershipType: 'pro', isUnlimited: false, individualUsage: {
  plan: { enabled: true, used: 2000, limit: 2000, remaining: 0, autoPercentUsed: 28.6, apiPercentUsed: 42.35, totalPercentUsed: 30.8 }, onDemand: { enabled: true, used: 0, limit: null } } };
const server = (status = 200, pool: unknown = {}, body: unknown = summary) => vi.fn(async (url: unknown, _init?: RequestInit) =>
  String(url).endsWith('usage-summary') ? new Response(JSON.stringify(body), { status, headers: status === 429 ? { 'retry-after': '60' } : {} }) : new Response(JSON.stringify(pool)));

describe('Cursor dashboard quota', () => {
  it('uses reported percentages, not the used/limit amounts that leave out bonus usage', () => {
    const resetsAt = Date.parse(end);
    expect(cursorDashboardQuota(summary, undefined, now).windows).toEqual([
      { id: 'plan:monthly', label: 'Monthly', usedPercent: 30.8, resetsAt }, { id: 'plan:auto', label: 'Auto · Monthly', usedPercent: 28.6, resetsAt }, { id: 'plan:api', label: 'API · Monthly', usedPercent: 42.35, resetsAt }]);
  });
  it('shows the shared weekly pool instead of stale monthly pools, only when Cursor says so', () => {
    const pool = { isUnified: true, usagePercent: 40, includedLimitZero: false, nextResetTimestampUtc: '2026-12-28T07:00:00Z' };
    expect(cursorDashboardQuota(summary, pool, now).windows).toEqual([{ id: 'plan:weekly', label: '7d', usedPercent: 40, resetsAt: Date.parse('2026-12-28T07:00:00Z') }]);
    expect(cursorDashboardQuota(summary, { ...pool, isUnified: false }, now).windows[0]!.label).toBe('Monthly');
    // A failed weekly request must not bring the old monthly figures back.
    const unified = { ...summary, membershipType: 'unified_plus', limitType: 'user' };
    expect(cursorDashboardQuota(unified, undefined, now)).toMatchObject({ status: 'error', windows: [] });
    expect(cursorDashboardQuota(unified, { isUnified: true, includedLimitZero: true, usagePercent: 0 }, now).status).toBe('unavailable');
  });
  it('reads capped extra usage and enterprise caps, and never invents zero usage', () => {
    const only = (individualUsage: object, rest = {}) => cursorDashboardQuota({ billingCycleEnd: end, individualUsage, ...rest }, undefined, now);
    expect(only({ onDemand: { enabled: true, used: 500, limit: 2000 } }).windows.map(row => [row.label, row.usedPercent])).toEqual([['Extra usage · Monthly', 25]]);
    expect(only({ overall: { used: 10, limit: 40 } }).windows[0]).toMatchObject({ label: 'Monthly', usedPercent: 25 });
    expect(only({}, { teamUsage: { pooled: { used: 30, limit: 40 } } }).windows[0]).toMatchObject({ label: 'Team · Monthly', usedPercent: 75 });
    expect(only({}, { isUnlimited: true })).toEqual({ status: 'available', windows: [], credits: 'Unlimited usage' });
    for (const value of [undefined, null, [], '<html>', { individualUsage: { plan: { totalPercentUsed: '30' } } }]) expect(cursorDashboardQuota(value).status).toBe('unavailable');
  });
  it('builds a cookie only from a readable token that is still valid', () => {
    expect(cursorSessionCookie(token, now)).toEqual({ cookie: `WorkosCursorSessionToken=user_1%3A%3A${token}` });
    expect(cursorSessionCookie(jwt({ sub: 'user_1', exp: now / 1000 + 30 }), now)).toEqual({ reason: 'expired' });
    expect(cursorSessionCookie('cursor-safe-storage:v1:djEw', now)).toEqual({ reason: 'encrypted' });
    for (const value of [undefined, '', 'plain', `${token}\r\nX: 1`, 'a.b.c']) expect(cursorSessionCookie(value, now)).toEqual({ reason: 'missing' });
  });
  it('sends the session only to cursor.com and refuses redirects', async () => {
    const request = server(); expect((await readCursorDashboard(token, undefined, request as typeof fetch)).status).toBe('available');
    expect(request.mock.calls).toHaveLength(2);
    for (const [url, init] of request.mock.calls) { expect(new URL(String(url)).origin).toBe('https://cursor.com'); expect(init!.redirect).toBe('error'); }
    const unused = server(); await readCursorDashboard('cursor-safe-storage:v1:x', undefined, unused as typeof fetch); expect(unused).not.toHaveBeenCalled();
  });
  it('reports failures without exposing the token, and keeps monthly plans when the weekly endpoint is missing', async () => {
    expect((await readCursorDashboard(token, undefined, server(401) as typeof fetch))).toMatchObject({ status: 'error', detail: expect.stringContaining('Open Cursor') });
    expect((await readCursorDashboard(token, undefined, server(429) as typeof fetch)).retryAfterAt).toBeGreaterThan(Date.now());
    const offline = await readCursorDashboard(token, undefined, vi.fn(async () => { throw new Error(token); }) as typeof fetch);
    expect(offline.status).toBe('error'); expect(JSON.stringify(offline)).not.toContain(token);
    const partial = vi.fn(async (url: unknown) => { if (String(url).endsWith('usage-summary')) return new Response(JSON.stringify(summary)); throw new Error('gone'); });
    expect((await readCursorDashboard(token, undefined, partial as typeof fetch)).windows).toHaveLength(3);
    await expect(readCursorDashboard(token, AbortSignal.abort(), vi.fn(async () => { throw new Error('aborted'); }) as typeof fetch)).rejects.toThrow();
  });
  it('prefers the CLI, then the dashboard, and keeps errors and CLI guidance', async () => {
    const usage = { status: 'ok', plan: 'Pro', period: 'weekly', usedPercent: 10, partialFailure: null };
    const cli = (email: string) => vi.fn(async (_file: string, args: string[]) => args[0] === '--version' ? 'grok 2.0.25 [unified]' : args[0] === 'about' ? JSON.stringify({ userEmail: email }) : JSON.stringify(usage));
    const read = (request: ReturnType<typeof server>, options: { run?: ReturnType<typeof cli>; saved?: string } = {}) => readCursorAccountQuota({ email: 'me@example.test', token: options.saved ?? token }, undefined,
      { find: async () => options.run ? '/bin/cursor-agent' : undefined, run: options.run, request: request as typeof fetch });
    const unused = server(); expect((await read(unused, { run: cli('me@example.test') })).quota.windows[0]!.label).toBe('7d'); expect(unused).not.toHaveBeenCalled();
    expect((await read(server(), { run: cli('other@example.test') })).quota.status).toBe('available');
    expect((await read(server())).quota.status).toBe('available');
    // "unavailable" would clear the saved reading, so a failure must survive an unusable app sign-in.
    const encrypted = 'cursor-safe-storage:v1:x';
    expect((await read(server(), { run: cli('other@example.test'), saved: encrypted })).quota).toMatchObject({ status: 'error', detail: expect.stringContaining('different account') });
    expect((await read(server(), { saved: encrypted })).quota).toMatchObject({ status: 'unavailable', detail: expect.stringContaining('Install the Cursor CLI') });
    expect((await read(server(500))).quota.status).toBe('error');
  });
});
