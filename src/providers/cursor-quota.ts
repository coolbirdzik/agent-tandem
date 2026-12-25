import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify, stripVTControlCharacters } from 'node:util';
import type { AccountQuota, QuotaWindow } from './account-status';
import { quotaRetryAfter } from '../core/quota-refresh-policy';

const execute = promisify(execFile);
const object = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;
const amount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
const unavailable = (detail: string): AccountQuota => ({ status: 'unavailable', windows: [], detail });
/** An error keeps the last quota read for this account, where "unavailable" would clear it. */
const failed = (detail: string, retryAfterAt?: number): AccountQuota => ({ status: 'error', windows: [], detail, ...(retryAfterAt ? { retryAfterAt } : {}) });

/**
 * `cursor-agent` runs either the Cursor CLI ("2026.12.23-045d656") or the Grok Build CLI that Cursor can
 * switch it to ("grok 2.0.25 (…) [unified]"). Only the second has a `usage` command: the Cursor CLI takes
 * any unknown word as a prompt and would start a paid agent run, so never call `usage` before this check.
 */
export const cursorCLIReportsUsage = (version: string) => /^grok\s+\d+\.\d+\S*.*\[unified\]/im.test(stripVTControlCharacters(version));

/** Signed-in email from `about`, as JSON or as the table printed when the format flag is ignored. */
export function cursorCLIEmail(output: string): string | undefined {
  const clean = stripVTControlCharacters(output), start = clean.indexOf('{'), end = clean.lastIndexOf('}');
  let email: string | undefined;
  if (start >= 0 && end > start) try { email = text(object(JSON.parse(clean.slice(start, end + 1))).userEmail); } catch { /* Read the table instead. */ }
  email ??= /^\s*User Email\s*:?\s+(\S+)\s*$/im.exec(clean)?.[1];
  return email?.includes('@') ? email : undefined;
}

/** Parse `cursor-agent usage --json`: one plan period, plus pay-as-you-go spend when it has a limit. */
export function cursorQuota(value: unknown): { quota: AccountQuota; plan?: string } {
  const data = object(value), plan = text(data.plan), windows: QuotaWindow[] = [];
  if (data.status !== 'ok') return { quota: unavailable('Cursor did not report quota for this account. Team usage may be managed by your team.') };
  if (data.partialFailure !== undefined && data.partialFailure !== null) return { quota: failed('Cursor returned incomplete usage. Refresh to try again.'), ...(plan ? { plan } : {}) };
  const used = amount(data.usedPercent), resetsAt = typeof data.resetsAt === 'string' ? Date.parse(data.resetsAt) : NaN;
  const period = text(data.period)?.toLowerCase(), label = period === 'weekly' ? '7d' : period === 'monthly' ? 'Monthly' : 'Plan usage';
  if (used !== undefined) windows.push({ id: `plan:${period ?? 'period'}`, label, usedPercent: Math.min(100, used), ...(Number.isFinite(resetsAt) ? { resetsAt } : {}) });
  const extra = object(data.payAsYouGo), spent = amount(extra.usedCents), limit = amount(extra.limitCents);
  // Cursor's additional usage limit is a monthly spend cap, whatever period the plan itself uses.
  if (spent !== undefined && limit) windows.push({ id: 'pay-as-you-go', label: 'Extra usage · Monthly', usedPercent: Math.min(100, spent / limit * 100) });
  return { quota: windows.length ? { status: 'available', windows } : unavailable('Cursor did not report quota for this account.'), ...(plan ? { plan } : {}) };
}

export type CursorCLIRunner = (executable: string, args: string[], signal?: AbortSignal) => Promise<string>;
const defaultRunner: CursorCLIRunner = async (executable, args, signal) => {
  // Run outside the project, so the CLI loads no project rules or MCP servers.
  const running = execute(executable, args, { cwd: os.tmpdir(), windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024, signal });
  running.child.stdin?.end();
  return (await running).stdout;
};

/**
 * Read Cursor quota strictly through the official CLI, never with the app's saved token.
 * The CLI signs in separately from the app, so quota counts only when both use the same email.
 */
export async function readCursorQuota(
  email: string | undefined, signal: AbortSignal | undefined,
  options: { find: () => Promise<string | undefined>; run?: CursorCLIRunner },
): Promise<{ quota: AccountQuota; plan?: string }> {
  signal?.throwIfAborted();
  const run = options.run ?? defaultRunner;
  try {
    const executable = await options.find();
    if (!executable) return { quota: unavailable('Install the Cursor CLI (cursor-agent) to view quota here, or check quota in Cursor.') };
    if (!cursorCLIReportsUsage(await run(executable, ['--version'], signal))) {
      return { quota: unavailable('This Cursor CLI cannot report quota. If your account has access, run "cursor-agent update --channel grok" to switch it to Grok Build, or check quota in Cursor.') };
    }
    const signedIn = cursorCLIEmail(await run(executable, ['about', '--format', 'json'], signal));
    if (!signedIn) return { quota: failed('Run "cursor-agent login" with this account to view its quota.') };
    if (signedIn.toLowerCase() !== email?.trim().toLowerCase()) return { quota: failed('The Cursor CLI is signed in to a different account. Run "cursor-agent login" with this account to view its quota.') };
    const output = stripVTControlCharacters(await run(executable, ['usage', '--json'], signal));
    signal?.throwIfAborted();
    return cursorQuota(JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1)));
  } catch (error) {
    if (signal?.aborted) throw error;
    return { quota: failed('Could not read Cursor quota from cursor-agent. Check it in Manage CLIs and try again.', quotaRetryAfter(error)) };
  }
}
