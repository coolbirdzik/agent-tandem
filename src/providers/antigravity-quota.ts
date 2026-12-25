import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AccountQuota, QuotaWindow } from './account-status';
import { quotaRetryAfter } from '../core/quota-refresh-policy';

const execute = promisify(execFile);
const exists = async (file: string) => access(file).then(() => true, () => false);
const object = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;
const unavailable = (detail: string): AccountQuota => ({ status: 'unavailable', windows: [], detail });

function normalizeBucketLabel(id?: string, name?: string) {
  const raw = (name || id || '').trim();
  const key = raw.toLowerCase().replace(/[\s-]+/g, '_');
  if (key === '5_hour' || key === 'five_hour' || key === '5h' || key === '5_hours') return '5h';
  if (key === 'weekly' || key === '7_day' || key === 'seven_day' || key === '7d' || key === '7_days') return '7d';
  return raw || 'Quota';
}

function parseResetTime(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    // Antigravity emits 1970-01-01T00:00:00Z for idle/unused 100% quota buckets.
    if (Number.isFinite(parsed) && parsed > 86_400_000) return parsed;
  }
  return undefined;
}

function usedPercentFromBucket(bucket: Record<string, any>): number | undefined {
  const fraction = typeof bucket.remaining_fraction === 'number' ? bucket.remaining_fraction
    : typeof bucket.remainingFraction === 'number' ? bucket.remainingFraction : undefined;
  if (fraction !== undefined && Number.isFinite(fraction) && fraction >= 0 && fraction <= 1) {
    return Math.round(Math.max(0, Math.min(100, (1 - fraction) * 100)) * 10) / 10;
  }
  const used = typeof bucket.used_percent === 'number' ? bucket.used_percent
    : typeof bucket.usedPercent === 'number' ? bucket.usedPercent : undefined;
  if (used !== undefined && Number.isFinite(used) && used >= 0 && used <= 100) {
    return Math.round(used * 10) / 10;
  }
  const remaining = typeof bucket.remaining_percent === 'number' ? bucket.remaining_percent
    : typeof bucket.remainingPercent === 'number' ? bucket.remainingPercent : undefined;
  if (remaining !== undefined && Number.isFinite(remaining) && remaining >= 0 && remaining <= 100) {
    return Math.round((100 - remaining) * 10) / 10;
  }
  return undefined;
}

function usagePayload(value: unknown): { commandStatus?: string; errorMessage?: string; data: Record<string, any> } {
  const root = object(value), command = object(root.command);
  const commandStatus = text(command.status) ?? text(root.status);
  const errorMessage = text(command.error) ?? text(command.message) ?? text(root.error) ?? text(root.message);
  const data = Object.keys(object(command.data)).length ? object(command.data)
    : Object.keys(object(root.data)).length ? object(root.data) : root;
  return { commandStatus, errorMessage, data };
}

function creditsLabel(data: Record<string, any>): string | undefined {
  for (const raw of [data.credits, data.ai_credits, data.aiCredits, data.overage_credits, data.overageCredits]) {
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    if (typeof raw === 'number' && Number.isFinite(raw)) return `AI credits: ${raw}`;
    const entry = object(raw);
    if (entry.unlimited === true) return 'Unlimited AI credits';
    const balance = text(entry.balance) ?? text(entry.remaining) ?? (typeof entry.balance === 'number' && Number.isFinite(entry.balance) ? String(entry.balance) : typeof entry.remaining === 'number' && Number.isFinite(entry.remaining) ? String(entry.remaining) : undefined);
    if (balance) return `AI credits: ${balance}`;
  }
  return undefined;
}

export function antigravityPlan(value: unknown): string | undefined {
  const { data } = usagePayload(value);
  return text(data.plan) ?? text(data.tier) ?? text(data.subscription_tier) ?? text(data.subscriptionTier) ?? text(data.plan_name) ?? text(data.planName);
}

function normalizeGroupLabel(label?: string) {
  if (!label) return undefined;
  const trimmed = label.trim();
  if (/^gemini\s+models$/i.test(trimmed)) return 'Gemini';
  if (/^claude\s+(?:and|&)\s+gpt\s+models$/i.test(trimmed)) return 'Claude/GPT';
  return trimmed;
}

function bucketOrder(label: string) {
  return label === '5h' ? 0 : label === '7d' ? 1 : 2;
}

