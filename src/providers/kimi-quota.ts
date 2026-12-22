import { createHash } from 'node:crypto';
import type { KeyAccountProvider } from '../core/account-providers';
import type { AccountIdentity, AccountQuota, ProviderAccountStatus, QuotaWindow } from './account-status';
import { quotaRetryAfter } from '../core/quota-refresh-policy';

/** Keys from the two sites are independent: a key only works on the host of the site that issued it. */
export type KimiRegion = 'global' | 'china';
export interface KimiKey { version: 1; region: KimiRegion; key: string }
interface KimiEndpoint { site: string; url: string; currency: string }
/** Fixed official hosts only, so a saved key is never sent anywhere else. */
export const KIMI_ENDPOINTS: Record<KeyAccountProvider, Record<KimiRegion, KimiEndpoint>> = {
  'Kimi Code': {
    global: { site: 'kimi.ai', url: 'https://api.kimi.ai/coding/v1/usages', currency: '$' },
    china: { site: 'kimi.com', url: 'https://api.kimi.com/coding/v1/usages', currency: '¥' },
  },
  'Kimi Platform': {
    global: { site: 'platform.kimi.ai', url: 'https://api.moonshot.ai/v1/users/me/balance', currency: '$' },
    china: { site: 'platform.kimi.com', url: 'https://api.moonshot.cn/v1/users/me/balance', currency: '¥' },
  },
};
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const finite = (value: unknown) => {
  const result = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(result) ? result : undefined;
};
const percent = (ratio: number) => Math.max(0, Math.min(100, ratio * 100));
const resetTime = (...values: unknown[]) => {
  for (const value of values) { const at = typeof value === 'string' ? Date.parse(value) : NaN; if (Number.isFinite(at)) return { resetsAt: at }; }
  return {};
};
export function validateKimiKey(value: unknown): KimiKey {
  const data = object(value), key = typeof data.key === 'string' ? data.key.trim() : '';
  if (data.version !== 1 || (data.region !== 'global' && data.region !== 'china') || !/^[\x21-\x7e]{8,512}$/.test(key)) throw new Error('Enter a valid Kimi API key.');
  return { version: 1, region: data.region, key };
}
/** Keys carry no account name, so a one-way hash identifies the saved row. */
export function kimiIdentity(provider: KeyAccountProvider, credential: KimiKey): AccountIdentity {
  return { signedIn: true, id: createHash('sha256').update(`${provider}:${credential.region}:${credential.key}`).digest('hex'), method: `API key · ${KIMI_ENDPOINTS[provider][credential.region].site}` };
}
function windowLabel(value: unknown) {
  const { duration, timeUnit } = object(value), amount = finite(duration), unit = typeof timeUnit === 'string' ? timeUnit : '';
  if (!amount || amount < 0) return;
  const minutes = unit.includes('MINUTE') ? amount : unit.includes('HOUR') ? amount * 60 : unit.includes('DAY') ? amount * 1440 : undefined;
  if (minutes === undefined) return;
  return minutes % 1440 === 0 ? `${minutes / 1440}d` : minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}
/** `usages` is the current payload; `usage` + `limits` is the one older Kimi clients read. */
export function kimiCodeQuota(value: unknown): AccountQuota {
  const data = object(value), usages = object(data.usages), windows: QuotaWindow[] = [];
  for (const [id, label] of [['limit_5h', '5h'], ['limit_7d', '7d'], ['limit_month_total', 'Monthly']] as const) {
    const row = object(usages[id]), ratio = finite(row.used_ratio);
    if (ratio !== undefined) windows.push({ id, label, usedPercent: percent(ratio), ...resetTime(row.reset_time) });
  }
  if (!windows.length) {
    const add = (id: string, label: string, value: unknown) => {
      const row = object(value), limit = finite(row.limit), remaining = finite(row.remaining);
      const used = finite(row.used) ?? (limit !== undefined && remaining !== undefined ? limit - remaining : undefined);
      if (limit !== undefined && limit > 0 && used !== undefined) windows.push({ id, label, usedPercent: percent(used / limit), ...resetTime(row.resetTime, row.reset_time, row.resetAt, row.reset_at) });
    };
    if (Array.isArray(data.limits)) data.limits.forEach((value, index) => {
      const row = object(value), label = windowLabel(row.window) ?? `Limit ${index + 1}`;
      add(`limit:${label}`, label, row.detail ?? row);
    });
    add('usage', '7d', data.usage);
  }
  return windows.length ? { status: 'available', windows } : { status: 'unavailable', windows: [], detail: 'Kimi did not report quota for this key. Check that its Kimi Code plan is active.' };
}
export function kimiBalance(value: unknown, currency: string): AccountQuota {
  const balance = finite(object(object(value).data).available_balance);
  if (balance === undefined) return { status: 'unavailable', windows: [], detail: 'Kimi did not report a balance for this key.' };
  return { status: 'available', windows: [], credits: `Balance: ${balance < 0 ? '-' : ''}${currency}${Math.abs(balance).toFixed(2)}` };
}
/** One read-only account request, never an inference call. Errors never contain the key or the response body. */
export async function readKimiAccount(provider: KeyAccountProvider, credential: KimiKey, signal?: AbortSignal, request: typeof fetch = fetch): Promise<ProviderAccountStatus> {
  const { key, region } = validateKimiKey(credential), endpoint = KIMI_ENDPOINTS[provider][region];
  const timeout = AbortSignal.timeout(15000);
  signal?.throwIfAborted();
  let response: Response, payload: unknown;
  try {
    response = await request(endpoint.url, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (response.ok) payload = await response.json();
  } catch {
    signal?.throwIfAborted();
    throw new Error(timeout.aborted ? `${endpoint.site} did not answer in time. Try again.` : `Could not read this account from ${endpoint.site}. Check your connection and try again.`);
  }
  if (response.status === 401) throw new Error(`${endpoint.site} rejected this ${provider} API key. Check the key and the site it was created on.`);
  if (!response.ok) throw Object.assign(new Error(response.status === 429 ? `${endpoint.site} is limiting requests. Try again later.` : response.status === 403 ? `${endpoint.site} does not allow this API key to read ${provider === 'Kimi Code' ? 'quota' : 'its balance'} (HTTP 403).` : `${endpoint.site} could not return this account (HTTP ${response.status}).`), { retryAfterAt: quotaRetryAfter(response) });
  return { status: 'ready', account: kimiIdentity(provider, credential), quota: provider === 'Kimi Code' ? kimiCodeQuota(payload) : kimiBalance(payload, endpoint.currency), updatedAt: Date.now() };
}
