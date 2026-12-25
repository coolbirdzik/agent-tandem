import type { QuotaWindow } from '../providers/account-status';

const PERIODS = { '5h': { minutes: 300, text: '5-hour' }, '1d': { minutes: 1440, text: 'daily' }, '7d': { minutes: 10080, text: 'weekly' }, '30d': { minutes: 43200, text: 'monthly' } } as const;
const UNIT_MINUTES = { m: 1, h: 60, d: 1440 } as const;

/** Badge period for a window name. Lengths within 5% count as the same period, as in Codex itself: a
 * calendar-average month arrives as 43800 minutes ("730h"). Stored labels keep the exact length. */
export function quotaPeriod(name: string): keyof typeof PERIODS | undefined {
  if (name === 'Monthly') return '30d';
  const match = /^(\d+)([mhd])$/.exec(name);
  if (!match) return;
  const minutes = Number(match[1]) * UNIT_MINUTES[match[2] as keyof typeof UNIT_MINUTES];
  return (Object.keys(PERIODS) as Array<keyof typeof PERIODS>).find(period => Math.abs(minutes - PERIODS[period].minutes) <= PERIODS[period].minutes * 0.05);
}

/** Expand quota periods while preserving model and limit names around them. */
export function quotaWindowText(label: string): string {
  return label.replace(/\b\d+[mhd]\b/g, name => { const period = quotaPeriod(name); return period ? PERIODS[period].text : name; });
}

/** Split a label around its period names, so each can become a badge. */
export const splitQuotaPeriods = (label: string) => label.split(/\b(\d+[mhd]|Monthly)\b/);

/** A native limit may arrive through both the summary and the per-limit map.
 * Keep the last value for each limit/window id; equal percentages in different
 * model-specific windows are still distinct quotas. */
export function uniqueQuotaWindows(windows: readonly QuotaWindow[] = []): QuotaWindow[] {
  return [...new Map(windows.map(window => [window.id, window])).values()];
}
