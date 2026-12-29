import { describe, it, expect, vi } from 'vitest';
import type { UsageDashboardState } from '../src/core/usage-dashboard';
const host = vi.hoisted(() => ({ post: vi.fn(), copy: vi.fn(), notice: vi.fn(), receive: undefined as any, dispose: undefined as any }));
vi.mock('vscode', () => ({
  Uri: { joinPath: (_uri: unknown, ...parts: string[]) => ({ toString: () => parts.join('/') }) }, ViewColumn: { One: 1 },
  env: { clipboard: { writeText: host.copy } },
  window: { setStatusBarMessage: host.notice, createWebviewPanel: () => ({ visible: true, reveal: vi.fn(), dispose: () => host.dispose?.(),
    onDidDispose: (fn: unknown) => { host.dispose = fn; return { dispose: vi.fn() }; },
    webview: { postMessage: host.post, asWebviewUri: (uri: unknown) => uri, cspSource: 'test',
      onDidReceiveMessage: (fn: unknown) => { host.receive = fn; return { dispose: vi.fn() }; } } }) }
}));
import { SettingsView } from '../src/host/settings-view';

describe('Settings host updates', () => {
  it('forwards CLI cache selections to the storage command', async () => {
    const state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } };
    const invoke = vi.fn(), view = new SettingsView({} as any, () => state, invoke, vi.fn());
    view.open('storage', 'unused');
    await host.receive({ type: 'clearCliCaches', value: { keys: ['selected'] } });
    expect(invoke).toHaveBeenCalledExactlyOnceWith('agentTandem.clearCliCaches', { keys: ['selected'] });
    view.dispose();
  });
  it('opens CLIs directly and forwards management and diagnostic actions', async () => {
    const state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } }, invoke = vi.fn(), report = vi.fn();
    const view = new SettingsView({} as any, () => state, invoke, report); view.open('clis');
    await host.receive({ type: 'ready' }); expect(host.post).toHaveBeenLastCalledWith({ type: 'page', page: 'clis' });
    view.open('clis'); expect(host.post).toHaveBeenCalledWith({ type: 'page', page: 'clis' });
    const request = { provider: 'Codex', action: 'scan', project: '/project', revision: 'r1' };
    for (const [type, command, value] of [['cliAction', 'cliAction', request], ['refreshCLIs', 'refreshCLIs', undefined], ['probe', 'checkProviders', { provider: 'Codex' }]] as const) {
      await host.receive({ type, value }); expect(invoke).toHaveBeenLastCalledWith(`agentTandem.${command}`, value);
    }
    await host.receive({ type: 'copyCLIPath', value: '/cli/codex' });
    expect(host.copy).toHaveBeenLastCalledWith('/cli/codex'); expect(host.notice).toHaveBeenLastCalledWith('Copied executable path', 2500);
    host.copy.mockClear(); await host.receive({ type: 'copyCLIPath', value: { path: '/invalid' } });
    expect(host.copy).not.toHaveBeenCalled(); expect(report).toHaveBeenCalled(); view.dispose();
  });
  it('publishes CLI changes independently of unchanged usage history', () => {
    const state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true }, clis: { project: '/project', providers: [], busy: false } };
    const view = new SettingsView({} as any, () => state, vi.fn(), vi.fn()); view.open('clis'); host.post.mockClear();
    view.update(); expect(host.post).not.toHaveBeenCalled();
    state.clis!.busy = true; view.update(); expect(host.post).toHaveBeenCalledTimes(1);
    state.clis!.project = '/other'; view.update(); expect(host.post).toHaveBeenCalledTimes(2);
    state.clis!.cliManager = { trusted: false, busy: false, active: {}, registry: { version: 1, initialized: true, revision: 'r1', defaults: { Codex: '', Claude: '' }, entries: [] } };
    view.update(); expect(host.post).toHaveBeenCalledTimes(3);
    state.clis!.cliManager.trusted = true; view.update(); expect(host.post).toHaveBeenCalledTimes(4);
    state.clis!.cliManager.registry.revision = 'r2'; view.update(); expect(host.post).toHaveBeenCalledTimes(5);
    state.clis!.error = 'CLI check failed'; view.update(); expect(host.post).toHaveBeenCalledTimes(6);
    state.clis!.checkingProviders = true; view.update(); expect(host.post).toHaveBeenCalledTimes(7);
    state.clis!.providers = [{ provider: 'Codex', available: false, detail: 'Unavailable' }]; view.update(); expect(host.post).toHaveBeenCalledTimes(8);
    view.dispose();
  });
  it('posts storage progress without reading or serializing the dashboard state', () => {
    const state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } };
    const getState = vi.fn(() => state);
    const view = new SettingsView({} as any, getState, vi.fn(), vi.fn()); view.open('storage');
    const progress = { phase: 'removing' as const, done: 1, total: 10, bytes: 512, totalBytes: 4096 };
    host.post.mockClear(); getState.mockClear();
    view.updateStorageProgress('approved', progress);
    expect(host.post).toHaveBeenCalledExactlyOnceWith({ type: 'storageProgress', token: 'approved', progress });
    expect(getState).not.toHaveBeenCalled();
    view.dispose();
  });
  it('routes native conversation cleanup and publishes preview and progress changes', async () => {
    const state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } }, invoke = vi.fn();
    const view = new SettingsView({} as any, () => state, invoke, vi.fn()); view.open();
    for (const [type, command, value] of [['scanConversations', 'scanConversationCleanup', undefined], ['previewConversationCleanup', 'previewConversationCleanup', { keys: ['Codex:id'] }], ['deleteConversations', 'deleteConversations', { token: 'approved' }]] as const) {
      await host.receive({ type, value }); expect(invoke).toHaveBeenLastCalledWith(`agentTandem.${command}`, value);
    }
    host.post.mockClear(); state.conversationCleanup = { status: 'cleaning', roots: { Codex: '/codex', Claude: '/claude' }, done: 1, total: 2 };
    view.update(); expect(host.post).toHaveBeenCalledTimes(1); state.conversationCleanup.done = 2; view.update(); expect(host.post).toHaveBeenCalledTimes(2); view.dispose();
  });
  it('routes history assignments and publishes busy/errors even when usage has not changed', async () => {
    const state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } }, invoke = vi.fn();
    const view = new SettingsView({} as any, () => state, invoke, vi.fn()); view.open();
    await host.receive({ type: 'usageAttribution', value: { action: 'assign', scope: { provider: 'Codex', conversationId: 'session' }, accountId: 'selected' } });
    expect(invoke).toHaveBeenLastCalledWith('agentTandem.usageAttribution', { action: 'assign', scope: { provider: 'Codex', conversationId: 'session' }, accountId: 'selected' });
    host.post.mockClear(); state.attributionBusy = true; view.update(); expect(host.post).toHaveBeenCalledTimes(1);
    state.attributionBusy = false; state.attributionError = 'Write failed'; view.update(); expect(host.post).toHaveBeenCalledTimes(2); view.dispose();
  });
  it('opens Accounts directly and forwards account actions through the host allowlist', async () => {
    const state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } }, invoke = vi.fn();
    const view = new SettingsView({} as any, () => state, invoke, vi.fn()); view.open('accounts');
    await host.receive({ type: 'ready' }); expect(host.post).toHaveBeenLastCalledWith({ type: 'page', page: 'accounts' });
    await host.receive({ type: 'accountAction', value: { action: 'switch', id: 'selected' } });
    expect(invoke).toHaveBeenLastCalledWith('agentTandem.accountAction', { action: 'switch', id: 'selected' }); view.dispose();
  });
  it('opens Storage directly, including when the webview becomes ready after creation', async () => {
    const state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } };
    const view = new SettingsView({} as any, () => state, vi.fn(), vi.fn()); view.open('storage');
    await host.receive({ type: 'ready' }); expect(host.post).toHaveBeenLastCalledWith({ type: 'page', page: 'storage' });
    view.open('storage'); expect(host.post).toHaveBeenCalledWith({ type: 'page', page: 'storage' });
    view.open(); expect(host.post).toHaveBeenCalledWith({ type: 'dashboard' }); view.dispose();
  });
  it('opens extension storage on Unused files even before the webview is ready', async () => {
    const state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } };
    const view = new SettingsView({} as any, () => state, vi.fn(), vi.fn()); view.open('storage', 'unused');
    await host.receive({ type: 'ready' });
    expect(host.post).toHaveBeenLastCalledWith({ type: 'page', page: 'storage', storagePage: 'unused' });
    view.open('storage', 'restore'); expect(host.post).toHaveBeenCalledWith({ type: 'page', page: 'storage', storagePage: 'restore' }); view.dispose();
  });
  it('routes history preview and deletion through the extension command allowlist', async () => {
    const invoke = vi.fn(), report = vi.fn(), state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } };
    const view = new SettingsView({} as any, () => state, invoke, report); view.open();
    await host.receive({ type: 'previewHistoryDeletion', value: { ids: ['selected'] } });
    expect(invoke).toHaveBeenLastCalledWith('agentTandem.previewHistoryDeletion', { ids: ['selected'] });
    await host.receive({ type: 'previewCleanAll', value: { kinds: ['unused'] } }); expect(invoke.mock.lastCall).toEqual(['agentTandem.previewCleanAll', { kinds: ['unused'] }]);
    await host.receive({ type: 'deleteHistory', value: { token: 'approved' } });
    await host.receive({ type: 'previewReviewCleanup', value: { scope: 'all' } });
    expect(invoke).toHaveBeenLastCalledWith('agentTandem.previewReviewCleanup', { scope: 'all' });
    await host.receive({ type: 'deleteHistory', value: { token: 'approved' } });
    expect(invoke).toHaveBeenLastCalledWith('agentTandem.deleteHistory', { token: 'approved' });
    await host.receive({ type: 'deleteArbitraryPath', value: { path: 'outside' } });
    expect(report).toHaveBeenCalled(); view.dispose();
  });
  it('suppresses unchanged state, sends changed quota/usage, and resends when a webview is ready or recreated', async () => {
    let state: UsageDashboardState = { status: 'ready', preferences: { grouping: 'day', showQuotaInStatusBar: true } };
    host.post.mockClear();
    const view = new SettingsView({} as any, () => ({ ...state }), vi.fn(), vi.fn());
    view.open(); expect(host.post).toHaveBeenCalledTimes(1);
    view.update(); view.update(); expect(host.post).toHaveBeenCalledTimes(1);
    state = { ...state, accounts: { Codex: { status: 'loading' } } }; view.update(); expect(host.post).toHaveBeenCalledTimes(2);
    state = { ...state, status: 'loading' }; view.update(); expect(host.post).toHaveBeenCalledTimes(3);
    await host.receive({ type: 'ready' }); expect(host.post).toHaveBeenCalledTimes(4);
    view.dispose(); view.open(); expect(host.post).toHaveBeenCalledTimes(5);
    await host.receive({ type: 'ready' }); expect(host.post).toHaveBeenCalledTimes(6);
    state = { ...state, quotaHistoryError: 'Could not save quota history.' }; view.update(); expect(host.post).toHaveBeenCalledTimes(7);
    state = { ...state, quotaHistoryError: undefined, quotaHistory: [] }; view.update(); expect(host.post).toHaveBeenCalledTimes(8);
    const meter = { provider: 'Codex' as const, accountId: 'demo', plan: 'plus', label: '5h' as const, from: 1, to: 2, resetsAt: 3, totalTokens: 100, usedPercent: 0 };
    state = { ...state, quotaBaselines: [{ start: meter, latest: meter }] }; view.update(); expect(host.post).toHaveBeenCalledTimes(9);
    state = { ...state, activeProvider: 'Claude' }; view.update(); expect(host.post).toHaveBeenCalledTimes(10);
    state = { ...state, quotaCycleStarts: [{ provider: 'Codex', accountId: 'demo', plan: 'plus', label: '5h', from: 1, to: 2, startUsedPercent: 0, usedPercent: 10 }] };
    view.update(); expect(host.post).toHaveBeenCalledTimes(11);
    view.dispose();
  });
});
