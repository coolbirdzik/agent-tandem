// Text formatting shared by dashboard sections.
import type { ApiCost } from '../core/api-pricing';
import type { UsageProvider } from '../core/usage-dashboard';
import { formatNumber as number } from '../ui/foundation/format';

const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
/** Cents are enough to compare; exact amounts stay in the tooltips. */
export const money = (value: number) => value > 0 && value < 0.01 ? '<$0.01' : moneyFormat.format(value);
export const costLabel = (cost: ApiCost) => !cost.pricedTokens && cost.unpricedTokens ? 'Unpriced' : `${money(cost.usd)}${cost.unpricedTokens ? ' + unpriced' : ''}`;
export const COST_BASIS = 'Local tokens × API prices · an estimate, not a bill';
export const requests = (count: number) => `${number(count)} ${count === 1 ? 'request' : 'requests'}`;
export const providerLabel = (provider: UsageProvider) => provider === 'Claude' ? 'Claude Code' : provider === 'Antigravity' ? 'Gemini' : provider;
export const percent = (value: number) => `${number(Math.round(value * 10) / 10)}%`;
export const providerName = (provider: UsageProvider) => provider === 'Claude' ? 'Claude Code' : provider === 'Antigravity' ? 'Gemini' : provider;
export const fileSize = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(2)} GB`;
export const duration = (ms: number) => { const seconds = Math.max(1, Math.round(ms / 1000)); return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`; };
export const joinWords = (words: string[]) => words.length < 2 ? words[0] ?? '' : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
export const sinceLabel = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60000);
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : minutes < 24 * 60 ? `${Math.round(minutes / 60)} h ago` : new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
