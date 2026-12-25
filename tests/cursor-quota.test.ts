import { describe, expect, it, vi } from 'vitest';
import { cursorCLIEmail, cursorCLIReportsUsage, cursorQuota, readCursorQuota } from '../src/providers/cursor-quota';

const unified = 'grok 2.0.25 (c886b8920efa, public 1.0.104) [unified]\n';
const usage = { status: 'ok', plan: 'Pro', period: 'monthly', usedPercent: 1.808, resetsAt: '2026-12-23T19:39:03Z', payAsYouGo: { mode: 'noPersonalLimit', usedCents: 0 }, partialFailure: null };
const cli = (version = unified, email: string | null = 'Me@example.test', report: unknown = usage) => vi.fn(async (_file: string, args: string[]) =>
  args[0] === '--version' ? version : args[0] === 'about' ? JSON.stringify({ cliVersion: '2.0.25', userEmail: email }) : JSON.stringify(report));
const read = (run: ReturnType<typeof cli>, email: string | undefined = 'me@example.test') => readCursorQuota(email, undefined, { find: async () => '/bin/cursor-agent', run });

describe('Cursor quota', () => {
  it('maps monthly and weekly plans and a capped pay-as-you-go limit', () => {
    expect(cursorQuota(usage)).toEqual({ plan: 'Pro', quota: { status: 'available', windows: [{ id: 'plan:monthly', label: 'Monthly', usedPercent: 1.808, resetsAt: Date.parse('2026-12-23T19:39:03Z') }] } });
    expect(cursorQuota({ ...usage, period: 'weekly', payAsYouGo: { mode: 'limited', usedCents: 500, limitCents: 2000 } }).quota.windows.map(row => [row.label, row.usedPercent]))
      .toEqual([['7d', 1.808], ['Extra usage · Monthly', 25]]);
  });
  it('does not turn missing or partial usage into zero', () => {
    expect(cursorQuota({ status: 'managedByTeam' }).quota.status).toBe('unavailable');
    expect(cursorQuota({ ...usage, usedPercent: undefined }).quota.status).toBe('unavailable');
    expect(cursorQuota({ ...usage, partialFailure: { reason: 'x' } }).quota.status).toBe('error');
  });
  it('never sends "usage" to a CLI that would run it as a prompt', async () => {
    for (const version of ['2026.12.23-045d656\n', 'grok 1.0.104 (c886b8920efa) [stable]\n', '']) {
      expect(cursorCLIReportsUsage(version)).toBe(false);
      const run = cli(version), result = await read(run);
      expect(result.quota.status).toBe('unavailable'); expect(run.mock.calls.map(call => call[1])).toEqual([['--version']]);
    }
  });
  it('attaches quota only when the CLI and the app use the same account', async () => {
    expect((await read(cli())).quota.status).toBe('available');
    for (const [email, app] of [['other@example.test', 'me@example.test'], [null, 'me@example.test'], ['me@example.test', '']] as const) {
      const run = cli(unified, email), result = await read(run, app);
      expect(result.quota).toMatchObject({ status: 'error', windows: [] }); expect(run.mock.calls.some(call => call[1][0] === 'usage')).toBe(false);
    }
  });
  it('reads the email from JSON or the printed table', () => {
    expect(cursorCLIEmail('\u001b[2mUser Email          \u001b[22mdev@example.test\n')).toBe('dev@example.test');
    expect(cursorCLIEmail('User Email          Not logged in\n')).toBeUndefined();
    expect(cursorCLIEmail('{"userEmail":null}')).toBeUndefined();
  });
  it('explains a missing CLI, reports failures and passes cancellation on', async () => {
    expect((await readCursorQuota('me@example.test', undefined, { find: async () => undefined })).quota).toMatchObject({ status: 'unavailable', detail: expect.stringContaining('Install the Cursor CLI') });
    expect((await read(vi.fn(async () => { throw new Error('exit 1'); }))).quota.status).toBe('error');
    await expect(readCursorQuota('me@example.test', AbortSignal.abort(), { find: async () => '/bin/cursor-agent', run: cli() })).rejects.toThrow();
  });
});
