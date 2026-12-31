import { mkdir, readFile, open, rename, unlink, stat, rm } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { accountProviderName, isAccountProvider, isChatAccount, isKeyAccount, type AccountProvider, type AppAccountProvider, type KeyAccountProvider } from './account-providers';
import { DesktopAccounts, desktopHome, validateDesktopSignIn, readDesktopSignIn } from './desktop-accounts';
import { ClaudeDesktopAccounts, claudeDesktopHome } from './claude-desktop-accounts';
import type { AccountIdentity } from '../providers/account-status';
import { kimiIdentity, validateKimiKey, type KimiKey } from '../providers/kimi-quota';
import { withStorageLock } from './storage-lock';
import type { RollbackProgress } from './account-switch';
import { accountIdentityMatches, AccountIdentityMismatchError, assertAccountIdentity, codexAuthIdentity, profileIdentityKey, sameAccountIdentity } from './account-identity';
import { claudeKeychainService, macKeychain, type ClaudeKeychain } from './claude-keychain';

/** `selected` marks the API key shown in the status bar; native accounts follow their CLI or app instead. */
export interface AccountProfile { id: string; provider: AccountProvider; label: string; identity?: AccountIdentity; createdAt: number; needsActivation?: boolean; selected?: boolean }
export interface ProfileRegistry { version: 1; profiles: AccountProfile[] }
const noNativeSignIn = () => new Error('API key accounts have no native sign-in.');
export function nativeHome(provider: 'Codex' | 'Claude'): string;
export function nativeHome(provider: AccountProvider): string | Promise<string>;
export function nativeHome(provider: AccountProvider) { if (isKeyAccount(provider)) throw noNativeSignIn(); return provider === 'Claude Desktop' ? claudeDesktopHome() : !isChatAccount(provider) ? desktopHome(provider) : provider === 'Codex' ? process.env.CODEX_HOME || path.join(os.homedir(), '.codex') : process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'); }
export { profileIdentityKey } from './account-identity';
const validId = (id: string) => /^[a-f0-9-]{36}$/i.test(id);
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';
async function optional(file: string) { try { return await readFile(file, 'utf8'); } catch (error) { if (missing(error)) return undefined; throw error; } }
async function atomic(file: string, content: string) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    // Flush before rename: after a power loss or hard crash, an unflushed rename leaves
    // a file of the right size filled with NUL bytes, which locks out every account.
    const handle = await open(temporary, 'wx', 0o600);
    try { await handle.writeFile(content); await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, file);
  } finally { await unlink(temporary).catch(() => undefined); }
}
function json(content: string, invalid = 'Invalid native account JSON.') {
  if (Buffer.byteLength(content) > 2 * 1024 * 1024) throw new Error('Account file is too large.');
  let value: unknown;
  try { value = JSON.parse(content); } catch { throw new Error(invalid); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid account file.');
  return value as Record<string, unknown>;
}
// Older builds labelled a profile from a signed-out read before sign-in finished.
const placeholderLabel = (label: string) => label === 'New account' || label === 'Not signed in';
const authFile = (provider: AccountProvider) => isKeyAccount(provider) ? 'api-key.json' : !isChatAccount(provider) ? 'sign-in.json' : provider === 'Codex' ? 'auth.json' : '.credentials.json';
const defaultClaude = (home: string) => path.resolve(home) === path.resolve(path.join(os.homedir(), '.claude')) && !process.env.CLAUDE_CONFIG_DIR;
export const claudeMetadata = (home: string) => defaultClaude(home) ? path.join(os.homedir(), '.claude.json') : path.join(home, '.claude.json');
function claudeStorageLocation(home: string, native = false) {
  const override = native ? process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR : undefined;
  const directory = override === undefined ? home : override || path.join(os.homedir(), '.claude');
  const unscoped = override === undefined ? defaultClaude(home) : !override;
  return { file: path.join(directory.normalize('NFC'), authFile('Claude')), service: claudeKeychainService(unscoped ? undefined : directory) };
}
/** The account a Claude config dir is signed in to, from the CLI's own login metadata. */
export function claudeMetadataIdentity(metadata?: string): AccountIdentity | undefined {
  if (!metadata) return;
  let account: Record<string, unknown> | undefined;
  try { account = (JSON.parse(metadata) as { oauthAccount?: Record<string, unknown> })?.oauthAccount; } catch { return; }
  const email = typeof account?.emailAddress === 'string' && account.emailAddress.trim() ? account.emailAddress.trim() : undefined;
  if (!email) return;
  return { signedIn: true, method: 'Claude account', email, ...(typeof account!.organizationName === 'string' && account!.organizationName ? { organization: account!.organizationName } : {}) };
}
interface ClaudeGrant { accessToken?: string; refreshToken?: string; expiresAt?: number }
function claudeGrant(content?: string): ClaudeGrant | undefined {
  try {
    const oauth = content ? JSON.parse(content)?.claudeAiOauth : undefined;
    if (!oauth || typeof oauth !== 'object') return;
    const text = (value: unknown) => typeof value === 'string' && value ? value : undefined;
    return { accessToken: text(oauth.accessToken), refreshToken: text(oauth.refreshToken), expiresAt: Number.isFinite(oauth.expiresAt) ? oauth.expiresAt : undefined };
  } catch { return; }
}
/** `ended`: the CLI blanked both tokens after Claude refused them. It keeps the deadline, which tells an expired sign-in from a revoked one. */
export interface ClaudeGrantState { refreshMarker?: string; signInExpiresAt?: number; accessExpiresAt?: number; ended?: boolean }
/** Sign-in storage details safe to send to the accounts UI. */
export interface ClaudeSignInStorage {
  source: 'keychain' | 'file' | 'none';
  health: 'present' | 'renewal' | 'ended' | 'missing';
  email?: string;
  hasUnusedEntry: boolean;
  canRemoveUnusedEntry: boolean;
}
/** The CLI renews an access token within five minutes of expiry; the margin covers a slow start. */
const CLAUDE_RENEWAL_MARGIN = 10 * 60000;
/** A one-way marker of the refresh token (never the token) and the fixed sign-in deadline. */
function claudeOAuthState(content?: string): ClaudeGrantState {
  let oauth: Record<string, unknown> | undefined;
  try { oauth = content ? JSON.parse(content)?.claudeAiOauth : undefined; } catch { return {}; }
  if (!oauth || typeof oauth !== 'object') return {};
  const refresh = typeof oauth.refreshToken === 'string' && oauth.refreshToken ? oauth.refreshToken : undefined;
  const deadline = Number.isFinite(oauth.refreshTokenExpiresAt) && (oauth.refreshTokenExpiresAt as number) > 0 ? oauth.refreshTokenExpiresAt as number : undefined;
  return { ...(oauth.accessToken === '' && oauth.refreshToken === '' ? { ended: true } : {}), ...(refresh ? { refreshMarker: createHash('sha256').update(refresh).digest('hex') } : {}), ...(deadline ? { signInExpiresAt: deadline } : {}),
    ...(Number.isFinite(oauth.expiresAt) ? { accessExpiresAt: oauth.expiresAt as number } : {}) };
}
/** A new terminal sign-in has a later deadline than the native grant it replaces, whichever access token lasts longer. */
function olderClaudeSignIn(saved: string | undefined, incoming: string) {
  const current = claudeOAuthState(saved).signInExpiresAt, next = claudeOAuthState(incoming).signInExpiresAt;
  return current !== undefined && next !== undefined && next < current - 60 * 60000;
}
/**
 * Claude refresh tokens rotate and are single-use, so only a strictly later expiry proves a
 * rotation. A different token with the same expiry may be the spent copy an idle CLI left behind.
 */
export function shouldAdoptClaudeGrant(saved: string | undefined, incoming: string | undefined): boolean {
  const current = claudeGrant(saved), next = claudeGrant(incoming);
  if (!next?.accessToken) return false;
  if (!current?.accessToken) return true;
  if (current.refreshToken && !next.refreshToken) return false;
  const same = current.accessToken === next.accessToken && current.refreshToken === next.refreshToken;
  if (current.expiresAt !== undefined && next.expiresAt !== undefined) return next.expiresAt > current.expiresAt || (next.expiresAt === current.expiresAt && same);
  if (current.expiresAt === undefined) return next.expiresAt !== undefined || same;
  return false;
}
/** Only native auth files live in private profile homes. The registry/webview never contains tokens. */
export class AccountProfiles {
  constructor(readonly root: string, private defaults: (provider: AccountProvider) => string | Promise<string> = nativeHome, readonly desktop = new DesktopAccounts(),
    private keychain: ClaudeKeychain | undefined = process.platform === 'darwin' ? macKeychain : undefined, readonly claudeDesktop = new ClaudeDesktopAccounts()) {}
  // The CLI reads its Keychain item before the plaintext fallback file, so mirror that order.
  private async storedClaudeCredentials(home: string, native = false) {
    const { service, file } = claudeStorageLocation(home, native);
    const item = await this.keychain?.read(service);
    return { service, file, item, content: item?.content ?? await optional(file) };
  }
  private async credentials(provider: AccountProvider, home: string, native = false) {
    if (provider === 'Claude') return (await this.storedClaudeCredentials(home, native)).content;
    return optional(path.join(home, authFile(provider)));
  }
  home(id: string) { if (!validId(id)) throw new Error('Invalid account profile.'); return path.join(this.root, 'profiles', id); }
  /** Host-only change marker. Never expose credential contents to the registry or UI. */
  async authRevision(profile: AccountProfile): Promise<string | undefined> {
    const home = this.home(profile.id), content = await this.credentials(profile.provider, home);
    if (!content) return undefined;
    const metadata = profile.provider === 'Claude' ? await optional(claudeMetadata(home)) : undefined;
    // CLI settings also change during account/usage reads. Only login metadata
    // belongs in the marker, otherwise a refresh could trigger another refresh.
    const account = metadata ? json(metadata).oauthAccount : undefined;
    return createHash('sha256').update(content).update(JSON.stringify(account) ?? '').digest('hex');
  }
  environment(profile: AccountProfile): NodeJS.ProcessEnv {
    if (!isChatAccount(profile.provider)) throw new Error('Desktop accounts use the native app sign-in.');
    const env = { ...process.env, [profile.provider === 'Codex' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR']: this.home(profile.id) };
    // Environment credentials must not silently override the selected native sign-in.
    // CLAUDE_SECURESTORAGE_CONFIG_DIR would point the profile at another Keychain item.
    for (const key of profile.provider === 'Codex' ? ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN'] : ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_SECURESTORAGE_CONFIG_DIR']) env[key] = undefined;
    return env;
  }
  async read(): Promise<ProfileRegistry> {
    const content = await optional(path.join(this.root, 'accounts.json'));
    if (!content) return { version: 1, profiles: [] };
    const value = json(content, `Account registry is unreadable: ${path.join(this.root, 'accounts.json')}`);
    if (value.version !== 1 || !Array.isArray(value.profiles)) throw new Error('Account registry is unreadable.');
    const profiles: AccountProfile[] = value.profiles.map((row: any) => {
      if (!row || !validId(row.id) || !isAccountProvider(row.provider) || typeof row.label !== 'string' || !Number.isFinite(row.createdAt)) throw new Error('Invalid account registry.');
      const a = row.identity, email = a?.signedIn === true && typeof a.email === 'string' && a.email.trim() ? a.email.trim() : undefined;
      return { id: row.id, provider: row.provider, label: placeholderLabel(row.label) && email ? email : row.label, createdAt: row.createdAt, ...(row.needsActivation === true ? { needsActivation: true } : {}), ...(row.selected === true ? { selected: true } : {}),
        ...(a && typeof a.method === 'string' ? { identity: { signedIn: a.signedIn === true, method: a.method, ...Object.fromEntries(['id', 'email', 'plan', 'organization'].filter(k => typeof a[k] === 'string').map(k => [k, a[k]])) } } : {}) };
    });
    // Older refreshes replaced expired identities with "Not signed in". Recover display
    // metadata from the profile's own credentials, without changing the native sign-in.
    return { version: 1, profiles: await Promise.all(profiles.map(async row => {
      if (row.provider !== 'Codex' || row.identity?.signedIn) return row;
      try {
        const content = await optional(path.join(this.home(row.id), 'auth.json'));
        const actual = content && codexAuthIdentity(json(content));
        if (!actual) return row;
        const labelEmail = /^[^\s@]+@[^\s@]+$/.test(row.label) ? row.label : undefined;
        assertAccountIdentity({ ...row.identity, signedIn: true, method: 'ChatGPT', email: row.identity?.email || labelEmail }, actual);
        return { ...row, identity: actual };
      } catch { return row; }
    })) };
  }
  private save(value: ProfileRegistry) { return atomic(path.join(this.root, 'accounts.json'), JSON.stringify(value)); }
  async get(id: string) { const profile = (await this.read()).profiles.find(row => row.id === id); if (!profile) throw new Error('Account no longer exists.'); return profile; }
  async create(provider: AccountProvider, label = 'New account'): Promise<AccountProfile> {
    if (!isAccountProvider(provider)) throw new Error('Invalid provider.');
    return withStorageLock(this.root, async () => {
      const data = await this.read(), profile: AccountProfile = { id: randomUUID(), provider, label: label.slice(0, 120), createdAt: Date.now() };
      await mkdir(this.home(profile.id), { recursive: true, mode: 0o700 });
      if (provider === 'Codex') await atomic(path.join(this.home(profile.id), 'config.toml'), 'cli_auth_credentials_store = "file"\n');
      data.profiles.push(profile); await this.save(data); return profile;
    });
  }
  async identify(id: string, identity: AccountIdentity, needsActivation?: boolean) {
    return withStorageLock(this.root, async () => {
      const data = await this.read(), profile = data.profiles.find(row => row.id === id);
      if (!profile) throw new Error('Account no longer exists.');
      assertAccountIdentity(profile.identity, identity);
      if (needsActivation !== undefined) { if (needsActivation) profile.needsActivation = true; else delete profile.needsActivation; }
      profile.identity = { signedIn: identity.signedIn, method: identity.method, ...Object.fromEntries(['id', 'email', 'plan', 'organization'].filter(k => typeof identity[k as keyof AccountIdentity] === 'string').map(k => [k, identity[k as keyof AccountIdentity]])) };
      if (placeholderLabel(profile.label) && identity.signedIn) profile.label = identity.email || identity.method;
      await this.save(data);
    });
  }
  /** Read from disk, not from a status that may be stale in this window, after a switch elsewhere or a terminal login. */
  async nativeClaudeIdentity(): Promise<AccountIdentity | undefined> {
    const home = await this.defaults('Claude');
    if (!await this.credentials('Claude', home, true)) return;
    return claudeMetadataIdentity(await optional(claudeMetadata(home)));
  }
  /** The native sign-in as it is on disk now. Throws if it cannot be read, so callers can tell that from signed out. */
  async nativeClaudeGrantState(): Promise<ClaudeGrantState> {
    const home = await this.defaults('Claude'), state = claudeOAuthState(await this.credentials('Claude', home, true));
    // With a grant but no readable metadata, its owner is unknown, e.g. while another CLI rewrites the file.
    if (state.refreshMarker) json(await optional(claudeMetadata(home)) ?? '', 'Could not read the native Claude account.');
    return state;
  }
  get canInspectClaudeKeychain() { return !!this.keychain?.unusedEntry; }
  private async inspectClaudeStorage(profile?: AccountProfile) {
    if (profile && profile.provider !== 'Claude') throw new Error('Choose a Claude Code account.');
    const home = profile ? this.home(profile.id) : await this.defaults('Claude');
    const { service, item, content } = await this.storedClaudeCredentials(home, !profile);
    const grant = claudeGrant(content), state = claudeOAuthState(content);
    const account = claudeMetadataIdentity(await optional(claudeMetadata(home)));
    const unused = await this.keychain?.unusedEntry?.(service), now = Date.now();
    const health = state.ended || (state.signInExpiresAt ?? Infinity) <= now ? 'ended'
      : grant?.accessToken && (grant.expiresAt ?? Infinity) > now ? 'present'
        : grant?.refreshToken ? 'renewal' : grant?.accessToken ? 'ended' : 'missing';
    const view: ClaudeSignInStorage = { source: item ? 'keychain' : content !== undefined ? 'file' : 'none', health, email: account?.email,
      hasUnusedEntry: !!unused, canRemoveUnusedEntry: !!unused && !!item && health === 'present' && accountIdentityMatches(profile?.identity, account) };
    return { view, service, unused };
  }
  async claudeSignInStorage(profile?: AccountProfile): Promise<ClaudeSignInStorage> {
    return (await this.inspectClaudeStorage(profile)).view;
  }
  async removeUnusedClaudeKeychainEntry(profile?: AccountProfile) {
    const { view, service, unused } = await this.inspectClaudeStorage(profile);
    if (!unused) return false;
    if (!view.canRemoveUnusedEntry) throw new Error('Sign in again before removing the alternate Keychain entry.');
    await this.keychain!.remove(service, unused);
    return true;
  }
  /**
   * Whether the CLI may renew this grant while reading the account. Such a read must run to the end:
   * a CLI stopped after the server rotated the token but before it is saved loses the sign-in.
   */
  async claudeRenewalDue(profile?: AccountProfile, now = Date.now()): Promise<boolean> {
    try {
      const { refreshMarker, accessExpiresAt } = profile ? await this.claudeGrantState(profile) : claudeOAuthState(await this.credentials('Claude', await this.defaults('Claude'), true));
      return !!refreshMarker && (accessExpiresAt ?? 0) <= now + CLAUDE_RENEWAL_MARGIN;
    } catch { return true; }
  }
  /**
   * A profile whose CLI config names another account holds that account's grant. Reading it
   * would rotate the grant and sign the owner out, so refuse before a CLI starts there.
   */
  async assertClaudeOwner(profile: AccountProfile) {
    if (profile.provider !== 'Claude') return;
    const actual = claudeMetadataIdentity(await optional(claudeMetadata(this.home(profile.id))));
    if (actual && !accountIdentityMatches(profile.identity, actual)) throw new AccountIdentityMismatchError();
  }
  /**
   * A saved Claude grant's renewal state, without the tokens. `signInExpiresAt` is fixed at sign-in:
   * renewing the access token does not move it, so only a new sign-in extends the account.
   */
  async claudeGrantState(profile: AccountProfile): Promise<ClaudeGrantState> {
    if (profile.provider !== 'Claude') return {};
    return claudeOAuthState(await this.credentials('Claude', this.home(profile.id)));
  }
  /**
   * Mark a saved Claude access token as expired so the CLI renews the grant on its next read.
   * The caller must hold the profile's storage lock. Returns the refresh marker before renewal.
   */
  async expireClaudeAccess(profile: AccountProfile): Promise<string> {
    if (profile.provider !== 'Claude') throw new Error('Only Claude sign-ins can be renewed here.');
    const { service, file, item, content } = await this.storedClaudeCredentials(this.home(profile.id));
    const auth = content ? json(content) : undefined, oauth = auth?.claudeAiOauth as Record<string, unknown> | undefined;
    const marker = claudeOAuthState(content).refreshMarker;
    if (!auth || !oauth || typeof oauth !== 'object' || !marker) throw new Error('This saved sign-in cannot be renewed. Sign in again to this account.');
    oauth.expiresAt = Date.now() - 60000;
    if (item) await this.keychain!.write(service, item.account, JSON.stringify(auth));
    else await atomic(file, JSON.stringify(auth));
    return marker;
  }
  /** Before a terminal login, drop another account's grant so the login CLI cannot refresh or revoke it. */
  async clearForeignClaude(profile: AccountProfile) {
    if (await this.assertClaudeOwner(profile).then(() => true, () => false)) return;
    const home = this.home(profile.id), file = path.join(home, '.claude.json');
    await withStorageLock(home, async () => {
      const storage = claudeStorageLocation(home);
      await unlink(storage.file).catch(error => { if (!missing(error)) throw error; });
      const item = await this.keychain?.read(storage.service);
      if (item) await this.keychain!.remove(storage.service, item.account);
      const metadata = json(await optional(file) || '{}'); delete metadata.oauthAccount;
      await atomic(file, JSON.stringify(metadata));
    });
  }
  async readKey(profile: AccountProfile): Promise<KimiKey> {
    const content = await optional(path.join(this.home(profile.id), authFile(profile.provider)));
    if (!content) throw new Error('No API key is saved for this account. Enter it again.');
    return validateKimiKey(json(content));
  }
  /** Save a key the caller has already verified. `id` replaces that profile's key and keeps a name the user chose. */
  async saveKey(provider: KeyAccountProvider, value: KimiKey, id?: string): Promise<AccountProfile> {
    const credential = validateKimiKey(value), identity = kimiIdentity(provider, credential);
    const profiles = (await this.read()).profiles, same = profiles.find(row => row.provider === provider && sameAccountIdentity(row.identity, identity));
    if (id && same && same.id !== id) throw new Error(`This key is already saved as ${same.label}.`);
    const defaultLabel = (key: string) => `${accountProviderName(provider)} (…${key.slice(-4)})`;
    const profile = id ? await this.get(id) : same ?? await this.create(provider, defaultLabel(credential.key));
    if (profile.provider !== provider) throw new Error('Choose an account for this app.');
    const previous = await this.readKey(profile).catch(() => undefined);
    await withStorageLock(this.root, async () => {
      const data = await this.read(), row = data.profiles.find(row => row.id === profile.id);
      if (!row) throw new Error('Account no longer exists.');
      if (previous && row.label === defaultLabel(previous.key)) row.label = defaultLabel(credential.key);
      await atomic(path.join(this.home(row.id), authFile(provider)), JSON.stringify(credential));
      row.identity = identity; await this.save(data);
    });
    return this.get(profile.id);
  }
  /** Choose which saved API key the status bar shows. Nothing outside AgentTandem changes. */
  async selectKey(id: string) {
    await withStorageLock(this.root, async () => {
      const data = await this.read(), profile = data.profiles.find(row => row.id === id);
      if (!profile || !isKeyAccount(profile.provider)) throw new Error('Choose a saved API key.');
      for (const row of data.profiles) if (row.provider === profile.provider) { if (row.id === id) row.selected = true; else delete row.selected; }
      await this.save(data);
    });
  }
  async importCurrent(provider: AccountProvider, identity?: AccountIdentity) {
    if (isKeyAccount(provider)) throw noNativeSignIn();
    const home = await this.defaults(provider);
    if (provider === 'Claude Desktop') return this.importClaudeDesktop(home, identity);
    if (!isChatAccount(provider)) {
      const snapshot = await this.desktop.snapshot(provider, home);
      return this.import(provider, JSON.stringify(snapshot), identity || await this.desktop.identity(snapshot));
    }
    const content = await this.credentials(provider, home, true);
    if (!content) throw new Error('No native sign-in found. Use Add account to sign in.');
    if (provider === 'Codex') {
      const actual = codexAuthIdentity(json(content));
      if (actual) { assertAccountIdentity(identity, actual); identity = actual; }
      return this.import(provider, content, identity);
    }
    // The caller's status can describe the previous native account. Copying the current
    // grant under that identity would give one account's tokens to another profile.
    const metadata = await optional(claudeMetadata(home)), actual = claudeMetadataIdentity(metadata);
    if (actual) { assertAccountIdentity(identity, actual); identity = identity?.signedIn ? identity : actual; }
    return this.import(provider, content, identity, metadata, true);
  }
  /** The app's profile folder is copied whole (login items only), so it cannot come from a JSON file. */
  private async importClaudeDesktop(home: string, identity?: AccountIdentity) {
    // Serialize with switches in other windows: both recover and rewrite the same live profile.
    return withStorageLock(this.root, async () => {
      const staging = path.join(this.root, 'staging', randomUUID());
      try {
        const actual = await this.claudeDesktop.capture(home, staging);
        // The caller's status can describe the previous native account; never file a copy under it.
        if (identity?.signedIn) assertAccountIdentity(identity, actual);
        const existing = (await this.read()).profiles.find(row => row.provider === 'Claude Desktop' && sameAccountIdentity(row.identity, actual));
        const profile = existing || await this.create('Claude Desktop', actual.email || 'New account');
        await withStorageLock(this.home(profile.id), () => this.claudeDesktop.commit(staging, this.home(profile.id)));
        await this.identify(profile.id, actual);
        return profile;
      } finally { await rm(staging, { recursive: true, force: true }); }
    });
  }
  async import(provider: AccountProvider, content: string, identity?: AccountIdentity, metadata?: string, keepNewer = false) {
    if (!isAccountProvider(provider)) throw new Error('Invalid provider.');
    if (isKeyAccount(provider)) throw noNativeSignIn();
    if (provider === 'Claude Desktop') throw new Error('Claude Desktop sign-ins cannot be imported from JSON. Sign in in the app, quit it, then Save current sign-in.');
    const auth = isChatAccount(provider) ? json(content) : validateDesktopSignIn(json(content), provider);
    if (provider === 'Codex') {
      const actual = codexAuthIdentity(auth as Record<string, unknown>);
      if (actual) { assertAccountIdentity(identity, actual); identity = actual; }
    }
    if (isChatAccount(provider) && (provider === 'Codex' ? !(auth as Record<string, unknown>).tokens && !(auth as Record<string, unknown>).OPENAI_API_KEY : !(auth as Record<string, unknown>).claudeAiOauth)) throw new Error('Use the native CLI account JSON file.');
    if (!isChatAccount(provider)) identity = await this.desktop.identity(auth as import('./desktop-accounts').DesktopSignIn);
    const identityKey = profileIdentityKey(provider, identity);
    const existing = identityKey && (await this.read()).profiles.find(row => row.provider === provider && sameAccountIdentity(row.identity, identity));
    const profile = existing || await this.create(provider, identity?.email || 'New account');
    await withStorageLock(this.home(profile.id), async () => {
      // A profile signed in (or refreshed) by the macOS CLI lives in Keychain, which outranks the file.
      const storage = provider === 'Claude' ? claudeStorageLocation(this.home(profile.id)) : undefined;
      const item = storage ? await this.keychain?.read(storage.service) : undefined;
      // Never replace a saved grant with an older copy of the same chain: its refresh token is already spent.
      if (keepNewer && provider === 'Claude') {
        const saved = item?.content ?? await optional(path.join(this.home(profile.id), authFile(provider)));
        if (!shouldAdoptClaudeGrant(saved, content) || (profile.needsActivation && olderClaudeSignIn(saved, content))) return;
      }
      if (item && storage) await this.keychain!.write(storage.service, item.account, JSON.stringify(auth));
      else await atomic(path.join(this.home(profile.id), authFile(provider)), JSON.stringify(auth));
      if (metadata && provider === 'Claude') {
        const value = json(metadata), clean = Object.fromEntries(['oauthAccount', 'hasCompletedOnboarding'].filter(key => value[key] !== undefined).map(key => [key, value[key]]));
        await atomic(path.join(this.home(profile.id), '.claude.json'), JSON.stringify(clean));
      }
    });
    if (identity) await this.identify(profile.id, identity);
    return profile;
  }
  /** Reversible native switch; rollback is retained until the CLI verifies the new sign-in. */
  async apply(id: string, onRollback?: RollbackProgress): Promise<() => Promise<void>> {
    const profile = await this.get(id);
    if (isKeyAccount(profile.provider)) throw noNativeSignIn();
    const home = await this.defaults(profile.provider);
    if (profile.provider === 'Claude Desktop') return this.claudeDesktop.apply(this.home(id), home, onRollback);
    if (!isChatAccount(profile.provider)) return this.desktop.apply(await readDesktopSignIn(path.join(this.home(id), 'sign-in.json'), profile.provider), home, onRollback);
    const content = await this.credentials(profile.provider, this.home(id));
    if (!content) throw new Error('Finish signing in before switching.');
    json(content);
    const writes = new Map<string, string>();
    const storage = profile.provider === 'Claude' ? claudeStorageLocation(home, true) : undefined;
    const item = storage ? await this.keychain?.read(storage.service) : undefined;
    const keychain = storage && item && { service: storage.service, account: item.account, old: item.content };
    if (!keychain) writes.set(storage?.file ?? path.join(home, authFile(profile.provider)), content);
    if (profile.provider === 'Claude') {
      const file = claudeMetadata(home), current = json(await optional(file) || '{}');
      const meta = json(await optional(path.join(this.home(id), '.claude.json')) || '{}');
      delete current.oauthAccount;
      Object.assign(current, meta); writes.set(file, JSON.stringify(current));
    } else {
      const file = path.join(home, 'config.toml'), current = await optional(file) || '';
      writes.set(file, 'cli_auth_credentials_store = "file"\n' + current.replace(/^cli_auth_credentials_store\s*=.*(?:\r?\n|$)/gm, ''));
    }
    const backups = new Map<string, string | undefined>();
    for (const file of writes.keys()) backups.set(file, await optional(file));
    const rollback = async () => {
      onRollback?.('running');
      try {
        if (keychain) await this.keychain!.write(keychain.service, keychain.account, keychain.old);
        for (const [file, old] of backups) { if (old === undefined) await unlink(file).catch(error => { if (!missing(error)) throw error; }); else await atomic(file, old); }
        onRollback?.('success');
      } catch (error) { onRollback?.('error'); throw error; }
    };
    try {
      if (keychain) await this.keychain!.write(keychain.service, keychain.account, content);
      for (const [file, value] of writes) await atomic(file, value);
    } catch (error) { await rollback(); throw error; }
    return rollback;
  }
  async rename(id: string, label: string) {
    if (!label.trim() || label.length > 120) throw new Error('Enter an account name under 120 characters.');
    await withStorageLock(this.root, async () => { const data = await this.read(), row = data.profiles.find(p => p.id === id); if (!row) throw new Error('Account no longer exists.'); row.label = label.trim(); await this.save(data); });
  }
  async remove(id: string) {
    await withStorageLock(this.root, async () => {
      const profile = await this.get(id);
      for (const file of [authFile(profile.provider), '.claude.json']) await unlink(path.join(this.home(id), file)).catch(error => { if (!missing(error)) throw error; });
      if (profile.provider === 'Claude') {
        const { service } = claudeStorageLocation(this.home(id));
        const item = await this.keychain?.read(service);
        if (item) await this.keychain!.remove(service, item.account);
      }
      if (profile.provider === 'Claude Desktop') await rm(this.claudeDesktop.snapshotDir(this.home(id)), { recursive: true, force: true });
      const data = await this.read(); data.profiles = data.profiles.filter(row => row.id !== id); await this.save(data);
    });
  }
  async desktopStatus(profile: AccountProfile | AppAccountProvider, signal?: AbortSignal) {
    const provider = typeof profile === 'string' ? profile : profile.provider;
    if (isChatAccount(provider) || isKeyAccount(provider)) throw new Error('Choose a desktop provider.');
    if (provider === 'Claude Desktop') return this.claudeDesktop.status(typeof profile === 'string' ? await this.defaults(provider) : this.claudeDesktop.snapshotDir(this.home(profile.id)));
    const snapshot = typeof profile === 'string' ? await this.desktop.snapshot(provider, await this.defaults(provider)) : await readDesktopSignIn(path.join(this.home(profile.id), 'sign-in.json'), provider);
    return this.desktop.status(snapshot, { active: typeof profile === 'string', signal });
  }
  async importFile(provider: AccountProvider, file: string) {
    if (provider === 'Claude Desktop') return this.import(provider, '');
    if ((await stat(file)).size > 2 * 1024 * 1024) throw new Error('Account file is too large.');
    return this.import(provider, await readFile(file, 'utf8'), undefined, provider === 'Claude' ? await optional(path.join(path.dirname(file), '.claude.json')) : undefined);
  }
}
