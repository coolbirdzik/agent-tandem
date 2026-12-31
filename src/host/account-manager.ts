import * as vscode from 'vscode';
import { AccountProfiles, profileIdentityKey, type AccountProfile, type ClaudeSignInStorage } from '../core/account-profiles';
import { ACCOUNT_PROVIDERS, accountProviderName, isAccountProvider, isChatAccount, isKeyAccount, type AccountProvider, type AppAccountProvider, type KeyAccountProvider } from '../core/account-providers';
import type { AccountIdentity, AccountReadOptions, ProviderAccountStatus } from '../providers/account-status';
import type { UsageDashboardState } from '../core/usage-dashboard';
import { KIMI_ENDPOINTS, validateKimiKey, type KimiKey, type KimiRegion } from '../providers/kimi-quota';
import { withStorageLock } from '../core/storage-lock';
import { randomUUID } from 'node:crypto';
import { claudeSignInEndText, claudeSignInWindow, type SignInWindow } from '../core/claude-sign-in-window';
import type { AccountSwitchLog } from '../core/account-switch';
import { AccountQuotaCache } from '../core/account-quota-cache';
import { QuotaRefreshPolicy, quotaRetryAfter, SAVED_QUOTA_REFRESH_MS } from '../core/quota-refresh-policy';
import type { SharedAccountReads } from '../core/shared-account-reads';
import { assertAccountIdentity, accountIdentityMatches, sameAccountIdentity, AccountIdentityMismatchError } from '../core/account-identity';

