import { describe, it, expect, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const ui = vi.hoisted(() => ({ terminal: vi.fn(), show: vi.fn(), warning: vi.fn(), closeListeners: new Set<(terminal: unknown) => void>(), terminals: [] as unknown[] }));
vi.mock('vscode', () => ({ window: {
  createTerminal: (options: unknown) => { ui.terminal(options); const terminal = { show: ui.show }; ui.terminals.push(terminal); return terminal; },
  onDidCloseTerminal: (listener: (terminal: unknown) => void) => { ui.closeListeners.add(listener); return { dispose: () => ui.closeListeners.delete(listener) }; },
  showWarningMessage: ui.warning,
} }));
import { AccountManager } from '../src/host/account-manager';
import { AccountProfiles, type AccountProfile } from '../src/core/account-profiles';
import { DesktopAccounts } from '../src/core/desktop-accounts';
import { SharedAccountReads } from '../src/core/shared-account-reads';
import type { ConversationProvider } from '../src/providers/conversations';
import type { AccountReadOptions, ProviderAccountStatus } from '../src/providers/account-status';

describe('Account switching controller', () => {
  it('automatically publishes a completed Claude sign-in after an earlier signed-out refresh', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-login-completed-'));
    let manager: AccountManager | undefined;
    try {
      const store = new AccountProfiles(root);
      let signedIn = false;
      const read = vi.fn(async (): Promise<ProviderAccountStatus> => ({ status: 'ready', updatedAt: Date.now(),
        account: signedIn ? { signedIn: true, method: 'Claude account', email: 'new@example.test', plan: 'pro' } : { signedIn: false, method: 'Not signed in' },
        quota: { status: 'available', windows: signedIn ? [{ id: 'five_hour', label: '5h', usedPercent: 25 }] : [] } }));
      manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: async () => 'claude.exe', changed: vi.fn(), update: vi.fn() });
      await manager.action({ action: 'add', provider: 'Claude' });
      const row = (await store.read()).profiles[0]!;
      await manager.refresh(); expect(read).toHaveBeenCalledOnce();
      signedIn = true;
      await writeFile(path.join(store.home(row.id), '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'private-login-token' } }));
      await writeFile(path.join(store.home(row.id), '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'new@example.test' } }));
      await vi.waitFor(() => expect(manager!.state.managedAccounts?.[0]?.identity?.email).toBe('new@example.test'), { timeout: 5000 });
      expect(read).toHaveBeenCalledTimes(2);
      expect(manager.state.managedAccounts?.[0]).toMatchObject({ label: 'new@example.test', status: { quota: { windows: [{ usedPercent: 25 }] } } });
      await vi.waitFor(() => expect(manager!.state.accountsNotice).toContain('sign-in saved'));
      expect(JSON.stringify(manager.state)).not.toContain('private-login-token');
    } finally { manager?.dispose(); await rm(root, { recursive: true, force: true }); }
  });
  it('retries immediately when credentials change, while keeping backoff for unchanged failed credentials', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-login-retry-'));
    try {
      const store = new AccountProfiles(root), row = await store.create('Claude');
      const read = vi.fn<() => Promise<ProviderAccountStatus>>().mockRejectedValueOnce(new Error('Expired credentials')).mockResolvedValue({ status: 'ready', account: { signedIn: true, method: 'Claude account', email: 'renewed@example.test' }, updatedAt: Date.now() });
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() });
      await manager.refresh(); await manager.refresh(); expect(read).toHaveBeenCalledOnce();
      await writeFile(path.join(store.home(row.id), '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'renewed-private-token' } }));
      await manager.refresh(); expect(read).toHaveBeenCalledTimes(2);
      expect(manager.state.managedAccounts?.[0]?.identity?.email).toBe('renewed@example.test');
      expect(manager.state.managedAccounts?.[0]?.status?.status).toBe('ready');
      await manager.refresh(); expect(read).toHaveBeenCalledTimes(2);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it.each(['signed-out', 'signed-in'])('does not consume a newer login when an older %s read finishes after the terminal closes', async mode => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-login-race-'));
    let manager: AccountManager | undefined;
    try {
      const store = new AccountProfiles(root);
      let finish!: (status: ProviderAccountStatus) => void;
      const read = vi.fn<() => Promise<ProviderAccountStatus>>().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
        .mockResolvedValue({ status: 'ready', account: { signedIn: true, method: 'Claude account', email: 'latest@example.test' }, updatedAt: Date.now() });
      manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: async () => 'claude.exe', changed: vi.fn(), update: vi.fn() });
      await manager.action({ action: 'add', provider: 'Claude' });
      const row = (await store.read()).profiles[0]!, file = path.join(store.home(row.id), '.credentials.json');
      await writeFile(file, JSON.stringify({ claudeAiOauth: { accessToken: 'old-grant' } }));
      for (const listener of ui.closeListeners) listener(ui.terminals.at(-1));
      await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
      await writeFile(file, JSON.stringify({ claudeAiOauth: { accessToken: 'new-grant' } }));
      finish({ status: 'ready', account: mode === 'signed-out' ? { signedIn: false, method: 'Not signed in' } : { signedIn: true, method: 'Claude account', email: 'stale@example.test' } });
      await vi.waitFor(() => expect(manager!.state.accountsNotice).toContain('sign-in saved'), { timeout: 6000 });
      expect(read).toHaveBeenCalledTimes(2);
      expect(manager.state.managedAccounts?.[0]?.identity?.email).toBe('latest@example.test');
    } finally { manager?.dispose(); await rm(root, { recursive: true, force: true }); }
  });
  it('preserves a renewed sign-in for the same native account across restart until it is explicitly switched', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-login-activation-')), home = path.join(root, 'native'); await mkdir(home);
    let manager: AccountManager | undefined;
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home);
      const identity = { signedIn: true, method: 'Claude account', email: 'same@example.test' };
      const auth = (token: string) => JSON.stringify({ claudeAiOauth: { accessToken: token } });
      const row = await store.import('Claude', auth('old'), identity);
      await writeFile(path.join(home, '.credentials.json'), auth('old'));
      const read = vi.fn(async (): Promise<ProviderAccountStatus> => ({ status: 'ready', account: identity, updatedAt: Date.now() }));
      const deps = { busy: () => false, project: () => root, current: () => ({ status: 'ready' as const, account: identity, updatedAt: 1 }), read, executable: async () => 'claude.exe', changed: vi.fn(), update: vi.fn() };
      manager = new AccountManager(store, deps);
      await manager.action({ action: 'login', id: row.id });
      await writeFile(path.join(store.home(row.id), '.credentials.json'), auth('renewed'));
      for (const listener of ui.closeListeners) listener(ui.terminals.at(-1));
      await vi.waitFor(() => expect(manager!.state.accountsNotice).toContain('sign-in saved'));
      expect((await store.get(row.id)).needsActivation).toBe(true);
      expect(manager.state.managedAccounts?.[0]?.active).toBe(false);
      manager.dispose(); manager = new AccountManager(store, deps);
      const nativeBackup = vi.spyOn(store, 'importCurrent');
      await manager.refresh();
      expect(await readFile(path.join(store.home(row.id), '.credentials.json'), 'utf8')).toBe(auth('renewed'));
      expect(await readFile(path.join(home, '.credentials.json'), 'utf8')).toBe(auth('old'));
      await manager.action({ action: 'switch', id: row.id });
      expect(manager.state.accountSwitch?.status).toBe('success');
      expect(await readFile(path.join(home, '.credentials.json'), 'utf8')).toBe(auth('renewed'));
      expect((await store.get(row.id)).needsActivation).toBeUndefined();
      expect(manager.state.managedAccounts?.[0]?.active).toBe(true);
      // No outgoing backup of the old grant; only the verified native grant is mirrored back.
      expect(nativeBackup).toHaveBeenCalledOnce();
      expect(await readFile(path.join(store.home(row.id), '.credentials.json'), 'utf8')).toBe(auth('renewed'));
    } finally { manager?.dispose(); await rm(root, { recursive: true, force: true }); }
  });
  it('reads and mirrors native when the native config on disk is the saved Claude account, even if this window has no native status', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-native-owner-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home), me = { signedIn: true, method: 'Claude account', email: 'me@example.test' };
      const grant = (token: string, expiresAt: number) => JSON.stringify({ claudeAiOauth: { accessToken: token, refreshToken: `${token}-rt`, expiresAt } });
      const row = await store.import('Claude', grant('saved', 1000), me, JSON.stringify({ oauthAccount: { emailAddress: 'me@example.test' } }));
      await writeFile(path.join(home, '.credentials.json'), grant('rotated', 2000));
      await writeFile(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'me@example.test' } }));
      const read = vi.fn(async (_profile: AccountProfile | ConversationProvider): Promise<ProviderAccountStatus> => ({ status: 'ready', account: me, updatedAt: Date.now() }));
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() });
      await manager.refresh();
      // A CLI started in the profile home would refresh the copied grant and revoke the native one.
      expect(read.mock.calls.map(call => call[0])).toEqual(['Claude']);
      expect(await readFile(path.join(store.home(row.id), '.credentials.json'), 'utf8')).toBe(grant('rotated', 2000));
      expect(manager.state.managedAccounts?.[0]?.status?.status).toBe('ready');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('clears another account\'s grant from a damaged profile before its terminal login, leaving native untouched', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-foreign-grant-')), home = path.join(root, 'native'); await mkdir(home);
    let manager: AccountManager | undefined;
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home), shared = JSON.stringify({ claudeAiOauth: { accessToken: 'native-access', refreshToken: 'native-rt', expiresAt: 1 } });
      const row = await store.import('Claude', shared, { signedIn: true, method: 'Claude account', email: 'other@example.test' }, JSON.stringify({ oauthAccount: { emailAddress: 'native@example.test' }, hasCompletedOnboarding: true }));
      await writeFile(path.join(home, '.credentials.json'), shared);
      const read = vi.fn(async (): Promise<ProviderAccountStatus> => ({ status: 'ready', account: { signedIn: false, method: 'Not signed in' } }));
      manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: async () => 'claude.exe', changed: vi.fn(), update: vi.fn() });
      await manager.action({ action: 'login', id: row.id });
      expect(manager.state.accountsError).toBeUndefined();
      await expect(readFile(path.join(store.home(row.id), '.credentials.json'))).rejects.toThrow();
      expect(JSON.parse(await readFile(path.join(store.home(row.id), '.claude.json'), 'utf8'))).toEqual({ hasCompletedOnboarding: true });
      expect(await readFile(path.join(home, '.credentials.json'), 'utf8')).toBe(shared);
    } finally { manager?.dispose(); await rm(root, { recursive: true, force: true }); }
  });
  it('verifies a terminal login against its saved identity and stops monitoring removed profiles', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-login-identity-'));
    let manager: AccountManager | undefined;
    try {
      const store = new AccountProfiles(root), row = await store.create('Claude');
      await store.identify(row.id, { signedIn: true, method: 'Claude account', email: 'expected@example.test' });
      const read = vi.fn(async (): Promise<ProviderAccountStatus> => ({ status: 'ready', account: { signedIn: true, method: 'Claude account', email: 'different@example.test' } }));
      manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: async () => 'claude.exe', changed: vi.fn(), update: vi.fn() });
      const listenersBefore = ui.closeListeners.size;
      await manager.action({ action: 'login', id: row.id });
      const terminal = ui.terminals.at(-1);
      await writeFile(path.join(store.home(row.id), '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'different-token' } }));
      for (const listener of ui.closeListeners) listener(terminal);
      await vi.waitFor(() => expect(manager!.state.managedAccounts?.[0]?.status?.error).toContain('different account'));
      expect((await store.get(row.id)).identity?.email).toBe('expected@example.test');
      expect(manager.state.accountsNotice).not.toContain('sign-in saved');
      await manager.action({ action: 'login', id: row.id });
      const removedTerminal = ui.terminals.at(-1);
      await manager.action({ action: 'remove', id: row.id });
      for (const listener of ui.closeListeners) listener(removedTerminal);
      expect(ui.closeListeners.size).toBe(listenersBefore);
      expect((await store.read()).profiles).toEqual([]);
      expect(read).toHaveBeenCalledOnce();
    } finally { manager?.dispose(); await rm(root, { recursive: true, force: true }); }
  });
  it('refreshes the selected saved Codex grant before applying it and saves native rotation for the next switch', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-switch-rotation-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home);
      const identity = (email: string) => ({ signedIn: true, method: 'ChatGPT', email });
      const auth = (email: string, token: string) => JSON.stringify({ tokens: { access_token: token, refresh_token: `${token}-refresh` }, email });
      await writeFile(path.join(home, 'auth.json'), auth('old@test', 'native-original'));
      const selected = await store.import('Codex', auth('new@test', 'expired-saved'), identity('new@test'));
      const renewedFrom: string[] = [], applied: string[] = [];
      let readingNative = 0, outgoingEmail = 'old@test';
      const read = vi.fn(async (value: AccountProfile | ConversationProvider, _signal?: AbortSignal, options?: AccountReadOptions) => {
        const file = path.join(typeof value === 'string' ? home : store.home(value.id), 'auth.json');
        const data = JSON.parse(await readFile(file, 'utf8'));
        if (options?.refreshToken) {
          renewedFrom.push(data.tokens.refresh_token);
          // Refreshing a saved profile must not replace the current native auth.
          expect(JSON.parse(await readFile(path.join(home, 'auth.json'), 'utf8')).email).toBe(outgoingEmail);
          await writeFile(file, auth(data.email, 'saved-renewed'));
        } else if (typeof value === 'string' && ++readingNative % 2 === 0) {
          applied.push(data.tokens.access_token);
          await writeFile(file, auth(data.email, 'native-renewed'));
        } else if (typeof value === 'string') outgoingEmail = data.email;
        return { status: 'ready' as const, account: identity(data.email) };
      });
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() });
      await manager.action({ action: 'switch', id: selected.id });
      expect(manager.state.accountSwitch?.status).toBe('success');
      expect(applied).toEqual(['saved-renewed']);
      expect(JSON.parse(await readFile(path.join(store.home(selected.id), 'auth.json'), 'utf8')).tokens.refresh_token).toBe('native-renewed-refresh');
      const outgoing = (await store.read()).profiles.find(row => row.identity?.email === 'old@test')!;
      await manager.action({ action: 'switch', id: outgoing.id });
      expect(manager.state.accountSwitch?.status).toBe('success');
      await manager.action({ action: 'switch', id: selected.id });
      expect(manager.state.accountSwitch?.status).toBe('success');
      expect(renewedFrom).toEqual(['expired-saved-refresh', 'native-original-refresh', 'native-renewed-refresh']);
      expect(JSON.stringify(manager.state)).not.toContain('saved-renewed');
      expect(JSON.stringify(manager.state)).not.toContain('native-renewed');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('keeps native auth and config intact when refreshing the selected saved grant fails', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-switch-refresh-failure-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home);
      const original = JSON.stringify({ tokens: { access_token: 'original-native' } });
      await writeFile(path.join(home, 'auth.json'), original); await writeFile(path.join(home, 'config.toml'), 'model = "original"\n');
      const selected = await store.import('Codex', JSON.stringify({ tokens: { access_token: 'expired-saved' } }), { signedIn: true, method: 'ChatGPT', email: 'new@test' });
      const changed = vi.fn(), apply = vi.spyOn(store, 'apply');
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined,
        read: async (value, _signal, options) => {
          if (typeof value !== 'string') { expect(options).toEqual({ refreshToken: true }); throw new Error('Could not refresh the saved Codex sign-in. Sign in again to this account.'); }
          return { status: 'ready', account: { signedIn: true, method: 'ChatGPT', email: 'old@test' } };
        }, executable: vi.fn(), changed, update: vi.fn() });
      await manager.action({ action: 'switch', id: selected.id });
      expect(manager.state.accountSwitch).toMatchObject({ status: 'error', outcome: 'notChanged', error: expect.stringContaining('Sign in again') });
      expect(apply).not.toHaveBeenCalled(); expect(changed).not.toHaveBeenCalled();
      expect(await readFile(path.join(home, 'auth.json'), 'utf8')).toBe(original);
      expect(await readFile(path.join(home, 'config.toml'), 'utf8')).toBe('model = "original"\n');
      expect((await store.get(selected.id)).identity?.email).toBe('new@test');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('uses the fresh native grant when selecting the already active Codex account', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-switch-active-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home), identity = { signedIn: true, method: 'ChatGPT', email: 'same@test' };
      const selected = await store.import('Codex', JSON.stringify({ tokens: { access_token: 'stale-copy' } }), identity);
      await writeFile(path.join(home, 'auth.json'), JSON.stringify({ tokens: { access_token: 'latest-native' } }));
      const read = vi.fn(async () => ({ status: 'ready' as const, account: identity }));
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() });
      await manager.action({ action: 'switch', id: selected.id });
      expect(manager.state.accountSwitch?.status).toBe('success');
      expect(read.mock.calls).toEqual([['Codex'], ['Codex']]);
      for (const base of [home, store.home(selected.id)]) expect(JSON.parse(await readFile(path.join(base, 'auth.json'), 'utf8')).tokens.access_token).toBe('latest-native');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('rejects another account returned for a saved profile without relabeling it or caching its quota', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-account-mismatch-'));
    try {
      const home = path.join(root, 'native'); await mkdir(home);
      await writeFile(path.join(home, 'auth.json'), JSON.stringify({ tokens: { access_token: 'personal-fixture' } }));
      const store = new AccountProfiles(root, () => home), profile = await store.create('Codex', 'dev@example.test');
      const dev = { signedIn: true, method: 'ChatGPT', email: 'dev@example.test', id: 'dev', plan: 'prolite' };
      await store.identify(profile.id, dev);
      const personal = { ...dev, id: 'personal', email: 'personal@example.test', plan: 'plus' };
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined,
        read: async () => ({ status: 'ready', account: personal, quota: { status: 'available', windows: [{ id: '5h', label: '5h', usedPercent: 100 }] } }),
        executable: vi.fn(), changed: vi.fn(), update: vi.fn() });
      await manager.refresh();
      expect((await store.get(profile.id)).identity).toEqual(dev);
      expect(manager.state.managedAccounts![0]!.status).toMatchObject({ status: 'error', account: dev, error: expect.stringContaining('different account') });
      expect(manager.state.managedAccounts![0]!.status?.quota).toBeUndefined();
      await expect(readFile(path.join(root, 'quota-cache.json'))).rejects.toMatchObject({ code: 'ENOENT' });
      await manager.action({ action: 'switch', id: profile.id });
      expect(manager.state.accountSwitch?.outcome).toBe('notChanged');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('resets only the active Codex account and blocks parallel or busy mutations', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-reset-controller-'));
    try {
      const identity = { signedIn: true, method: 'ChatGPT', email: 'active@test' }, store = new AccountProfiles(root);
      let busy = false, complete!: (notice: string) => void;
      const resetUsage = vi.fn(() => new Promise<string>(resolve => { complete = resolve; }));
      const current: ProviderAccountStatus = { status: 'ready', account: identity, quota: { status: 'available', windows: [{ id: '5h', label: '5h', usedPercent: 0 }] } };
      const manager = new AccountManager(store, { busy: () => busy, project: () => root, current: () => current, read: vi.fn(), executable: vi.fn(), changed: vi.fn(), update: vi.fn(), resetUsage });
      const pending = manager.action({ action: 'resetUsage', provider: 'Codex' });
      await vi.waitFor(() => expect(resetUsage).toHaveBeenCalledWith(identity));
      await expect(manager.action({ action: 'resetUsage', provider: 'Codex' })).rejects.toThrow('still running');
      complete('Codex usage reset. One earned reset was used.'); await pending;
      expect(manager.state.accountsNotice).toContain('One earned reset'); expect(manager.state.accountsBusy).toBe(false);
      expect(JSON.parse(await readFile(path.join(root, 'quota-cache.json'), 'utf8')).snapshots[0].quota.windows[0].usedPercent).toBe(0);
      busy = true; await manager.action({ action: 'resetUsage', provider: 'Codex' });
      expect(manager.state.accountsError).toContain('Finish the active'); expect(resetUsage).toHaveBeenCalledOnce();
      busy = false; await manager.action({ action: 'resetUsage', provider: 'Claude' });
      expect(manager.state.accountsError).toContain('active Codex'); expect(resetUsage).toHaveBeenCalledOnce();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('publishes saved quota before querying the CLI, keeps it after a failed refresh and updates it after success', async () => {
    let now = Date.now(); const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-managed-quota-'));
    try {
      const store = new AccountProfiles(root), row = await store.create('Codex', 'Work');
      const identity = { signedIn: true, method: 'ChatGPT', email: 'work@test', plan: 'plus' }; await store.identify(row.id, identity);
      const status: ProviderAccountStatus = { status: 'ready', account: identity, updatedAt: Date.now(), quota: { status: 'available', windows: [{ id: '5h', label: '5h', usedPercent: 25 }] } };
      const read = vi.fn(async () => status);
      const deps = { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() };
      await new AccountManager(store, deps).refresh(); read.mockClear();
      const reopened = new AccountManager(new AccountProfiles(root), deps); await reopened.publish();
      expect(read).not.toHaveBeenCalled();
      expect(reopened.state.managedAccounts?.[0]?.status).toMatchObject({ quotaCached: true, updatedAt: status.updatedAt, quota: status.quota });
      now += 60001;
      let fail!: (error: Error) => void; read.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
      const refreshing = reopened.refresh(); await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
      expect(reopened.state.managedAccounts?.[0]?.status?.quota).toEqual(status.quota);
      fail(new Error('Offline')); await refreshing;
      expect(reopened.state.managedAccounts?.[0]?.status).toMatchObject({ status: 'error', quotaCached: true, updatedAt: status.updatedAt, quota: status.quota });
      await reopened.refresh(); expect(read).toHaveBeenCalledOnce();
      now += 11 * 60000;
      status.updatedAt = now; status.quota!.windows[0]!.usedPercent = 40; await reopened.refresh();
      expect(reopened.state.managedAccounts?.[0]?.status?.quota?.windows[0]?.usedPercent).toBe(40);
      expect(reopened.state.managedAccounts?.[0]?.status?.quotaCached).toBeUndefined();
    } finally { clock.mockRestore(); await rm(root, { recursive: true, force: true }); }
  });
  it('shares the ten-minute saved-account cache across hover and background refreshes, including after restart', async () => {
    let now = Date.now(); const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-hover-quota-'));
    try {
      const store = new AccountProfiles(root), row = await store.create('Claude', 'Work');
      const identity = { signedIn: true, method: 'Claude account', email: 'work@test' }; await store.identify(row.id, identity);
      const read = vi.fn(async () => ({ status: 'ready' as const, account: identity, updatedAt: now, quota: { status: 'available' as const, windows: [{ id: '5h', label: '5h', usedPercent: 25 }] } }));
      const refreshing: boolean[] = [];
      const deps = { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: () => { refreshing.push(!!manager.state.accountsRefreshing); } };
      const manager = new AccountManager(store, deps);
      await Promise.all([manager.refresh(undefined, true), manager.refresh(undefined, true)]); expect(read).toHaveBeenCalledOnce();
      expect(refreshing).toContain(true); refreshing.length = 0;
      now += 9 * 60000; await manager.refresh(undefined, true); expect(read).toHaveBeenCalledOnce();
      expect(refreshing).not.toContain(true);
      const reopened = new AccountManager(new AccountProfiles(root), deps);
      await reopened.refresh(undefined, true); expect(read).toHaveBeenCalledOnce();
      now += 60001; await reopened.refresh(undefined, true); expect(read).toHaveBeenCalledTimes(2);
      expect(reopened.state.managedAccounts?.[0]?.status?.quotaCached).toBeUndefined();
    } finally { clock.mockRestore(); await rm(root, { recursive: true, force: true }); }
  });
  it('reads a saved account once across windows, and skips it while another window is reading', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-shared-profile-'));
    try {
      const store = new AccountProfiles(root), row = await store.create('Claude', 'Work');
      const identity = { signedIn: true, method: 'Claude account', email: 'work@test' }; await store.identify(row.id, identity);
      const at = Date.now() - 1000;
      const read = vi.fn(async () => ({ status: 'ready' as const, account: identity, updatedAt: at, quota: { status: 'available' as const, windows: [{ id: '5h', label: '5h', usedPercent: 25 }] } }));
      const deps = (shared: SharedAccountReads) => ({ busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn(), shared });
      const one = new SharedAccountReads(path.join(root, 'shared')), two = new SharedAccountReads(path.join(root, 'shared'));
      // A window open since before the read loaded its quota cache then, so only the shared read is new to it.
      const other = new AccountManager(new AccountProfiles(root), deps(two)); await other['quotaCache'].load();
      await new AccountManager(store, deps(one)).refresh(undefined, true); expect(read).toHaveBeenCalledOnce();
      await other.refresh(undefined, true); expect(read).toHaveBeenCalledOnce();
      expect(other.state.managedAccounts?.[0]?.status).toMatchObject({ updatedAt: at, quota: { windows: [{ usedPercent: 25 }] } });
      expect(other.state.managedAccounts?.[0]?.status?.quotaCached).toBeFalsy();
      // While another window holds the claim, this one leaves the account for that window.
      const fresh = new AccountProfiles(path.join(root, 'fresh')), busy = await fresh.create('Claude', 'Busy'); await fresh.identify(busy.id, identity);
      const third = new SharedAccountReads(path.join(root, 'other-shared')), holder = new SharedAccountReads(path.join(root, 'other-shared'));
      expect((await holder.claim(`profile:${busy.id}`)).granted).toBe(true);
      const waiting = new AccountManager(fresh, deps(third));
      await waiting.refresh(undefined, true); expect(read).toHaveBeenCalledOnce();
      await holder.release(`profile:${busy.id}`); await waiting.refresh(undefined, true); expect(read).toHaveBeenCalledTimes(2);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('interrupts a pending quota refresh to switch without waiting for other saved accounts', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-switch-refresh-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'profiles'), () => home);
      const identity = { signedIn: true, email: 'selected@test', method: 'ChatGPT' };
      const selected = await store.import('Codex', JSON.stringify({ tokens: { access_token: 'selected' } }), identity);
      const unrelated = await store.create('Claude', 'Other account');
      const queued = await store.create('Claude', 'Queued account');
      let refreshSignal: AbortSignal | undefined;
      const read = vi.fn(async (value: AccountProfile | ConversationProvider, signal?: AbortSignal) => {
        if (signal) {
          refreshSignal = signal;
          await new Promise<void>((_resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true }); });
        }
        return { status: 'ready' as const, account: typeof value === 'string' && !(await readFile(path.join(home, 'auth.json'), 'utf8').catch(() => '')) ? { signedIn: false, method: 'ChatGPT' } : identity };
      });
      const observed = vi.fn(), manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn(), observed });
      const refresh = manager.action({ action: 'refresh' });
      await vi.waitFor(() => expect(refreshSignal).toBeDefined());
      expect(manager.state.accountsBusy).toBeFalsy();
      await manager.action({ action: 'switch', id: selected.id }); await refresh;
      expect(refreshSignal!.aborted).toBe(true); expect(manager.state.accountSwitch?.status).toBe('success');
      expect(manager.state.accountsError).toBeUndefined(); expect(observed).not.toHaveBeenCalled();
      expect(manager.state.managedAccounts?.find(row => row.id === unrelated.id)?.status).toBeUndefined();
      expect(read.mock.calls.some(([value]) => typeof value !== 'string' && value.id === queued.id)).toBe(false);
      expect(JSON.parse(await readFile(path.join(home, 'auth.json'), 'utf8')).tokens.access_token).toBe('selected');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('publishes real progress while reading native auth and reports refresh failure after a verified switch accurately', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-switch-progress-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'profiles'), () => home), identity = { signedIn: true, email: 'selected@test', method: 'ChatGPT' };
      const selected = await store.import('Codex', JSON.stringify({ tokens: { access_token: 'private-auth' } }), identity);
      let unblock!: () => void; const wait = new Promise<void>(resolve => { unblock = resolve; });
      const phases: string[] = [];
      const read = async (value: AccountProfile | ConversationProvider) => { if (typeof value === 'string') await wait; return { status: 'ready' as const, account: typeof value === 'string' && !(await readFile(path.join(home, 'auth.json'), 'utf8').catch(() => '')) ? { signedIn: false, method: 'ChatGPT' } : identity }; };
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: async () => 'codex.exe', changed: async () => { throw new Error('Could not refresh models.'); }, update: () => { if (manager?.state.accountSwitch) phases.push(manager.state.accountSwitch.logs.at(-1)?.message || ''); } });
      const task = manager.action({ action: 'switch', id: selected.id });
      await vi.waitFor(() => expect(phases).toContain('Reading the current native sign-in.'));
      expect(manager.state.accountsBusy).toBe(true); expect(manager.state.accountSwitch?.status).toBe('running');
      unblock(); await task;
      expect(manager.state.accountsBusy).toBe(false); expect(manager.state.accountSwitch?.status).toBe('error'); expect(manager.state.accountSwitch?.outcome).toBe('switched');
      expect(manager.state.accountSwitch?.error).toBe('Could not refresh models.');
      expect(manager.state.accountSwitch?.logs.at(-1)?.message).toContain('Sign-in changed');
      expect(JSON.stringify(manager.state.accountSwitch)).not.toContain('private-auth');
      expect(JSON.parse(await readFile(path.join(home, 'auth.json'), 'utf8')).tokens.access_token).toBe('private-auth');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('opens desktop native sign-in, saves its profile and never treats desktop status as CLI quota', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-desktop-manager-'));
    try {
      const store = new AccountProfiles(root), row = await store.create('Cursor');
      const identity = { signedIn: true, email: 'cursor@test', method: 'Cursor account' }; await store.identify(row.id, identity);
      vi.spyOn(store, 'importCurrent').mockResolvedValue(row);
      const read = vi.fn(async () => ({ status: 'ready' as const, account: identity })), openDesktop = vi.fn(), observed = vi.fn();
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn(), openDesktop, observed });
      await manager.action({ action: 'open', id: row.id }); expect(openDesktop).toHaveBeenCalledWith('Cursor'); expect(manager.state.accountsNotice).toContain('Save current');
      await manager.refresh(); expect(manager.state.managedAccounts?.[0]?.active).toBe(true); expect(observed).toHaveBeenCalledWith([]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('mirrors rotated default auth for an active profile without refreshing a duplicate OAuth grant', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-active-account-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'profiles'), () => home), identity = { signedIn: true, email: 'one@test', method: 'ChatGPT' };
      const profile = await store.import('Codex', JSON.stringify({ tokens: { access_token: 'old' } }), identity);
      await writeFile(path.join(home, 'auth.json'), JSON.stringify({ tokens: { access_token: 'rotated' } }));
      const read = vi.fn(), manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => ({ status: 'ready', account: identity }), read, executable: async () => 'codex.exe', changed: vi.fn(), update: vi.fn() });
      await manager.refresh(); expect(read).not.toHaveBeenCalled();
      expect(JSON.parse(await readFile(path.join(store.home(profile.id), 'auth.json'), 'utf8')).tokens.access_token).toBe('rotated');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('backs up the outgoing account, verifies native identity and restores credentials on a mismatch', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-account-manager-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'profiles'), () => home);
      const identity = (email: string) => ({ signedIn: true, method: 'ChatGPT', email });
      const encode = (email: string) => JSON.stringify({ tokens: { access_token: email } });
      await writeFile(path.join(home, 'auth.json'), encode('old@test'));
      const selected = await store.import('Codex', encode('new@test'), identity('new@test'));
      let mismatch = false;
      const read = async (profile: AccountProfile | ConversationProvider) => {
        const base = typeof profile === 'string' ? home : store.home(profile.id);
        const auth = JSON.parse(await readFile(path.join(base, 'auth.json'), 'utf8'));
        return { status: 'ready' as const, account: identity(typeof profile === 'string' && mismatch && auth.tokens.access_token === 'new@test' ? 'wrong@test' : auth.tokens.access_token) };
      };
      const changed = vi.fn(), switched = vi.fn(), manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => ({ status: 'ready', account: identity('old@test') }), read, executable: async () => 'codex.exe', changed, update: vi.fn(), switched });
      mismatch = true; await manager.action({ action: 'switch', id: selected.id });
      expect(manager.state.accountsError).toContain('did not verify the selected sign-in: it reported wrong@test instead of new@test'); expect(manager.state.accountSwitch?.signInNeeded).toBeUndefined(); expect(changed).not.toHaveBeenCalled(); expect(switched).not.toHaveBeenCalled();
      expect(manager.state.accountSwitch?.status).toBe('error'); expect(manager.state.accountSwitch?.outcome).toBe('restored');
      expect(manager.state.accountSwitch?.logs.map(row => row.message)).toContain('Previous sign-in restored.');
      expect(manager.state.accountSwitch?.finishedAt).toBeGreaterThanOrEqual(manager.state.accountSwitch!.startedAt);
      expect(await readFile(path.join(home, 'auth.json'), 'utf8')).toBe(encode('old@test'));
      expect((await store.read()).profiles.some(row => row.identity?.email === 'old@test')).toBe(true);
      mismatch = false; await manager.action({ action: 'switch', id: selected.id });
      expect(manager.state.accountsError).toBeUndefined(); expect(changed).toHaveBeenCalledWith('Codex'); expect(switched).toHaveBeenCalledExactlyOnceWith('Codex', identity('new@test'));
      expect(await readFile(path.join(home, 'auth.json'), 'utf8')).toBe(encode('new@test'));
      expect(manager.state.accountsNotice).toContain('default CLI');
      expect(manager.state.accountSwitch?.status).toBe('success'); expect(manager.state.accountSwitch?.outcome).toBe('switched');
      expect(manager.state.accountSwitch?.logs.map(row => row.message)).toEqual(expect.arrayContaining(['Backing up the current sign-in.', 'Checking the selected sign-in.', 'Verifying the new native sign-in.', 'Refreshing account, models and usage.', 'Account switch complete.']));
      expect(JSON.stringify(manager.state.accountSwitch?.logs)).not.toContain('access_token');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it.each([[10, 'Claude rejected the sign-in for next@test'], [-1, 'reached its time limit']])('explains an ended Claude sign-in (%i days left) and never replaces the native one with its blank tokens', async (days, reason) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-ended-switch-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home), claude = (email: string) => ({ signedIn: true, method: 'Claude account', email });
      const deadline = Date.now() + days * 86400000, meta = (email: string) => JSON.stringify({ oauthAccount: { emailAddress: email } });
      const grant = (token: string) => JSON.stringify({ claudeAiOauth: { accessToken: token, refreshToken: token && `${token}-rt`, expiresAt: token ? Date.now() + 3600000 : 0, refreshTokenExpiresAt: deadline } });
      const nativeFile = path.join(home, '.credentials.json'); await writeFile(nativeFile, grant('native')); await writeFile(path.join(home, '.claude.json'), meta('now@test'));
      const next = await store.import('Claude', grant('next'), claude('next@test'), meta('next@test'));
      const written: string[] = [];
      const read = vi.fn(async (profile: AccountProfile | ConversationProvider): Promise<ProviderAccountStatus> => {
        written.push(await readFile(nativeFile, 'utf8'));
        if (typeof profile === 'string') return { status: 'ready', account: claude('now@test'), updatedAt: Date.now() };
        // Claude refuses the token during this read: the CLI blanks it but still names the account.
        await writeFile(path.join(store.home(profile.id), '.credentials.json'), grant(''));
        return { status: 'ready', account: claude('next@test'), updatedAt: Date.now() };
      });
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => ({ status: 'ready', account: claude('now@test'), updatedAt: 1 }), read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() });
      await manager.action({ action: 'switch', id: next.id });
      expect(manager.state.accountSwitch).toMatchObject({ status: 'error', outcome: 'notChanged', signInNeeded: true, error: expect.stringContaining(reason) });
      expect(manager.state.accountsError).toContain('Sign in again');
      expect(new Set([...written, await readFile(nativeFile, 'utf8')]).size).toBe(1);
      // The card gives the same reason, and no longer counts down to a date the sign-in did not reach.
      await manager.action({ action: 'refreshAccount', id: next.id });
      const card = manager.state.managedAccounts?.find(row => row.id === next.id);
      expect(card?.status).toMatchObject({ status: 'error', error: expect.stringContaining(reason) }); expect(card?.signInExpiresAt).toBeUndefined();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('restores the previous Claude sign-in when verification revokes the selected grant but still reports its identity', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-rejected-native-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home);
      const account = (email: string) => ({ signedIn: true, method: 'Claude account', email });
      const metadata = (email: string) => JSON.stringify({ oauthAccount: { emailAddress: email } });
      const credentials = (token: string) => JSON.stringify({ claudeAiOauth: { accessToken: token, refreshToken: token ? `${token}-refresh` : '' } });
      const nativeFile = path.join(home, '.credentials.json'), nativeMetadata = path.join(home, '.claude.json');
      await writeFile(nativeFile, credentials('previous')); await writeFile(nativeMetadata, metadata('previous@test'));
      const next = await store.import('Claude', credentials('selected'), account('selected@test'), metadata('selected@test'));
      const read = async (profile: AccountProfile | ConversationProvider): Promise<ProviderAccountStatus> => {
        if (typeof profile !== 'string') return { status: 'ready', account: account('selected@test') };
        if (await readFile(nativeFile, 'utf8') === credentials('previous')) return { status: 'ready', account: account('previous@test') };
        await writeFile(nativeFile, credentials(''));
        return { status: 'ready', account: account('selected@test') };
      };
      const changed = vi.fn(), manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed, update: vi.fn() });

      await manager.action({ action: 'switch', id: next.id });

      expect(manager.state.accountSwitch).toMatchObject({ status: 'error', outcome: 'restored', signInNeeded: true });
      expect(await readFile(nativeFile, 'utf8')).toBe(credentials('previous'));
      expect(await readFile(nativeMetadata, 'utf8')).toBe(metadata('previous@test'));
      expect(changed).not.toHaveBeenCalled();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('previews the matching saved recovery and declines to restore it if the default account changed', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-claude-storage-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home);
      vi.spyOn(store, 'canInspectClaudeKeychain', 'get').mockReturnValue(true);
      const identity = { signedIn: true, method: 'Claude account', email: 'work@test' };
      const metadata = (email: string) => JSON.stringify({ oauthAccount: { emailAddress: email } });
      const auth = (accessToken: string) => JSON.stringify({ claudeAiOauth: { accessToken, refreshToken: accessToken && 'private-refresh' } });
      const profile = await store.import('Claude', auth('private-access'), identity, metadata(identity.email));
      const nativeFile = path.join(home, '.credentials.json'), nativeMetadata = path.join(home, '.claude.json');
      await writeFile(nativeFile, auth('')); await writeFile(nativeMetadata, metadata(identity.email));
      const read = vi.fn(async () => ({ status: 'ready' as const, account: identity }));
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() });

      await manager.action({ action: 'inspectClaudeStorage' });
      expect(manager.state.claudeStorage).toMatchObject({ storage: { health: 'ended' }, recover: { id: profile.id } });
      expect(JSON.stringify(manager.state.claudeStorage)).not.toContain('private-');
      await writeFile(nativeMetadata, metadata('other@test'));
      await manager.action({ action: 'switch', id: profile.id, restoreClaudeStorage: true });
      expect(manager.state.accountSwitch).toMatchObject({ status: 'error', outcome: 'notChanged' });
      expect(read).not.toHaveBeenCalled();

      await writeFile(nativeMetadata, metadata(identity.email));
      await manager.action({ action: 'switch', id: profile.id, restoreClaudeStorage: true });
      expect(manager.state.accountSwitch).toMatchObject({ status: 'success', outcome: 'switched' });
      expect(await readFile(nativeFile, 'utf8')).toBe(auth('private-access'));
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('removes the alternate Claude Keychain entry only after confirmation', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-claude-keychain-clean-'));
    try {
      const store = new AccountProfiles(root, () => root);
      vi.spyOn(store, 'canInspectClaudeKeychain', 'get').mockReturnValue(true);
      vi.spyOn(store, 'claudeSignInStorage').mockResolvedValue({ source: 'keychain', health: 'present', hasUnusedEntry: true, canRemoveUnusedEntry: true });
      const remove = vi.spyOn(store, 'removeUnusedClaudeKeychainEntry').mockResolvedValue(true);
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read: vi.fn(), executable: vi.fn(), changed: vi.fn(), update: vi.fn() });

      ui.warning.mockResolvedValueOnce(undefined).mockResolvedValueOnce('Remove entry');
      await manager.action({ action: 'removeClaudeUnusedEntry' });
      expect(remove).not.toHaveBeenCalled();
      await manager.action({ action: 'removeClaudeUnusedEntry' });
      expect(ui.warning).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ modal: true }), 'Remove entry');
      expect(remove).toHaveBeenCalledOnce();
      expect(manager.state.claudeStorage?.notice).toBe('Alternate Keychain entry removed.');
    } finally { ui.warning.mockReset(); await rm(root, { recursive: true, force: true }); }
  });
  it('blocks a switch during an active turn and uses isolated homes for native interactive login', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-account-login-'));
    try {
      const store = new AccountProfiles(root), row = await store.create('Claude');
      const manager = new AccountManager(store, { busy: () => true, project: () => root, current: () => undefined, read: vi.fn(), executable: async () => 'claude.exe', changed: vi.fn(), update: vi.fn() });
      await manager.action({ action: 'switch', id: row.id }); expect(manager.state.accountsError).toContain('active agent turn');
      expect(manager.state.accountSwitch?.outcome).toBe('notChanged'); expect(manager.state.accountSwitch?.status).toBe('error');
      await manager.action({ action: 'login', id: row.id });
      expect(ui.terminal).toHaveBeenLastCalledWith(expect.objectContaining({ shellPath: 'claude.exe', shellArgs: ['auth', 'login'], env: expect.objectContaining({ CLAUDE_CONFIG_DIR: store.home(row.id) }) }));
      expect(ui.terminal).toHaveBeenLastCalledWith(expect.objectContaining({ env: expect.objectContaining({ ANTHROPIC_API_KEY: null, CLAUDE_CODE_OAUTH_TOKEN: null }) }));
      expect(ui.show).toHaveBeenCalled();
      manager.dispose();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('refreshes one saved account or all accounts on demand, renewing saved grants and reading the active one from native', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-forced-refresh-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home), deadline = Date.UTC(2027, 0, 6);
      const claude = (email: string) => ({ signedIn: true, method: 'Claude account', email }), codex = { signedIn: true, method: 'ChatGPT', email: 'active@test' };
      const grant = (token: string) => JSON.stringify({ claudeAiOauth: { accessToken: `${token}-access`, refreshToken: `${token}-refresh`, expiresAt: Date.now() + 3600000, refreshTokenExpiresAt: deadline } });
      const a = await store.import('Claude', grant('a'), claude('a@test')), b = await store.import('Claude', grant('b'), claude('b@test'));
      const active = await store.import('Codex', JSON.stringify({ tokens: { access_token: 'codex' } }), codex);
      const read = vi.fn(async (profile: AccountProfile | ConversationProvider, _signal?: AbortSignal, _options?: AccountReadOptions): Promise<ProviderAccountStatus> =>
        ({ status: 'ready', updatedAt: Date.now(), account: profile === 'Codex' ? codex : profile === 'Claude' ? undefined : (profile as AccountProfile).identity }));
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: provider => provider === 'Codex' ? { status: 'ready', account: codex, updatedAt: 1 } : undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() });
      await manager.refresh(); read.mockClear();
      await manager.refresh(); expect(read).not.toHaveBeenCalled();
      await manager.action({ action: 'refreshAccount', id: a.id });
      expect(read.mock.calls.map(call => [(call[0] as AccountProfile).id ?? call[0], call[2]])).toEqual([[a.id, { refreshToken: true }]]);
      expect(manager.state.accountsNotice).toBe('Account refreshed.');
      read.mockClear(); await manager.action({ action: 'refresh', force: true });
      expect(read.mock.calls.map(call => [typeof call[0] === 'string' ? call[0] : call[0].id, call[2]])).toEqual(expect.arrayContaining([[a.id, { refreshToken: true }], [b.id, { refreshToken: true }], ['Codex', undefined]]));
      expect(read).toHaveBeenCalledTimes(3);
      expect(manager.state.managedAccounts?.find(row => row.id === a.id)).toMatchObject({ signInExpiresAt: deadline });
      expect(manager.state.managedAccounts?.find(row => row.id === active.id)).toMatchObject({ active: true });
      // Only Claude sign-ins have an end date, and renewing them just now did not move it.
      expect(manager.endingSignIns(deadline - 10 * 86400000)).toEqual([]);
      expect(manager.endingSignIns(deadline - 86400000).map(row => [row.id, row.window.stage])).toEqual([[a.id, 'ending'], [b.id, 'ending']]);
      expect(JSON.stringify(manager.state)).not.toMatch(/-refresh|-access/);
      read.mockClear(); read.mockRejectedValueOnce(new Error('Claude Code could not renew this saved sign-in. Sign in again to this account.'));
      await manager.action({ action: 'refreshAccount', id: b.id });
      expect(manager.state.managedAccounts?.find(row => row.id === b.id)?.status).toMatchObject({ status: 'error', error: expect.stringContaining('could not renew') });
      expect(manager.state.accountsNotice).toBe('b@test needs attention.');
      // A fresh terminal sign-in awaiting activation holds its own grant and renews on demand too.
      const pending = await store.import('Claude', grant('p'), claude('p@test')); await store.identify(pending.id, claude('p@test'), true);
      read.mockClear(); await manager.action({ action: 'refreshAccount', id: pending.id });
      expect(read.mock.calls.map(call => [(call[0] as AccountProfile).id, call[2]])).toEqual([[pending.id, { refreshToken: true }]]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('never reads a saved Claude profile that may share the native grant', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-shared-grant-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home), me = { signedIn: true, method: 'Claude account', email: 'me@test' };
      const grant = (token: string) => JSON.stringify({ claudeAiOauth: { accessToken: token, refreshToken: `${token}-rt`, expiresAt: 1000 } });
      const row = await store.import('Claude', grant('same'), me);
      // The CLI is rewriting its metadata, so the native identity is unknown, but the grant is the same one.
      await writeFile(path.join(home, '.credentials.json'), grant('same')); await writeFile(path.join(home, '.claude.json'), '{');
      const read = vi.fn(async (): Promise<ProviderAccountStatus> => ({ status: 'ready', account: me, updatedAt: Date.now() }));
      const refreshing: boolean[] = [];
      const create = () => { const manager: AccountManager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: () => { refreshing.push(!!manager.state.accountsRefreshing); } }); return manager; };
      await create().refresh(); expect(read).not.toHaveBeenCalled(); expect(refreshing).not.toContain(true);
      // Native already rotated it, so the saved copy is spent; its owner still cannot be read.
      await writeFile(path.join(home, '.credentials.json'), grant('rotated')); await create().refresh(); expect(read).not.toHaveBeenCalled();
      await writeFile(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'other@test' } })); await writeFile(path.join(home, '.credentials.json'), grant('same'));
      await create().refresh(); expect(read).not.toHaveBeenCalled();
      const unreadable = vi.spyOn(store, 'nativeClaudeGrantState').mockRejectedValue(new Error('Keychain timed out'));
      await create().refresh(); expect(read).not.toHaveBeenCalled();
      const forced = create(); await forced.action({ action: 'refreshAccount', id: row.id }); expect(read).not.toHaveBeenCalled();
      expect(forced.state.managedAccounts?.[0]?.status).toMatchObject({ status: 'error', error: expect.stringContaining('Refresh again') });
      expect(forced.state.accountsRenewing).toBeUndefined();
      unreadable.mockRestore(); await writeFile(path.join(home, '.credentials.json'), grant('other'));
      await create().refresh(); expect(read).toHaveBeenCalledOnce();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('runs a requested refresh after the current account of a background pass, without aborting it', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-yield-'));
    try {
      const store = new AccountProfiles(root, () => path.join(root, 'native')), rows: AccountProfile[] = [];
      for (const email of ['a@test', 'b@test', 'c@test']) rows.push(await store.import('Codex', JSON.stringify({ tokens: { access_token: email } }), { signedIn: true, method: 'ChatGPT', email }));
      let finish!: () => void, first: AbortSignal | undefined; const held = new Promise<void>(resolve => { finish = resolve; });
      const read = vi.fn(async (profile: AccountProfile | ConversationProvider, signal?: AbortSignal, _options?: AccountReadOptions): Promise<ProviderAccountStatus> => {
        if (!first) { first = signal; await held; }
        return { status: 'ready', account: (profile as AccountProfile).identity, updatedAt: Date.now() };
      });
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() });
      const background = manager.refresh(undefined, true); await vi.waitFor(() => expect(first).toBeDefined());
      expect(manager.state.accountsRenewing).toBeUndefined();
      const requested = manager.action({ action: 'refreshAccount', id: rows[2]!.id });
      await vi.waitFor(() => expect(manager.state.accountsRenewing).toBe(rows[2]!.id));
      finish(); await background; await requested;
      expect(first!.aborted).toBe(false); expect(manager.state.accountsRenewing).toBeUndefined();
      expect(read.mock.calls.map(call => [(call[0] as AccountProfile).id, call[2]])).toEqual([[rows[0]!.id, undefined], [rows[2]!.id, { refreshToken: true }]]);
      // The next background pass picks up the account that was skipped.
      read.mockClear(); await manager.refresh(undefined, true); expect(read.mock.calls.map(call => (call[0] as AccountProfile).id)).toEqual([rows[1]!.id]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('waits for a forced refresh to finish before switching instead of aborting a renewal in flight', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-switch-forced-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const store = new AccountProfiles(path.join(root, 'profiles'), () => home);
      const identity = { signedIn: true, email: 'selected@test', method: 'ChatGPT' };
      const selected = await store.import('Codex', JSON.stringify({ tokens: { access_token: 'selected' } }), identity);
      let renewing: AbortSignal | undefined, finish!: () => void; const renewal = new Promise<void>(resolve => { finish = resolve; });
      const read = vi.fn(async (value: AccountProfile | ConversationProvider, signal?: AbortSignal, options?: AccountReadOptions) => {
        // The switch itself also refreshes the selected Codex grant; hold only the forced pass's read.
        if (options?.refreshToken && !renewing) { renewing = signal; await renewal; }
        return { status: 'ready' as const, account: typeof value === 'string' && !(await readFile(path.join(home, 'auth.json'), 'utf8').catch(() => '')) ? { signedIn: false, method: 'ChatGPT' } : identity };
      });
      const manager = new AccountManager(store, { busy: () => false, project: () => root, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn() });
      const refresh = manager.action({ action: 'refresh', force: true });
      await vi.waitFor(() => expect(renewing).toBeDefined());
      const switching = manager.action({ action: 'switch', id: selected.id });
      await vi.waitFor(() => expect(manager.state.accountSwitch?.logs.map(log => log.message)).toContain('Waiting for the account refresh to finish.'));
      expect(renewing!.aborted).toBe(false);
      finish(); await refresh; await switching;
      expect(renewing!.aborted).toBe(false); expect(manager.state.accountSwitch?.status).toBe('success');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('auto-scans currently signed-in accounts, skips duplicates, and respects removals until forced refresh', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-autoscan-')), home = path.join(root, 'native'); await mkdir(home);
    try {
      const codexIdentity = { signedIn: true, method: 'ChatGPT', email: 'codex@example.test' };
      const agyIdentity = { signedIn: true, method: 'Antigravity account', email: 'agy@example.test' };
      const agyAuth = JSON.stringify({ token: { access_token: 'agy-a', refresh_token: 'agy-r' }, id_token_email: 'agy@example.test' });
      await writeFile(path.join(home, 'auth.json'), JSON.stringify({ tokens: { access_token: 'codex-a' } }));
      const desktop = new DesktopAccounts(async action => action === 'read' ? agyAuth : undefined, async () => false);
      const store = new AccountProfiles(path.join(root, 'accounts'), () => home, desktop);
      const createSpy = vi.spyOn(store, 'create');
      const read = vi.fn(async (target: AccountProfile | import('../src/core/account-providers').AccountProvider): Promise<ProviderAccountStatus> => {
        if (target === 'Antigravity') return { status: 'ready', account: agyIdentity, updatedAt: Date.now() };
        return { status: 'ready', account: { signedIn: false, method: 'Not signed in' }, updatedAt: Date.now() };
      });
      const manager = new AccountManager(store, {
        busy: () => false, project: () => root, autoScan: true,
        current: provider => provider === 'Codex' ? { status: 'ready', account: codexIdentity, updatedAt: Date.now() } : undefined,
        read, executable: vi.fn(), changed: vi.fn(), update: vi.fn(),
      });
      await manager.refresh();
      expect((await store.read()).profiles.map(p => [p.provider, p.identity?.email])).toEqual([['Codex', 'codex@example.test'], ['Antigravity', 'agy@example.test']]);
      expect(createSpy).toHaveBeenCalledTimes(2);
      // Subsequent refresh skips already-saved accounts (no duplicates).
      createSpy.mockClear();
      await manager.refresh();
      expect((await store.read()).profiles).toHaveLength(2);
      expect(createSpy).not.toHaveBeenCalled();
      // Removing a saved account prevents background auto-scan from re-adding it immediately.
      const agyProfile = (await store.read()).profiles.find(p => p.provider === 'Antigravity')!;
      await manager.action({ action: 'remove', id: agyProfile.id });
      await manager.refresh(undefined, true);
      expect((await store.read()).profiles.map(p => p.provider)).toEqual(['Codex']);
      // Forced refresh clears dismissals and re-scans the currently signed-in account.
      await manager.action({ action: 'refresh', force: true });
      expect((await store.read()).profiles.map(p => p.provider)).toEqual(['Codex', 'Antigravity']);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
