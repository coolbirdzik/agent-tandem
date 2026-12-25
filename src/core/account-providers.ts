export const ACCOUNT_PROVIDERS = ['Codex', 'Claude', 'Claude Desktop', 'Cursor', 'Antigravity', 'Kimi Code', 'Kimi Platform'] as const;
export type AccountProvider = typeof ACCOUNT_PROVIDERS[number];
/** IDEs whose sign-in lives in an editor state database. */
export type DesktopAccountProvider = 'Cursor' | 'Antigravity';
/** Accounts added by entering an API key: no CLI or app holds their sign-in. */
export type KeyAccountProvider = 'Kimi Code' | 'Kimi Platform';
/** Every native app whose sign-in is saved from the app itself, not from a CLI. */
export type AppAccountProvider = Exclude<AccountProvider, 'Codex' | 'Claude' | KeyAccountProvider>;
export const isChatAccount = (provider: AccountProvider): provider is 'Codex' | 'Claude' => provider === 'Codex' || provider === 'Claude';
export const isKeyAccount = (provider: AccountProvider): provider is KeyAccountProvider => provider === 'Kimi Code' || provider === 'Kimi Platform';
export const isAccountProvider = (value: unknown): value is AccountProvider => ACCOUNT_PROVIDERS.includes(value as AccountProvider);
export const accountProviderName = (provider: AccountProvider) => provider === 'Claude' ? 'Claude Code' : provider;
export const accountProviderDetail = (provider: AccountProvider) => isChatAccount(provider) ? 'Native CLI · quota & usage' : provider === 'Kimi Code' ? 'Coding plan · API key quota' : provider === 'Kimi Platform' ? 'Pay as you go · API key balance' : provider === 'Claude Desktop' ? 'Desktop app · native sign-in' : provider === 'Cursor' ? 'Desktop IDE · native sign-in & quota' : 'Desktop IDE · native sign-in & CLI quota';
