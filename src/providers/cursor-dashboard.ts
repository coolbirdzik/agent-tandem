import type { AccountQuota, QuotaWindow } from './account-status';
import { quotaRetryAfter } from '../core/quota-refresh-policy';
import { readCursorQuota, type CursorCLIRunner } from './cursor-quota';

/**
 * Cursor's own dashboard endpoints. They are undocumented and may change, so this is only a fallback for
 * the official CLI: every field is optional, and anything unexpected reads as "no quota", never as zero.
 */
const SUMMARY_URL = 'https://cursor.com/api/usage-summary';
const SHARED_POOL_URL = 'https://cursor.com/api/dashboard/get-sand-usage-status';

const object = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
const amount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
const failed = (detail: string, retryAfterAt?: number): AccountQuota => ({ status: 'error', windows: [], detail, ...(retryAfterAt ? { retryAfterAt } : {}) });
const unavailable = (detail: string): AccountQuota => ({ status: 'unavailable', windows: [], detail });
const futureTime = (value: unknown, now: number) => {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(at) && at > now ? { resetsAt: at } : {};
};

/** Session cookie for a saved app token that is still valid. The token is never refreshed or stored here. */
export function cursorSessionCookie(token: string | undefined, now = Date.now()): { cookie: string } | { reason: 'missing' | 'encrypted' | 'expired' } {
  if (!token) return { reason: 'missing' };
  if (token.startsWith('cursor-safe-storage:')) return { reason: 'encrypted' };
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return { reason: 'missing' };
  let claims: Record<string, any>;
  try { claims = object(JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8'))); } catch { return { reason: 'missing' }; }
  const user = typeof claims.sub === 'string' ? claims.sub.split('|').at(-1) : undefined, expires = amount(claims.exp);
  if (!user || expires === undefined) return { reason: 'missing' };
  if (expires * 1000 <= now + 60_000) return { reason: 'expired' };
  return { cookie: `WorkosCursorSessionToken=${encodeURIComponent(user)}%3A%3A${token}` };
}

/** `usage-summary` holds the monthly pools; accounts on the shared weekly pool report it separately. */
export function cursorDashboardQuota(summaryValue: unknown, poolValue?: unknown, now = Date.now()): AccountQuota {
  const summary = object(summaryValue), pool = object(poolValue), individual = object(summary.individualUsage), plan = object(individual.plan);
  const windows: QuotaWindow[] = [], cycle = futureTime(summary.billingCycleEnd, now);
  const add = (id: string, label: string, used: number | undefined, reset: { resetsAt?: number } = cycle) => {
    if (used !== undefined) windows.push({ id, label, usedPercent: Math.min(100, used), ...reset });
  };
  const ratio = (value: unknown) => {
    const row = object(value), used = amount(row.used), limit = amount(row.limit);
    return used !== undefined && limit ? used / limit * 100 : undefined;
  };
  // The monthly figures of a shared-pool account are leftovers from its old plan, so never show them in its place.
  const membership = typeof summary.membershipType === 'string' ? summary.membershipType.toLowerCase() : '';
  const shared = pool.isUnified === true || (membership.startsWith('unified_') && summary.limitType !== 'team');
  if (shared && poolValue === undefined) return failed('Cursor could not report the weekly quota right now. Try again later.');
  if (shared) add('plan:weekly', '7d', pool.includedLimitZero === true ? undefined : amount(pool.usagePercent), futureTime(pool.nextResetTimestampUtc, now));
  else {
    // Percentages are authoritative: `plan.used` and `plan.limit` leave out bonus usage.
    add('plan:monthly', 'Monthly', amount(plan.totalPercentUsed));
    add('plan:auto', 'Auto · Monthly', amount(plan.autoPercentUsed));
    add('plan:api', 'API · Monthly', amount(plan.apiPercentUsed));
    if (!windows.length) add('plan:monthly', 'Monthly', ratio(plan) ?? ratio(individual.overall));
    if (!windows.length) add('team:monthly', 'Team · Monthly', ratio(object(summary.teamUsage).pooled));
  }
  const extra = object(individual.onDemand);
  if (extra.enabled !== false) add('pay-as-you-go', 'Extra usage · Monthly', ratio(extra));
  if (windows.length) return { status: 'available', windows };
  return summary.isUnlimited === true ? { status: 'available', windows, credits: 'Unlimited usage' } : unavailable('Cursor did not report quota for this account.');
}

/** Read the active app account's quota with its own saved sign-in. The token is sent only to cursor.com. */
export async function readCursorDashboard(token: string | undefined, signal?: AbortSignal, request: typeof fetch = fetch): Promise<AccountQuota> {
  const session = cursorSessionCookie(token);
  if ('reason' in session) {
    return session.reason === 'expired' ? failed('The saved Cursor sign-in has expired. Open Cursor to renew it, then refresh.')
      : unavailable(session.reason === 'encrypted' ? 'This version of Cursor encrypts its sign-in, so quota cannot be read from the app. Check quota in Cursor.' : 'The saved Cursor sign-in cannot be used to read quota. Check quota in Cursor.');
  }
  // A redirect could carry the session to another host, so treat one as a failure.
  const call = (url: string, timeout: number, init: RequestInit = {}) => request(url, { ...init, redirect: 'error',
    headers: { Accept: 'application/json', Origin: 'https://cursor.com', ...init.headers, Cookie: session.cookie },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout) });
  try {
    const [response, pool] = await Promise.all([
      call(SUMMARY_URL, 15_000),
      call(SHARED_POOL_URL, 5000, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })
        .then(async result => result.ok ? await result.json() as unknown : undefined).catch(() => undefined),
    ]);
    if (response.status === 401 || response.status === 403) return failed('Cursor did not accept the saved sign-in. Open Cursor to renew it, then refresh.');
    if (!response.ok) return failed('Cursor could not report quota right now. Try again later.', quotaRetryAfter(response));
    const summary = await response.json() as unknown;
    signal?.throwIfAborted();
    return cursorDashboardQuota(summary, pool);
  } catch (error) {
    if (signal?.aborted) throw error;
    // Never include the error itself: fetch errors can quote request details.
    return failed('Could not read quota from cursor.com. Check your connection and try again.');
  }
}

/**
 * The official CLI first, then the dashboard for a missing, older or differently signed-in CLI.
 * A failure on either side stays an error, so the last good reading is kept instead of being cleared.
 */
export async function readCursorAccountQuota(
  signIn: { email?: string; token?: string }, signal: AbortSignal | undefined,
  options: { find: () => Promise<string | undefined>; run?: CursorCLIRunner; request?: typeof fetch },
): Promise<{ quota: AccountQuota; plan?: string }> {
  const cli = await readCursorQuota(signIn.email, signal, options);
  if (cli.quota.status === 'available') return cli;
  const dashboard = await readCursorDashboard(signIn.token, signal, options.request);
  if (dashboard.status === 'available') return { ...cli, quota: dashboard };
  // Without a usable app sign-in, the CLI is the only route left, so explain what it needs.
  if (dashboard.status === 'unavailable') return cli;
  return { ...cli, quota: dashboard };
}
