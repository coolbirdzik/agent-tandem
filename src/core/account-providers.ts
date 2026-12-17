export const ACCOUNT_PROVIDERS = ['Codex', 'Claude', 'Claude Desktop', 'Cursor', 'Antigravity'] as const;
export type AccountProvider = typeof ACCOUNT_PROVIDERS[number];
/** IDEs whose sign-in lives in an editor state database. */
export type DesktopAccountProvider = 'Cursor' | 'Antigravity';
/** Every native app whose sign-in is saved from the app itself, not from a CLI. */
export type AppAccountProvider = Exclude<AccountProvider, 'Codex' | 'Claude'>;
export const isChatAccount = (provider: AccountProvider): provider is 'Codex' | 'Claude' => provider === 'Codex' || provider === 'Claude';
export const isAccountProvider = (value: unknown): value is AccountProvider => ACCOUNT_PROVIDERS.includes(value as AccountProvider);
export const accountProviderName = (provider: AccountProvider) => provider === 'Claude' ? 'Claude Code' : provider;
export const accountProviderDetail = (provider: AccountProvider) => isChatAccount(provider) ? 'Native CLI · quota & usage' : provider === 'Claude Desktop' ? 'Desktop app · native sign-in' : provider === 'Antigravity' ? 'Desktop IDE · native sign-in & CLI quota' : 'Desktop IDE · native sign-in';
