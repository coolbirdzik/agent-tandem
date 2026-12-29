import type { StorageState } from './storage';
import type { AccountProfile } from './account-profiles';
import { accountProviderName } from './account-providers';

export function cliProfileLabel(id: string, profiles: AccountProfile[] = []) {
  const profile = profiles.find(row => row.id === id);
  if (!profile) return `Saved profile · ${id.slice(-6)}`;
  const label = profile.label.trim() || profile.identity?.email || id.slice(-6);
  return `${accountProviderName(profile.provider)} · ${label}`;
}

export interface ExtensionStorageUsage {
  status: 'idle' | 'loading' | 'ready' | 'error'; total?: number; files?: number;
  categories?: StorageState['categories']; checkedAt?: number; error?: string;
  warningBytes: number;
}
export const storageWarningBytes = (megabytes: unknown) => (typeof megabytes === 'number' && Number.isFinite(megabytes) && megabytes >= 0 ? megabytes : 1024) * 1024 * 1024;
/** `agentTandem.storageLimitGB`: 0 turns the limit off; anything invalid falls back to the 5 GB default. */
export const storageLimitBytes = (gigabytes: unknown) => Math.round((typeof gigabytes === 'number' && Number.isFinite(gigabytes) && gigabytes >= 0 ? gigabytes : 5) * 1024 ** 3);
export function storageUsageLevel(usage: ExtensionStorageUsage | undefined): 'unknown' | 'normal' | 'warning' | 'critical' {
  if (usage?.total === undefined) return 'unknown';
  if (!usage.warningBytes || usage.total < usage.warningBytes) return 'normal';
  return usage.total >= usage.warningBytes * 5 ? 'critical' : 'warning';
}
export function storageSize(bytes: number) {
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  const unit = bytes < 1024 ** 2 ? 1 : bytes < 1024 ** 3 ? 2 : 3;
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes / 1024 ** unit)} ${['B', 'KB', 'MB', 'GB'][unit]}`;
}
/** Repeated background checks do not repeatedly interrupt the same user. */
export function shouldWarnStorage(usage: ExtensionStorageUsage, previous?: { at: number; warningBytes: number }, now = Date.now()) {
  return usage.status === 'ready' && ['warning', 'critical'].includes(storageUsageLevel(usage)) &&
    (!previous || previous.warningBytes !== usage.warningBytes || now - previous.at >= 24 * 3600000);
}