interface Dependencies {
  busy(): boolean; project(): string | undefined; current(provider: AccountProvider): ProviderAccountStatus | undefined;
  /** Saved-account reads shared with other VS Code windows. */
  shared?: Pick<SharedAccountReads, 'latest' | 'claim' | 'release' | 'publish'>;
  read(profile: AccountProfile | AccountProvider, signal?: AbortSignal, options?: AccountReadOptions): Promise<ProviderAccountStatus>;
  executable(provider: AccountProvider): Promise<string>; changed(provider: AccountProvider): Promise<void>; update(): void;
  openDesktop?(provider: AppAccountProvider): Promise<void>;
  /** Reads an API key account with a key that is not saved yet. */
  readKey?(provider: KeyAccountProvider, key: KimiKey): Promise<ProviderAccountStatus>;
  /** Automatically save currently signed-in native accounts during refresh, skipping duplicates. */
  autoScan?: boolean;
  localClaudeKeychain?: boolean;
  watchedDesktopProviders?(): AccountProvider[];
  observed?(statuses: ProviderAccountStatus[]): Promise<void>;
  resetUsage?(account: AccountIdentity): Promise<string>;
  // Native IDE extensions read the CLI sign-in at startup, so offer an extension host restart.
  switched?(provider: 'Codex' | 'Claude', account: AccountIdentity): Promise<void> | void;
}
export class AccountManager {
  state: Pick<UsageDashboardState, 'managedAccounts' | 'accountsBusy' | 'accountsRefreshing' | 'accountsRenewing' | 'accountsError' | 'accountsNotice' | 'accountSwitch' | 'claudeKeychainAvailable' | 'claudeStorage'> = { managedAccounts: [] };
  private switchLog(message: string, level: AccountSwitchLog['level'] = 'info') {
    this.state.accountSwitch?.logs.push({ at: Date.now(), level, message }); this.deps.update();
  }
  private statuses = new Map<string, ProviderAccountStatus>();
  private desktopCurrent = new Map<AccountProvider, ProviderAccountStatus>();
  desktopStatuses(): Partial<Record<AccountProvider, ProviderAccountStatus>> { return Object.fromEntries(this.desktopCurrent.entries()); }
  private current(provider: AccountProvider) { return isChatAccount(provider) ? this.deps.current(provider) : this.desktopCurrent.get(provider); }
  private job?: Promise<void>;
  private refreshAbort?: AbortController;
  /** A forced pass is renewing grants; aborting it could kill a CLI between the token response and its write. */
  private forcedJob = false;
  /** A requested refresh is waiting: the running background pass stops after its current account. */
  private yieldJob = false;
  private quotaCache: AccountQuotaCache;
  private quotaRefresh = new QuotaRefreshPolicy();
  private authRevisions = new Map<string, string | undefined>();
  /** Accounts explicitly removed in this session stay skipped by background auto-scan until forced refresh. */
  private dismissedAutoScan: Array<{ provider: AccountProvider; identity: AccountIdentity }> = [];
  private logins = new Map<string, { revision?: string; timer?: NodeJS.Timeout; closed: vscode.Disposable; checking: boolean; ended: boolean }>();
  private disposed = false;
  constructor(readonly store: AccountProfiles, private deps: Dependencies) {
    this.quotaCache = new AccountQuotaCache(store.root);
    this.state.claudeKeychainAvailable = deps.localClaudeKeychain !== false && store.canInspectClaudeKeychain;
  }
  dispose() {
    this.disposed = true; this.refreshAbort?.abort();
    for (const id of this.logins.keys()) this.stopLogin(id);
  }
  private stopLogin(id: string) {
    const login = this.logins.get(id);
    if (login) { clearTimeout(login.timer); login.closed.dispose(); this.logins.delete(id); }
  }
  private watchLogin(row: AccountProfile, terminal: vscode.Terminal, revision?: string) {
    this.stopLogin(row.id);
    const deadline = Date.now() + 15 * 60000;
    const login = { revision, checking: false, ended: false, timer: undefined as NodeJS.Timeout | undefined, closed: undefined as unknown as vscode.Disposable };
    const check = async () => {
      if (this.disposed || this.logins.get(row.id) !== login || login.checking) return;
      login.checking = true;
      try {
        if (this.state.accountsBusy) return;
        if (Date.now() >= deadline) { this.stopLogin(row.id); return; }
        const current = await this.store.authRevision(await this.store.get(row.id));
        if (current && current !== login.revision) {
          this.refreshAbort?.abort(); await this.job;
          if (this.disposed || this.state.accountsBusy || this.logins.get(row.id) !== login) return;
          // Refresh only this profile: another saved account's backoff or slow
          // quota request must not delay completion of an interactive sign-in.
          const previous = this.statuses.get(row.id);
          await this.refresh(undefined, false, row.id);
          if (this.disposed || this.logins.get(row.id) !== login) return;
          login.revision = this.authRevisions.get(row.id);
          const status = this.statuses.get(row.id);
          if (status !== previous && status?.status === 'ready' && status.account?.signedIn) {
            // This is a new grant in a private home, even if its email matches
            // native auth. Do not replace it with the old native grant on poll.
            await this.store.identify(row.id, status.account, true);
            this.state.accountsError = undefined;
            this.state.accountsNotice = status.quota?.status === 'error'
              ? `${row.provider} sign-in saved. Quota could not be refreshed; try Refresh accounts later.`
              : `${row.provider} sign-in saved. Choose Switch account to use it.`;
            this.stopLogin(row.id); await this.publish(); return;
          }
        }
        if (login.ended && await this.store.authRevision(row) === login.revision) this.stopLogin(row.id);
      } catch {
        // A partially written login file is retried on the next tick. Removed
        // profiles and disposed managers must never be recreated by a callback.
        if (login.ended) this.stopLogin(row.id);
      } finally {
        login.checking = false;
        if (!this.disposed && this.logins.get(row.id) === login) login.timer = setTimeout(() => { void check(); }, 1500);
      }
    };
    login.closed = vscode.window.onDidCloseTerminal(ended => { if (ended === terminal) { login.ended = true; clearTimeout(login.timer); void check(); } });
    this.logins.set(row.id, login);
    login.timer = setTimeout(() => { void check(); }, 1500);
  }
  async rememberQuota(provider: AccountProvider, status: ProviderAccountStatus) {
    await this.quotaCache.remember(provider, status);
    return this.quotaCache.restore(provider, status);
  }
  /** Claude sign-in deadlines by profile id; the tokens themselves never leave the host. */
  private signInDeadlines = new Map<string, number | undefined>();
  private async rememberDeadline(row: AccountProfile) {
    if (row.provider !== 'Claude') return;
    const state = await this.store.claudeGrantState(row).catch(() => undefined);
    // An ended sign-in keeps its date on disk; showing it would say the account still has days left.
    this.signInDeadlines.set(row.id, state?.ended ? undefined : state?.signInExpiresAt);
  }
  /** Read from disk: while Claude is refusing a sign-in, the CLI can still report the account as signed in. */
  private async claudeEnded(row: AccountProfile, native = false) {
    if (row.provider !== 'Claude') return;
    const state = await (native ? this.store.nativeClaudeGrantState() : this.store.claudeGrantState(row)).catch(() => undefined);
    return state && claudeSignInEndText(row.label, state);
  }
  /** Saved Claude accounts whose sign-in is about to end or has ended. An account already being signed in again is left out. */
  endingSignIns(now = Date.now()): Array<{ id: string; label: string; window: SignInWindow }> {
    return (this.state.managedAccounts ?? []).flatMap(row => {
      if (row.provider !== 'Claude' || !row.signInExpiresAt || this.logins.has(row.id)) return [];
      const window = claudeSignInWindow(row.signInExpiresAt, now);
      return window.stage === 'ok' ? [] : [{ id: row.id, label: row.label, window }];
    });
  }
  /**
   * `force` reads now, ignoring the refresh interval: 'all' or one profile id. Saved (inactive) accounts
   * also renew their grant; the active account reads the native CLI, which owns its token rotation.
   */
  async refresh(signal?: AbortSignal, background = false, signedInProfile?: string, force?: 'all' | string) {
    if (this.disposed || this.state.accountsBusy) return;
    // Never abort a running pass for a forced one: killing a CLI mid-renewal spends the grant.
    if (force) {
      this.state.accountsRenewing = force; this.deps.update();
      while (this.job) { if (!this.forcedJob) this.yieldJob = true; await this.job.catch(() => undefined); }
    }
    if (this.disposed || this.state.accountsBusy || signal?.aborted) {
      if (force) { this.state.accountsRenewing = undefined; this.deps.update(); }
      return;
    }
    if (this.job) return this.job;
    if (force) this.state.accountsRenewing = force;
    this.yieldJob = false;
    const forced = (row: AccountProfile) => force === 'all' || force === row.id;
    let renewed = 0; const failed: string[] = [];
    const abort = new AbortController(); this.refreshAbort = abort; this.forcedJob = !!force;
    const stop = () => abort.abort(); signal?.addEventListener('abort', stop, { once: true });
    // A cache-only hover must not toggle the tooltip's refreshing state: that
    // would invalidate the lazy tooltip and cause another hover resolution.
    const markRefreshing = () => { if (!this.state.accountsRefreshing) { this.state.accountsRefreshing = true; this.deps.update(); } };
    this.job = (async () => {
      await this.quotaCache.load();
      const allProfiles = (await this.store.read()).profiles;
      const profiles = allProfiles.filter(row => (!signedInProfile || row.id === signedInProfile) && (!force || forced(row)));
      const watched = new Set(this.deps.watchedDesktopProviders?.() ?? []);
      const shouldScan = !!this.deps.autoScan && !signedInProfile && (!force || force === 'all');
      if (force === 'all') this.dismissedAutoScan = [];
      for (const provider of ACCOUNT_PROVIDERS) if (!isChatAccount(provider) && !isKeyAccount(provider) && (shouldScan || profiles.some(row => row.provider === provider) || watched.has(provider))) {
        if (abort.signal.aborted) return;
        if (this.yieldJob) break;
        if (!force && !this.quotaRefresh.due(provider, background, this.desktopCurrent.get(provider)?.updatedAt)) continue;
        markRefreshing();
        this.quotaRefresh.start(provider);
        try { const status = await this.deps.read(provider, abort.signal); if (!abort.signal.aborted) { this.desktopCurrent.set(provider, status); this.quotaRefresh.complete(provider, status.status === 'error', status.quota?.retryAfterAt); } }
        catch (error) { if (!abort.signal.aborted) { this.desktopCurrent.delete(provider); this.quotaRefresh.complete(provider, true, quotaRetryAfter(error)); } }
      }
      if (shouldScan) {
        for (const provider of ACCOUNT_PROVIDERS) {
          if (abort.signal.aborted) return;
          const status = this.current(provider);
          if (status?.status !== 'ready' || !status.account?.signedIn) continue;
          const key = profileIdentityKey(provider, status.account);
          if (!key || this.dismissedAutoScan.some(item => item.provider === provider && sameAccountIdentity(item.identity, status.account))) continue;
          if (allProfiles.some(row => row.provider === provider && sameAccountIdentity(row.identity, status.account))) continue;
          try {
            const row = await this.store.importCurrent(provider, status.account);
            if (abort.signal.aborted) return;
            this.statuses.set(row.id, await this.rememberQuota(provider, status));
            this.authRevisions.set(row.id, await this.store.authRevision(row).catch(() => undefined));
            await this.rememberDeadline(row);
            if (!allProfiles.some(existing => existing.id === row.id)) allProfiles.push(row);
          } catch {
            // Best-effort auto-scan: skip providers that cannot be captured right now
            // (e.g. Claude Desktop while running, or missing local auth files).
          }
        }
      }
      // One disk (or macOS Keychain) read per refresh, not per saved account.
      let nativeIdentity: Promise<AccountIdentity | undefined> | undefined;
      const nativeClaude = () => nativeIdentity ??= this.store.nativeClaudeIdentity().catch(() => undefined);
      if (!signedInProfile) for (const id of this.statuses.keys()) if (!allProfiles.some(row => row.id === id)) { this.statuses.delete(id); this.authRevisions.delete(id); this.signInDeadlines.delete(id); }
      // Read saved accounts sequentially to avoid a burst of subscription queries.
      for (const row of profiles) {
        if (abort.signal.aborted) return;
        if (this.yieldJob) break;
        const revision = await this.store.authRevision(row).catch(() => undefined);
        const authChanged = !!revision && this.authRevisions.has(row.id) && revision !== this.authRevisions.get(row.id);
        if (!this.authRevisions.has(row.id)) this.authRevisions.set(row.id, revision);
        const native = this.current(row.provider), id = profileIdentityKey(row.provider, row.identity);
        const owned = !row.needsActivation && !signedInProfile && !this.logins.has(row.id);
        const active = owned && !!id && id === profileIdentityKey(row.provider, native?.account);
        // This window's native status can be stale. If the native config on disk is this account,
        // the native CLI owns its token rotation: read and mirror native, never refresh the profile copy.
        const mirrored = !active && owned && row.provider === 'Claude' && sameAccountIdentity(row.identity, await nativeClaude());
        const refreshKey = id ?? row.id;
        const saved = this.statuses.get(row.id) ?? this.quotaCache.restore(row.provider, { status: 'ready', account: row.identity });
        // A row awaiting activation holds its own private grant from a terminal sign-in, so it renews too.
        const forceRow = forced(row) && !signedInProfile && !this.logins.has(row.id), renew = forceRow && !active && !mirrored && isChatAccount(row.provider);
        if (!forceRow && !active && !signedInProfile && !authChanged && !this.quotaRefresh.due(refreshKey, background, saved.updatedAt)) continue;
        // Background polls reuse another window's recent read of this saved account, or skip it while that window reads.
        const sharedKey = `profile:${row.id}`, shared = !forceRow && !active && background && !signedInProfile && !authChanged ? this.deps.shared : undefined;
        let claimed = false;
        if (shared) {
          const adopted = await shared.latest(sharedKey, SAVED_QUOTA_REFRESH_MS).catch(() => undefined);
          if (adopted && accountIdentityMatches(row.identity, adopted.account)) {
            // `due` keys on this updatedAt, so the next read waits a full interval from that window's read.
            this.statuses.set(row.id, await this.rememberQuota(row.provider, adopted)); continue;
          }
          const claim = await shared.claim(sharedKey).catch(() => ({ granted: true }));
          if (!claim.granted) continue;
          claimed = true;
        }
        try {
          // Two CLIs renewing one grant from separate homes sign the account out. If this profile still shares the native
          // grant, or the native sign-in cannot be read to rule that out, leave it to the native CLI.
          // A terminal sign-in that just finished always holds its own grant.
          if (!active && !mirrored && !signedInProfile && row.provider === 'Claude') {
            const [own, nativeGrant] = await Promise.all([this.store.claudeGrantState(row), this.store.nativeClaudeGrantState()]).catch(() => []);
            if (!own || !nativeGrant || (own.refreshMarker && own.refreshMarker === nativeGrant.refreshMarker)) {
              if (forceRow) throw new Error('Could not check which account Claude Code is using. Refresh again in a moment.');
              continue;
            }
          }
          if (!active || forceRow) markRefreshing();
          if (!active) this.quotaRefresh.start(refreshKey);
          // A forced read of the active account asks the native CLI again instead of reusing this window's status.
          const status = active && native && !forceRow ? native : await this.deps.read(active || mirrored ? row.provider : row, abort.signal, renew ? { refreshToken: true } : undefined);
          if (abort.signal.aborted) return;
          if ((signedInProfile || this.logins.has(row.id)) && revision !== await this.store.authRevision(row)) {
            // Login can replace both credentials and account metadata while an
            // older SDK process is still reading. Verify the new snapshot next.
            this.authRevisions.set(row.id, revision); continue;
          }
          const ended = await this.claudeEnded(row, active || mirrored);
          if (ended) throw new AccountIdentityMismatchError(ended);
          // The default CLI owns token rotation while this account is active.
          // Mirror its latest auth instead of independently refreshing the same grant in a copy.
          // A mismatch means native changed account since this status was read; skip the copy, never mislabel it.
          if ((active || mirrored) && status.status === 'ready' && status.account?.signedIn) await this.store.importCurrent(row.provider, status.account).catch(error => { if (!(error instanceof AccountIdentityMismatchError)) throw error; });
          assertAccountIdentity(row.identity, status.account);
          if (status.status === 'ready' && status.account) await this.store.identify(row.id, status.account);
          if (!active) this.quotaRefresh.complete(refreshKey, status.status === 'error' || status.quota?.status === 'error', status.quota?.retryAfterAt);
          this.statuses.set(row.id, await this.rememberQuota(row.provider, status));
          if (!active) await this.deps.shared?.publish(sharedKey, status).catch(() => undefined);
          if (forceRow) { if (status.status === 'ready' && status.account?.signedIn) renewed++; else failed.push(row.label); }
          // An old signed-out/error read must not consume credentials written
          // while the CLI query was in flight. Successful reads may rotate auth.
          this.authRevisions.set(row.id, status.status === 'ready' && status.account?.signedIn ? await this.store.authRevision(row) : revision);
        }
        catch (error) { if (!abort.signal.aborted) {
          this.authRevisions.set(row.id, revision);
          if (!active) this.quotaRefresh.complete(refreshKey, true, quotaRetryAfter(error));
          // A forced renewal names its failure; a background one keeps the generic message. API key reads word every failure themselves.
          const message = await this.claudeEnded(row, active || mirrored) ?? (error instanceof AccountIdentityMismatchError || ((forceRow || isKeyAccount(row.provider)) && error instanceof Error) ? (error as Error).message : 'Could not refresh this sign-in.');
          this.statuses.set(row.id, this.quotaCache.restore(row.provider, { status: 'error', account: row.identity, error: message }));
          if (forceRow) failed.push(row.label);
        } }
        finally { if (claimed) await shared!.release(sharedKey).catch(() => undefined); }
        await this.rememberDeadline(row);
        if (!abort.signal.aborted) await this.publish();
      }
      if (abort.signal.aborted) return;
      if (force) this.state.accountsNotice = failed.length
        ? `${failed.length === 1 ? `${failed[0]} needs` : `${failed.length} accounts need`} attention${renewed ? `; ${renewed} refreshed` : ''}.`
        : renewed ? `${renewed === 1 ? 'Account' : `${renewed} accounts`} refreshed.` : undefined;
      await this.deps.observed?.(allProfiles.filter(row => isChatAccount(row.provider)).flatMap(row => this.statuses.get(row.id) ? [this.statuses.get(row.id)!] : []));
      await this.publish();
    })().catch(error => { if (!abort.signal.aborted) { this.state.accountsError = error instanceof Error ? error.message : 'Could not load accounts.'; this.deps.update(); } }).finally(() => { signal?.removeEventListener('abort', stop); this.refreshAbort = undefined; this.job = undefined; this.forcedJob = false; this.yieldJob = false; this.state.accountsRefreshing = false; if (force) this.state.accountsRenewing = undefined; this.deps.update(); });
    return this.job;
  }
  async publish() {
    await this.quotaCache.load();
    try {
      const profiles = (await this.store.read()).profiles;
      await Promise.all(profiles.filter(row => row.provider === 'Claude' && !this.signInDeadlines.has(row.id)).map(row => this.rememberDeadline(row)));
      // An API key has no native sign-in to follow: the chosen key is active, or the oldest one until a key is chosen.
      const activeKey = (provider: AccountProvider) => { const rows = profiles.filter(row => row.provider === provider); return (rows.find(row => row.selected) ?? rows[0])?.id; };
      this.state.managedAccounts = profiles.map(row => {
      const current = profileIdentityKey(row.provider, this.current(row.provider)?.account);
      let active = isKeyAccount(row.provider) ? row.id === activeKey(row.provider) : !row.needsActivation && !!current && current === profileIdentityKey(row.provider, row.identity);
      const saved = this.statuses.get(row.id), native = this.current(row.provider);
      let status = native && active && (!saved || (native?.updatedAt ?? 0) >= (saved.updatedAt ?? 0)) ? native : saved;
      if (status && !accountIdentityMatches(row.identity, status.account)) {
        active = false; status = { status: 'error', account: row.identity, error: 'Saved sign-in belongs to a different account. Sign in again.' };
      }
      const restored = this.quotaCache.restore(row.provider, status || { status: 'ready', account: row.identity });
      const signInExpiresAt = this.signInDeadlines.get(row.id);
      return { ...row, status: status || restored.quota ? restored : undefined, active, ...(signInExpiresAt ? { signInExpiresAt } : {}) };
    }); } catch (error) { this.state.accountsError = error instanceof Error ? error.message : 'Could not load accounts.'; }
    this.deps.update();
  }
  /** Ask for a key in the host, so it never enters the webview. Returns nothing when the prompt is closed. */
  private async askKey(provider: KeyAccountProvider, id?: string): Promise<KimiKey | undefined> {
    const name = accountProviderName(provider), title = id ? `Update ${name} API key` : `Add ${name} API key`;
    const site = await vscode.window.showQuickPick((['global', 'china'] as KimiRegion[]).map(region => ({ region, label: KIMI_ENDPOINTS[provider][region].site, description: region === 'global' ? 'Global' : 'China' })),
      { title, placeHolder: 'Where was this key created?', ignoreFocusOut: true });
    if (!site) return;
    const key = await vscode.window.showInputBox({ title, prompt: `Paste the API key from ${site.label}. It is saved on this computer and sent only to ${new URL(KIMI_ENDPOINTS[provider][site.region].url).host}.`, password: true, ignoreFocusOut: true });
    if (!key?.trim()) return;
    return validateKimiKey({ version: 1, region: site.region, key });
  }
  /** Save a key only once Kimi accepts it. */
  private async addKey(provider: KeyAccountProvider, credential: KimiKey, id?: string) {
    if (!this.deps.readKey) throw new Error('API key accounts are unavailable.');
    const status = await this.deps.readKey(provider, credential);
    const row = await this.store.saveKey(provider, credential, id);
    this.statuses.set(row.id, await this.rememberQuota(provider, status)); this.authRevisions.set(row.id, await this.store.authRevision(row));
    this.state.accountsNotice = `${row.label} saved.`;
  }
  private canRestoreClaude(storage: ClaudeSignInStorage, profile: AccountProfile) {
    return (storage.health === 'missing' || storage.health === 'ended') && !!storage.email
      && profile.provider === 'Claude' && profile.identity?.email?.toLowerCase() === storage.email.toLowerCase();
  }
  private async manageClaudeStorage(profileId: string | undefined, remove: boolean) {
    if (!this.state.claudeKeychainAvailable) throw new Error('Keychain management is available in a local macOS window.');
    this.state.accountsBusy = true;
    this.state.claudeStorage = { profileId, busy: true }; this.deps.update();
    try {
      const profile = profileId ? await this.store.get(profileId) : undefined;
      if (profile && profile.provider !== 'Claude') throw new Error('Choose a Claude Code account.');
      let notice: string | undefined;
      if (remove) {
        const preview = await this.store.claudeSignInStorage(profile);
        if (!preview.canRemoveUnusedEntry) throw new Error('Check sign-in storage again before removing the alternate Keychain entry.');
        const label = profile?.label ?? 'the default Claude Code sign-in';
        const choice = await vscode.window.showWarningMessage(`Remove the alternate Keychain entry for ${label}?`, {
          modal: true, detail: 'This deletes the entry named claude-code-user. The current macOS username entry will still be available to Claude Code.',
        }, 'Remove entry');
        if (choice === 'Remove entry' && !this.disposed) {
          const removed = await withStorageLock(this.store.root, () => profile
            ? withStorageLock(this.store.home(profile.id), () => this.store.removeUnusedClaudeKeychainEntry(profile))
            : this.store.removeUnusedClaudeKeychainEntry());
          notice = removed ? 'Alternate Keychain entry removed.' : 'The alternate Keychain entry is already gone.';
        }
      }
      const storage = await this.store.claudeSignInStorage(profile);
      const candidate = !profile && storage.email ? (await this.store.read()).profiles.find(row => this.canRestoreClaude(storage, row)) : undefined;
      const saved = candidate ? await this.store.claudeSignInStorage(candidate).catch(() => undefined) : undefined;
      const recover = candidate && saved && saved.email?.toLowerCase() === storage.email?.toLowerCase() && (saved.health === 'present' || saved.health === 'renewal')
        ? { id: candidate.id, label: candidate.label } : undefined;
      this.state.claudeStorage = { profileId, storage, recover, reauthProfileId: candidate?.id, notice };
    } catch (error) {
      this.state.claudeStorage = { profileId, error: error instanceof Error ? error.message : 'Could not check Claude Code sign-in storage.' };
    } finally {
      this.state.accountsBusy = false; this.deps.update();
    }
  }
  async action(value: unknown) {
    if (!value || typeof value !== 'object') throw new Error('Invalid account action.');
    const request = value as { action?: string; provider?: AccountProvider; id?: string; label?: string; force?: boolean; restoreClaudeStorage?: boolean };
    if (!['refresh', 'refreshAccount', 'importCurrent', 'importFile', 'add', 'login', 'open', 'switch', 'rename', 'remove', 'resetUsage', 'inspectClaudeStorage', 'removeClaudeUnusedEntry'].includes(request.action || '')) throw new Error('Unsupported account action.');
    if (this.state.accountsBusy) throw new Error('Account operation is still running.');
    if (request.action === 'inspectClaudeStorage' || request.action === 'removeClaudeUnusedEntry') {
      if (request.id !== undefined && typeof request.id !== 'string') throw new Error('Choose a Claude Code account.');
      await this.manageClaudeStorage(request.id, request.action === 'removeClaudeUnusedEntry'); return;
    }
    if (request.action === 'refresh') { this.state.accountsError = undefined; await this.refresh(undefined, false, undefined, request.force === true ? 'all' : undefined); return; }
    if (request.action === 'refreshAccount') {
      if (typeof request.id !== 'string') throw new Error('Choose an account to refresh.');
      await this.store.get(request.id); this.state.accountsError = undefined; this.state.accountsNotice = undefined;
      await this.refresh(undefined, false, undefined, request.id); return;
    }
    const selected = this.state.managedAccounts?.find(row => row.id === request.id);
    if (request.action === 'switch' && selected && isKeyAccount(selected.provider)) {
      // Choosing a key changes only what AgentTandem shows: there is no sign-in to back up, verify or roll back.
      this.state.accountsError = undefined;
      try { await this.store.selectKey(selected.id); this.state.accountsNotice = `The status bar now shows ${selected.label}.`; }
      catch (error) { this.state.accountsError = error instanceof Error ? error.message : 'Account operation failed.'; }
      await this.publish(); return;
    }
    const keyProvider = selected?.provider ?? request.provider;
    let credential: KimiKey | undefined;
    if ((request.action === 'add' || request.action === 'login') && isAccountProvider(keyProvider) && isKeyAccount(keyProvider)) {
      // Ask before marking accounts busy: the user may leave the prompt open while creating the key.
      this.state.accountsError = undefined; this.state.accountsNotice = undefined;
      try { credential = await this.askKey(keyProvider, request.id); }
      catch (error) { this.state.accountsError = error instanceof Error ? error.message : 'Account operation failed.'; }
      if (credential && this.state.accountsBusy) { credential = undefined; this.state.accountsError = 'Another account operation is running. Enter the key again when it finishes.'; }
      if (!credential || this.disposed) { this.deps.update(); return; }
    }
    this.state.accountsBusy = true; this.state.accountsError = undefined; this.state.accountsNotice = undefined; this.deps.update();
    let reload: { provider: 'Codex' | 'Claude'; account: AccountIdentity } | undefined;
    if (request.action === 'switch') {
      const profile = this.state.managedAccounts?.find(row => row.id === request.id);
      this.state.accountSwitch = { id: randomUUID(), profileId: request.id || '', provider: profile?.provider, label: profile?.label, status: 'running', startedAt: Date.now(), outcome: 'notChanged', logs: [] };
      this.switchLog('Preparing account switch.');
    }
    try {
      if ((request.action === 'switch' || request.action === 'resetUsage') && this.job) {
        if (this.forcedJob) { if (request.action === 'switch') this.switchLog('Waiting for the account refresh to finish.'); }
        else { if (request.action === 'switch') this.switchLog('Stopping background account refresh.'); this.refreshAbort?.abort(); }
      }
      await this.job;
      const provider = request.id ? (await this.store.get(request.id)).provider : request.provider;
      if (!isAccountProvider(provider)) throw new Error('Choose a supported app.');
      if (isKeyAccount(provider) && ['importCurrent', 'importFile', 'open', 'switch'].includes(request.action!)) throw new Error(`Enter an API key to add a ${accountProviderName(provider)} account.`);
      if (request.action === 'switch') { this.state.accountSwitch!.provider = provider; this.switchLog('Checking active agent work.'); }
      if (request.action === 'switch' && this.deps.busy()) throw new Error('Finish the active agent turn before switching accounts.');
      if (request.action === 'resetUsage') {
        if (provider !== 'Codex' || request.id || !this.deps.resetUsage) throw new Error('Usage resets are available only for the active Codex account.');
        if (this.deps.busy()) throw new Error('Finish the active agent turn before resetting usage.');
        const account = this.deps.current('Codex')?.account;
        if (!account?.signedIn || account.method !== 'ChatGPT') throw new Error('Sign in to Codex with ChatGPT before resetting usage.');
        this.state.accountsNotice = await withStorageLock(this.store.root, () => this.deps.resetUsage!(account));
        // Cache writes use the same lock, so persist only after redemption releases it.
        const current = this.deps.current('Codex'); if (current) await this.rememberQuota('Codex', current);
      } else if (request.action === 'importCurrent') {
        const current = await this.deps.read(provider);
        const row = await this.store.importCurrent(provider, current.account); this.statuses.set(row.id, await this.rememberQuota(provider, current));
        this.dismissedAutoScan = this.dismissedAutoScan.filter(item => !(item.provider === provider && sameAccountIdentity(item.identity, row.identity ?? current.account)));
        if (!isChatAccount(provider)) this.desktopCurrent.set(provider, current);
        this.state.accountsNotice = `Current ${provider} sign-in saved.`;
      } else if (request.action === 'importFile') {
        const files = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'Native account JSON': ['json'] }, title: `Import ${provider} sign-in` });
        if (files?.[0]) { const row = await this.store.importFile(provider, files[0].fsPath), status = await this.deps.read(row); this.statuses.set(row.id, await this.rememberQuota(provider, status)); if (status.account) await this.store.identify(row.id, status.account); }
      } else if (isKeyAccount(provider) && (request.action === 'add' || request.action === 'login')) {
        if (!credential) throw new Error('Enter an API key for this account.');
        await this.addKey(provider, credential, request.id);
      } else if (!isChatAccount(provider) && !isKeyAccount(provider) && ['add', 'login', 'open'].includes(request.action!)) {
        if (!this.deps.openDesktop) throw new Error('Desktop app launch is unavailable.');
        await this.deps.openDesktop(provider);
        this.state.accountsNotice = provider === 'Claude Desktop' ? 'Sign in in Claude Desktop, quit it (including its tray icon), then Save current sign-in here.'
          : provider === 'Antigravity' ? 'Sign in in Antigravity, then Save current sign-in here. Close all Antigravity windows and CLI sessions before switching.'
            : `Sign in in ${provider}, then Save current sign-in here.`;
      } else if (request.action === 'add' || request.action === 'login') {
        const row = request.id ? await this.store.get(request.id) : await this.store.create(provider);
        const executable = await this.deps.executable(provider);
        await this.store.clearForeignClaude(row);
        const revision = await this.store.authRevision(row);
        const env = Object.fromEntries(Object.entries(this.store.environment(row)).map(([key, value]) => [key, value === undefined ? null : value]));
        const terminal = vscode.window.createTerminal({ name: `${provider} account sign-in`, shellPath: executable, shellArgs: provider === 'Codex' ? ['login'] : ['auth', 'login'], env, cwd: this.deps.project() });
        this.watchLogin(row, terminal, revision);
        terminal.show(); this.state.accountsNotice = 'Complete sign-in in the terminal. Accounts will update automatically.';
      } else if (request.action === 'switch') {
        const row = await this.store.get(request.id!);
        this.state.accountSwitch!.label = row.label;
        const switchedAccount = await withStorageLock(this.store.root, async () => {
          if (request.restoreClaudeStorage && (!this.state.claudeKeychainAvailable || !this.canRestoreClaude(await this.store.claudeSignInStorage(), row))) {
            throw new Error('The default Claude Code sign-in changed. Check sign-in storage again.');
          }
          // Save rotated credentials for the outgoing native account before replacing them.
          this.switchLog('Reading the current native sign-in.');
          const current = await this.deps.read(provider);
          if (!isChatAccount(provider)) this.desktopCurrent.set(provider, current);
          if (row.needsActivation && sameAccountIdentity(row.identity, current.account)) this.switchLog('Keeping the new sign-in for this account.');
          else if (current.account?.signedIn && !await this.claudeEnded(row, true)) { this.switchLog('Backing up the current sign-in.'); const outgoing = await this.store.importCurrent(provider, current.account); this.statuses.set(outgoing.id, await this.rememberQuota(provider, current)); }
          else this.switchLog('No outgoing sign-in to back up.');
          this.switchLog('Checking the selected sign-in.');
          // The outgoing backup just copied the native grant. Never rotate that
          // same active grant independently in the profile copy.
          const activeCodex = provider === 'Codex' && !row.needsActivation && sameAccountIdentity(row.identity, current.account);
          if (provider === 'Codex' && !activeCodex) this.switchLog('Refreshing the selected Codex sign-in.');
          let expected: ProviderAccountStatus;
          try {
            expected = activeCodex ? current : provider === 'Codex'
              ? await this.deps.read(row, undefined, { refreshToken: true }) : await this.deps.read(row);
            // Checked before the default sign-in changes: an ended one would replace it with blank tokens.
            const ended = await this.claudeEnded(row);
            if (ended) throw new AccountIdentityMismatchError(ended);
            assertAccountIdentity(row.identity, expected.account);
            if (!expected.account?.signedIn) throw new AccountIdentityMismatchError('Sign in to this account before switching.');
          } catch (error) {
            if (isChatAccount(provider) && error instanceof AccountIdentityMismatchError) this.state.accountSwitch!.signInNeeded = true;
            throw error;
          }
          const grant = provider === 'Claude' ? await this.store.claudeGrantState(row).catch(() => undefined) : undefined;
          if (grant?.refreshMarker && (grant.accessExpiresAt ?? Infinity) <= Date.now()) this.switchLog('This sign-in could not be renewed yet, for example while offline. Claude Code tries again when you use it.');
          this.switchLog(isChatAccount(provider) ? 'Updating the default CLI sign-in.' : 'Checking app windows and updating native sign-in.');
          this.state.accountSwitch!.outcome = 'unknown';
          const rollback = await this.store.apply(row.id, status => {
            if (status === 'success') { this.state.accountSwitch!.outcome = 'restored'; this.switchLog('Previous sign-in restored.', 'success'); }
            else if (status === 'error') { this.state.accountSwitch!.outcome = 'recoveryRequired'; this.switchLog('Restore failed. Sign in again in the native app.', 'error'); }
            else this.switchLog('Restoring the previous sign-in.');
          });
          try {
            this.switchLog('Verifying the new native sign-in.');
            const actual = await this.deps.read(provider), target = profileIdentityKey(provider, expected.account);
            const ended = await this.claudeEnded(row, true);
            if (ended) { this.state.accountSwitch!.signInNeeded = true; throw new AccountIdentityMismatchError(ended); }
            if (!actual.account?.signedIn || (target && profileIdentityKey(provider, actual.account) !== target)) throw new Error(`Native CLI did not verify the selected sign-in: it reported ${actual.account?.signedIn ? actual.account.email || 'another account' : 'no sign-in'} instead of ${row.label}.`);
            // Native verification/quota queries can rotate tokens too. Keep the
            // saved copy current so a later switch never reuses a spent grant.
            if (isChatAccount(provider)) await this.store.importCurrent(provider, actual.account);
            await this.store.identify(row.id, actual.account, false); this.statuses.set(row.id, await this.rememberQuota(provider, actual));
            if (!isChatAccount(provider)) this.desktopCurrent.set(provider, actual);
            this.state.accountSwitch!.outcome = 'switched'; this.switchLog('Selected sign-in verified.', 'success');
            return actual.account;
          } catch (error) { this.switchLog('Verification failed.', 'error'); await rollback(); throw error; }
        });
        if (isChatAccount(provider)) reload = { provider, account: switchedAccount };
        this.switchLog(isChatAccount(provider) ? 'Refreshing account, models and usage.' : 'Refreshing the saved account list.');
        await this.deps.changed(provider); this.state.accountsNotice = isChatAccount(provider) ? `${provider} switched in AgentTandem and the default CLI.` : `${provider} default sign-in switched. Reopen the app to use it.`;
        this.state.accountSwitch!.status = 'success'; this.state.accountSwitch!.notice = this.state.accountsNotice; this.switchLog(isChatAccount(provider) ? 'Account switch complete.' : 'Account switch complete. Reopen the app to use it.', 'success');
      } else if (request.action === 'rename') {
        const row = await this.store.get(request.id!);
        const label = request.label ?? await vscode.window.showInputBox({ prompt: 'Account name', value: row.label });
        if (label !== undefined) await this.store.rename(row.id, label);
      } else if (request.action === 'remove') {
        const removed = await this.store.get(request.id!).catch(() => undefined);
        if (removed?.identity?.signedIn) this.dismissedAutoScan.push({ provider: removed.provider, identity: removed.identity });
        this.stopLogin(request.id!); this.authRevisions.delete(request.id!);
        await this.store.remove(request.id!); this.statuses.delete(request.id!);
        this.state.accountsNotice = 'Saved profile removed. Native sign-in stays active.';
      }
      await this.publish();
    } catch (error) {
      this.state.accountsError = error instanceof Error ? error.message : 'Account operation failed.';
      if (request.action === 'switch') {
        this.state.accountSwitch!.status = 'error';
        this.state.accountSwitch!.error = this.state.accountsError;
        // Logs describe fixed steps, never raw RPC errors, credentials or auth payloads.
        this.switchLog(this.state.accountSwitch!.outcome === 'switched' ? 'Sign-in changed, but the dashboard refresh failed. Refresh accounts to retry.' : 'Account switch failed. See the error above.', 'error');
      }
    }
    finally {
      if (request.action === 'switch') this.state.accountSwitch!.finishedAt = Date.now();
      this.state.accountsBusy = false; await this.publish();
    }
    // Not awaited: the prompt must not keep the account UI busy. The sign-in already changed even if the refresh failed.
    if (reload) void Promise.resolve(this.deps.switched?.(reload.provider, reload.account)).catch(() => undefined);
  }
}
