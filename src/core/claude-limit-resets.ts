import type { AccountIdentity } from '../providers/account-status';

/**
 * Claude limit resets can be redeemed only on claude.ai, Claude Desktop and Claude Mobile, not from a terminal or IDE.
 * Claude Code does not report how many are held, so surfaces link to the page and never show a count.
 * https://support.claude.com/en/articles/17007452-what-is-a-limit-reset
 */
export const claudeLimitResetsUrl = 'https://claude.ai/settings/usage';
export const claudeLimitResetsLabel = 'Open limit resets on claude.ai';
export function canOpenClaudeLimitResets(account?: AccountIdentity) {
  return account?.signedIn === true && account.method === 'Claude account';
}
/** The browser can be signed in to a different account than the CLI, and a reset cannot be undone. */
export function claudeLimitResetsHint(account?: AccountIdentity) {
  return `Check that claude.ai is signed in ${account?.email ? `as ${account.email}` : 'to this account'} before using a reset, then refresh quota here.`;
}