/** Parse official `agy usage --json` output into AgentTandem's standard display-only AccountQuota. */
export function antigravityQuota(value: unknown): AccountQuota {
  const { commandStatus, errorMessage, data } = usagePayload(value);
  if (commandStatus && !['SUCCESS', 'OK', 'READY'].includes(commandStatus.toUpperCase())) {
    return { status: 'error', windows: [], detail: errorMessage || 'Antigravity CLI could not read quota.' };
  }
  const groups = Array.isArray(data.groups) ? data.groups : Array.isArray(data.model_groups) ? data.model_groups : [];
  const windows: QuotaWindow[] = [];
  const multipleGroups = groups.length > 1;
  groups.forEach((rawGroup, groupIndex) => {
    const group = object(rawGroup);
    const groupId = text(group.id) ?? text(group.name)?.toLowerCase().replace(/[^a-z0-9]+/g, '-') ?? `group-${groupIndex}`;
    const groupLabel = normalizeGroupLabel(text(group.name) ?? text(group.label) ?? text(group.description) ?? (multipleGroups ? groupId : undefined));
    const buckets = Array.isArray(group.buckets) ? group.buckets : [];
    const groupWindows: Array<{ order: number; window: QuotaWindow }> = [];
    buckets.forEach((rawBucket, bucketIndex) => {
      const bucket = object(rawBucket);
      const usedPercent = usedPercentFromBucket(bucket);
      if (usedPercent === undefined) return;
      const bucketId = text(bucket.id) ?? `bucket-${bucketIndex}`;
      const bucketLabel = normalizeBucketLabel(text(bucket.window) ?? text(bucket.id), text(bucket.window) ?? text(bucket.name) ?? text(bucket.label));
      const label = groupLabel && groupLabel.toLowerCase() !== bucketLabel.toLowerCase() ? `${groupLabel} · ${bucketLabel}` : bucketLabel;
      const resetsAt = parseResetTime(bucket.reset_time ?? bucket.resetTime ?? bucket.resets_at ?? bucket.resetsAt);
      groupWindows.push({ order: bucketOrder(bucketLabel), window: { id: `${groupId}:${bucketId}`, label, usedPercent, ...(resetsAt ? { resetsAt } : {}) } });
    });
    groupWindows.sort((a, b) => a.order - b.order);
    for (const entry of groupWindows) windows.push(entry.window);
  });
  const credits = creditsLabel(data);
  if (!windows.length && !credits) {
    return unavailable('Antigravity did not report quota windows for this account.');
  }
  return { status: 'available', windows, ...(credits ? { credits } : {}) };
}

/** Install folders of the official `agy` CLI, searched after PATH. */
export function antigravityCLIFolders(): string[] {
  const home = os.homedir();
  return process.platform === 'win32' ? [
    path.join(home, '.gemini', 'bin'),
    path.join(home, '.gemini', 'antigravity', 'bin'),
    path.join(home, '.local', 'bin'),
    path.join(process.env.LOCALAPPDATA || '', 'agy', 'bin'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Antigravity', 'bin'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Antigravity'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Antigravity IDE', 'bin'),
    path.join(process.env.ProgramFiles || '', 'Antigravity', 'bin'),
  ] : process.platform === 'darwin' ? [
    path.join(home, '.gemini', 'bin'),
    path.join(home, '.gemini', 'antigravity', 'bin'),
    path.join(home, '.local', 'bin'),
    '/Applications/Antigravity.app/Contents/Resources/app/bin',
    '/Applications/Antigravity.app/Contents/MacOS',
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ] : [
    path.join(home, '.gemini', 'bin'),
    path.join(home, '.gemini', 'antigravity', 'bin'),
    path.join(home, '.local', 'bin'),
    '/usr/local/bin',
  ];
}

/** Discover the official `agy` CLI executable without running arbitrary shell commands. */
export async function findAntigravityCLI(configured = ''): Promise<string | undefined> {
  if (configured) {
    if (path.isAbsolute(configured) && await exists(configured)) return configured;
    return undefined;
  }
  const name = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const folders = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const seen = new Set<string>();
  for (const folder of [...folders, ...antigravityCLIFolders()]) {
    if (!folder || !path.isAbsolute(folder)) continue;
    const key = process.platform === 'win32' ? folder.toLowerCase() : folder;
    if (seen.has(key)) continue;
    seen.add(key);
    const candidate = path.join(folder, name);
    if (await exists(candidate)) return candidate;
  }
  return undefined;
}

function parseJsonOutput(stdout: string): unknown {
  const trimmed = stdout.trim();
  if (!trimmed) throw new Error('Antigravity CLI returned an empty quota response.');
  try { return JSON.parse(trimmed); } catch { /* Some CLI builds emit a status line before the JSON payload. */ }
  const start = trimmed.indexOf('{'), end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
  throw new Error('Antigravity CLI returned an unreadable quota response.');
}

export type AntigravityCLIRunner = (executable: string, args: string[], signal?: AbortSignal) => Promise<string>;
const defaultRunner: AntigravityCLIRunner = async (executable, args, signal) => {
  const result = await execute(executable, args, { windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024, signal });
  return result.stdout;
};

/**
 * Read active Antigravity quota strictly through the official `agy usage --json` CLI.
 * Never calls unofficial Google APIs or reuses saved OAuth tokens for inactive accounts.
 */
export async function readAntigravityQuota(
  signal?: AbortSignal,
  options: { executable?: string; find?: () => Promise<string | undefined>; run?: AntigravityCLIRunner } = {},
): Promise<{ quota: AccountQuota; plan?: string }> {
  signal?.throwIfAborted();
  const executable = options.executable ?? await (options.find ? options.find() : findAntigravityCLI());
  if (!executable) {
    return { quota: unavailable('Install the Antigravity CLI (agy) to view quota here, or check quota in the app.') };
  }
  try {
    const stdout = await (options.run ?? defaultRunner)(executable, ['usage', '--json'], signal);
    signal?.throwIfAborted();
    const parsed = parseJsonOutput(stdout);
    return { quota: antigravityQuota(parsed), plan: antigravityPlan(parsed) };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { quota: { status: 'error', windows: [], detail: 'Could not refresh Antigravity quota via agy CLI. Check your sign-in in Antigravity and try again.', retryAfterAt: quotaRetryAfter(error) } };
  }
}
