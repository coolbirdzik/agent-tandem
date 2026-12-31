// @vitest-environment jsdom
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import type { ViewState } from '../src/core/types';
import { settingsHtml } from '../src/host/settings-html';
import { emptyTotals, type UsageDashboardState, type UsageDay } from '../src/core/usage-dashboard';
import { apiCost } from '../src/core/api-pricing';
import { usageAccount, UNKNOWN_ACCOUNT } from '../src/core/usage-account';
import { codexTokenActivity } from '../src/core/api-token-activity';
import { quotaMeters, type QuotaObservation } from '../src/core/quota-estimate';
const getState = vi.fn(), setState = vi.fn();
const postMessage = vi.fn();
const resources = { script: '/settings.js', style: '/settings.css', icons: '/codicon.css', claude: '/claude.svg', codex: '/codex.svg', cspSource: 'https://test.invalid', nonce: 'nonce' };
const markup = settingsHtml(resources).replace(/<link[^>]+>/g, '').replace(/<script[^>]*>[\s\S]*?<\/script>/g, '');
const row = (day: string, provider: 'Codex' | 'Claude', model: string, total: number): UsageDay => ({ ...emptyTotals(), day, provider, model, input: total - 20, output: 20, cacheRead: 100, total, requests: 1 });
const value: UsageDashboardState = { status: 'ready', preferences: { showQuotaInStatusBar: true, grouping: 'day' }, data: {
  days: [row('2026-09-30', 'Codex', 'codex-model', 200), row('2026-10-01', 'Claude', 'claude-model', 400), row('2026-10-09', 'Codex', 'codex-model', 600)],
  updatedAt: 1791570000000, files: 4, unreadableFiles: 0, malformedLines: 0, oversizedLines: 0, undatedRecords: 0, duplicates: 2, timezone: 'Asia/Saigon' },
  accounts: { Claude: { status: 'ready', account: { signedIn: true, email: 'claude@example.test', method: 'Claude account', plan: 'pro' }, quota: { status: 'available', windows: [{ id: '5h', label: '5h', usedPercent: 25 }] } } } };
const render = (state = value) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'state', state } }));
/** The cycle table sits under the chart: one column per cycle, oldest first, so the latest cycle is the last cell of a row. */
const cycleCells = (root: ParentNode, field: string) => [...root.querySelectorAll<HTMLElement>(`.quota-cycle-cell[data-field="${field}"]`)];
const latestCell = (root: ParentNode, field: string) => cycleCells(root, field).at(-1)!;
function pickScope(value: string) {
  document.querySelector<HTMLButtonElement>('#filter-scope-trigger')!.click();
  [...document.querySelectorAll<HTMLElement>('#filter-scope-options [role=option]')].find(option => option.dataset.value === value)!.click();
}
function choose(id: string, value: string) { const element = document.getElementById(id) as HTMLSelectElement; element.value = value; element.dispatchEvent(new Event('change')); }
function trackListeners(target: EventTarget) {
  const add = vi.spyOn(target, 'addEventListener');
  return () => {
    for (const [type, listener, options] of add.mock.calls) target.removeEventListener(type, listener, options);
    add.mockRestore();
  };
}
let disposeSettings: (() => void) | undefined;
async function mountSettings() {
  disposeSettings?.();
  document.write(markup);
  const removeWindowListeners = trackListeners(window);
  const removeDocumentListeners = trackListeners(document);
  const observe = vi.spyOn(window.MutationObserver.prototype, 'observe');
  const requestFrame = vi.spyOn(window, 'requestAnimationFrame');
  const startInterval = vi.spyOn(globalThis, 'setInterval');
  // Each import creates a webview, but Vitest reuses the document and window for the whole file.
  disposeSettings = () => {
    removeWindowListeners();
    removeDocumentListeners();
    for (const observer of new Set(observe.mock.contexts)) {
      if (observer instanceof window.MutationObserver) observer.disconnect();
    }
    for (const result of requestFrame.mock.results) if (result.type === 'return') window.cancelAnimationFrame(result.value);
    for (const result of startInterval.mock.results) if (result.type === 'return') clearInterval(result.value);
    observe.mockRestore();
    requestFrame.mockRestore();
    startInterval.mockRestore();
  };
  vi.resetModules();
  await import('../src/settings.js');
}
beforeEach(async () => {
  postMessage.mockClear(); getState.mockReset(); setState.mockReset();
  vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage, getState, setState }));
  await mountSettings();
});
afterEach(() => {
  disposeSettings?.(); disposeSettings = undefined;
  vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren();
});
describe('Settings usage dashboard', () => {
  it('collapses navigation with accessible names and hover titles, and keeps page actions working', () => {
    render();
    const toggle = document.querySelector<HTMLButtonElement>('#sidebar-toggle')!;
    const entries = [...document.querySelectorAll<HTMLButtonElement>('#settings-pages [data-page]')];
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(entries.every(entry => !entry.hasAttribute('title'))).toBe(true);
    toggle.click();
    expect(document.body.dataset.sidebarCollapsed).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Show tab labels');
    expect(toggle.querySelector('.codicon-unfold')).not.toBeNull();
    expect(entries.map(entry => entry.title)).toEqual(['Dashboard', 'Accounts', 'CLIs', 'Preferences', 'Storage']);
    expect(setState).toHaveBeenLastCalledWith({ sidebarCollapsed: true });
    entries.find(entry => entry.dataset.page === 'accounts')!.click();
    expect(document.querySelector<HTMLElement>('#managed-accounts')!.hidden).toBe(false);
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'refresh' } });
    entries.find(entry => entry.dataset.page === 'clis')!.click();
    expect(document.querySelector<HTMLElement>('#clis')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('#managed-accounts')!.hidden).toBe(true);
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'refreshCLIs', value: undefined });
    expect(entries.find(entry => entry.dataset.page === 'clis')!.getAttribute('aria-pressed')).toBe('true');
    entries.find(entry => entry.dataset.page === 'storage')!.click();
    expect(document.querySelector<HTMLElement>('#storage')!.hidden).toBe(false);
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'storage', value: undefined });
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.querySelector('.codicon-fold')).not.toBeNull();
    expect(entries.every(entry => !entry.hasAttribute('title'))).toBe(true);
    expect(setState).toHaveBeenLastCalledWith({ sidebarCollapsed: false });
  });
  const renderCLI = (cli: ViewState, visible = true) => {
    render({ ...value, clis: { project: cli.project, cliManager: cli.cliManager, error: cli.error, providers: cli.providers, checkingProviders: cli.checkingProviders, busy: cli.chat?.status === 'running' || cli.chat?.phase === 'finishing' || !!cli.reviewBusy || !!cli.review?.busy } });
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'page', page: visible ? 'clis' : 'accounts' } }));
  };
  const cliState: ViewState = { sessions: [], running: false, providers: [], project: '/project', cliManager: { trusted: true, busy: false, active: { Codex: { id: 'cx', source: 'project' }, Claude: { id: 'cl', source: 'path' } }, registry: { version: 1, initialized: true, revision: 'cli1', defaults: { Codex: 'cx', Claude: '' }, entries: [
    { id: 'cx', provider: 'Codex', name: 'My Codex', executable: 'C:/cli/codex.exe', version: '1.0', enabled: true },
    { id: 'cl', provider: 'Claude', name: 'My Claude', executable: 'C:/cli/claude.exe', version: '2.0', enabled: false },
  ] } } };
  it('switches CLI provider tabs and toolbar actions with the keyboard while preserving drafts', () => {
    renderCLI(cliState);
    const tab = (provider: string) => document.getElementById(`cli-tab-${provider}`)!;
    const panel = (provider: string) => document.getElementById(`cli-panel-${provider}`)!;
    const actions = () => document.querySelector<HTMLElement>('.cli-group-actions:not([hidden])')!;
    expect(tab('Codex').getAttribute('aria-selected')).toBe('true');
    expect(panel('Codex').hidden).toBe(false);
    expect(panel('Claude').hidden).toBe(true);
    expect(actions().parentElement!.classList.contains('cli-toolbar')).toBe(true);
    expect([...actions().querySelectorAll('button')].map(button => button.textContent)).toEqual(['Scan', 'Check versions', 'Add']);
    document.querySelector<HTMLElement>('[data-cli-id="cx"] summary')!.click();
    [...panel('Codex').querySelectorAll('button')].find(button => button.textContent === 'Edit')!.click();
    document.querySelector<HTMLInputElement>('[data-cli-draft="cx:name"]')!.value = 'Unsaved Codex';
    tab('Codex').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(tab('Claude'));
    expect(tab('Claude').getAttribute('aria-selected')).toBe('true');
    expect(tab('Claude').tabIndex).toBe(0);
    expect(tab('Codex').tabIndex).toBe(-1);
    expect(panel('Codex').hidden).toBe(true);
    expect(panel('Claude').hidden).toBe(false);
    expect(actions().dataset.cliProvider).toBe('Claude');
    actions().querySelector<HTMLButtonElement>('button')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'cliAction', value: expect.objectContaining({ provider: 'Claude', action: 'scan' }) });
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, busy: true } }); renderCLI(cliState);
    expect(panel('Claude').hidden).toBe(false);
    tab('Claude').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe(tab('Codex'));
    expect(document.querySelector<HTMLInputElement>('[data-cli-draft="cx:name"]')!.value).toBe('Unsaved Codex');
  });
  it('lists every provider and shows only the choices that affect it', () => {
    const registry = { ...cliState.cliManager!.registry, entries: [...cliState.cliManager!.registry.entries,
      { id: 'ag', provider: 'Antigravity' as const, name: 'Antigravity 1.1.10', executable: '/home/a/.local/bin/agy', version: '1.1.10', enabled: true },
      { id: 'km', provider: 'Kimi Code' as const, name: 'Kimi Code 2.11.0', executable: '/home/a/.kimi-code/bin/kimi', version: '2.11.0', enabled: true }] };
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, registry } });
    const tabs = [...document.querySelectorAll<HTMLElement>('.cli-tabs [role="tab"]')];
    expect(tabs.map(tab => tab.id)).toEqual(['cli-tab-Codex', 'cli-tab-Claude', 'cli-tab-Antigravity', 'cli-tab-Cursor', 'cli-tab-Kimi-Code']);
    tabs[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(document.activeElement!.id).toBe('cli-tab-Kimi-Code');
    document.querySelector<HTMLButtonElement>('#probe')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'probe', value: { provider: 'Kimi Code' } });
    const antigravity = document.getElementById('cli-panel-Antigravity')!, kimi = document.getElementById('cli-panel-Kimi-Code')!;
    expect([...antigravity.querySelectorAll('select')].map(select => select.id)).toEqual(['cli-default-Antigravity']);
    expect(kimi.hidden).toBe(false);
    expect(kimi.querySelector('select')).toBeNull();
    expect(kimi.textContent).toContain('2.11.0');
    expect([...kimi.querySelectorAll('.cli-row-actions button')].map(button => button.textContent)).toEqual(['Edit', 'Remove']);
  });
  it('keeps drafts and focus through state updates and page changes, and clears edits after saving', () => {
    renderCLI(cliState);
    document.querySelector<HTMLElement>('[data-cli-id="cx"] summary')!.click();
    [...document.querySelectorAll<HTMLButtonElement>('[data-cli-id="cx"] button')].find(button => button.textContent === 'Edit')!.click();
    const name = document.querySelector<HTMLInputElement>('[data-cli-draft="cx:name"]')!;
    name.value = 'Draft name'; name.focus(); name.setSelectionRange(2, 6);
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, active: {} } });
    expect(document.activeElement).toBe(document.querySelector('[data-cli-draft="cx:name"]'));
    expect(document.querySelector<HTMLInputElement>('[data-cli-draft="cx:name"]')!.selectionStart).toBe(2);
    renderCLI(cliState, false); renderCLI(cliState);
    expect(document.querySelector<HTMLInputElement>('[data-cli-draft="cx:name"]')!.value).toBe('Draft name');
    document.querySelector<HTMLDetailsElement>('[data-cli-id="cx"]')!.open = true;
    document.querySelector<HTMLFormElement>('.cli-edit-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, busy: true } });
    const registry = { ...cliState.cliManager!.registry, revision: 'cli2', entries: cliState.cliManager!.registry.entries.map(entry => entry.id === 'cx' ? { ...entry, name: 'Draft name' } : entry) };
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, registry } });
    expect(document.querySelector('.cli-edit-form')).toBeNull();
    expect(document.querySelector<HTMLSelectElement>('#cli-default-Codex option[value="cx"]')!.textContent).toBe('Draft name');
  });
  it('locks untrusted workspaces and disables project selection when no project is open', () => {
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, trusted: false } });
    expect(document.getElementById('cli-manager-status')!.textContent).toContain('Trust the workspace');
    expect([...document.querySelectorAll<HTMLButtonElement>('#cli-manager button:not(.cli-path):not([role="tab"])')].every(button => button.disabled)).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('#probe')!.disabled).toBe(true);
    renderCLI({ ...cliState, project: undefined });
    expect(document.querySelector<HTMLSelectElement>('#cli-project-Codex')!.disabled).toBe(true);
    expect(document.querySelector<HTMLSelectElement>('#cli-default-Codex')!.disabled).toBe(false);
  });
  it('refreshes the list from the CLIs page header and removes the Preferences shortcut', () => {
    renderCLI(cliState); document.getElementById('cli-refresh')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'refreshCLIs', value: undefined });
    expect(document.getElementById('manage-clis')).toBeNull();
    expect(document.getElementById('preferences')!.textContent).not.toContain('CLI installations');
  });
  it('manages both providers, disables unavailable choices and sends per-project/default selections', () => {
    renderCLI(cliState); postMessage.mockClear();
    expect(document.getElementById('clis')!.hidden).toBe(false); expect(document.getElementById('dashboard')!.hidden).toBe(true);
    expect(document.querySelectorAll('.cli-entry')).toHaveLength(2);
    expect([...document.querySelectorAll('select[id^="cli-default-"]')].map(select => select.id)).toEqual(['cli-default-Codex', 'cli-default-Claude', 'cli-default-Antigravity', 'cli-default-Cursor']);
    expect(document.querySelector('[data-cli-id="cx"] .cli-entry-heading > .meta')!.textContent).toBe('In use · Default · Enabled');
    const claude = document.querySelector<HTMLSelectElement>('#cli-project-Claude')!;
    for (const id of ['cli-default-Claude', 'cli-project-Claude']) {
      expect(document.querySelector(`#${id} option[value="cl"]`)).toMatchObject({ textContent: 'My Claude', disabled: true });
    }
    expect(claude.selectedOptions[0]).toMatchObject({ value: 'path', textContent: 'Using terminal PATH', disabled: true });
    expect(claude.options[0]).toMatchObject({ value: '', textContent: 'Use Default', disabled: false });
    const project = document.querySelector<HTMLSelectElement>('#cli-project-Codex')!;
    expect(project.options[0]!.textContent).toBe('Use Default');
    project.value = ''; project.dispatchEvent(new Event('change'));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'cliAction', value: expect.objectContaining({ provider: 'Codex', action: 'use', id: '', revision: 'cli1', project: '/project' }) });
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, busy: true } }); renderCLI(cliState);
    const defaultSelect = document.querySelector<HTMLSelectElement>('#cli-default-Codex')!;
    defaultSelect.value = ''; defaultSelect.dispatchEvent(new Event('change'));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'cliAction', value: expect.objectContaining({ action: 'default', id: '' }) });
  });
  it.each([
    ['/usr/local/bin/codex', 'Global installation', 'terminal-compact'],
    ['/home/user/.vscode/extensions/openai.chatgpt-1.0/bin/codex', 'VS Code extension', 'extensions'],
    ['/home/user/.cursor/extensions/openai.chatgpt-1.0/bin/codex', 'Cursor extension', 'extensions'],
    ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex', 'Desktop app', 'device-desktop'],
    ['/Users/a/Library/Application Support/Claude/claude-code/2.1.358/2e91/claude.app/Contents/MacOS/claude', 'Desktop app', 'device-desktop'],
    ['/home/user/.nvm/versions/node/v24.1.0/bin/codex', 'Global installation', 'terminal-compact'],
    ['/custom/bin/codex', 'Local executable', undefined],
  ])('shows the installation origin for %s in the CLI row heading', (executable, label, icon) => {
    const manager = cliState.cliManager!;
    const registry = { ...manager.registry, entries: [{ ...manager.registry.entries[0]!, executable }] };
    renderCLI({ ...cliState, cliManager: { ...manager, registry } });
    const identity = document.querySelector('[data-cli-id="cx"] .cli-entry-identity')!;
    expect(identity.querySelector('.cli-entry-version')!.textContent).toBe('1.0');
    expect(identity.querySelector('.meta')!.textContent).toBe(label);
    const glyph = identity.querySelector('.codicon');
    if (icon) {
      expect(glyph).toBe(identity.firstElementChild);
      expect(glyph!.classList.contains(`codicon-${icon}`)).toBe(true);
      expect(glyph!.getAttribute('aria-hidden')).toBe('true');
    } else {
      expect(glyph).toBeNull();
    }
  });
  it.each([
    { provider: 'Codex', executable: '/editor/bin/codex', version: 'codex-cli 0.162.0' },
    { provider: 'Claude', executable: '/editor/bin/claude', version: '2.1.10 (Claude Code)' },
  ])('keeps $provider on Automatic without repeating the selected extension below the dropdowns', ({ provider, executable, version }) => {
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, active: { [provider]: { executable, version, source: 'extension' } }, registry: { ...cliState.cliManager!.registry, defaults: { Codex: '', Claude: '' } } } });
    const machine = document.querySelector<HTMLSelectElement>(`#cli-default-${provider}`)!;
    expect(machine.value).toBe('');
    expect(machine.selectedOptions[0]!.textContent).toBe('Automatic');
    expect(document.querySelector<HTMLSelectElement>(`#cli-project-${provider}`)!.value).toBe('');
    expect(machine.closest('.cli-selections')!.nextElementSibling!.matches('.cli-entry')).toBe(true);
    expect(document.querySelector(`#cli-project-${provider} option[value="path"]`)).toBeNull();
  });
  it('adds the source to CLIs that share a name in the dropdowns', () => {
    const manager = cliState.cliManager!, codex = manager.registry.entries[0]!;
    const entries = [{ ...codex, executable: '/usr/local/bin/codex' }, { ...codex, id: 'app', executable: '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex' }];
    renderCLI({ ...cliState, cliManager: { ...manager, registry: { ...manager.registry, entries } } });
    expect([...document.querySelectorAll('#cli-default-Codex option')].map(option => option.textContent)).toEqual(['Automatic', 'My Codex · Global installation', 'My Codex · Desktop app']);
  });
  it('keeps an automatic PATH selection in the dropdowns', () => {
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, active: { Codex: { executable: '/terminal/codex', version: 'codex-cli 0.150.0', source: 'automatic-path' } }, registry: { ...cliState.cliManager!.registry, defaults: { Codex: '', Claude: '' } } } });
    expect(document.querySelector('.cli-selections')!.nextElementSibling!.matches('.cli-entry')).toBe(true);
    expect(document.querySelector<HTMLSelectElement>('#cli-project-Codex')!.value).toBe('');
    expect(document.querySelector<HTMLSelectElement>('#cli-default-Codex option[value="cx"]')!.textContent).toBe('My Codex');
    expect(document.querySelector<HTMLSelectElement>('#cli-project-Codex option[value="cx"]')!.textContent).toBe('My Codex');
  });
  it('checks the selected provider and shows only its result in Manage CLIs', () => {
    renderCLI(cliState);
    const probe = document.querySelector<HTMLButtonElement>('#clis #probe')!;
    expect(probe.textContent).toBe('Check');
    expect(document.getElementById('screen-tools')).toBeNull();
    probe.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'probe', value: { provider: 'Codex' } });
    renderCLI({ ...cliState, checkingProviders: true });
    expect(probe.disabled).toBe(true);
    expect(probe.textContent).toBe('Checking…');
    renderCLI({ ...cliState, providers: [
      { provider: 'Codex', available: true, executable: '/cli/codex', version: 'codex-cli 0.150.0', detail: 'App-server handshake succeeded.' },
      { provider: 'Claude', available: false, detail: 'Executable unavailable.' },
    ] });
    expect(probe.disabled).toBe(false);
    const results = document.querySelectorAll('#clis #providers article');
    expect(results).toHaveLength(2);
    expect(results[0]!.textContent).toContain('Available · codex-cli 0.150.0');
    expect(results[0]!.textContent).toContain('/cli/codex');
    expect(results[1]!.textContent).toContain('Unavailable');
    expect(results[1]!.textContent).toContain('Executable unavailable.');
    expect((results[0] as HTMLElement).hidden).toBe(false);
    expect((results[1] as HTMLElement).hidden).toBe(true);
    document.getElementById('cli-tab-Claude')!.click();
    const selectedResults = document.querySelectorAll<HTMLElement>('#clis #providers article');
    expect(selectedResults[0]!.hidden).toBe(true);
    expect(selectedResults[1]!.hidden).toBe(false);
  });
  it('keeps selection errors visible beneath the dropdowns', () => {
    const error = 'Selected Codex executable is unavailable.';
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, active: { Codex: { id: 'cx', source: 'project', error } } } });
    expect(document.querySelector('.cli-selections + .cli-entry-error')!.textContent).toBe(error);
  });
  it('keeps CLI rows independently expandable across updates and collapses them when reopening Manage CLIs', () => {
    const executable = 'C:/cli/codex.exe';
    renderCLI(cliState);
    const row = (id: string) => document.querySelector<HTMLDetailsElement>(`details[data-cli-id="${id}"]`)!;
    const toggle = (id: string) => row(id).querySelector('summary')!.click();
    expect(row('cx').open).toBe(false);
    expect(row('cl').open).toBe(false);
    toggle('cx');
    expect(row('cx').open).toBe(true);
    expect(row('cl').open).toBe(false);
    toggle('cl');
    expect(row('cx').open).toBe(true);
    expect(row('cl').open).toBe(true);
    toggle('cl');
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, busy: true } });
    expect(row('cx').open).toBe(true);
    expect(row('cl').open).toBe(false);
    postMessage.mockClear();
    const button = row('cx').querySelector<HTMLButtonElement>('button.cli-path')!;
    expect(button.title).toBe(executable);
    expect(button.textContent).toBe(executable);
    expect(button.getAttribute('aria-label')).toBe(`Copy executable path: ${executable}`);
    button.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'copyCLIPath', value: executable });
    renderCLI(cliState, false);
    renderCLI(cliState);
    expect(row('cx').open).toBe(false);
    expect(row('cl').open).toBe(false);
  });
  it('requests the native Add wizard for the selected provider', () => {
    renderCLI(cliState); postMessage.mockClear();
    const codex = () => document.querySelector<HTMLElement>('.cli-group-actions[data-cli-provider="Codex"]')!;
    expect([...document.querySelectorAll('.cli-toolbar button.primary')].map(button => button.textContent)).toEqual(['Add', 'Add', 'Add', 'Add', 'Add']);
    expect([...codex().querySelectorAll('button')].map(button => button.textContent)).toEqual(['Scan', 'Check versions', 'Add']);
    codex().querySelector<HTMLButtonElement>('button.primary')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'cliAction', value: { provider: 'Codex', action: 'add', revision: 'cli1', project: '/project' } });
    expect(codex().querySelector('form')).toBeNull();
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, busy: true } });
    renderCLI(cliState);
    document.getElementById('cli-tab-Claude')!.click();
    const claude = document.querySelector<HTMLElement>('.cli-group-actions[data-cli-provider="Claude"]')!;
    claude.querySelector<HTMLButtonElement>('button.primary')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'cliAction', value: { provider: 'Claude', action: 'add', revision: 'cli1', project: '/project' } });
    renderCLI({ ...cliState, cliManager: { ...cliState.cliManager!, busy: true } });
    renderCLI(cliState);
  });
  it('replaces CLI entry details during editing and restores them on Cancel', () => {
    renderCLI(cliState); postMessage.mockClear();
    const row = document.querySelector<HTMLElement>('[data-cli-id="cx"]')!;
    row.querySelector('summary')!.click();
    [...row.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Edit')!.click();
    const editingRow = document.querySelector<HTMLDetailsElement>('[data-cli-id="cx"]')!;
    expect(editingRow.open).toBe(true);
    expect(editingRow.querySelector('summary')!.textContent).toContain('In use · Default · Enabled');
    expect(editingRow.querySelector('.cli-path')).toBeNull();
    expect([...editingRow.querySelectorAll('button')].map(button => button.textContent)).toEqual(['Save', 'Cancel']);
    const editName = document.querySelector<HTMLInputElement>('[data-cli-draft="cx:name"]')!; expect(editName.value).toBe('My Codex'); editName.value = 'Changed';
    document.querySelector<HTMLFormElement>('.cli-edit-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'cliAction', value: expect.objectContaining({ action: 'edit', id: 'cx', name: 'Changed', executable: 'C:/cli/codex.exe' }) });
    renderCLI({ ...cliState, error: 'Check failed' });
    expect(document.querySelector<HTMLInputElement>('[data-cli-draft="cx:name"]')!.value).toBe('Changed');
    [...document.querySelectorAll<HTMLButtonElement>('.cli-edit-form button')].find(button => button.textContent === 'Cancel')!.click();
    expect(document.querySelector('.cli-edit-form')).toBeNull();
    expect(document.querySelector('[data-cli-id="cx"] .cli-path')!.textContent).toBe('C:/cli/codex.exe');
    [...document.querySelectorAll<HTMLButtonElement>('[data-cli-id="cx"] button')].find(button => button.textContent === 'Edit')!.click();
    expect(document.querySelector<HTMLInputElement>('[data-cli-draft="cx:name"]')!.value).toBe('My Codex');
  });
  it('locks management during active runs and sends removal as a registry operation', () => {
    renderCLI({ ...cliState, chat: { requestId: 'r', provider: 'Codex', status: 'running', prompts: [] } });
    expect([...document.querySelectorAll<HTMLButtonElement>('#cli-manager button:not(.cli-path):not([role="tab"])')].every(button => button.disabled)).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('[data-cli-id="cx"] button.cli-path')!.disabled).toBe(false);
    renderCLI(cliState); postMessage.mockClear();
    document.querySelector<HTMLElement>('[data-cli-id="cl"] summary')!.click();
    [...document.querySelectorAll<HTMLButtonElement>('[data-cli-id="cl"] button')].find(button => button.textContent === 'Remove')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'cliAction', value: expect.objectContaining({ action: 'remove', provider: 'Claude', id: 'cl' }) });
  });
  it('restores a collapsed sidebar when the webview is recreated', async () => {
    getState.mockReturnValue({ sidebarCollapsed: true });
    await mountSettings();
    expect(document.body.dataset.sidebarCollapsed).toBe('true');
    expect(document.querySelector('#sidebar-toggle')!.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector<HTMLButtonElement>('[data-page="preferences"]')!.title).toBe('Preferences');
  });
  it('opens the themed date picker, selects a day by keyboard, and clears it', () => {
    render(); choose('filter-range', 'custom'); choose('filter-from', '2026-10-09');
    const input = document.querySelector<HTMLInputElement>('#filter-from')!;
    const trigger = input.parentElement!.querySelector<HTMLButtonElement>('.date-field-button')!;
    const key = (name: string) => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    trigger.click();
    expect(document.activeElement?.textContent).toBe('9');
    key('ArrowRight'); key('Enter');
    expect(input.value).toBe('2026-10-10');
    expect(document.activeElement).toBe(trigger);
    trigger.click(); key('Escape');
    expect(input.value).toBe('2026-10-10');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    trigger.click(); document.querySelector<HTMLButtonElement>('#date-picker .calendar-action')!.click();
    expect(input.value).toBe('');
    expect(document.querySelector('#date-picker')).toBeNull();
  });
  it('offers one Clean all for review data, with clearing pending review as an opt-in inside its preview', () => {
    const storage = { status: 'ready' as const, root: 'root', categories: [{ label: 'Review snapshots & tracking', bytes: 4096, files: 3 }], retainedReviews: [{ project: 'D:/project', files: 7, undo: 1, bytes: 4096 }] };
    render({ ...value, storage });
    expect(document.querySelector('#storage-categories')!.textContent).toContain('D:/project');
    expect(document.querySelector('#storage-categories')!.textContent).toContain('7 saved comparisons');
    expect(document.querySelector('#storage-totals')!.textContent).toContain('Unused snapshots');
    expect(document.querySelector('[data-review-cleanup]')).toBeNull();
    document.querySelector<HTMLButtonElement>('#review-clean-all')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'previewReviewCleanup', value: { scope: 'all' } });
    // The preview takes a full scan: a waiting box shows until it arrives.
    const wait = document.querySelector<HTMLElement>('#storage-preview-wait')!;
    expect(wait.hidden).toBe(false); expect(wait.textContent).toContain('Preparing cleanup preview');
    render({ ...value, storage: { ...storage, status: 'loading' } }); expect(wait.hidden).toBe(false);
    // An error left by an earlier preview does not end a new wait before its load starts.
    render({ ...value, storage: { ...storage, status: 'error', error: 'Nothing to clean up.' } }); expect(wait.hidden).toBe(true);
    document.querySelector<HTMLButtonElement>('#review-clean-all')!.click(); expect(wait.hidden).toBe(false);
    render({ ...value, storage: { ...storage, status: 'error', error: 'Nothing to clean up.' } }); expect(wait.hidden).toBe(false);
    render({ ...value, storage: { ...storage, status: 'loading' } }); expect(wait.hidden).toBe(false);
    const historyPlan = { token: 'review-only', createdAt: Date.now(), reviewScope: 'accepted' as const, histories: [], records: [], files: [], bytes: 0 };
    render({ ...value, storage: { ...storage, historyPlan } });
    expect(wait.hidden).toBe(true);
    expect(document.querySelector('#storage-history-plan-heading')!.textContent).toContain('Clean accepted');
    expect(document.querySelector('#storage-history-impact')!.textContent).toContain('Tracking baselines, pending review, checkpoints and Undo stay protected');
    expect(document.querySelector('#storage-history-plan-files')!.textContent).toContain('Nothing to clean');
    expect(document.querySelector<HTMLButtonElement>('#storage-history-delete')!.disabled).toBe(true);
    const histories = [{ id: 'track', projectId: 'one', project: 'project', label: 'Baseline', kind: 'tracking' as const, count: 0, bytes: 1024, reclaimable: 1024, createdAt: 1, updatedAt: 2 }];
    render({ ...value, storage: { ...storage, historyPlan: { ...historyPlan, token: 'all', reviewScope: 'all', histories, records: [{ relative: 'reviews/one.json', digest: 'one', ids: [] }] } } });
    expect(document.querySelector('#storage-history-plan-heading')!.textContent).toBe('Clean all review snapshots & tracking');
    expect(document.querySelector('#storage-history-impact')!.textContent).toContain('Change tracking stops in 1 project');
    expect(document.querySelector('#storage-history-impact')!.textContent).toContain('Pending review and its revert Undo stay protected');
    const eligibleAt = Date.now() + 600_000;
    render({ ...value, storage: { ...storage, historyPlan: { ...historyPlan, token: 'recent', reviewScope: 'all', histories, records: [], recentSnapshots: { count: 1, eligibleAt } } } });
    expect(document.querySelector('#storage-history-impact')!.textContent).toContain('1 recent snapshot');
    expect(document.querySelector('#storage-history-impact')!.textContent).toContain('at least 10 minutes, including with Clean all');
    expect(document.querySelector('#storage-history-impact')!.textContent).toContain(new Date(eligibleAt).toLocaleTimeString());
    render({ ...value, storage: { ...storage, historyPlan: { ...historyPlan, token: 'all', reviewScope: 'all', histories, records: [{ relative: 'reviews/one.json', digest: 'one', ids: [] }] } } });
    const discard = document.querySelector<HTMLInputElement>('#storage-history-discard-box')!;
    expect(document.querySelector<HTMLElement>('#storage-history-discard')!.hidden).toBe(false); expect(discard.checked).toBe(false);
    expect(document.querySelector('#storage-history-discard')!.textContent).toContain('7 saved comparisons in 1 project');
    discard.checked = true; discard.dispatchEvent(new Event('change'));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'previewReviewCleanup', value: { scope: 'discard' } });
    // While the new preview is prepared the old plan is still in state: the choice stays and deletion waits.
    render({ ...value, storage: { ...storage, status: 'loading', historyPlan: { ...historyPlan, token: 'all', reviewScope: 'all', histories, records: [{ relative: 'reviews/one.json', digest: 'one', ids: [] }] } } });
    expect(discard.checked).toBe(true); expect(document.querySelector('#storage-history-discard')!.textContent).toContain('Updating preview');
    expect(document.querySelector<HTMLButtonElement>('#storage-history-delete')!.disabled).toBe(true);
    render({ ...value, storage: { ...storage, historyPlan: { ...historyPlan, token: 'all-again', reviewScope: 'all', histories, records: [{ relative: 'reviews/one.json', digest: 'one', ids: [] }] } } });
    expect(discard.checked).toBe(false);
    document.querySelector<HTMLButtonElement>('#storage-history-delete')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'deleteHistory', value: { token: 'all-again' } });
    expect(document.querySelector<HTMLButtonElement>('#review-clean-all')!.disabled).toBe(true);
    render({ ...value, storage: { ...storage, historyPlan: { ...historyPlan, token: 'discard', reviewScope: 'discard', discardedReviews: [{ project: 'D:/project', files: 7, undo: 1 }] } } });
    expect(document.querySelector('#storage-history-plan-heading')!.textContent).toBe('Clear saved review data');
    expect(document.querySelector<HTMLInputElement>('#storage-history-discard-box')!.checked).toBe(true);
    expect(document.querySelector('#storage-history-impact')!.textContent).toContain('These changes can no longer be reverted from Review');
    expect(document.querySelector('#storage-history-plan-groups')!.textContent).toContain('D:/project · 7 saved comparisons');
  });
  it('shows extension data warnings and opens extension cleanup without scanning native chats', () => {
    render({ ...value, extensionStorage: { status: 'ready', total: 2 * 1024 ** 3, warningBytes: 1024 ** 3, files: 400 } });
    const health = document.querySelector<HTMLElement>('#extension-storage-health')!;
    expect(health.hidden).toBe(false); expect(health.dataset.level).toBe('warning'); expect(health.textContent).toContain('2 GB');
    postMessage.mockClear();
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'page', page: 'storage', storagePage: 'unused' } }));
    expect(document.querySelector<HTMLElement>('#storage-unused-page')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('#storage-conversations-page')!.hidden).toBe(true);
    expect(postMessage.mock.calls.some(([request]) => request.type === 'scanConversations')).toBe(false);
    health.querySelector('button')!.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'storage', value: undefined });
  });
  it('sorts by last message, filters before local midnight and deletes all matches beyond the visible page once', () => {
    const before = new Date('2025-04-01T00:00:00').getTime();
    const conversations = Array.from({ length: 105 }, (_, index) => ({ key: `Codex:${index}`, id: String(index), provider: 'Codex' as const,
      title: `Chat ${index}`, project: '/repo', archived: false, updatedAt: Date.now() - 86400000,
      lastMessageAt: before - (index + 1) * 86400000, bytes: index + 100, files: [] }));
    conversations.push({ ...conversations[0]!, key: 'Codex:boundary', id: 'boundary', lastMessageAt: before });
    const fixture = { ...value, conversationCleanup: { status: 'ready' as const, roots: { Codex: '/codex', Claude: '/claude' }, conversations } };
    render(fixture); choose('native-history-before', '2025-04-01');
    const keys = () => [...document.querySelectorAll<HTMLInputElement>('#native-history-list input')].map(input => input.dataset.nativeKey);
    expect(keys()).toHaveLength(100); expect(keys()[0]).toBe('Codex:104'); expect(keys()).not.toContain('Codex:boundary');
    expect((document.querySelector('#native-history-age') as HTMLSelectElement).value).toBe('0');
    expect(document.querySelector('#native-history-delete-matching')!.textContent).toBe('Delete all matching (105)');
    render({ ...fixture, conversationCleanup: { ...fixture.conversationCleanup, dates: { done: 1, total: 4 } } });
    expect(document.querySelector('#native-history-delete-matching')!.textContent).toBe('Delete all matching (105+)');
    render(fixture);
    expect(document.querySelector('.native-row-date')!.getAttribute('title')).toContain('Last message:');
    document.querySelector<HTMLButtonElement>('#native-history-sort')!.click(); expect(keys()[0]).toBe('Codex:0');
    document.querySelector<HTMLButtonElement>('#native-history-delete-matching')!.click();
    const request = postMessage.mock.lastCall![0];
    expect(request).toEqual({ type: 'deleteConversations', value: { filter: { before } } });
    const count = postMessage.mock.calls.length;
    document.querySelector<HTMLButtonElement>('#native-history-delete-matching')!.click(); expect(postMessage).toHaveBeenCalledTimes(count);
    render({ ...fixture, conversationCleanup: { ...fixture.conversationCleanup, status: 'error', error: 'Locked' } });
    expect(document.querySelector('#native-history-errors')!.textContent).toContain('Locked');
  });
  it('loads more conversation rows near the scroll bottom and resets the batch when filtering', () => {
    const old = Date.now() - 60 * 86400000;
    const conversations = Array.from({ length: 115 }, (_, index) => ({ key: `Codex:${index}`, id: String(index), provider: 'Codex' as const,
      title: `Chat ${index}`, project: '/repo', archived: false, updatedAt: old + index, bytes: 100, files: [] }));
    const conversationCleanup = { status: 'ready' as const, roots: { Codex: '/codex', Claude: '/claude' }, conversations };
    render({ ...value, conversationCleanup });
    const list = document.querySelector<HTMLElement>('#native-history-list')!;
    Object.defineProperties(list, { clientHeight: { value: 500 }, scrollHeight: { configurable: true, value: 6000 } });
    const scroll = (top: number) => { list.scrollTop = top; list.dispatchEvent(new Event('scroll')); };
    const count = () => list.querySelectorAll('input').length;
    expect(document.querySelector('#native-history-more')).toBeNull();
    expect(count()).toBe(100);
    list.querySelector<HTMLInputElement>('input')!.click();
    scroll(5000); expect(count()).toBe(100);
    render({ ...value, conversationCleanup: { ...conversationCleanup, status: 'loading' } });
    scroll(5400); expect(count()).toBe(100);
    render({ ...value, conversationCleanup });
    scroll(5400); expect(count()).toBe(110);
    expect(list.scrollTop).toBe(5400);
    expect(list.querySelector<HTMLInputElement>('input')!.checked).toBe(true);
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 12000 });
    scroll(5400); expect(count()).toBe(110);
    scroll(11400); expect(count()).toBe(115);
    scroll(11500); expect(count()).toBe(115);
    choose('native-history-provider', 'Codex'); expect(count()).toBe(100);
    expect(list.querySelector<HTMLInputElement>('input')!.checked).toBe(false);
  });
  it('follows a deletion in a result dialog from date reading to the kept and deleted lists', () => {
    const old = Date.now() - 60 * 86400000;
    const conversations = [{ key: 'Codex:a', id: 'a', provider: 'Codex' as const, title: 'Old chat', project: '/repo', archived: false, updatedAt: old, bytes: 2048, files: [] }];
    const base = { status: 'ready' as const, roots: { Codex: '/codex', Claude: '/claude' }, conversations };
    render({ ...value, conversationCleanup: base });
    choose('native-history-provider', 'Codex'); document.querySelector<HTMLButtonElement>('#native-history-delete-matching')!.click();
    expect(postMessage.mock.lastCall![0].value.filter).toMatchObject({ provider: 'Codex', before: expect.any(Number) });
    const dialog = document.querySelector<HTMLDialogElement>('#native-cleanup-dialog')!;
    expect(dialog.open).toBe(true); expect(document.querySelector('#native-cleanup-scope')!.textContent).toBe('All matching · Codex · last message 30+ days ago');
    render({ ...value, conversationCleanup: { ...base, status: 'cleaning', runId: 'cleanup-1' } });
    const coverage = document.querySelector('#usage-coverage details');
    const tick = (progress: object, runId = 'cleanup-1') => window.dispatchEvent(new MessageEvent('message', { data: { type: 'conversationCleanupProgress', progress, runId } }));
    tick({ dates: { done: 3, total: 10 } });
    expect(document.querySelector('#native-cleanup-summary')!.textContent).toContain('Reading message dates · 3 / 10');
    tick({ done: 9, total: 9 }, 'previous-run');
    expect(document.querySelector('#native-cleanup-summary')!.textContent).toContain('Reading message dates · 3 / 10');
    tick({ done: 1, total: 2 });
    expect(document.querySelector('#native-cleanup-summary')!.textContent).toContain('Deleting conversations · 1 / 2');
    expect(document.querySelector('#usage-coverage details')).toBe(coverage);
    expect(document.querySelector('#native-cleanup-close')!.textContent).toBe('Hide');
    render({ ...value, conversationCleanup: { ...base, conversations: [], result: { removed: ['Codex:a'], bytes: 2048, skipped: [], failures: [], titles: { 'Codex:a': 'Old chat' },
      kept: [{ key: 'Codex:b', title: 'Parent chat', reason: 'Has subagent history newer than the cutoff.' }] } } });
    expect(document.querySelector('#native-cleanup-title')!.textContent).toBe('Cleanup complete');
    expect(document.querySelector('#native-cleanup-summary')!.textContent).toBe('Deleted 1 conversation and freed 2.0 KB. Their token counts stay in the usage dashboard. 1 conversation kept.');
    expect(document.querySelector('[data-kind="kept"]')!.textContent).toContain('Parent chatHas subagent history newer');
    expect(document.querySelector('[data-kind="removed"]')!.textContent).toContain('Old chat');
    expect(dialog.dataset.status).toBe('warning'); expect(document.querySelector('#native-cleanup-close')!.textContent).toBe('Done');
    document.querySelector<HTMLButtonElement>('#native-cleanup-close')!.click(); expect(dialog.open).toBe(false);
  });
  it('filters and deletes by local calendar year, listing years with counts', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 1, 15, 12).getTime());
    const at = (date: string) => new Date(`${date}T12:00:00`).getTime();
    const conversations = [['a', '2024-06-01'], ['b', '2025-01-01'], ['c', '2025-12-31'], ['d', '2023-03-03']].map(([id, date]) => ({ key: `Codex:${id}`, id: id!, provider: 'Codex' as const,
      title: `Chat ${id}`, project: '/repo', archived: false, updatedAt: at(date!), lastMessageAt: at(date!), bytes: 100, files: [] }));
    render({ ...value, conversationCleanup: { status: 'ready', roots: { Codex: '/codex', Claude: '/claude' }, conversations } });
    const year = document.querySelector<HTMLSelectElement>('#native-history-year')!;
    expect([...year.options].map(option => option.textContent)).toEqual(['All years', '2025 (2)', '2024 (1)', '2023 (1)']);
    choose('native-history-year', '2025');
    expect([...document.querySelectorAll<HTMLInputElement>('#native-history-list input')].map(input => input.dataset.nativeKey)).toEqual(['Codex:b', 'Codex:c']);
    expect(document.querySelector('[data-native-preset="old"]')!.getAttribute('aria-pressed')).toBe('true');
    document.querySelector<HTMLButtonElement>('#native-history-delete-matching')!.click();
    expect(postMessage.mock.lastCall![0].value.filter).toEqual({ after: new Date(2025, 0, 1).getTime(), before: new Date(2026, 0, 1).getTime() });
    expect(document.querySelector('#native-cleanup-scope')!.textContent).toBe('All matching · both agents · last message 30+ days ago · year 2025');
    render({ ...value, conversationCleanup: { status: 'cleaning', roots: { Codex: '/codex', Claude: '/claude' }, conversations } });
    render({ ...value, conversationCleanup: { status: 'ready', roots: { Codex: '/codex', Claude: '/claude' }, conversations: conversations.filter(row => !row.key.match(/[bc]$/)) } });
    expect([...year.options].map(option => option.textContent)).toEqual(['All years', '2025 (0)', '2024 (1)', '2023 (1)']); expect(year.value).toBe('2025');
    document.querySelector<HTMLButtonElement>('[data-native-preset="all"]')!.click(); expect(year.value).toBe('');
  });
  it('shift-selects and clears native conversation ranges in either direction, skipping protected rows', () => {
    const conversations = Array.from({ length: 6 }, (_, index) => ({ key: `Codex:${index}`, id: String(index), provider: 'Codex' as const, title: `Chat ${index}`, project: '/repo', archived: false,
      updatedAt: Date.now() - 60 * 86400000, bytes: 100, files: [], ...(index === 1 ? { blocked: 'Open conversation' } : {}) }));
    const fixture = { ...value, conversationCleanup: { status: 'ready' as const, roots: { Codex: '/codex', Claude: '/claude' }, conversations } };
    const click = (index: number, shift = false) => document.querySelectorAll<HTMLInputElement>('#native-history-list input')[index]!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: shift }));
    const selected = () => [...document.querySelectorAll<HTMLInputElement>('#native-history-list input')].filter(input => input.checked).map(input => input.dataset.nativeKey);
    render(fixture); click(5); click(0);
    render({ ...fixture, conversationCleanup: { ...fixture.conversationCleanup, conversations: conversations.map(row => ({ ...row, title: `${row.title} renamed` })) } });
    click(3, true); expect(selected()).toEqual(['Codex:0', 'Codex:2', 'Codex:3', 'Codex:5']);
    click(2, true); expect(selected()).toEqual(['Codex:3', 'Codex:5']);
    document.querySelector<HTMLButtonElement>('#native-history-clear')!.click(); click(4); click(0, true);
    expect(selected()).toEqual(['Codex:0', 'Codex:2', 'Codex:3', 'Codex:4']);
    expect(document.querySelector<HTMLInputElement>('#native-history-list input:disabled')!.checked).toBe(false);
    document.querySelector<HTMLButtonElement>('#native-history-preview')!.click();
    expect(postMessage.mock.lastCall![0].value.keys.sort()).toEqual(['Codex:0', 'Codex:2', 'Codex:3', 'Codex:4']);
  });
  it('resets range anchors on filter and clear actions and never includes filtered-out conversations', () => {
    const conversations = Array.from({ length: 5 }, (_, index) => ({ key: `${index === 2 ? 'Claude' : 'Codex'}:${index}`, id: String(index), provider: index === 2 ? 'Claude' as const : 'Codex' as const,
      title: `Chat ${index}`, project: '/repo', archived: false, updatedAt: Date.now() - 60 * 86400000, bytes: 100, files: [] }));
    render({ ...value, conversationCleanup: { status: 'ready', roots: { Codex: '/codex', Claude: '/claude' }, conversations } });
    const click = (index: number, shift = false) => document.querySelectorAll<HTMLInputElement>('#native-history-list input')[index]!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: shift }));
    const selected = () => [...document.querySelectorAll<HTMLInputElement>('#native-history-list input')].filter(input => input.checked).map(input => input.dataset.nativeKey);
    click(0); choose('native-history-provider', 'Codex'); click(3, true);
    expect(selected()).toEqual(['Codex:4']);
    click(0, true); expect(selected()).toEqual(['Codex:0', 'Codex:1', 'Codex:3', 'Codex:4']);
    document.querySelector<HTMLButtonElement>('#native-history-clear')!.click(); click(2, true);
    expect(selected()).toEqual(['Codex:3']);
  });
  it('supports shift-clicking restore history labels with the same range behavior', () => {
    const histories = Array.from({ length: 4 }, (_, index) => ({ id: `history-${index}`, projectId: 'repo', project: '/repo', label: `Restore ${index}`, kind: 'checkpoints' as const,
      count: 1, bytes: 100, reclaimable: 100, createdAt: 1, updatedAt: 2 }));
    render({ ...value, storage: { status: 'ready', root: '/extension', histories } });
    const click = (index: number, shift = false) => document.querySelectorAll<HTMLLabelElement>('#storage-histories label')[index]!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: shift }));
    const selected = () => [...document.querySelectorAll<HTMLInputElement>('#storage-histories input')].filter(input => input.checked).map(input => input.dataset.historyId);
    click(0); click(3, true); expect(selected()).toEqual(['history-0', 'history-1', 'history-2', 'history-3']);
    click(1, true); expect(selected()).toEqual(['history-2', 'history-3']);
    document.querySelector<HTMLButtonElement>('#storage-history-preview')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'previewHistoryDeletion', value: { ids: ['history-2', 'history-3'] } });
  });
  it('warns about incomplete snapshots while keeping cleanup and damaged history selection available', () => {
    const storage = { status: 'ready' as const, root: '/extension', missingBlobs: 2, cleanable: { files: 3, bytes: 100 }, histories: [{
      id: 'damaged', projectId: 'repo', project: '/repo', label: 'Incomplete checkpoint', kind: 'checkpoints' as const,
      count: 1, bytes: 50, reclaimable: 50, createdAt: 1, updatedAt: 2, missingFiles: 2,
    }] };
    render({ ...value, storage });
    const warning = document.querySelector<HTMLElement>('#storage-warning')!;
    expect(warning.hidden).toBe(false); expect(warning.textContent).toContain('2 saved snapshot files already missing');
    expect(document.querySelector<HTMLElement>('#storage-error')!.hidden).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('#storage-preview')!.disabled).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('#storage-clean-all')!.disabled).toBe(false);
    expect(document.querySelector('#storage-histories')!.textContent).toContain('Incomplete history · 2 snapshot files missing');
    document.querySelector<HTMLInputElement>('#storage-histories input')!.click();
    document.querySelector<HTMLButtonElement>('#storage-history-preview')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'previewHistoryDeletion', value: { ids: ['damaged'] } });
    render({ ...value, storage: { ...storage, missingBlobs: 0 } }); expect(warning.hidden).toBe(true);
  });
  it('lists each kind of saved data with who decides its removal, and sends the cleanup actions', () => {
    const categories = [{ label: 'Review snapshots & tracking', bytes: 96 * 1024 ** 2, files: 840 }, { label: 'Message checkpoints & Undo', bytes: 1024 ** 2, files: 12 }, { label: 'Chat attachments', bytes: 28 * 1024 ** 2, files: 18 }, { label: 'Usage & account evidence', bytes: 3 * 1024 ** 2, files: 24 }, { label: 'Preferences & other data', bytes: 300 * 1024 ** 2, files: 2900 }];
    const stats = { files: 700, bytes: 30 * 1024 ** 2, compressedFiles: 0, compressedBytes: 0, retainedFiles: 3, retainedBytes: 1024 ** 2 };
    render({ ...value, storage: { status: 'ready', root: 'root', categories, cleanable: { bytes: 12 * 1024 ** 2, files: 2 } }, autoClean: { enabled: true, running: false, total: { bytes: 5 * 1024 ** 3, conversations: 0, files: 7000, runs: 2, lastAt: Date.now() - 120000, lastBytes: 1024 } },
      tokenHistory: { stats }, data: { ...value.data!, retained: { conversations: 3, tokens: 1000 } } });
    const row = (key: string) => document.querySelector<HTMLElement>(`[data-policy="${key}"]`)!;
    expect([...document.querySelectorAll('[data-policy]')].map(item => (item as HTMLElement).dataset.policy)).toEqual(['review', 'restore', 'tokens', 'attachments', 'other']);
    expect(row('review').textContent).toContain('Cleaned automatically'); expect(row('review').textContent).toContain('12.0 MB unused right now'); expect(row('review').textContent).toContain('5.00 GB cleaned automatically so far');
    expect(row('restore').textContent).toContain('You decide'); expect(row('tokens').textContent).toContain('Never deleted automatically'); expect(row('attachments').textContent).toContain('Always kept');
    expect(row('tokens').textContent).toContain('3 conversations kept after the chat was deleted');
    expect(row('other').textContent).toContain('273.0 MB');
    const toggle = document.querySelector<HTMLInputElement>('#autoclean-toggle')!; expect(toggle.checked).toBe(true);
    toggle.checked = false; toggle.dispatchEvent(new Event('change')); expect(postMessage).toHaveBeenLastCalledWith({ type: 'setAutoCleanReview', value: { enabled: false } });
    for (const [id, message] of [['autoclean-now', { type: 'autoCleanNow' }], ['review-clean-all', { type: 'previewReviewCleanup', value: { scope: 'all' } }], ['token-compress', { type: 'compressTokenHistory' }], ['token-purge', { type: 'purgeRetainedUsage' }]] as const) {
      document.querySelector<HTMLButtonElement>(`#${id}`)!.click(); expect(postMessage).toHaveBeenLastCalledWith(message);
    }
    render({ ...value, storage: { status: 'ready', root: 'root', categories, total: 2 * 1024 ** 3 }, storageLimit: { bytes: 5 * 1024 ** 3, running: false, total: { bytes: 1024 ** 3, conversations: 0, files: 40, runs: 1, lastAt: Date.now() - 60000 } } });
    expect(row('restore').textContent).toContain('Oldest removed above 5.00 GB'); expect(row('restore').textContent).toContain('uses 2.00 GB of 5.00 GB'); expect(row('restore').textContent).toContain('1.00 GB removed to stay under the limit');
    const limit = document.querySelector<HTMLInputElement>('#storage-limit')!; expect(limit.value).toBe('5');
    limit.value = '2.5'; limit.dispatchEvent(new Event('change')); expect(postMessage).toHaveBeenLastCalledWith({ type: 'setStorageLimit', value: { gigabytes: 2.5 } });
    render({ ...value, storage: { status: 'ready', root: 'root', categories }, storageLimit: { bytes: 5 * 1024 ** 3, running: false, total: { bytes: 0, conversations: 0, files: 0, runs: 0 }, blocked: true } });
    expect(row('restore').textContent).toContain('Limit not met');
    document.querySelector<HTMLButtonElement>('#data-restore')!.click();
    expect((document.querySelector('#storage-restore-page') as HTMLElement).hidden).toBe(false);
    document.querySelector<HTMLButtonElement>('[data-storage-page="unused"]')!.click();
    render({ ...value, storage: { status: 'ready', root: 'root', categories }, autoClean: { enabled: false, running: false, total: { bytes: 0, conversations: 0, files: 0, runs: 0 } }, tokenHistory: { stats: { ...stats, compressedFiles: 700 } } });
    expect(row('review').textContent).toContain('Automatic cleanup off');
    expect(document.querySelector<HTMLButtonElement>('#token-compress')!.disabled).toBe(true);
    expect(document.querySelector('#token-purge')).toBeNull();
  });
  it('chooses CLI caches by profile, keeps trash opt-in and drops stale selections', () => {
    const profile = { id: 'personal', provider: 'Claude' as const, label: 'Personal', createdAt: 1 };
    const catalog = { profileId: profile.id, kind: 'modelCatalog' as const, label: 'Model catalog', bytes: 1024, files: 1, available: 1024, availableFiles: 1, key: 'cache' };
    const storage = { status: 'ready' as const, root: 'test', categories: [
      { label: 'CLI cache & tools', bytes: 4096, files: 4 }, { label: 'Account staging', bytes: 1024, files: 1 },
    ], cliData: [catalog,
      { ...catalog, kind: 'trash' as const, label: 'Deleted skills', key: 'trash', bytes: 2048, files: 2 },
      { ...catalog, profileId: 'other', kind: 'plugins' as const, label: 'Installed plugins', key: undefined, available: 0, availableFiles: 0 },
    ] };
    const dashboard = { ...value, managedAccounts: [profile], storage };
    render(dashboard);
    const panel = () => document.querySelector<HTMLDetailsElement>('#cli-storage')!;
    const clear = () => document.querySelector<HTMLButtonElement>('#cli-cache-clear')!;
    panel().open = true;
    expect(panel().textContent).toContain('Claude Code · Personal');
    expect(panel().textContent).toContain('Installed plugins');
    expect(panel().querySelectorAll('input')).toHaveLength(2);
    expect(clear().disabled).toBe(true);
    document.querySelector<HTMLButtonElement>('#cli-cache-select')!.click();
    clear().click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'clearCliCaches', value: { keys: ['cache'] } });
    render({ ...dashboard, accountsRefreshing: true });
    expect(panel().open).toBe(true); expect(clear().disabled).toBe(true);
    render(dashboard);
    panel().querySelector<HTMLInputElement>('input[value=trash]')!.click();
    clear().click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'clearCliCaches', value: { keys: ['trash', 'cache'] } });
    render({ ...dashboard, storage: { ...storage, cliData: [{ ...catalog, key: 'changed' }], cliResult: { bytes: 1024, removed: 1, skipped: 1, failed: 0 } } });
    expect(clear().disabled).toBe(true);
    expect(document.querySelector('[data-policy=cli]')!.textContent).toContain('1 kept because the selection changed');
    expect(document.querySelector('[data-policy=other]')!.textContent).toContain('Account staging');
  });
  it('shows storage errors and Refresh on the Restore history tab, and says when automatic cleanup is blocked', () => {
    render({ ...value, storage: { status: 'error', root: 'root', error: 'Saved history changed. Preview deletion again.' } });
    document.querySelector<HTMLButtonElement>('[data-page="storage"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-storage-page="restore"]')!.click();
    const visible = (id: string) => { for (let node: HTMLElement | null = document.getElementById(id); node; node = node.parentElement) if (node.hidden) return false; return true; };
    expect(visible('storage-error')).toBe(true); expect(document.querySelector('#storage-error')!.textContent).toContain('Saved history changed');
    expect(visible('storage-refresh')).toBe(true); expect(visible('storage-clean-all')).toBe(true); expect(visible('data-policies')).toBe(false);
    const refresh = document.querySelector<HTMLButtonElement>('.storage-toolbar #storage-refresh')!;
    expect(document.querySelector('.storage-toolbar #storage-clean-all')!.textContent).toBe('Cleanup');
    refresh.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'storage' });
    document.querySelector<HTMLButtonElement>('[data-storage-page="conversations"]')!.click();
    expect(visible('storage-refresh')).toBe(true); expect(visible('storage-clean-all')).toBe(false);
    refresh.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'scanConversations' });
    document.querySelector<HTMLButtonElement>('[data-storage-page="unused"]')!.click();
    expect(visible('storage-clean-all')).toBe(true);
    refresh.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'storage' });
    render({ ...value, storage: { status: 'ready', root: 'root', categories: [] }, autoClean: { enabled: true, running: false, total: { bytes: 0, conversations: 0, files: 0, runs: 0 }, error: 'Snapshot storage is still in use.' } });
    const review = document.querySelector<HTMLElement>('[data-policy="review"]')!;
    expect(review.textContent).toContain('Cleanup blocked'); expect(review.textContent).not.toContain('Cleaned automatically'); expect(review.textContent).toContain('could not finish: Snapshot storage is still in use.');
  });
  it('suggests an antivirus exclusion on Windows, sends its actions and collapses once acknowledged', () => {
    render(value);
    const tip = document.querySelector<HTMLDetailsElement>('#antivirus-tip')!;
    expect(tip.hidden).toBe(true);
    render({ ...value, antivirusTip: { path: 'C:\\data\\agent-tandem', dismissed: false } });
    expect(tip.hidden).toBe(false); expect(tip.open).toBe(true);
    expect(document.querySelector('#antivirus-tip-path')!.textContent).toBe('C:\\data\\agent-tandem');
    for (const [id, action] of [['antivirus-copy-path', 'copyPath'], ['antivirus-copy-command', 'copyCommand'], ['antivirus-open', 'openSecurity'], ['antivirus-dismiss', 'dismiss']]) {
      document.querySelector<HTMLButtonElement>(`#${id}`)!.click();
      expect(postMessage).toHaveBeenLastCalledWith({ type: 'antivirusTip', value: { action } });
    }
    tip.open = false; render({ ...value, antivirusTip: { path: 'C:\\data\\agent-tandem', dismissed: false }, accountsBusy: true });
    expect(tip.open).toBe(false);
    render({ ...value, antivirusTip: { path: 'C:\\data\\agent-tandem', dismissed: true } });
    expect(tip.open).toBe(false); expect(document.querySelector<HTMLButtonElement>('#antivirus-dismiss')!.hidden).toBe(true);
    render(value); expect(tip.hidden).toBe(true);
  });
  it('opens conversation cleanup first, scans once and keeps restore history and unused files in separate views', () => {
    render(value); postMessage.mockClear();
    document.querySelector<HTMLButtonElement>('[data-page="storage"]')!.click();
    expect((document.querySelector('#storage-conversations-page') as HTMLElement).hidden).toBe(false);
    expect((document.querySelector('#storage-restore-page') as HTMLElement).hidden).toBe(true);
    expect((document.querySelector('#storage-extension-summary') as HTMLElement).hidden).toBe(true);
    expect(postMessage.mock.calls.filter(([message]) => message.type === 'scanConversations')).toHaveLength(1);
    render({ ...value, accountsBusy: true });
    expect(postMessage.mock.calls.filter(([message]) => message.type === 'scanConversations')).toHaveLength(1);
    document.querySelector<HTMLButtonElement>('[data-storage-page="restore"]')!.click();
    expect((document.querySelector('#storage-conversations-page') as HTMLElement).hidden).toBe(true);
    expect((document.querySelector('#storage-restore-page') as HTMLElement).hidden).toBe(false);
    // Status, errors and Refresh serve Restore history; the policy list is Extension data only.
    expect((document.querySelector('#storage-extension-summary') as HTMLElement).hidden).toBe(false);
    expect((document.querySelector('#data-app') as HTMLElement).hidden).toBe(true);
    document.querySelector<HTMLButtonElement>('[data-storage-page="unused"]')!.click();
    expect((document.querySelector('#storage-extension-summary') as HTMLElement).hidden).toBe(false);
    expect((document.querySelector('#data-app') as HTMLElement).hidden).toBe(false);
    expect((document.querySelector('#storage-unused-page') as HTMLElement).hidden).toBe(false);
    expect((document.querySelector('#storage-restore-page') as HTMLElement).hidden).toBe(true);
  });
  it('offers archive and age presets and preserves conversation checkboxes across unrelated updates', () => {
    const row = { key: 'Codex:old', id: 'old', provider: 'Codex' as const, title: 'Old archived chat', project: '/repo', archived: true, updatedAt: Date.now() - 45 * 86400000, bytes: 100, files: [] };
    const conversationCleanup: NonNullable<UsageDashboardState['conversationCleanup']> = { status: 'ready', roots: { Codex: '/codex', Claude: '/claude' }, conversations: [row, { ...row, key: 'Codex:recent', id: 'recent', title: 'Recent chat', archived: false, updatedAt: Date.now() - 86400000 }] };
    render({ ...value, conversationCleanup });
    const checkbox = document.querySelector<HTMLInputElement>('#native-history-list input')!; checkbox.click();
    const selected = document.querySelector<HTMLInputElement>('#native-history-list input')!;
    render({ ...value, conversationCleanup, accountsBusy: true });
    expect(document.querySelector('#native-history-list input')).toBe(selected);
    expect(selected.checked).toBe(true); expect(document.querySelector('#native-history-selection')!.textContent).toBe('1 conversation selected');
    document.querySelector<HTMLButtonElement>('[data-native-preset="all"]')!.click();
    expect(document.querySelectorAll('#native-history-list input')).toHaveLength(2);
    document.querySelector<HTMLButtonElement>('[data-native-preset="archived"]')!.click();
    expect(document.querySelectorAll('#native-history-list input')).toHaveLength(1);
    expect(document.querySelector('[data-native-preset="archived"]')!.getAttribute('aria-pressed')).toBe('true');
  });
  it('deletes selected native history immediately, keeps protected sessions disabled and supports legacy preview tokens', () => {
    const old = Date.now() - 60 * 86400000;
    const conversationCleanup: NonNullable<UsageDashboardState['conversationCleanup']> = { status: 'ready', roots: { Codex: '/codex', Claude: '/claude' }, conversations: [
      { key: 'Codex:old', id: 'old', provider: 'Codex', title: 'Archived cleanup', project: '/repo', archived: true, updatedAt: old, bytes: 100, files: [] },
      { key: 'Claude:old', id: 'old', provider: 'Claude', title: 'Claude history', project: '/other', archived: false, updatedAt: old, bytes: 200, files: [] },
      { key: 'Codex:protected', id: 'protected', provider: 'Codex', title: 'Open history', project: '/repo', archived: false, updatedAt: old, bytes: 300, files: [], blocked: 'Open conversation' },
    ] };
    render({ ...value, conversationCleanup });
    document.querySelector<HTMLButtonElement>('#native-history-select')!.click();
    expect(document.querySelector('#native-history-status')!.textContent).toContain('2 selected');
    choose('native-history-archive', 'archived');
    expect(document.querySelectorAll('#native-history-list input')).toHaveLength(1);
    document.querySelector<HTMLButtonElement>('#native-history-select')!.click(); document.querySelector<HTMLButtonElement>('#native-history-preview')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'deleteConversations', value: { keys: ['Codex:old'], before: expect.any(Number) } });
    expect(postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'previewConversationCleanup' }));
    render({ ...value, conversationCleanup: { ...conversationCleanup, status: 'cleaning' } });
    render({ ...value, conversationCleanup: { ...conversationCleanup, plan: { token: 'approved', createdAt: Date.now(), conversations: [conversationCleanup.conversations![0]!], bytes: 100 } } });
    expect((document.querySelector('#native-history-plan') as HTMLElement).hidden).toBe(false);
    expect((document.querySelector('#native-history-archive') as HTMLSelectElement).disabled).toBe(true);
    document.querySelector<HTMLButtonElement>('#native-history-delete')!.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'deleteConversations', value: { token: 'approved' } });
    render({ ...value, conversationCleanup: { ...conversationCleanup, status: 'cleaning', done: 1, total: 2 } });
    expect(document.querySelector('#native-history-status')!.textContent).toContain('1 / 2');
    expect((document.querySelector('#native-history-delete') as HTMLButtonElement).disabled).toBe(true);
  });
  it('opens a reviewable date scope for unknown external Claude history in the all-time view', () => {
    const account = usageAccount('Claude', { signedIn: true, email: 'claude@test.invalid', method: 'Claude account' })!;
    render({ ...value, accounts: { Claude: { status: 'ready', account: { signedIn: true, email: account.email, method: account.method } } }, data: { ...value.data!, days: [
      row('2026-10-01', 'Claude', 'sonnet', 100), row('2026-10-14', 'Claude', 'sonnet', 200), row('2026-09-01', 'Codex', 'codex', 999),
    ] } });
    choose('filter-range', 'all');
    const unknown = [...document.querySelectorAll<HTMLElement>('#account-groups .account-group')].find(item => item.dataset.provider === 'Claude' && item.textContent?.includes('Unknown account'))!;
    expect(unknown.textContent).toContain('Claude transcripts without account identity');
    [...unknown.querySelectorAll('button')].find(button => button.textContent === 'Assign history')!.click();
    expect(document.querySelector<HTMLDialogElement>('#attribution-dialog')!.open).toBe(true);
    expect((document.querySelector('#attribution-from') as HTMLInputElement).value).toBe('2026-10-01');
    expect((document.querySelector('#attribution-to') as HTMLInputElement).value).toBe('2026-10-14');
    const accountTrigger = document.querySelector<HTMLButtonElement>('#attribution-account-trigger')!;
    const accountMenu = document.getElementById('attribution-account-options')!;
    expect(document.activeElement).toBe(accountTrigger);
    accountTrigger.click();
    accountMenu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(accountMenu.hidden).toBe(true);
    expect(document.querySelector<HTMLDialogElement>('#attribution-dialog')!.open).toBe(true);
    accountTrigger.click();
    [...accountMenu.querySelectorAll<HTMLElement>('[role=option]')].find(option => option.dataset.value === account.id)!.click();
    expect(document.querySelector('#attribution-preview')!.textContent).toContain('300 tokens');
    expect((document.querySelector('#attribution-save') as HTMLButtonElement).disabled).toBe(false);
    expect(postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'usageAttribution' }));
    document.querySelector<HTMLFormElement>('#attribution-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'usageAttribution', value: { action: 'assign', scope: { provider: 'Claude', conversationId: undefined, from: '2026-10-01', to: '2026-10-14' }, accountId: account.id } });
  });
  it('previews explicit history scopes, labels inferred usage and sends reversible assignments', () => {
    const account = usageAccount('Codex', { signedIn: true, email: 'history@test.invalid', method: 'ChatGPT' })!;
    const days = [{ ...row('2026-10-14', 'Codex', 'model', 200), account, accountSource: 'inferred' as const }, { ...row('2026-10-14', 'Codex', 'model', 50), account, accountSource: 'matched' as const }, row('2026-10-14', 'Codex', 'model', 300)];
    const fixture: UsageDashboardState = { ...value, accounts: { Codex: { status: 'ready', account: { signedIn: true, email: account.email, method: 'ChatGPT' } } }, data: { ...value.data!, days,
      conversations: [{ key: 'Codex:session', id: 'session', provider: 'Codex', firstAt: 1, lastAt: 2, days }], assignments: [{ id: 'saved', provider: 'Codex', conversationId: 'session', account }] } };
    render(fixture); choose('filter-range', 'all');
    expect(document.querySelector('#attribution-entry-summary')!.textContent).toContain('1 saved assignment');
    expect(document.querySelector('#account-groups')!.textContent).toContain('Inferred from session evidence: 200 tokens');
    expect(document.querySelector('#account-groups')!.textContent).toContain('Matched from quota changes: 50 tokens');
    choose('attribution-conversation', 'session'); choose('attribution-account', account.id);
    expect(document.querySelector('#attribution-preview')!.textContent).toContain('550 tokens');
    expect((document.querySelector('#attribution-save') as HTMLButtonElement).disabled).toBe(false);
    document.querySelector<HTMLFormElement>('#attribution-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'usageAttribution', value: { action: 'assign', scope: { provider: 'Codex', conversationId: 'session', from: undefined, to: undefined }, accountId: account.id } });
    choose('attribution-account', UNKNOWN_ACCOUNT);
    document.querySelector<HTMLFormElement>('#attribution-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(postMessage.mock.lastCall![0].value.accountId).toBeNull();
    document.querySelector<HTMLButtonElement>('#attribution-assignments button')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'usageAttribution', value: { action: 'remove', id: 'saved' } });
    render({ ...fixture, data: { ...fixture.data!, assignments: [{ id: 'responses', provider: 'Codex', conversationId: 'session', responseIds: ['Codex:first', 'Codex:second'], account }] } });
    expect(document.querySelector('#attribution-assignments')!.textContent).toContain('2 selected responses');
    document.querySelector<HTMLButtonElement>('#attribution-assignments button')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'usageAttribution', value: { action: 'remove', id: 'responses' } });
    render({ ...fixture, attributionBusy: true });
    expect((document.querySelector('#attribution-save') as HTMLButtonElement).disabled).toBe(true);
    expect((document.querySelector('#attribution-conversation') as HTMLSelectElement).value).toBe('session');
    expect(document.querySelector('#attribution-status')!.textContent).toContain('Saving');
    render({ ...fixture, attributionError: 'Could not write assignments.' });
    expect(document.querySelector<HTMLElement>('#attribution-error')!.hidden).toBe(false);
    expect(document.querySelector('#attribution-error')!.textContent).toContain('Could not write');
    choose('attribution-conversation', '');
    expect((document.querySelector('#attribution-save') as HTMLButtonElement).disabled).toBe(true);
  });
  it('previews distinct agent icons and switches appearance without losing selected details', () => {
    render();
    expect(document.querySelector('#status-bar-preview .provider-icon[data-provider=Codex]')).not.toBeNull();
    expect(document.querySelector('#status-bar-preview .provider-icon[data-provider=Claude]')).not.toBeNull();
    choose('status-bar-style', 'icons');
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { statusBar: { style: 'icons' } } });
    const items = [...document.querySelectorAll<HTMLElement>('.status-bar-preview-item')];
    expect(items).toHaveLength(2); expect(items.every(item => item.textContent === '')).toBe(true);
    expect(items[1]!.getAttribute('aria-label')).toContain('Claude Code');
    expect(items[1]!.getAttribute('aria-label')).toContain('5h: 75% remaining');
    const quota = document.querySelector<HTMLInputElement>('[data-status-field="quota"]')!;
    expect(quota.disabled).toBe(true); expect(quota.checked).toBe(true);
    choose('status-bar-style', 'text');
    expect(quota.disabled).toBe(false); expect(quota.checked).toBe(true);
    expect(document.querySelectorAll('#status-bar-preview .provider-icon')).toHaveLength(2);
    expect(document.querySelector('#status-bar-preview')!.textContent).toContain('5h 75%');
    expect(document.querySelector('#status-bar-preview')!.textContent).not.toContain('Claude Code');
  });
  it('customizes both status items through Preferences with an accurate preview and host persistence requests', () => {
    render({ ...value, activeProvider: 'Claude' });
    expect(document.querySelectorAll('#status-bar-preview .provider-icon')).toHaveLength(2);
    expect(document.querySelector('#status-bar-preview')!.textContent).toBe('Quota —\uE030 75%');
    choose('status-bar-providers', 'claude');
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { statusBar: { providers: 'claude' } } });
    expect(document.querySelector('#status-bar-preview .provider-icon[data-provider=Codex]')).toBeNull();
    const account = document.querySelector<HTMLInputElement>('[data-status-field="account"]')!; account.checked = true; account.dispatchEvent(new Event('change'));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { statusBar: { fields: ['quota', 'bankedResets', 'account'] } } });
    expect(document.querySelector('#status-bar-preview')!.textContent).toContain('claude@example.test');
    choose('status-bar-windows', 'main'); expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { statusBar: { quotaWindows: 'main' } } });
    choose('status-bar-alignment', 'left'); expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { statusBar: { alignment: 'left' } } });
    const toggle = document.querySelector<HTMLInputElement>('#show-status-quota')!; toggle.checked = false; toggle.dispatchEvent(new Event('change'));
    expect(document.querySelector('#status-bar-preview')!.textContent).toBe('Status bar hidden');
    expect(account.disabled).toBe(true);
    render({ ...value, preferences: { ...value.preferences, statusBar: { providers: 'codex', fields: ['plan'], quotaWindows: 'main', alignment: 'left', style: 'compact', codexColor: '', claudeColor: '' } } });
    expect(document.querySelector<HTMLSelectElement>('#status-bar-providers')!.value).toBe('codex');
    expect(account.checked).toBe(false); expect(account.disabled).toBe(false);
    expect(document.querySelector('#status-bar-preview')!.textContent).toBe('Plan —');
  });
  it('picks a separate text color for each agent from theme presets or a custom color', () => {
    render();
    const custom = document.querySelector<HTMLInputElement>('#status-bar-codex-custom')!, claude = () => [...document.querySelectorAll<HTMLElement>('.status-bar-preview-item')].at(-1)!;
    expect(claude().style.color).toBe('var(--vscode-charts-orange)'); expect(custom.hidden).toBe(true);
    choose('status-bar-claude-color', 'charts.purple');
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { statusBar: { claudeColor: 'charts.purple' } } });
    expect(claude().style.color).toBe('var(--vscode-charts-purple)');
    choose('status-bar-codex-color', 'custom'); expect(custom.hidden).toBe(false);
    custom.value = '#ff8800'; custom.dispatchEvent(new Event('change'));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { statusBar: { codexColor: '#ff8800' } } });
    render({ ...value, preferences: { ...value.preferences, statusBar: { providers: 'both', fields: ['quota'], quotaWindows: 'all', alignment: 'right', style: 'compact', codexColor: '#00AA11', claudeColor: '' } } });
    expect(document.querySelector<HTMLSelectElement>('#status-bar-codex-color')!.value).toBe('custom'); expect(custom.value).toBe('#00aa11');
    expect(document.querySelector<HTMLSelectElement>('#status-bar-claude-color')!.value).toBe('');
    expect(document.querySelector<HTMLElement>('.status-bar-preview-item')!.style.color).toBe('rgb(0, 170, 17)');
  });
  it('previews and persists progress bars, retains accessible quota and restores the saved mode', () => {
    render(); choose('status-bar-style', 'progress');
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { statusBar: { style: 'progress' } } });
    const items = [...document.querySelectorAll<HTMLElement>('.status-bar-preview-item')];
    expect(items.map(item => item.textContent)).toEqual(['Quota —', '\uE030 ███▊░ 75%']);
    expect(items[1]!.getAttribute('aria-label')).toContain('Claude Code');
    expect(items[1]!.getAttribute('aria-label')).toContain('5h: 75% remaining');
    expect(document.querySelector<HTMLInputElement>('[data-status-field="quota"]')!.disabled).toBe(false);
    render({ ...value, preferences: { ...value.preferences, statusBar: { providers: 'claude', fields: ['quota'], quotaWindows: 'all', alignment: 'right', style: 'progress', codexColor: '', claudeColor: '' } } });
    expect(document.querySelector<HTMLSelectElement>('#status-bar-style')!.value).toBe('progress');
    expect(document.querySelector('#status-bar-preview')!.textContent).toBe('\uE030 ███▊░ 75%');
    choose('status-bar-style', 'compact');
    expect(document.querySelector('#status-bar-preview')!.textContent).toBe('\uE030 75%');
    choose('status-bar-style', 'rings');
    expect([...document.querySelectorAll('.status-bar-glyph')].map(glyph => glyph.textContent)).toEqual(['\uE030', '']);
    expect(document.querySelector('#status-bar-preview')!.textContent).toBe('\uE030  75%');
    choose('status-bar-style', 'minimal');
    expect(document.querySelector('#status-bar-preview')!.textContent).toBe(' 75%');
  });
  it('opens the rich quota hover from the status bar preview with keyboard focus', () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const identity = { signedIn: true, email: 'codex@example.test', method: 'ChatGPT', plan: 'plus' };
      render({ ...value, accountsRefreshing: true, accounts: { ...value.accounts, Codex: {
        status: 'ready', account: identity, quota: { status: 'available', windows: [{ id: '5h', label: '5h', usedPercent: 64, resetsAt: now + 10800000 }],
          bankedResets: { availableCount: 1, credits: [{ title: 'Full reset', expiresAt: now + 86400000 }] } },
      } }, managedAccounts: [{ id: 'work', provider: 'Codex', label: 'Work <acct> $(zap)', createdAt: 1 }] });
      document.querySelector<HTMLButtonElement>('[data-page=preferences]')!.click();
      const item = document.querySelector<HTMLElement>('#status-bar-preview [data-hover-hint=Codex]')!;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      item.focus(); vi.advanceTimersByTime(0);
      const hint = document.querySelector<HTMLElement>('#tandem-hover-hint')!;
      expect(hint.hidden).toBe(false);
      expect(item.getAttribute('aria-describedby')).toBe(hint.id);
      expect(hint.querySelector('img.quota-hover-avatar')?.getAttribute('src')).toBe(resources.codex);
      expect(hint.querySelector('.quota-hover-reset .codicon-clock')).not.toBeNull();
      expect(hint.querySelector('svg rect')).not.toBeNull();
      expect(hint.textContent).toContain('5-hour');
      expect(hint.querySelector('.quota-window-badge')).toBeNull();
      expect(hint.querySelector('svg')?.getAttribute('width')).toBe('222');
      expect(hint.querySelector('svg')?.getAttribute('height')).toBe('6');
      expect(hint.querySelector('.codicon-zap')).toBeNull();
      for (const text of ['codex@example.test', 'Active', '36%', 'resets in 3h', '1 earned reset available', 'Full reset', 'SWITCH ACCOUNT', 'Work <acct> $(zap)', 'Refreshing…', 'Use 1 reset', 'Quick Accounts']) expect(hint.textContent).toContain(text);
      expect(hint.querySelector('a')).toBeNull();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(hint.hidden).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('shows banked reset details in managed accounts and excludes reset details and controls from dashboard cards', () => {
    const expiresAt = Date.parse('2026-11-01T00:00:00Z');
    const status = { status: 'ready' as const, account: { signedIn: true, email: 'codex@test', method: 'ChatGPT' }, quota: { status: 'available' as const, windows: [], bankedResets: { availableCount: 2, credits: [{ title: 'Full reset', expiresAt }] } } };
    render({ ...value, accounts: { Codex: status }, managedAccounts: [{ id: 'codex-profile', provider: 'Codex', label: 'Work', createdAt: 1, status, active: true }] });
    const managed = document.querySelector('#managed-accounts')!;
    expect(managed.textContent).toContain('Banked resets: 2 available');
    expect(managed.textContent).toContain(`Expires ${new Date(expiresAt).toLocaleString()}`);
    for (const selector of ['#accounts', '#account-groups']) {
      const card = document.querySelector(selector)!;
      expect(card.querySelector('.banked-reset')).toBeNull();
      expect(card.textContent).not.toContain('Banked resets');
      expect(card.textContent).not.toContain('Expires');
      expect(card.querySelector('[data-reset-usage]')).toBeNull();
      expect(card.textContent).not.toContain('Reset usage');
    }
    const button = managed.querySelector<HTMLButtonElement>('[data-reset-usage]')!;
    expect(button.textContent).toBe('Reset usage · uses 1 reset'); expect(button.disabled).toBe(false);
    button.click(); expect(button.disabled).toBe(true);
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'resetUsage', provider: 'Codex' } });
    const cached = { ...status, quotaCached: true };
    render({ ...value, accounts: { Codex: cached }, managedAccounts: [{ id: 'codex-profile', provider: 'Codex', label: 'Work', createdAt: 1, status: cached, active: true }] });
    expect(managed.querySelector<HTMLButtonElement>('[data-reset-usage]')!.disabled).toBe(true);
    render({ ...value, accountsBusy: true, accounts: { Codex: status }, managedAccounts: [{ id: 'codex-profile', provider: 'Codex', label: 'Work', createdAt: 1, status, active: true }] });
    expect(managed.querySelector<HTMLButtonElement>('[data-reset-usage]')!.disabled).toBe(true);
  });
  it('links only the active Claude subscription card to limit resets on claude.ai', () => {
    const status = { status: 'ready' as const, account: { signedIn: true, email: 'claude@test', method: 'Claude account' }, quota: { status: 'available' as const, windows: [] } };
    const profile = { id: 'claude-profile', provider: 'Claude' as const, label: 'Work', createdAt: 1, status, active: true };
    render({ ...value, accounts: { Claude: status }, managedAccounts: [profile] });
    const button = document.querySelector<HTMLButtonElement>('#managed-accounts [data-claude-limit-resets]')!;
    expect(button.parentElement!.textContent).toContain('claude@test');
    button.click(); expect(postMessage.mock.calls.at(-1)![0].type).toBe('claudeLimitResets');
    for (const selector of ['#accounts', '#account-groups']) expect(document.querySelector(`${selector} [data-claude-limit-resets]`)).toBeNull();
    render({ ...value, accounts: { Claude: status }, managedAccounts: [{ ...profile, active: false }] });
    expect(document.querySelector('[data-claude-limit-resets]')).toBeNull();
  });
  it('shows both dates between which a Claude sign-in can end, and warns from the earlier one', () => {
    const DAY = 86400000, line = (left: number) => {
      const signInExpiresAt = Date.now() + left * DAY + 60000;
      render({ ...value, managedAccounts: [{ id: 'claude-profile', provider: 'Claude', label: 'Work', createdAt: 1, signInExpiresAt }] });
      const row = document.querySelector<HTMLElement>('#managed-accounts .account-deadline')!;
      return { text: row.textContent, level: row.dataset.level, first: new Date(signInExpiresAt - 3 * DAY).toLocaleDateString(), last: new Date(signInExpiresAt).toLocaleDateString() };
    };
    const ok = line(14), soon = line(5), ending = line(2), expired = line(-1);
    expect(ok).toMatchObject({ level: 'ok', text: `Sign-in ends between ${ok.first} and ${ok.last} · 11 days left` });
    expect(soon).toMatchObject({ level: 'low', text: expect.stringContaining('2 days left') });
    expect(ending).toMatchObject({ level: 'low', text: expect.stringContaining(`can end any time now, by ${ending.last}`) });
    expect(expired).toMatchObject({ level: 'expired', text: expect.stringContaining(`Sign-in expired ${expired.last}`) });
  });
  it('inspects default and saved Claude storage, and routes alternate removal and sign-in recovery', () => {
    const button = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!;
    const profile = { id: 'claude-profile', provider: 'Claude' as const, label: 'Work', createdAt: 1 };
    const state = { ...value, claudeKeychainAvailable: true, managedAccounts: [profile] };
    render(value);
    expect(button('claude-storage-default').hidden).toBe(true);

    render(state); button('claude-storage-default').click();
    const dialog = document.querySelector<HTMLDialogElement>('#claude-storage-dialog')!;
    expect(dialog.open).toBe(true);
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'inspectClaudeStorage' } });
    render({ ...state, claudeStorage: { storage: { source: 'keychain', health: 'ended', email: 'work@test', hasUnusedEntry: true, canRemoveUnusedEntry: false }, recover: { id: profile.id, label: profile.label } } });
    expect(dialog.textContent).toContain('macOS Keychain');
    expect(dialog.textContent).toContain('Sign-in ended');
    expect(button('claude-storage-remove').hidden).toBe(true);
    button('claude-storage-recover').click();
    expect(dialog.open).toBe(false);
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'switch', id: profile.id, restoreClaudeStorage: true } });

    document.querySelector<HTMLButtonElement>('[data-claude-storage-profile]')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'inspectClaudeStorage', id: profile.id } });
    render({ ...state, claudeStorage: { profileId: profile.id, storage: { source: 'keychain', health: 'present', hasUnusedEntry: true, canRemoveUnusedEntry: true } } });
    expect(button('claude-storage-recover').hidden).toBe(true);
    button('claude-storage-remove').click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'removeClaudeUnusedEntry', id: profile.id } });
  });
  it('reopens banked reset details on focus and hover after Escape, including when opened without a click', () => {
    const status = { status: 'ready' as const, account: { signedIn: true, email: 'codex@test', method: 'ChatGPT' }, quota: { status: 'available' as const, windows: [], bankedResets: { availableCount: 1, credits: [{ title: 'Earned reset', expiresAt: Date.now() + 3600000 }] } } };
    render({ ...value, accounts: { Codex: status }, managedAccounts: [{ id: 'codex-profile', provider: 'Codex', label: 'Work', createdAt: 1, status, active: true }] });
    document.querySelector<HTMLButtonElement>('[data-page="accounts"]')!.click();
    const wrap = document.querySelector<HTMLElement>('#managed-accounts .banked-reset')!, trigger = wrap.querySelector<HTMLButtonElement>('button')!;
    const expanded = () => trigger.getAttribute('aria-expanded');
    trigger.focus(); expect(expanded()).toBe('true');
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); expect(expanded()).toBe('false');
    trigger.blur(); trigger.focus(); expect(expanded()).toBe('true');
    trigger.blur(); expect(expanded()).toBe('false');
    wrap.dispatchEvent(new MouseEvent('mouseenter')); expect(expanded()).toBe('true');
    trigger.click(); trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); expect(expanded()).toBe('false');
    wrap.dispatchEvent(new MouseEvent('mouseleave')); trigger.blur();
    wrap.dispatchEvent(new MouseEvent('mouseenter')); expect(expanded()).toBe('true');
    wrap.dispatchEvent(new MouseEvent('mouseleave')); expect(expanded()).toBe('false');
  });
  it('shows live switch progress, lets users hide and reopen it, and retains rollback/error logs without reopening on every update', () => {
    const operation: NonNullable<UsageDashboardState['accountSwitch']> = { id: 'operation-one', profileId: 'selected', provider: 'Codex', label: 'Work', startedAt: Date.now(), status: 'running', outcome: 'notChanged', logs: [{ at: Date.now(), level: 'info', message: 'Backing up the current sign-in.' }] };
    render({ ...value, accountsBusy: true, accountSwitch: operation });
    const dialog = document.querySelector<HTMLDialogElement>('#account-switch-dialog')!;
    expect(dialog.open).toBe(true); expect(document.querySelector('#account-switch-result')?.textContent).toContain('Backing up'); expect(document.querySelector('#account-switch-target')?.textContent).toContain('Work');
    document.querySelector<HTMLButtonElement>('#account-switch-close')!.click(); expect(dialog.open).toBe(false);
    render({ ...value, accountsBusy: true, accountSwitch: { ...operation, logs: [...operation.logs, { at: Date.now(), level: 'info', message: 'Checking the selected sign-in.' }] } }); expect(dialog.open).toBe(false);
    document.querySelector<HTMLButtonElement>('#account-switch-view')!.click(); expect(dialog.open).toBe(true);
    render({ ...value, accountSwitch: { ...operation, status: 'error', outcome: 'restored', error: 'Native CLI did not verify the selected sign-in.', finishedAt: Date.now(), logs: [...operation.logs, { at: Date.now(), level: 'success', message: 'Previous sign-in restored.' }] } });
    expect(document.querySelector('#account-switch-title')?.textContent).toBe('Switch failed'); expect(document.querySelector('#account-switch-result')?.textContent).toContain('previous sign-in was restored');
    expect(document.querySelector('#account-switch-log')?.textContent).toContain('Previous sign-in restored'); expect(document.querySelector('#account-switch-error')?.textContent).toContain('did not verify');
    expect(document.querySelector('#account-switch-close')?.textContent).toBe('Close');
    const reload = document.querySelector<HTMLButtonElement>('#account-switch-reload')!;
    expect(reload.hidden).toBe(true);
    const signIn = document.querySelector<HTMLButtonElement>('#account-switch-login')!; expect(signIn.hidden).toBe(true);
    render({ ...value, accountSwitch: { ...operation, status: 'error', outcome: 'notChanged', signInNeeded: true, error: 'The sign-in ended.', finishedAt: Date.now() } });
    expect(signIn.hidden).toBe(false); signIn.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'login', id: 'selected' } }); expect(dialog.open).toBe(false);
    document.querySelector<HTMLButtonElement>('#account-switch-view')!.click();
    render({ ...value, accountSwitch: { ...operation, status: 'success', outcome: 'switched', finishedAt: Date.now() } });
    expect(signIn.hidden).toBe(true);
    expect(reload.hidden).toBe(false);
    reload.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'reloadAfterSwitch', value: undefined }); expect(dialog.open).toBe(false);
    render({ ...value, accountSwitch: { ...operation, provider: 'Cursor', status: 'success', outcome: 'switched', finishedAt: Date.now() } });
    expect(reload.hidden).toBe(true);
  });
  it('manages Kimi accounts by API key without native sign-in actions', () => {
    const profile = (provider: 'Kimi Code' | 'Kimi Platform', active: boolean, quota: any) => ({ id: `${provider}-id`, provider, label: `${provider} key`, createdAt: 1, active, status: { status: 'ready' as const, account: { signedIn: true, id: provider, method: 'API key · kimi.ai' }, quota } });
    render({ ...value, managedAccounts: [profile('Kimi Code', false, { status: 'available', windows: [{ id: 'limit_5h', label: '5h', usedPercent: 25 }] }), profile('Kimi Platform', true, { status: 'available', windows: [], credits: 'Balance: $49.59' })] });
    const code = document.querySelector('.managed-account[data-provider="Kimi Code"]')!, platform = document.querySelector('.managed-account[data-provider="Kimi Platform"]')!;
    for (const card of [code, platform]) expect(card.querySelector('.account-app-mark svg')).not.toBeNull();
    expect(code.textContent).toContain('5-hour · 75% left'); expect(platform.textContent).toContain('Balance: $49.59');
    expect([...code.querySelectorAll('button')].map(button => button.textContent)).toEqual(['Show in status bar', 'Refresh', 'Update key', 'Rename', 'Remove']);
    const select = document.querySelector<HTMLSelectElement>('#account-provider')!;
    const show = (provider: string) => { select.value = provider; select.dispatchEvent(new Event('change')); };
    show('Kimi Code');
    expect(document.querySelector('#account-add')!.textContent).toBe('Enter API key'); expect(document.querySelector<HTMLButtonElement>('#account-save')!.hidden).toBe(true); expect(document.querySelector<HTMLButtonElement>('#account-import')!.hidden).toBe(true);
    document.querySelector<HTMLButtonElement>('#account-add')!.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'add', provider: 'Kimi Code' } });
    show('Codex'); expect(document.querySelector<HTMLButtonElement>('#account-save')!.hidden).toBe(false);
  });
  it('filters and searches all account apps, with native desktop actions and a connection modal', () => {
    const profile = (provider: 'Codex' | 'Cursor' | 'Antigravity', email: string) => ({ id: `${provider}-opaque-id`, provider, label: `${provider} work`, createdAt: 1, identity: { signedIn: true, email, method: `${provider} account` } });
    render({ ...value, managedAccounts: [profile('Codex', 'codex@test'), profile('Cursor', 'cursor@test'), profile('Antigravity', 'gravity@test')] });
    expect(document.querySelectorAll('#account-platforms button')).toHaveLength(8);
    expect([...document.querySelectorAll('#account-platforms button')].some(button => button.textContent?.includes('Claude Desktop'))).toBe(true);
    expect(document.querySelectorAll('.managed-account')).toHaveLength(3);
    [...document.querySelectorAll<HTMLButtonElement>('#account-platforms button')].find(button => button.textContent?.includes('Cursor'))!.click();
    expect(document.querySelectorAll('.managed-account')).toHaveLength(1); expect(document.querySelector('.managed-account .account-state')?.textContent).toBe('Saved');
    [...document.querySelectorAll<HTMLButtonElement>('.managed-account button')].find(button => button.textContent === 'Open app')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'open', id: 'Cursor-opaque-id' } });
    document.querySelector<HTMLButtonElement>('#account-connect')!.click(); expect(document.querySelector<HTMLDialogElement>('#account-connection')!.open).toBe(true);
    expect(document.querySelector<HTMLSelectElement>('#account-provider')!.value).toBe('Cursor'); expect(document.querySelector('#account-add')!.textContent).toBe('Open Cursor');
    expect(document.activeElement?.id).toBe('account-provider-trigger');
    expect(document.activeElement?.textContent).toBe('Cursor');
    document.querySelector<HTMLButtonElement>('#account-save')!.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'importCurrent', provider: 'Cursor' } });
    expect(document.querySelector<HTMLButtonElement>('#account-import')!.hidden).toBe(false);
    const select = document.querySelector<HTMLSelectElement>('#account-provider')!; select.value = 'Claude Desktop'; select.dispatchEvent(new Event('change'));
    expect(document.querySelector('#account-add')!.textContent).toBe('Open Claude Desktop');
    // A Claude Desktop sign-in is a profile folder bound to this computer, never a JSON file.
    expect(document.querySelector<HTMLButtonElement>('#account-import')!.hidden).toBe(true);
    const search = document.querySelector<HTMLInputElement>('#account-search')!; search.value = 'no-match'; search.dispatchEvent(new Event('input')); expect(document.querySelectorAll('.managed-account')).toHaveLength(0); expect(document.querySelector('.account-empty')?.textContent).toContain('No matching accounts');
  });
  it.each([
    ['account-add', 'add'], ['account-save', 'importCurrent'], ['account-import', 'importFile'],
  ])('closes the connection modal after %s finishes processing', (id, action) => {
    render();
    const dialog = document.querySelector<HTMLDialogElement>('#account-connection')!, trigger = document.querySelector<HTMLButtonElement>('#account-connect')!;
    trigger.click();
    expect(dialog.classList.contains('account-switch-dialog')).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    document.querySelector<HTMLButtonElement>(`#${id}`)!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action, provider: 'Codex' } });
    render(); expect(dialog.open).toBe(true);
    render({ ...value, accountsBusy: true });
    expect(dialog.open).toBe(true); expect(dialog.getAttribute('aria-busy')).toBe('true');
    expect(document.querySelector<HTMLButtonElement>(`#${id}`)!.disabled).toBe(true);
    render();
    expect(dialog.open).toBe(false); expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
    trigger.click(); render(); expect(dialog.open).toBe(true);
  });
  it('keeps connection errors visible in the modal and allows a successful retry', () => {
    render(); document.querySelector<HTMLButtonElement>('#account-connect')!.click();
    const dialog = document.querySelector<HTMLDialogElement>('#account-connection')!, save = document.querySelector<HTMLButtonElement>('#account-save')!, error = document.querySelector<HTMLElement>('#account-connection-error')!;
    save.click(); render({ ...value, accountsBusy: true }); render({ ...value, accountsError: 'Could not save sign-in.' });
    expect(dialog.open).toBe(true); expect(error.hidden).toBe(false); expect(error.textContent).toBe('Could not save sign-in.');
    expect(save.disabled).toBe(false);
    save.click(); expect(error.hidden).toBe(true);
    render({ ...value, accountsBusy: true }); render(); expect(dialog.open).toBe(false);
  });
  it('dismisses the connection modal and its picker with Close, Escape, or a backdrop click', () => {
    render();
    const dialog = document.querySelector<HTMLDialogElement>('#account-connection')!, trigger = document.querySelector<HTMLButtonElement>('#account-connect')!;
    for (const dismiss of [
      () => document.querySelector<HTMLButtonElement>('#account-connect-close')!.click(),
      () => dialog.dispatchEvent(new Event('cancel', { cancelable: true })),
      () => { dialog.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); dialog.click(); },
    ]) {
      trigger.click(); document.querySelector<HTMLButtonElement>('#account-provider-trigger')!.click();
      expect(document.querySelector<HTMLElement>('#account-provider-options')!.hidden).toBe(false);
      dismiss();
      expect(dialog.open).toBe(false); expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector<HTMLElement>('#account-provider-options')!.hidden).toBe(true);
      expect(document.activeElement).toBe(trigger);
    }
  });
  it('uses the same email, plan, description and Active chip across account card surfaces', () => {
    const account = { signedIn: true, email: 'work@example.test', method: 'ChatGPT', plan: 'pro_lite', id: 'private-native-id' };
    const status = { status: 'ready' as const, account };
    render({ ...value, accounts: { Codex: status }, managedAccounts: [{ id: 'work', provider: 'Codex', label: 'Work', identity: account, createdAt: 1, active: true, status }] });
    for (const selector of ['#managed-account-list .managed-account', '#account-groups .account-group[data-active=true]', '#accounts article', '#quota-estimates article']) {
      const card = document.querySelector<HTMLElement>(selector)!;
      expect(card.dataset.active).toBe('true');
      const heading = card.querySelector('.managed-account-heading')!;
      expect(heading.querySelector('.account-heading-identity')?.textContent).toBe(account.email);
      expect(heading.querySelector('h3')?.lastElementChild?.textContent).toBe('pro lite');
      expect(heading.querySelector('.account-heading-description')?.textContent).toBe('Codex · Work · ChatGPT');
      expect(heading.querySelector('.account-state')?.textContent).toBe('Active');
      expect(heading.textContent?.match(/work@example.test/g)).toHaveLength(1);
      expect(heading.textContent).not.toContain('private-native-id');
    }
  });
  it('keeps historical cards inactive and renders missing-email desktop accounts without duplicate details', () => {
    const historical = { signedIn: true, email: 'history@example.test', method: 'ChatGPT' };
    const day = { ...row('2026-10-09', 'Codex', 'model', 100), account: usageAccount('Codex', historical)! };
    render({ ...value, data: { ...value.data!, days: [day] }, managedAccounts: [{ id: 'desktop', provider: 'Antigravity', label: 'Work IDE', identity: { signedIn: true, method: 'Antigravity account' }, createdAt: 1, active: true }] });
    choose('filter-range', 'all');
    const history = [...document.querySelectorAll<HTMLElement>('.account-group')].find(card => card.textContent?.includes(historical.email))!;
    expect(history.dataset.active).toBe('false'); expect(history.querySelector('.account-state')).toBeNull(); expect(history.querySelector('.account-plan')).toBeNull();
    for (const selector of ['.managed-account', '.account-group[data-kind=ide]']) {
      const card = document.querySelector<HTMLElement>(selector)!;
      expect(card.dataset.active).toBe('true');
      expect(card.querySelector('.account-heading-identity')?.textContent).toBe('Work IDE');
      expect(card.querySelector('.account-heading-description')?.textContent).toBe('Antigravity');
      expect(card.querySelector('.account-state')?.textContent).toBe('Active');
    }
  });
  it('shows account cards, opens a saved account with its own quota, and returns to all accounts', () => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const one = { signedIn: true, email: 'one@test', method: 'ChatGPT', plan: 'plus' }, two = { ...one, email: 'two@test' };
    const first = { ...row('2026-10-13', 'Codex', 'model', 100), account: usageAccount('Codex', one)! }, second = { ...row('2026-10-13', 'Codex', 'model', 200), account: usageAccount('Codex', two)! };
    const status = (identity: typeof one, usedPercent: number) => ({ status: 'ready' as const, account: identity, updatedAt: now, quota: { status: 'available' as const, windows: [{ id: '5h', label: '5h', usedPercent, resetsAt: now + 3600000 }] } });
    render({ ...value, data: { ...value.data!, days: [first, second] }, accounts: { Codex: status(one, 20) }, managedAccounts: [{ id: '11111111-1111-4111-8111-111111111111', provider: 'Codex', label: 'Work', identity: two, createdAt: now, status: status(two, 60) }] });
    expect(document.querySelector<HTMLElement>('#account-overview')!.hidden).toBe(false);
    expect(document.querySelectorAll('.account-group')).toHaveLength(2);
    const work = [...document.querySelectorAll('.account-group')].find(row => row.textContent?.includes('Work'))!;
    expect(work.querySelector('progress')).toBeNull();
    expect(work.textContent).not.toContain('% left');
    expect(work.textContent).not.toContain('Resets');
    work.querySelector<HTMLButtonElement>('button')!.click();
    expect(document.querySelector<HTMLSelectElement>('#filter-account')!.value).toBe(second.account.id);
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('200');
    expect(document.querySelector('#summary strong')!.getAttribute('title')).toBe('200');
    expect(document.querySelector('#accounts')!.textContent).toContain('two@test');
    expect(document.querySelector('#accounts')!.textContent).toContain('40% left');
    expect(document.querySelector('#accounts')!.textContent).not.toContain('80% left');
    for (const selector of ['#accounts article', '#quota-estimates article']) {
      const card = document.querySelector<HTMLElement>(selector)!;
      expect(card.dataset.active).toBe('false'); expect(card.querySelector('.account-state')).toBeNull();
      expect(card.querySelector('.account-heading-description')?.textContent).toBe('Codex · Work · ChatGPT');
    }
    expect(document.querySelector<HTMLElement>('#account-overview')!.hidden).toBe(true);
    expect(document.querySelector('#account-detail-bar')).toBeNull();
    // One picker on the pinned tab bar names the account in view and offers every scope.
    const scope = document.querySelector<HTMLSelectElement>('#filter-scope')!;
    expect([...scope.options].map(option => option.text)).toEqual(['All accounts', 'All Codex', 'one@test', 'Work']);
    expect(scope.value).toBe(second.account.id);
    expect(document.querySelector('#filter-scope-trigger')!.textContent).toContain('Work');
    expect(document.querySelector('#filter-scope-trigger img')!.getAttribute('src')).toBe('/codex.svg');
    expect(document.querySelector('.dashboard-toolbar #account-picker')).not.toBeNull();
    pickScope('');
    expect(document.activeElement?.id).toBe('filter-scope-trigger');
    expect(document.querySelector<HTMLSelectElement>('#filter-account')!.value).toBe('');
    expect(document.querySelector<HTMLElement>('#account-overview')!.hidden).toBe(false);
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('300');
  });
  it('switches dashboard tabs by click and arrow keys, and opens history assignment in a dialog', () => {
    render();
    const tab = (name: string) => document.querySelector<HTMLButtonElement>(`#tab-${name}`)!, panel = (name: string) => document.querySelector<HTMLElement>(`#panel-${name}`)!;
    expect(tab('overview').getAttribute('aria-selected')).toBe('true'); expect(panel('quota').hidden).toBe(true);
    tab('quota').click();
    expect(panel('quota').hidden).toBe(false); expect(panel('overview').hidden).toBe(true); expect(tab('quota').tabIndex).toBe(0); expect(tab('overview').tabIndex).toBe(-1);
    tab('quota').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(panel('conversations').hidden).toBe(false); expect(document.activeElement).toBe(tab('conversations'));
    tab('conversations').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); expect(panel('details').hidden).toBe(false);
    tab('details').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); expect(panel('overview').hidden).toBe(false);
    tab('overview').click();
    const unknown = [...document.querySelectorAll<HTMLElement>('.account-group')].find(row => row.textContent?.includes('Unknown account'));
    unknown?.querySelector<HTMLButtonElement>('.account-group button.quiet:not(.account-group-open)')?.click();
    const dialog = document.querySelector<HTMLDialogElement>('#attribution-dialog')!;
    if (unknown) { expect(panel('overview').hidden).toBe(false); expect(dialog.open).toBe(true); document.querySelector<HTMLButtonElement>('#attribution-close')!.click(); expect(dialog.open).toBe(false); }
    tab('details').click(); const entry = document.querySelector<HTMLButtonElement>('#attribution-open')!; entry.focus(); entry.click();
    expect(dialog.open).toBe(true); expect(panel('details').hidden).toBe(false);
    dialog.dispatchEvent(new Event('cancel', { cancelable: true })); expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(document.querySelector('#attribution-open'));
    document.querySelector<HTMLButtonElement>('#attribution-open')!.click(); document.querySelector<HTMLButtonElement>('#attribution-cancel')!.click(); expect(dialog.open).toBe(false);
  });
  it('reveals the start of a newly selected panel when dashboard tabs are pinned', () => {
    render();
    const tabs = document.querySelector<HTMLElement>('.dashboard-toolbar')!;
    tabs.style.top = '140px'; tabs.style.marginBottom = '18px';
    Object.defineProperty(tabs, 'offsetHeight', { configurable: true, value: 48 });
    vi.spyOn(tabs, 'getBoundingClientRect').mockReturnValue({ top: 140 } as DOMRect);
    vi.spyOn(document.getElementById('panel-quota')!, 'getBoundingClientRect').mockReturnValue({ top: -200 } as DOMRect);
    vi.stubGlobal('scrollY', 950);
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    document.getElementById('tab-quota')!.click();
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 544, behavior: 'instant' });
    expect(tabs.hasAttribute('data-stuck')).toBe(true);
    scroll.mockClear(); document.getElementById('tab-quota')!.click();
    expect(scroll).not.toHaveBeenCalled();
    const revealTab = vi.fn(); document.getElementById('tab-conversations')!.scrollIntoView = revealTab;
    document.getElementById('tab-quota')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(scroll).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(document.getElementById('tab-conversations'));
    expect(revealTab).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });
  it('keeps the page in place when switching tabs before they become pinned', () => {
    render();
    const tabs = document.querySelector<HTMLElement>('.dashboard-toolbar')!;
    tabs.style.top = '140px';
    const rect = vi.spyOn(tabs, 'getBoundingClientRect').mockReturnValue({ top: 400 } as DOMRect);
    vi.stubGlobal('scrollY', 50);
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    document.getElementById('tab-quota')!.click();
    expect(scroll).not.toHaveBeenCalled(); expect(tabs.hasAttribute('data-stuck')).toBe(false);
    rect.mockReturnValue({ top: 140 } as DOMRect); window.dispatchEvent(new Event('resize'));
    expect(tabs.hasAttribute('data-stuck')).toBe(true);
    rect.mockReturnValue({ top: 400 } as DOMRect); window.dispatchEvent(new Event('resize'));
    expect(tabs.hasAttribute('data-stuck')).toBe(false);
  });
  it('mirrors the date range in chips and offers quota cycles', () => {
    render();
    const chips = [...document.querySelectorAll<HTMLButtonElement>('#range-chips [data-range]')];
    expect(chips.map(chip => chip.dataset.range)).toEqual(['today', 'week', 'month', 'all']);
    const more = document.querySelector<HTMLSelectElement>('#range-more')!;
    expect([...more.options].map(option => option.value)).toEqual(['', 'yesterday', 'year', 'custom', 'cycle-5h', 'cycle-weekly']);
    expect(chips.find(chip => chip.getAttribute('aria-pressed') === 'true')!.dataset.range).toBe('today');
    chips.find(chip => chip.dataset.range === 'month')!.click();
    expect(document.querySelector<HTMLSelectElement>('#filter-range')!.value).toBe('month');
    expect(chips.find(chip => chip.dataset.range === 'month')!.getAttribute('aria-pressed')).toBe('true');
    choose('range-more', 'cycle-5h');
    expect(document.querySelector<HTMLSelectElement>('#filter-range')!.value).toBe('cycle-5h');
    choose('filter-range', 'week'); expect(chips.find(chip => chip.dataset.range === 'week')!.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector<HTMLElement>('#cycle-bar')!.hidden).toBe(true);
  });
  it('follows one account through its recorded quota cycles with usage the host windows', () => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'cycle@test', method: 'ChatGPT', plan: 'plus' }, account = usageAccount('Codex', identity)!;
    const reset = now + 2 * 3600000, previousReset = now - 3 * 3600000;
    const tick = (resetsAt: number, at: number, usedPercent: number) => ({ provider: 'Codex' as const, accountId: account.id, plan: 'plus', windowId: '5h', label: '5h', resetsAt, at, usedPercent });
    const quotaTicks = [tick(previousReset, previousReset - 3600000, 40), tick(reset + 1000, now - 600000, 10), tick(reset, now - 60000, 12)];
    const fixture: UsageDashboardState = { ...value, activeProvider: 'Codex', quotaTicks, accounts: { Codex: { status: 'ready', updatedAt: now, account: identity, quota: { status: 'available', windows: [{ id: '5h', label: '5h', usedPercent: 12, resetsAt: reset }] } } } };
    render(fixture); postMessage.mockClear();
    choose('filter-range', 'cycle-5h');
    const request = postMessage.mock.calls.find(call => call[0].type === 'usageWindow')![0].value;
    expect(request).toEqual({ from: reset - 5 * 3600000, to: reset });
    expect(document.querySelector<HTMLSelectElement>('#filter-account')!.value).toBe(account.id);
    expect(document.querySelector<HTMLSelectElement>('#filter-provider')!.value).toBe('Codex');
    expect(document.querySelector<HTMLSelectElement>('#filter-group')!.disabled).toBe(true);
    expect(document.querySelector<HTMLElement>('#cycle-bar')!.hidden).toBe(false);
    expect(document.querySelector('#cycle-meta')!.textContent).toContain('Current · resets in 2h');
    expect(document.querySelector('#summary .skeleton')).not.toBeNull();
    const hour = (offset: number) => { const at = new Date(now + offset * 3600000); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')} ${String(at.getHours()).padStart(2, '0')}:00`; };
    const days = [{ ...row(hour(-1), 'Codex', 'model', 500), account }, { ...row(hour(0), 'Codex', 'model', 100) }];
    render({ ...fixture, usageWindow: { ...request, bucket: 'hour', days, conversations: [{ key: 'Codex:c', id: 'c', provider: 'Codex', firstAt: now - 3600000, lastAt: now, days }] } });
    const summary = document.querySelector('#summary')!;
    expect(summary.querySelector('strong')!.getAttribute('title')).toBe('500');
    expect(summary.textContent).toContain('12%'); expect(summary.textContent).toContain('Unknown account');
    expect(summary.querySelector('[data-unknown=true] strong')!.getAttribute('title')).toBe('100');
    // Assignments cover whole days, wider than the cycle.
    expect(summary.querySelector('[data-unknown=true] button')).toBeNull();
    expect(document.querySelectorAll('#usage-chart .chart-column').length).toBeGreaterThanOrEqual(3);
    expect(document.querySelector('#period-title')!.textContent).toBe('Hourly breakdown by model');
    expect(document.querySelectorAll('#conversation-breakdown tbody tr')).toHaveLength(1);
    postMessage.mockClear(); document.querySelector<HTMLButtonElement>('#cycle-prev')!.click();
    expect(postMessage.mock.calls.find(call => call[0].type === 'usageWindow')![0].value).toEqual({ from: previousReset - 5 * 3600000, to: reset - 5 * 3600000 });
    expect(document.querySelector('#cycle-meta')!.textContent).toContain('2 of 2 recorded');
    expect(document.querySelector<HTMLButtonElement>('#cycle-prev')!.disabled).toBe(true);
    document.querySelector<HTMLButtonElement>('#cycle-current')!.click(); expect(document.querySelector('#cycle-meta')!.textContent).toContain('Current');
    postMessage.mockClear(); pickScope('');
    expect(document.querySelector<HTMLSelectElement>('#filter-range')!.value).toBe('today');
    expect(postMessage).toHaveBeenCalledWith({ type: 'usageWindow', value: null });
    expect(document.querySelector<HTMLElement>('#cycle-bar')!.hidden).toBe(true);
  });
  it.each(['cycle-5h', 'cycle-weekly'])('switches providers in %s without leaving the cycle or mixing their usage', range => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identities = { Codex: { signedIn: true, email: 'codex@test', method: 'ChatGPT', plan: 'plus' }, Claude: { signedIn: true, email: 'claude@test', method: 'Claude account', plan: 'pro' } };
    const codex = usageAccount('Codex', identities.Codex)!, claude = usageAccount('Claude', identities.Claude)!;
    const label = range === 'cycle-5h' ? '5h' : '7d', duration = label === '5h' ? 5 * 3600000 : 7 * 86400000;
    const codexReset = now + duration / 2, claudeReset = now + duration / 3;
    const status = (provider: 'Codex' | 'Claude', resetsAt: number) => ({ status: 'ready' as const, account: identities[provider], quota: { status: 'available' as const, windows: [{ id: label, label, usedPercent: 25, resetsAt }] } });
    const fixture: UsageDashboardState = { ...value, activeProvider: 'Codex', accounts: { Codex: status('Codex', codexReset), Claude: status('Claude', claudeReset) }, quotaTicks: [
      { provider: 'Codex', accountId: codex.id, plan: 'plus', windowId: label, label, resetsAt: codexReset, at: now, usedPercent: 25 },
      { provider: 'Claude', accountId: claude.id, plan: 'pro', windowId: label, label, resetsAt: claudeReset, at: now, usedPercent: 25 },
    ] };
    render(fixture); choose('filter-account', codex.id); choose('filter-range', range);
    const accountSelect = document.querySelector<HTMLSelectElement>('#filter-account')!, providerSelect = document.querySelector<HTMLSelectElement>('#filter-provider')!;
    expect(providerSelect.closest<HTMLElement>('[hidden]')).not.toBeNull();
    expect([...accountSelect.options].map(option => option.value)).toContain(claude.id);
    postMessage.mockClear();
    pickScope(claude.id);
    expect(document.querySelector<HTMLSelectElement>('#filter-range')!.value).toBe(range);
    expect(accountSelect.value).toBe(claude.id); expect(providerSelect.value).toBe('Claude');
    expect([...accountSelect.options].map(option => option.value)).toContain(codex.id);
    const request = { from: claudeReset - duration, to: claudeReset };
    expect(postMessage).toHaveBeenCalledWith({ type: 'usageWindow', value: request });
    const bucket = label === '5h' ? 'hour' : 'day', day = label === '5h' ? '2026-10-13 12:00' : '2026-10-13';
    render({ ...fixture, usageWindow: { ...request, bucket, days: [{ ...row(day, 'Codex', 'codex-model', 100), account: codex }, { ...row(day, 'Claude', 'claude-model', 700), account: claude }], conversations: [] } });
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('700');
    expect(document.querySelector('#filter-scope-trigger')!.textContent).toContain('claude@test');
  });
  it('explains when a cycle has no account or no recorded cycles', () => {
    render({ ...value, accounts: {} }); choose('filter-range', 'cycle-weekly');
    expect(document.querySelector('#cycle-title')!.textContent).toBe('No account for Weekly cycles');
    const identity = { signedIn: true, email: 'none@test', method: 'ChatGPT' };
    render({ ...value, activeProvider: 'Codex', accounts: { Codex: { status: 'ready', account: identity } } });
    expect(document.querySelector('#cycle-title')!.textContent).toBe('No Weekly cycles recorded yet');
    expect(document.querySelector('#summary strong')!.getAttribute('title')).toBe('0');
  });
  it('opens conversation usage details, respects dashboard filters and safely renders native titles', () => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const codex = row('2026-10-13', 'Codex', 'codex-model', 1200), claude = { ...row('2026-10-13', 'Claude', 'claude-model', 2400), accountSource: 'matched' as const };
    render({ ...value, conversationTitles: { 'Codex:one': '<img src=x onerror=alert(1)>', 'Claude:two': 'Fix dashboard' }, data: { ...value.data!, days: [codex, claude], conversations: [
      { key: 'Codex:one', id: 'one', provider: 'Codex', project: 'L:/one', firstAt: now - 600000, lastAt: now, days: [codex] },
      { key: 'Claude:two', id: 'two', provider: 'Claude', project: 'L:/two', firstAt: now - 1200000, lastAt: now, days: [claude] },
    ] } });
    expect(document.querySelectorAll('#conversation-breakdown tbody tr')).toHaveLength(2);
    const link = document.querySelector<HTMLButtonElement>('#conversation-breakdown tbody tr:first-child button')!; link.click();
    const detail = document.querySelector<HTMLDialogElement>('#conversation-detail')!;
    expect(detail.open).toBe(true);
    expect(Array.from(detail.querySelectorAll('.actions button'), button => button.textContent)).toEqual(['Close', 'Assign this conversation']);
    expect(document.querySelector('#conversation-title')!.textContent).toBe('Fix dashboard');
    expect(document.querySelector('#conversation-meta')!.textContent).toMatch(/^L:\/two · .* → /);
    expect(document.querySelector('#conversation-meta')!.textContent).not.toContain('Matched from quota changes');
    expect(document.querySelector('#conversation-totals strong')!.getAttribute('title')).toBe('2,400');
    expect(document.querySelector('#conversation-quota')!.textContent).toContain('120 tokens / min');
    expect(document.querySelector('#conversation-models')!.textContent).toContain('claude-model');
    choose('filter-provider', 'Codex'); expect(document.querySelectorAll('#conversation-breakdown tbody tr')).toHaveLength(1);
    expect(detail.open).toBe(false);
    document.querySelector<HTMLButtonElement>('#conversation-breakdown button')!.click(); expect(document.querySelector('#conversation-title img')).toBeNull();
    const search = document.querySelector<HTMLInputElement>('#conversation-search')!; search.value = 'missing'; search.dispatchEvent(new Event('input'));
    expect(document.querySelectorAll('#conversation-breakdown tbody tr')).toHaveLength(0);
  });
  it.each([0, 30000, undefined])('shows zero quota pace after reset with elapsed time %s', elapsed => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'one@test', method: 'ChatGPT', plan: 'plus' };
    const resetsAt = now + 5 * 3600000;
    const status = { status: 'ready' as const, account: identity, updatedAt: now, quota: { status: 'available' as const, windows: [{ id: 'primary', label: '5h', usedPercent: 0, resetsAt: elapsed === undefined ? undefined : resetsAt }] } };
    const tick = { provider: 'Codex' as const, accountId: usageAccount('Codex', identity)!.id, plan: 'plus', windowId: 'primary', label: '5h', resetsAt, at: now - (elapsed ?? 0), usedPercent: 0 };
    render({ ...value, accounts: { Codex: status }, quotaTicks: [tick, { ...tick, resetsAt: resetsAt - 3600000, at: now - 60000, usedPercent: 90 }], managedAccounts: [{ id: 'work', provider: 'Codex', label: 'Work', identity, createdAt: now, status }] });
    expect(document.querySelector('#managed-account-list .managed-account-quota small')?.textContent).toBe('0% / hour');
  });
  it('shows measured quota pace and wires managed-account buttons to opaque IDs', () => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'one@test', method: 'ChatGPT', plan: 'plus' };
    const accountId = usageAccount('Codex', identity)!.id;
    const status = { status: 'ready' as const, account: identity, updatedAt: now, quota: { status: 'available' as const, windows: [{ id: 'primary', label: '5h', usedPercent: 50, resetsAt: now + 4.5 * 3600000 }] } };
    const tick = { provider: 'Codex' as const, accountId, plan: 'plus', windowId: 'primary', label: '5h', resetsAt: now + 4.5 * 3600000, at: now - 3600000, usedPercent: 25 };
    const profile = { id: '11111111-1111-4111-8111-111111111111', provider: 'Codex' as const, label: 'Work', identity, createdAt: now, status };
    const state = { ...value, accounts: { Codex: status }, quotaTicks: [tick], managedAccounts: [profile] };
    render(state); expect(document.querySelector('#quota-pace')!.textContent).toContain('25% / hour');
    expect(document.querySelector('#managed-account-list .managed-account-quota small')?.textContent).toBe('25% / hour');
    expect(document.querySelector('#quota-pace')!.textContent).toContain('before reset');
    expect(document.querySelector('#quota-pace .burn-verdict')!.getAttribute('data-state')).toBe('over');
    expect(document.querySelector('#quota-pace polyline')!.getAttribute('points')).toBeTruthy();
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'page', page: 'accounts' } }));
    expect(document.querySelector<HTMLElement>('#managed-accounts')!.hidden).toBe(false);
    document.querySelector<HTMLButtonElement>('#managed-account-list button')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'switch', id: profile.id } });
    render({ ...state, accountSwitchBlocked: 'Finish the active turn.' });
    expect(document.querySelector<HTMLButtonElement>('#managed-account-list button')!.disabled).toBe(true);
    expect(document.querySelector('#accounts-notice')!.textContent).toContain('Finish the active turn.');
    render({ ...state, accountsBusy: true }); expect(document.querySelector<HTMLButtonElement>('#account-add')!.disabled).toBe(true);
    render({ ...state, accountsError: 'Native CLI rejected sign-in.' }); expect(document.querySelector<HTMLElement>('#accounts-error')!.hidden).toBe(false);
    render({ ...state, managedAccounts: [{ ...profile, status: { ...status, quotaCached: true } }] });
    expect(document.querySelector('#managed-account-list .managed-account-quota')!.textContent).toContain('5-hour · 50% left');
    expect(document.querySelector('#managed-account-list progress')?.getAttribute('aria-label')).toBe('Work 5h quota remaining');
    expect(document.querySelector('#managed-account-list .account-checked')!.textContent).toContain('Cached quota');
  });
  it('keeps account refresh available during background passes and shows why a refresh failed', () => {
    const identity = { signedIn: true, email: 'one@test', method: 'Claude account', plan: 'pro' };
    const status = { status: 'error' as const, account: identity, error: 'Sign in again to this account.', quotaCached: true, updatedAt: 1, quota: { status: 'available' as const, windows: [{ id: 'five_hour', label: '5h', usedPercent: 50 }] } };
    const profile = { id: '11111111-1111-4111-8111-111111111111', provider: 'Claude' as const, label: 'Work', identity, createdAt: 1, status };
    const state = { ...value, managedAccounts: [profile] }, all = document.querySelector<HTMLButtonElement>('#accounts-refresh')!;
    const row = () => document.querySelectorAll<HTMLButtonElement>('#managed-account-list .actions button')[1]!;
    render({ ...state, accountsRefreshing: true });
    expect(all.disabled).toBe(false); expect(row().disabled).toBe(false);
    expect(document.querySelector('#managed-account-list .account-error')?.textContent).toBe('Sign in again to this account.');
    const button = row(); render({ ...state, accountsRefreshing: true, storageFreed: undefined }); expect(row()).toBe(button);
    button.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'accountAction', value: { action: 'refreshAccount', id: profile.id } });
    render({ ...state, accountsRefreshing: true, accountsRenewing: profile.id });
    expect(all.disabled).toBe(true); expect(row().disabled).toBe(true); expect(row().textContent).toBe('Refreshing…');
    render(state); expect(all.disabled).toBe(false); expect(row().textContent).toBe('Refresh');
  });
  it('shows Device fallback and compares reset cycles without assigning unknown token history to an account', () => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', plan: 'plus' };
    const accountId = usageAccount('Codex', identity)!.id;
    const account = { status: 'ready' as const, account: identity, updatedAt: now,
      quota: { status: 'available' as const, windows: [{ id: 'weekly', label: '7d', usedPercent: 20, resetsAt: now + 86400000 }] } };
    const recent = [{ provider: 'Codex' as const, timestamp: now - 60000, total: 1000000 }];
    const sample: QuotaObservation = { provider: 'Codex', accountId, plan: 'plus', label: 'Weekly', source: 'Device', deviceVersion: 2,
      from: now - 13 * 86400000, resetsAt: now - 6 * 86400000, to: now - 7 * 86400000, observedTokens: 500000, usedPercent: 20 };
    render({ ...value, data: { ...value.data!, updatedAt: now, recent }, accounts: { Codex: account }, quotaHistory: [sample] });
    const root = document.getElementById('quota-estimates')!;
    expect(root.textContent).toContain('Device estimate · 2 cycles');
    expect(root.querySelector('.quota-estimate-source')!.getAttribute('title')).toContain('Local history includes unknown, inferred');
    expect(root.querySelector('.quota-local-warning')?.textContent).toContain('used only on this device');
    expect(root.querySelector('.quota-estimate-value')!.getAttribute('title')).toBe('37,500 tokens per percentage point');
    expect(root.querySelector('.quota-cycle-capacity')?.getAttribute('data-basis')).toBe('current');
    expect(root.querySelector('.quota-cycle-capacity')?.getAttribute('title')).toContain('5,000,000 estimated tokens for 100% quota');
    expect(latestCell(root, 'start').textContent).toContain('Current'); expect(latestCell(root, 'start').getAttribute('title')).toContain('Partial observation');
    expect(latestCell(root, 'remaining').textContent).toBe('Start unknown');
    expect(latestCell(root, 'tokens').textContent).toBe('1,000,000');
    expect(latestCell(root, 'used').textContent).toBe('20'); expect(latestCell(root, 'rate').textContent).toBe('50,000');
    expect(latestCell(root, 'capacity').getAttribute('title')).toBe('5,000,000'); expect(latestCell(root, 'change').textContent).toBe('+100%');
    expect(root.querySelector('.quota-calculation')?.textContent).toContain('1,500,000 recorded tokens ÷ 40 quota percentage points');
    expect(latestCell(root, 'start').getAttribute('title')).toContain(new Date(now).toLocaleString());
    expect(root.querySelector('.quota-stats')!.children).toHaveLength(3);
    expect(recent[0]).not.toHaveProperty('accountId');
    expect(document.querySelector('.quota-estimate-note details[open]')).toBeNull();
    expect(document.querySelector('.quota-estimate-note')?.tagName).toBe('DETAILS');
  });
  describe('quota estimate in the model breakdown', () => {
    const now = Date.parse('2026-10-13T06:00:00Z');
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', plan: 'plus' };
    const accountId = usageAccount('Codex', identity)!.id;
    const setup = (days: UsageDay[], attributed = false) => {
      vi.spyOn(Date, 'now').mockReturnValue(now);
      const account = { status: 'ready' as const, account: identity, updatedAt: now,
        quota: { status: 'available' as const, windows: [{ id: 'weekly', label: '7d', usedPercent: 20, resetsAt: now + 86400000 }] } };
      const sample: QuotaObservation = { provider: 'Codex', accountId, plan: 'plus', label: 'Weekly', source: 'Device', deviceVersion: 2,
        from: now - 13 * 86400000, resetsAt: now - 6 * 86400000, to: now - 7 * 86400000, observedTokens: 500000, usedPercent: 20 };
      // Natively attributed tokens give a Local rate (1,000,000 over 20 points); unattributed ones only a Device rate.
      render({ ...value, data: { ...value.data!, days, updatedAt: now, recent: [{ provider: 'Codex', timestamp: now - 60000, total: 1000000, ...(attributed ? { accountId } : {}) }] },
        accounts: { Codex: account }, ...(attributed ? {} : { quotaHistory: [sample] }) });
      choose('filter-range', 'all');
    };
    const cells = () => [...document.querySelectorAll<HTMLElement>('#period-breakdown tr.model-row .quota-share-cell')].map(cell => cell.textContent);
    it('shows the quota percentage each model burned, at the account\'s tokens per 1%', () => {
      setup([row('2026-10-13', 'Codex', 'codex-model', 375000), row('2026-10-13', 'Codex', 'codex-small', 75000)]);
      // 1,500,000 tokens over 40 quota points = 37,500 tokens per 1%.
      expect(document.querySelector('#period-breakdown thead')!.textContent).toContain('Weekly quota (est.)');
      expect(cells()).toEqual(['10%', '2%']);
      expect(document.querySelector('#period-breakdown tr.period-row .quota-share-cell')!.textContent).toBe('12%');
      expect(document.querySelector('#period-breakdown tr.model-row .quota-share-cell')!.getAttribute('title')).toContain('not measured per model');
    });
    it('marks models without a usable rate and tiny shares', () => {
      setup([row('2026-10-13', 'Codex', 'codex-model', 375), row('2026-10-13', 'Claude', 'claude-model', 100000)]);
      expect(cells().sort()).toEqual(['<0.1%', '—'].sort());
      expect(document.querySelector('#period-breakdown tr.period-row .quota-share-cell')!.textContent).toBe('≥ <0.1%');
    });
    it('estimates from one natively attributed account, but not once attribution is inferred', () => {
      const mine = usageAccount('Codex', identity)!;
      setup([{ ...row('2026-10-13', 'Codex', 'codex-model', 375000), account: mine }], true);
      expect(cells()).toEqual(['7.5%']);
      expect(document.querySelector('#period-breakdown tr.model-row .quota-share-cell')!.getAttribute('title')).toContain('Local estimate');
      setup([{ ...row('2026-10-13', 'Codex', 'codex-model', 375000), account: mine, accountSource: 'inferred' }], true);
      expect(cells()).toEqual(['—']);
    });
    it('hides the estimate when another known account shares the history', () => {
      const other = usageAccount('Codex', { ...identity, email: 'other@test.invalid' })!;
      setup([row('2026-10-13', 'Codex', 'codex-model', 375000), { ...row('2026-10-13', 'Codex', 'codex-model', 375000), account: other }]);
      expect(cells()).toEqual(['—']);
    });
  });
  it('plots recent cycles with their figures underneath and lets users show earlier resets', () => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', plan: 'plus' };
    const quotaHistory: QuotaObservation[] = Array.from({ length: 15 }, (_, i) => ({ provider: 'Codex',
      accountId: usageAccount('Codex', identity)!.id, plan: 'plus', label: '5h', from: now - (i + 1) * 5 * 3600000,
      resetsAt: now - i * 5 * 3600000, to: now - i * 5 * 3600000 - 60000, observedTokens: 1000 * (i + 1), usedPercent: 10 }));
    render({ ...value, accounts: { Codex: { status: 'ready', account: identity } }, quotaHistory });
    const root = document.querySelector('#quota-estimates')!;
    document.querySelector<HTMLButtonElement>('#tab-quota')!.click();
    const metric = root.querySelector<HTMLButtonElement>('.quota-chart-control .dropdown-trigger')!;
    metric.click();
    root.querySelector<HTMLElement>('.quota-chart-control [data-value="observedTokens"]')!.click();
    expect(metric.textContent).toBe('Recorded tokens');
    expect(root.querySelector('[data-field="tokens"].is-metric')).not.toBeNull();
    expect(root.querySelector('.quota-trend-history table')).toBeNull();
    expect(root.querySelectorAll('.quota-chart-mark')).toHaveLength(12); expect(cycleCells(root, 'tokens')).toHaveLength(12);
    expect(root.querySelector('.quota-chart-caption')!.textContent).toContain('Latest 12 of 15');
    const button = root.querySelector<HTMLButtonElement>('.quota-chart-more')!; expect(button.textContent).toBe('Show all 15 cycles');
    button.click();
    expect(root.querySelectorAll('.quota-chart-mark')).toHaveLength(15); expect(cycleCells(root, 'tokens')).toHaveLength(15);
    expect(root.querySelector<HTMLElement>('.quota-chart-more')!.textContent).toBe('Show latest 12');
    // A quota refresh rebuilds the panel without collapsing what the user opened.
    render({ ...value, accounts: { Codex: { status: 'ready', account: identity } }, quotaHistory });
    expect(cycleCells(document.querySelector('#quota-estimates')!, 'tokens')).toHaveLength(15);
    expect(root.querySelector('.quota-chart-control .dropdown-caption')!.textContent).toBe('Recorded tokens');
    // The cycle start heads each column for screen readers.
    expect(root.querySelector('.quota-cycle-cell[data-field="start"]')?.tagName).toBe('TH');
    expect(root.querySelector('.quota-cycle-cell[data-field="start"]')?.getAttribute('scope')).toBe('col');
    document.querySelector<HTMLButtonElement>('#quota-estimates .quota-chart-more')!.click(); expect(cycleCells(document.querySelector('#quota-estimates')!, 'tokens')).toHaveLength(12);
  });
  it('collapses weekly reset jitter and labels only the current reading in both table and chart', () => {
    const now = Date.parse('2026-10-27T23:30:00+07:00'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', plan: 'plus' };
    const old: QuotaObservation = { provider: 'Codex', accountId: usageAccount('Codex', identity)!.id, plan: 'plus', label: 'Weekly',
      from: Date.parse('2026-10-25T16:45:25+07:00'), to: Date.parse('2026-10-26T11:57:31+07:00'), resetsAt: Date.parse('2026-11-01T16:45:25+07:00'), observedTokens: 41907611, usedPercent: 17 };
    const first = { ...old, from: Date.parse('2026-10-26T13:13:13+07:00'), to: Date.parse('2026-10-27T22:34:15+07:00'),
      resetsAt: Date.parse('2026-11-02T13:13:13+07:00'), observedTokens: 194911940, usedPercent: 35 };
    const latest = { ...first, from: first.from - 1000, resetsAt: first.resetsAt - 1000, to: Date.parse('2026-10-27T23:09:15+07:00'), observedTokens: 222856032, usedPercent: 39 };
    const account = { status: 'ready' as const, account: identity, updatedAt: now, quota: { status: 'available' as const,
      windows: [{ id: 'weekly', label: '7d', resetsAt: latest.resetsAt + 500, usedPercent: 39 }] } };
    render({ ...value, data: undefined, accounts: { Codex: account }, quotaHistory: [first, latest, old] });
    const root = document.querySelector('#quota-estimates')!;
    expect(cycleCells(root, 'start')).toHaveLength(2);
    expect(cycleCells(root, 'start').filter(cell => cell.textContent?.includes('Current'))).toHaveLength(1);
    expect(latestCell(root, 'tokens').textContent).toBe('222,856,032');
    expect(root.querySelectorAll('.quota-chart-point[data-current=true]')).toHaveLength(1);
    expect(root.querySelector('.quota-cycle-capacity')?.getAttribute('data-basis')).toBe('current');
    render({ ...value, data: undefined, accounts: { Codex: { ...account, quota: { ...account.quota, windows: [{ ...account.quota.windows[0]!, resetsAt: latest.resetsAt + 86400000 }] } } }, quotaHistory: [first, latest, old] });
    expect(document.querySelectorAll('#quota-estimates .quota-chart-point[data-current=true]')).toHaveLength(0);
    expect(document.querySelector('.quota-cycle-capacity')?.getAttribute('data-basis')).toBe('history');
  });
  it('uses the last full-quota start for labels and current status, closing it immediately on a new full reading', () => {
    const now = Date.parse('2026-10-27T23:30:00+07:00'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', plan: 'plus' };
    const scope = { provider: 'Codex' as const, accountId: usageAccount('Codex', identity)!.id, plan: 'plus', label: 'Weekly' as const };
    const from = now - 86400000;
    const sample: QuotaObservation = { ...scope, from, to: now, resetsAt: now + 6 * 86400000, observedTokens: 1000, usedPercent: 20,
      cycleStartedAt: from, cycleStartKnown: true, startUsedPercent: 0 };
    const account = { status: 'ready' as const, account: identity, updatedAt: now, quota: { status: 'available' as const,
      windows: [{ id: 'weekly', label: '7d', resetsAt: now + 2 * 86400000, usedPercent: 20 }] } };
    const quotaCycleStarts = [{ ...scope, from, startUsedPercent: 0, usedPercent: 20, to: now }];
    render({ ...value, data: undefined, accounts: { Codex: account }, quotaCycleStarts, quotaHistory: [sample] });
    const root = document.querySelector('#quota-estimates')!;
    expect(root.querySelector('.quota-cycle-table th')?.textContent).toBe('Cycle start');
    expect(root.querySelectorAll('.quota-chart-point[data-current=true]')).toHaveLength(1);
    expect(latestCell(root, 'start').getAttribute('title')).toContain(`${new Date(from).toLocaleString()} – ${new Date(now).toLocaleString()}`);
    expect(root.querySelector('.quota-cycle-capacity')?.getAttribute('data-basis')).toBe('current');
    vi.spyOn(Date, 'now').mockReturnValue(now + 60000);
    render({ ...value, data: undefined, accounts: { Codex: { ...account, updatedAt: now + 60000,
      quota: { ...account.quota, windows: [{ ...account.quota.windows[0]!, usedPercent: 0 }] } } }, quotaCycleStarts, quotaHistory: [sample] });
    expect(document.querySelectorAll('#quota-estimates .quota-chart-point[data-current=true]')).toHaveLength(0);
    expect(latestCell(document, 'start').textContent).not.toContain('Current');
    expect(document.querySelector('.quota-cycle-capacity')?.getAttribute('data-basis')).toBe('history');
    const partial = { ...sample, cycleStartKnown: false, startUsedPercent: 30, usedPercent: 10 };
    render({ ...value, data: undefined, accounts: { Codex: account }, quotaCycleStarts: [{ ...quotaCycleStarts[0]!, startUsedPercent: 30, usedPercent: 40 }], quotaHistory: [partial] });
    expect(latestCell(document, 'start').textContent).toContain('Partial');
    expect(document.querySelector('.quota-interval-chart')?.textContent).toContain('100% start not observed');
    expect(document.querySelector('.quota-interval-chart')?.textContent).toContain('70% → 60%');
    expect([...document.querySelectorAll('.quota-chart-axis span')].map(label => label.textContent)).toEqual(['0%', '100% remaining']);
    expect(document.querySelector<HTMLElement>('.quota-interval-remaining')?.style.width).toBe('60%');
    expect(document.querySelector<HTMLElement>('.quota-interval-delta')?.style.width).toBe('10%');
    expect(document.querySelector('#quota-estimates')?.textContent).toMatch(/Left in this cycle≈ 6[kK]/);
  });
  it('shows persisted API baseline progress and then the API ratio without local attribution', () => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', plan: 'plus' };
    const account = { status: 'ready' as const, account: identity, updatedAt: now,
      quota: { status: 'available' as const, windows: [{ id: 'weekly', label: '7d', usedPercent: 18, resetsAt: now + 86400000 }] },
      usage: { source: 'API' as const, status: 'available' as const, accountId: usageAccount('Codex', identity)!.id, updatedAt: now, summary: { lifetimeTokens: 10200000 } } };
    const latest = quotaMeters('Codex', account, now)[0]!, start = { ...latest, to: now - 60000, totalTokens: 10000000, usedPercent: 16 };
    const baseline = { start, latest };
    render({ ...value, data: undefined, accounts: { Codex: { ...account, usage: { ...account.usage, summary: { lifetimeTokens: start.totalTokens } } } }, quotaBaselines: [{ start, latest: start }] });
    expect(document.querySelector('#quota-estimates')!.textContent).toContain('Waiting for API tokens to update');
    render({ ...value, data: undefined, accounts: { Codex: account }, quotaBaselines: [baseline] });
    expect(document.querySelector('.quota-estimate-value')!.getAttribute('title')).toBe('100,000 tokens per percentage point');
    render({ ...value, data: undefined, accounts: { Codex: account }, quotaBaselines: [baseline], quotaHistory: [{ provider: 'Codex', accountId: latest.accountId,
      plan: 'plus', label: 'Weekly', from: start.to, to: now, resetsAt: latest.resetsAt, observedTokens: 200000, usedPercent: 2, source: 'API' }] });
    const root = document.querySelector('#quota-estimates')!;
    expect(root.querySelector('.quota-estimate-value')!.getAttribute('title')).toBe('100,000 tokens per percentage point');
    expect(root.querySelector('.quota-estimate-source')!.getAttribute('title')).toContain('API counters');
    expect(root.querySelector('.quota-local-warning')).toBeNull();
    expect(latestCell(root, 'remaining').textContent).toBe('84% → 82%');
    expect(latestCell(root, 'tokens').textContent).toBe('200,000');
    expect(latestCell(root, 'used').textContent).toBe('2');
    expect(latestCell(root, 'rate').getAttribute('title')).toBe('200,000 tokens ÷ 2 percentage points');
    expect(root.textContent).toContain('Left in this cycle≈ 8.2M');
    expect(root.querySelector('.quota-cycle-capacity')?.textContent).toContain('Full cycle≈ 10M');
    expect(root.querySelector('.quota-cycle-capacity')?.getAttribute('data-basis')).toBe('current');
    const before = root.textContent; choose('filter-provider', 'Claude'); expect(root.textContent).toBe(before);
  });
  it('shows legacy API deltas without inventing a 100% starting point', () => {
    const now = Date.parse('2026-10-13T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', plan: 'plus' };
    const sample: QuotaObservation = { provider: 'Codex', accountId: usageAccount('Codex', identity)!.id, plan: 'plus', label: '5h', source: 'API',
      from: now - 60000, to: now, resetsAt: now + 3600000, observedTokens: 200000, usedPercent: 2 };
    render({ ...value, data: undefined, accounts: { Codex: { status: 'ready', account: identity } }, quotaHistory: [sample] });
    expect(latestCell(document, 'remaining').textContent).toBe('Start unknown'); expect(latestCell(document, 'tokens').textContent).toBe('200,000');
    expect(latestCell(document, 'used').textContent).toBe('2');
    expect(document.querySelector('.quota-cycle-capacity')?.getAttribute('title')).toContain('10,000,000 estimated tokens for 100% quota');
    expect(document.querySelector('.quota-cycle-capacity')?.getAttribute('data-basis')).toBe('history');
  });
  it('filters restore history, selects visible conversations, previews impact and sends only the delete token', () => {
    const group = (id: string, projectId: string, kind: 'checkpoints' | 'undo' = 'checkpoints') => ({ id, projectId, project: `L:/Code/${projectId}`, label: kind === 'undo' ? 'Last restore backup' : `Codex:${id}`, kind, count: 2, bytes: 1024, reclaimable: 512, createdAt: 1000, updatedAt: 2000 });
    const histories = [group('first', 'one'), group('second', 'two'), group('backup', 'one', 'undo')];
    const storage = { status: 'ready' as const, root: 'root', histories, total: 3000 };
    render({ ...value, storage }); choose('storage-project', 'one'); choose('storage-kind', 'checkpoints');
    expect(document.querySelectorAll('.storage-history-row')).toHaveLength(1);
    document.querySelector<HTMLButtonElement>('#storage-select-visible')!.click();
    expect(document.querySelector('#storage-selection')!.textContent).toContain('1 selected · 2 restore points · frees at least 512 B');
    expect(document.querySelector('.storage-history-size')!.textContent).toBe('512 Bof 1.0 KB referenced');
    document.querySelector<HTMLButtonElement>('#storage-history-preview')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'previewHistoryDeletion', value: { ids: ['first'] } });
    const checkbox = document.querySelector<HTMLInputElement>('.storage-history-row input')!;
    render({ ...value, storage, accounts: { Claude: { status: 'loading' } } });
    expect(document.querySelector('.storage-history-row input')).toBe(checkbox);
    const historyPlan = { token: 'approved-history', createdAt: Date.now(), histories: [histories[0]!], records: [], files: [], bytes: 0 };
    render({ ...value, storage: { ...storage, historyPlan } });
    const dialog = document.querySelector<HTMLDialogElement>('dialog#storage-history-plan')!;
    expect(dialog.open).toBe(true);
    expect(document.querySelector('#storage-history-impact')!.textContent).toContain('permanently unavailable');
    expect(document.querySelector('#storage-history-plan-files')!.textContent).toContain('shared');
    expect(document.querySelector<HTMLInputElement>('.storage-history-row input')!.disabled).toBe(true);
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'storage', value: undefined });
    document.querySelector<HTMLButtonElement>('#storage-history-delete')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'deleteHistory', value: { token: 'approved-history' } });
    render({ ...value, storage: { ...storage, histories: histories.slice(1), historyResult: { checkpointsRemoved: 2, trackingStopped: 0, removed: 1, bytes: 100, skipped: 1, failures: ['locked: EBUSY'] } } });
    expect(dialog.open).toBe(false);
    expect(document.querySelector('#storage-selection')!.textContent).toContain('No history selected');
    expect(document.querySelector('#storage-history-result')!.textContent).toContain('Deleted 2 restore points');
    expect(document.querySelector('#storage-history-result')!.textContent).not.toContain('tracking');
    expect(document.querySelector('#storage-history-result')!.textContent).toContain('locked: EBUSY');
  });
  it('offers change tracking baselines as opt-in cleanup and explains that tracking stops', () => {
    const tracking = { id: 'track', projectId: 'one', project: 'L:/Code/big', label: 'Change tracking baseline', kind: 'tracking' as const, count: 0, bytes: 2048, reclaimable: 1024, createdAt: 1, updatedAt: 2 };
    const checkpoint = { id: 'one', projectId: 'one', project: 'L:/Code/big', label: 'Codex:one', kind: 'checkpoints' as const, count: 3, bytes: 1, reclaimable: 1, createdAt: 1, updatedAt: 2 };
    const storage = { status: 'ready' as const, root: 'root', histories: [tracking, checkpoint], cleanable: { files: 0, bytes: 0 } };
    render({ ...value, storage }); choose('storage-kind', 'tracking');
    expect(document.querySelectorAll('.storage-history-row')).toHaveLength(1);
    expect(document.querySelector('.storage-history-row')!.textContent).toContain('Deleting stops change tracking for this project');
    document.querySelector<HTMLButtonElement>('#storage-select-visible')!.click();
    expect(document.querySelector('#storage-selection')!.textContent).toBe('1 selected · 0 restore points · 1 tracking baseline · frees at least 1.0 KB');
    choose('storage-kind', '');
    document.querySelector<HTMLButtonElement>('#storage-clean-all')!.click();
    const kind = (name: string) => document.querySelector<HTMLInputElement>(`input[data-clean-kind="${name}"]`)!;
    expect(kind('tracking').checked).toBe(false); expect(kind('tracking').disabled).toBe(false);
    expect(document.querySelector('#storage-clean-choices')!.textContent).toContain('1 project · baseline and its restore points · stops change tracking');
    kind('tracking').click(); document.querySelector<HTMLButtonElement>('#storage-clean-review')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'previewCleanAll', value: { kinds: ['checkpoints', 'tracking'] } });
    const historyPlan = { token: 'track', createdAt: Date.now(), histories: [tracking], records: [], files: [], bytes: 1024, kinds: ['tracking' as const] };
    render({ ...value, storage: { ...storage, historyPlan } });
    expect(document.querySelector('#storage-history-plan-heading')!.textContent).toBe('Clean up change tracking');
    const impact = document.querySelector('#storage-history-impact')!.textContent;
    expect(impact).toContain('Change tracking stops in 1 project'); expect(impact).not.toContain('permanently unavailable'); expect(impact).not.toContain('tracking baselines stay');
    expect(document.querySelector('#storage-history-plan-groups')!.textContent).toContain('stops tracking');
    render({ ...value, storage: { ...storage, historyResult: { checkpointsRemoved: 0, trackingStopped: 1, removed: 3, bytes: 1024, skipped: 0, failures: [] } } });
    expect(document.querySelector('#storage-history-result')!.textContent).toContain('Deleted 0 restore points · stopped change tracking in 1 project · 1.0 KB freed');
  });
  it('quick-selects the biggest space savers or stale history within the current filters', () => {
    const day = 86_400_000, now = Date.now();
    const group = (id: string, reclaimable: number, age: number, projectId = 'one') => ({ id, projectId, project: projectId, label: `Codex:${id}`, kind: 'checkpoints' as const, count: 1, bytes: reclaimable + 100, reclaimable, createdAt: now - age, updatedAt: now - age });
    const histories = [group('huge', 900, 0), group('big', 300, 10 * day), group('small', 50, 40 * day), group('shared', 0, 40 * day), group('other', 5000, 40 * day, 'two')];
    render({ ...value, storage: { status: 'ready', root: 'root', histories } }); choose('storage-project', 'one');
    const selected = () => [...document.querySelectorAll<HTMLInputElement>('.storage-history-row input')].filter(input => input.checked).map(input => input.dataset.historyId);
    const quick = document.querySelector<HTMLSelectElement>('#storage-quick-select')!;
    choose('storage-quick-select', 'space'); expect(selected()).toEqual(['huge', 'big']); expect(quick.value).toBe('');
    choose('storage-quick-select', 'week'); expect(selected()).toEqual(['big', 'small', 'shared']);
    choose('storage-quick-select', 'month'); expect(selected()).toEqual(['small', 'shared']);
    document.querySelector<HTMLButtonElement>('#storage-history-preview')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'previewHistoryDeletion', value: { ids: ['small', 'shared'] } });
  });
  it('lets the storage heading choose what to clean up and confirms it from the same preview', () => {
    const histories = [{ id: 'one', projectId: 'one', project: 'project', label: 'Codex:one', kind: 'checkpoints' as const, count: 3, bytes: 1, reclaimable: 1, createdAt: 1, updatedAt: 2 }];
    const button = document.querySelector<HTMLButtonElement>('#storage-clean-all')!, chooser = document.querySelector<HTMLDialogElement>('#storage-clean-choices')!;
    const review = document.querySelector<HTMLButtonElement>('#storage-clean-review')!;
    const kind = (name: string) => document.querySelector<HTMLInputElement>(`input[data-clean-kind="${name}"]`)!;
    render({ ...value, storage: { status: 'ready', root: 'root', histories: [], cleanable: { files: 0, bytes: 0 } } }); expect(button.disabled).toBe(true);
    const storage = { status: 'ready' as const, root: 'root', histories, cleanable: { files: 2, bytes: 2048 } };
    render({ ...value, storage }); expect(button.disabled).toBe(false); expect(chooser.open).toBe(false);
    document.querySelector<HTMLButtonElement>('[data-page="storage"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-storage-page="unused"]')!.click();
    button.click(); expect(chooser.open).toBe(true);
    chooser.dispatchEvent(new Event('cancel', { cancelable: true })); expect(chooser.open).toBe(false);
    expect(document.activeElement).toBe(button);
    button.click(); expect(chooser.open).toBe(true);
    expect(postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'previewCleanAll' }));
    expect(kind('checkpoints').checked).toBe(true); expect(kind('unused').checked).toBe(true);
    expect(kind('undo').disabled).toBe(true); expect(chooser.textContent).toContain('3 restore points in 1 conversation');
    kind('unused').click(); expect(kind('unused').checked).toBe(false);
    kind('checkpoints').click(); expect(review.disabled).toBe(true);
    kind('checkpoints').click();
    review.click(); expect(chooser.open).toBe(false);
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'previewCleanAll', value: { kinds: ['checkpoints'] } });
    const historyPlan = { token: 'chosen', createdAt: Date.now(), histories, records: [], files: [], bytes: 0, kinds: ['checkpoints' as const, 'unused' as const] };
    render({ ...value, storage: { ...storage, historyPlan } });
    expect(chooser.open).toBe(false); expect(button.disabled).toBe(true);
    expect(document.querySelector('#storage-history-plan-heading')!.textContent).toBe('Clean up message checkpoints and unused snapshots');
    expect(document.querySelector('#storage-history-impact')!.textContent).toContain('Every message checkpoint will be permanently unavailable');
    expect(document.querySelector('#storage-history-impact')!.textContent).not.toContain('restore backup');
    expect(document.querySelector('#storage-history-delete')!.textContent).toBe('Clean up');
    document.querySelector<HTMLButtonElement>('#storage-history-delete')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'deleteHistory', value: { token: 'chosen' } });
    render({ ...value, storage: { ...storage, historyPlan: { ...historyPlan, token: 'selected', kinds: undefined } } });
    expect(document.querySelector('#storage-history-delete')!.textContent).toBe('Delete history');
  });
  it('shows deletion progress inside the preview that started it without rebuilding history rows', () => {
    const histories = [{ id: 'one', projectId: 'one', project: 'project', label: 'Codex:one', kind: 'checkpoints' as const, count: 1, bytes: 1, reclaimable: 1, createdAt: 1, updatedAt: 2 }];
    const plan = { token: 'cleanup', createdAt: Date.now(), files: [{ relative: 'reviews/history/blobs/a', bytes: 2048, modified: 1, changed: 1, inode: 1 }], bytes: 4096 };
    const storage = { status: 'cleaning' as const, root: 'root', histories, plan };
    render({ ...value, storage });
    const cleanup = document.querySelector<HTMLElement>('#storage-cleanup-progress')!, bar = document.querySelector<HTMLProgressElement>('#storage-cleanup-progress-bar')!;
    expect(cleanup.hidden).toBe(false); expect(document.querySelector<HTMLElement>('#storage-history-progress')!.hidden).toBe(true);
    expect(bar.hasAttribute('value')).toBe(false); expect(cleanup.textContent).toContain('Checking references');
    const row = document.querySelector('.storage-history-row');
    render({ ...value, storage: { ...storage, progress: { phase: 'removing', done: 3, total: 4, bytes: 3072, totalBytes: 4096 } } });
    expect(bar.value).toBe(75); expect(cleanup.textContent).toContain('Removing files'); expect(cleanup.textContent).toContain('75% · 3 / 4 files');
    expect([...cleanup.querySelectorAll<HTMLElement>('.storage-steps li')].map(step => step.dataset.state)).toEqual(['done', 'active', 'pending']);
    expect(document.querySelector('#storage-status')!.textContent).toContain('3 / 4 files');
    expect(document.querySelector('.storage-history-row')).toBe(row);
    render({ ...value, storage: { status: 'cleaning', root: 'root', histories, historyPlan: { ...plan, histories, records: [] }, progress: { phase: 'history', done: 0, total: 1, bytes: 0, totalBytes: 2048 } } });
    expect(cleanup.hidden).toBe(true); expect(document.querySelector('#storage-history-progress')!.textContent).toContain('Updating restore history');
    // Deletion checks references again after editing history; the steps must not move backwards.
    render({ ...value, storage: { status: 'cleaning', root: 'root', histories, historyPlan: { ...plan, histories, records: [] }, progress: { phase: 'checking', done: 0, total: 1, bytes: 0, totalBytes: 2048 } } });
    const steps = () => [...document.querySelectorAll<HTMLElement>('#storage-history-progress .storage-steps li')].map(step => step.dataset.state);
    expect(steps()).toEqual(['done', 'active', 'pending', 'pending']);
    expect(document.querySelector('#storage-history-progress-phase')!.textContent).toBe('Checking references again…');
    render({ ...value, storage: { status: 'ready', root: 'root', histories, result: { removed: 4, bytes: 4096, skipped: 0, failures: [] } } });
    expect(document.querySelector<HTMLElement>('#storage-history-progress')!.hidden).toBe(true);
    expect(document.querySelector('#storage-result .storage-done')!.textContent).toBe('4.0 KB freed');
  });
  it('uses recent storage progress for the ETA without rerendering usage', () => {
    vi.useFakeTimers();
    try {
      const plan = { token: 'approved', createdAt: Date.now(), files: [], bytes: 100 };
      render({ ...value, storage: { status: 'cleaning', root: 'root', plan } });
      const count = document.querySelector('#storage-cleanup-progress-count')!;
      const coverage = document.querySelector('#usage-coverage details');
      const tick = (done: number, token = plan.token) => window.dispatchEvent(new MessageEvent('message', { data: {
        type: 'storageProgress', token, progress: { phase: 'removing', done, total: 100, bytes: done, totalBytes: 100 },
      } }));
      tick(0);
      vi.advanceTimersByTime(4000);
      tick(20);
      expect(count.textContent).toContain('20 / 100 files');
      expect(count.textContent).toContain('about 16 s left');
      tick(99, 'old-preview');
      expect(count.textContent).toContain('20 / 100 files');
      expect(document.querySelector('#usage-coverage details')).toBe(coverage);
      vi.advanceTimersByTime(8000);
      expect(count.textContent).toContain('no new files processed for 8 s');
      expect(count.textContent).not.toContain('left');
      tick(30);
      expect(count.textContent).not.toContain('left');
      vi.advanceTimersByTime(4000);
      tick(70);
      expect(count.textContent).toContain('about 3 s left');
      render(value);
      tick(100);
      expect(document.querySelector<HTMLElement>('#storage-cleanup-progress')!.hidden).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('renders untrusted history labels as text and disables history deletion on unreadable metadata', () => {
    const histories = [{ id: 'one', projectId: 'one', project: 'project', label: '<img src=x onerror=alert(1)>', kind: 'checkpoints' as const, count: 1, bytes: 1, reclaimable: 1, createdAt: 1, updatedAt: 2 }];
    render({ ...value, storage: { status: 'ready', root: 'root', histories } });
    expect(document.querySelector('#storage-histories img')).toBeNull(); expect(document.querySelector('#storage-histories')!.textContent).toContain('<img');
    render({ ...value, storage: { status: 'ready', root: 'root', histories, cleanupBlocked: 'Unreadable metadata' } });
    expect(document.querySelector<HTMLButtonElement>('#storage-history-preview')!.disabled).toBe(true);
    expect(document.querySelector<HTMLInputElement>('.storage-history-row input')!.disabled).toBe(true);
  });
  it('keeps history rows on quota/status updates and rebuilds them after a usage refresh', () => {
    render(); choose('filter-range', 'all'); document.getElementById('period-toggle-all')!.click();
    const row = document.querySelector('#period-breakdown tr.model-row')!;
    expect(row).toBeTruthy();
    render({ ...value, accounts: { Claude: { ...value.accounts!.Claude!, status: 'loading' } } });
    expect(document.querySelector('#period-breakdown tr.model-row')).toBe(row);
    render({ ...value, data: { ...value.data!, files: value.data!.files + 1 } });
    expect(document.querySelector('#period-breakdown tr.model-row')).not.toBe(row);
  });
  it('opens the shared cleanup picker from the unused-files card and shows cleanup failures', () => {
    const histories = [{ id: 'one', projectId: 'one', project: 'project', label: 'Codex:one', kind: 'checkpoints' as const, count: 1, bytes: 1024, reclaimable: 1024, createdAt: 1, updatedAt: 2 }];
    render({ ...value, storage: { status: 'ready', root: 'C:/profile/globalStorage/agent-tandem', histories, cleanable: { bytes: 1024, files: 1 } } });
    postMessage.mockClear();
    document.querySelector<HTMLButtonElement>('[data-page="storage"]')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'storage', value: undefined });
    document.querySelector<HTMLButtonElement>('[data-storage-page="unused"]')!.click();
    expect(document.querySelector('#storage-path')!.textContent).toContain('globalStorage');

    const preview = document.querySelector<HTMLButtonElement>('#storage-preview')!;
    const chooser = document.querySelector<HTMLDialogElement>('#storage-clean-choices')!;
    const checked = () => [...chooser.querySelectorAll<HTMLInputElement>('input:checked')].map(input => input.dataset.cleanKind);
    expect(preview.closest('.storage-card')!.textContent).toContain('Clean up unused files');
    preview.click();
    expect(chooser.open).toBe(true);
    expect(checked()).toEqual(['unused']);
    document.querySelector<HTMLInputElement>('input[data-clean-kind="checkpoints"]')!.click();
    document.querySelector<HTMLButtonElement>('#storage-clean-choices-cancel')!.click();
    expect(document.activeElement).toBe(preview);
    preview.click();
    expect(checked()).toEqual(['unused']);
    document.querySelector<HTMLButtonElement>('#storage-clean-review')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'previewCleanAll', value: { kinds: ['unused'] } });
    expect(document.querySelector('#storage-plan')).toBeNull();

    const historyPlan = { token: 'unused-preview', createdAt: Date.now(), histories: [], records: [], kinds: ['unused' as const], bytes: 1024,
      files: [{ relative: 'reviews/history/blobs/old', bytes: 1024, modified: 0, changed: 0, inode: 1 }] };
    render({ ...value, storage: { status: 'ready', root: 'root', histories, cleanable: { files: 1, bytes: 1024 }, historyPlan } });
    expect(document.querySelector('#storage-history-plan-heading')!.textContent).toBe('Clean up unused snapshots');
    expect(document.querySelector('#storage-history-plan-summary')!.textContent).toBe('1.0 KB reclaimable · 1 snapshot file');
    expect(document.querySelector('#storage-history-plan-files')!.textContent).toContain('reviews/history/blobs/old');
    document.querySelector<HTMLButtonElement>('#storage-history-delete')!.click();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'deleteHistory', value: { token: 'unused-preview' } });

    render({ ...value, storage: { status: 'ready', root: 'root', total: 0, cleanable: { files: 0, bytes: 0 }, result: { removed: 1, bytes: 1024, skipped: 2, failures: ['locked: EBUSY'] } } });
    expect(document.querySelector('#storage-result')!.textContent).toContain('locked: EBUSY');
    expect(document.querySelector('#storage-result')!.textContent).toContain('2 changed or newly protected');
    expect(preview.disabled).toBe(true);
  });
  it('disables cleanup while loading or when metadata protection cannot be verified', () => {
    render({ ...value, storage: { status: 'loading', root: 'root' } });
    expect(document.querySelector<HTMLButtonElement>('#storage-preview')!.disabled).toBe(true);
    render({ ...value, storage: { status: 'ready', root: 'root', cleanupBlocked: 'Unreadable checkpoint metadata' } });
    expect(document.querySelector('#storage-error')!.textContent).toContain('Unreadable checkpoint');
    expect(document.querySelector<HTMLButtonElement>('#storage-preview')!.disabled).toBe(true);
  });
  it('labels API and Local sources, never adds server tokens to local totals, and preserves zero/null semantics', () => {
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', id: 'workspace-one' };
    const accountId = usageAccount('Codex', identity)!.id;
    const status = { status: 'ready' as const, account: identity, usage: codexTokenActivity({ summary: { lifetimeTokens: 9000000, peakDailyTokens: null, currentStreakDays: 0 }, dailyUsageBuckets: [{ startDate: '2026-10-09', tokens: 700000 }] }, accountId, Date.now()) };
    render({ ...value, accounts: { Codex: status } }); choose('filter-range', 'all');
    const api = document.querySelector('#api-activity')!;
    expect(api.closest('section')?.querySelector('h2 [data-source="API"]')?.textContent).toBe('API');
    expect(document.querySelector('.local-usage-heading h2 [data-source="Local"]')?.textContent).toBe('Local');
    expect(api.textContent).toContain('codex@test.invalid');
    expect(api.querySelector('strong')?.getAttribute('title')).toBe('700,000');
    expect([...api.querySelectorAll('strong')].map(node => node.getAttribute('title'))).toContain('9,000,000');
    expect(api.textContent).toContain('Not reported by API'); expect(api.textContent).toContain('Current streak0');
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('1,200');
    expect(document.querySelector('#totals [data-cost=total]')!.getAttribute('title')).toContain('Local tokens × API prices');
    choose('filter-model', 'codex-model');
    expect(api.textContent).toContain('Model filter: Local only');
    expect(api.querySelector('strong')?.getAttribute('title')).toBe('700,000');
    render({ ...value, accounts: { Codex: { ...status, status: 'loading' } } });
    expect(api.textContent).toContain('previous snapshot'); expect(api.querySelector('.skeleton')).toBeNull();
    choose('filter-account', UNKNOWN_ACCOUNT);
    expect(api.textContent).toContain('API token activity unavailable'); expect(api.querySelector('strong')).toBeNull();
    choose('filter-provider', 'Claude'); expect(api.textContent).toContain('No personal-account token activity API');
  });
  it('shows matching Local range usage when daily API reporting lags, and clears the fallback for a reported zero', () => {
    const identity = { signedIn: true, email: 'one@test.invalid', method: 'ChatGPT', id: 'workspace-one' };
    const account = usageAccount('Codex', identity)!;
    const other = usageAccount('Codex', { ...identity, id: 'workspace-two', email: 'two@test.invalid' })!;
    const raw = { summary: { lifetimeTokens: 9000000 }, dailyUsageBuckets: [{ startDate: '2026-10-08', tokens: 100 }] };
    const status = { status: 'ready' as const, account: identity, usage: codexTokenActivity(raw, account.id, Date.now()) };
    const fixture = { ...value, accounts: { Codex: status }, data: { ...value.data!, days: [
      { ...row('2026-10-09', 'Codex', 'one-model', 1200000), account },
      { ...row('2026-10-09', 'Codex', 'two-model', 200000), account },
      { ...row('2026-10-08', 'Codex', 'one-model', 9000000), account },
      { ...row('2026-10-09', 'Codex', 'one-model', 9000000), account: other },
      row('2026-10-09', 'Codex', 'one-model', 9000000), row('2026-10-09', 'Claude', 'one-model', 9000000),
    ] } };
    render(fixture);
    choose('filter-range', 'custom'); choose('filter-from', '2026-10-09'); choose('filter-to', '2026-10-10');
    const api = document.querySelector('#api-activity')!;
    expect(api.querySelector('.api-activity-coverage')!.textContent).toContain('through 2026-10-08');
    expect(api.querySelector('.api-activity-coverage')!.textContent).toContain('have not been reported');
    expect(api.querySelector('.api-activity-local [title]')!.getAttribute('title')).toBe('1,400,000 local tokens');
    expect(api.querySelector('strong')!.getAttribute('title')).toBe('Not reported by API');
    choose('filter-model', 'one-model');
    expect(api.querySelector('.api-activity-local [title]')!.getAttribute('title')).toBe('1,200,000 local tokens');
    const scroll = vi.fn(); document.getElementById('totals')!.scrollIntoView = scroll;
    api.querySelector<HTMLButtonElement>('.api-activity-local button')!.click(); expect(scroll).toHaveBeenCalled();
    render({ ...fixture, accounts: { Codex: { ...status, usage: codexTokenActivity({ ...raw, dailyUsageBuckets: [{ startDate: '2026-10-09', tokens: 0 }] }, account.id) } } });
    expect(api.querySelector('.api-activity-local')).toBeNull();
    expect(api.querySelector('strong')!.getAttribute('title')).toBe('0');
    choose('filter-provider', 'Claude'); expect(api.querySelector('.api-activity-local')).toBeNull();
  });
  it('keeps partially reported API range totals visible with their latest reported date', () => {
    const identity = { signedIn: true, email: 'one@test.invalid', method: 'ChatGPT' };
    const account = usageAccount('Codex', identity)!;
    render({ ...value, accounts: { Codex: { status: 'ready', account: identity, usage: codexTokenActivity({
      dailyUsageBuckets: [{ startDate: '2026-10-08', tokens: 100 }, { startDate: '2026-10-09', tokens: 200 }],
    }, account.id) } } });
    choose('filter-range', 'custom'); choose('filter-from', '2026-10-08'); choose('filter-to', '2026-10-10');
    const api = document.querySelector('#api-activity')!;
    expect(api.querySelector('strong')!.getAttribute('title')).toBe('300');
    expect(api.querySelector('.api-activity-coverage')!.textContent).toContain('through 2026-10-09');
    expect(api.querySelector('.api-activity-coverage')!.textContent).toContain('have not been reported');
    expect(api.querySelector('.api-activity-local')).toBeNull();
  });
  it('scopes account usage and quota together without switching native sign-in', () => {
    const one = usageAccount('Codex', { signedIn: true, email: 'one@test.invalid', method: 'ChatGPT' })!;
    const two = usageAccount('Codex', { signedIn: true, email: 'two@test.invalid', method: 'ChatGPT' })!;
    render({ ...value, data: { ...value.data!, days: [
      { ...row('2026-10-09', 'Codex', 'one-model', 200), account: one },
      { ...row('2026-10-09', 'Codex', 'two-model', 600), account: two },
      row('2026-10-09', 'Claude', 'unknown-model', 400),
    ] } });
    choose('filter-range', 'all');
    expect(document.querySelectorAll('#account-breakdown tbody tr')).toHaveLength(3);
    expect(document.querySelector('#account-breakdown')!.textContent).toContain('Unknown account');
    const quotaBefore = document.querySelector('#quota-estimates')!.textContent;
    choose('filter-account', one.id);
    expect(document.querySelector('#filter-scope-trigger .dropdown-caption')!.textContent).toBe('one@test.invalid');
    expect(document.querySelector('#filter-scope-trigger .dropdown-description')!.textContent).toContain('Codex');
    expect(document.querySelector('#filter-scope-trigger .dropdown-description')!.textContent).not.toContain('Unattributed history');
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('200');
    expect(document.querySelector('#period-breakdown')!.textContent).toContain('one-model');
    expect(document.querySelector('#period-breakdown')!.textContent).not.toContain('two-model');
    expect(document.querySelector('#usage-chart')!.textContent).toContain('one-model');
    expect(document.querySelectorAll('#account-breakdown tbody tr')).toHaveLength(1);
    expect(document.querySelector('#quota-estimates')!.textContent).not.toBe(quotaBefore);
    expect(document.querySelector('#quota-estimates')!.textContent).toContain('one@test.invalid');
    expect(document.querySelector('#quota-estimates')!.textContent).not.toContain('claude@example.test');
    render({ ...value, data: { ...value.data!, days: [{ ...row('2026-10-09', 'Codex', 'one-model', 200), account: one }] } });
    expect((document.querySelector('#filter-account') as HTMLSelectElement).value).toBe(one.id);
    document.getElementById('reset-filters')!.click();
    expect((document.querySelector('#filter-account') as HTMLSelectElement).value).toBe('');
    render(); choose('filter-range', 'all'); choose('filter-account', UNKNOWN_ACCOUNT);
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('1,200');
    // A provider option shows every account of that provider and clears a picked account.
    pickScope('provider:Codex');
    expect((document.querySelector('#filter-account') as HTMLSelectElement).value).toBe('');
    expect((document.querySelector('#filter-provider') as HTMLSelectElement).value).toBe('Codex');
    expect(document.querySelector('#filter-scope-trigger')!.textContent).toContain('All Codex');
    // Unknown history from one provider's card keeps that provider, and the picker names that slice.
    pickScope('');
    const unknownCard = [...document.querySelectorAll<HTMLElement>('.account-group[data-provider=Claude]')].find(card => card.textContent?.includes('Unknown account'))!;
    unknownCard.querySelector<HTMLButtonElement>('.account-group-open')!.click();
    expect((document.querySelector('#filter-account') as HTMLSelectElement).value).toBe(UNKNOWN_ACCOUNT);
    expect((document.querySelector('#filter-provider') as HTMLSelectElement).value).toBe('Claude');
    expect((document.querySelector('#filter-scope') as HTMLSelectElement).value).toBe('unknown:Claude');
    expect(document.querySelector('#filter-scope-trigger')!.textContent).toContain('Unknown Claude Code account');
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('400');
  });
  it('shows skeletons before data arrives, preserves data during refresh and clears loading on an error', () => {
    const dashboard = document.getElementById('dashboard')!;
    expect(dashboard.getAttribute('aria-busy')).toBe('true');
    expect(document.querySelectorAll('#totals .skeleton-value')).toHaveLength(5);
    expect(document.querySelector('#totals strong')).toBeNull();
    expect(document.querySelectorAll('#usage-chart .skeleton-bar')).toHaveLength(9);
    expect(document.querySelector('#accounts .skeleton')).not.toBeNull();
    render({ status: 'loading', preferences: value.preferences });
    choose('filter-range', 'all'); expect(document.querySelector('#period-breakdown .skeleton')).not.toBeNull();
    render(); choose('filter-range', 'all');
    expect(document.querySelector('#totals .skeleton')).toBeNull();
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('1,200');
    render({ ...value, status: 'loading' });
    expect(dashboard.dataset.loading).toBe('true'); expect(document.querySelector('#totals .skeleton')).toBeNull();
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('1,200');
    render({ status: 'error', error: 'Could not read history', preferences: value.preferences });
    expect(dashboard.getAttribute('aria-busy')).toBe('false'); expect(dashboard.dataset.loading).toBe('false');
    expect(document.querySelector('#dashboard-error')!.textContent).toBe('Could not read history');
    expect(document.querySelector('#dashboard .skeleton')).toBeNull();
  });
  it('filters USD costs with usage while preserving current-window quota estimates', () => {
    const now = Date.parse('2026-10-10T08:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const codex = { ...row('2026-10-10', 'Codex', 'gpt-5.3-codex', 1100000), input: 1000000, output: 100000, cacheRead: 800000 };
    codex.cost = apiCost('Codex', codex.model, codex);
    const claude = { ...row('2026-10-10', 'Claude', 'claude-sonnet-4-6', 1000000), input: 900000, output: 100000, cacheRead: 500000, cacheWrite: 300000 };
    claude.cost = apiCost('Claude', claude.model, claude);
    render({ ...value, data: { ...value.data!, updatedAt: now, days: [codex, claude], recent: [{ timestamp: now - 3600000, provider: 'Codex', accountId: usageAccount('Codex', { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT' })!.id, total: codex.total }] }, accounts: {
      Codex: { status: 'ready', account: { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT' }, updatedAt: now, quota: { status: 'available', windows: [{ id: '5h', label: '5h', usedPercent: 25, resetsAt: now + 3600000 }] } },
    } });
    expect(document.querySelector('#totals [data-cost=total] strong')!.getAttribute('title')).toBe('4.965000 USD for priced token usage');
    expect(document.querySelector('#totals')!.textContent).toContain('Cache write');
    expect(document.querySelector('#period-breakdown')!.textContent).toContain('API USD');
    const quota = document.querySelector('#quota-estimates')!;
    expect(quota.textContent).toContain('tokens / 1%');
    expect(quota.querySelector('.quota-estimate-value')!.getAttribute('title')).toBe('44,000 tokens per percentage point');
    const before = quota.textContent;
    choose('filter-provider', 'Claude');
    expect(document.querySelector('#totals [data-cost=total] strong')!.getAttribute('title')).toBe('3.075000 USD for priced token usage');
    expect(quota.textContent).toBe(before);
    choose('filter-provider', 'Codex');
    expect(document.querySelector('#totals [data-cost=total] strong')!.getAttribute('title')).toBe('1.890000 USD for priced token usage');
  });
  it('shows the weighted lifetime ratio and changes across cycles independent of dashboard filters', () => {
    const now = Date.parse('2026-10-11T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', plan: 'plus' };
    const sample: QuotaObservation = { provider: 'Codex', accountId: usageAccount('Codex', identity)!.id, plan: 'plus', label: '5h',
      from: now - 12 * 3600000, resetsAt: now - 7 * 3600000, to: now - 8 * 3600000, observedTokens: 1000000, usedPercent: 25 };
    render({ ...value, accounts: { Codex: { status: 'ready', account: identity } }, quotaHistory: [sample,
      { ...sample, from: now - 6 * 3600000, resetsAt: now - 3600000, to: now - 2 * 3600000, observedTokens: 2000000, usedPercent: 25 },
    ] });
    const root = document.getElementById('quota-estimates')!;
    expect(root.querySelector('.quota-estimate-value')?.getAttribute('title')).toBe('60,000 tokens per percentage point');
    expect(root.querySelector('.quota-trend-change')?.textContent).toBe('+100% vs earlier');
    expect(root.textContent).toContain('Local · 2 cycles');
    expect(cycleCells(root, 'tokens')).toHaveLength(2);
    expect(latestCell(root, 'tokens').getAttribute('title')).toBe('2,000,000');
    expect(latestCell(root, 'capacity').getAttribute('title')).toBe('8,000,000');
    expect(latestCell(root, 'change').textContent).toBe('+100%'); expect(latestCell(root, 'change').dataset.direction).toBe('up');
    const before = root.textContent;
    choose('filter-provider', 'Claude'); choose('filter-range', 'all');
    expect(root.textContent).toBe(before);
  });
  it('keeps cycle history closed until asked for and leaves it open across quota refreshes', () => {
    const now = Date.parse('2026-10-11T06:00:00Z'); vi.spyOn(Date, 'now').mockReturnValue(now);
    const identity = { signedIn: true, email: 'codex@test.invalid', method: 'ChatGPT', plan: 'plus' };
    const sample: QuotaObservation = { provider: 'Codex', accountId: usageAccount('Codex', identity)!.id, plan: 'plus', label: '5h',
      from: now - 6 * 3600000, resetsAt: now - 3600000, to: now - 2 * 3600000, observedTokens: 2000000, usedPercent: 25 };
    const fixture = { ...value, accounts: { Codex: { status: 'ready' as const, account: identity } }, quotaHistory: [sample] };
    const history = () => document.querySelector<HTMLDetailsElement>('#quota-estimates .quota-history')!;
    render(fixture); expect(history().open).toBe(false); expect(history().querySelector('.quota-cycle-table')).not.toBeNull();
    history().open = true; history().dispatchEvent(new Event('toggle')); render(fixture); expect(history().open).toBe(true);
    history().open = false; history().dispatchEvent(new Event('toggle')); render(fixture); expect(history().open).toBe(false);
  });
  it('opens an account from anywhere on its row, except the other buttons inside it', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 9, 9, 12).getTime()); render(); choose('filter-range', 'all');
    const unknown = () => [...document.querySelectorAll<HTMLElement>('.account-group')].find(item => item.textContent?.includes('Unknown account'))!;
    expect(unknown().querySelector('.account-group-open')!.getAttribute('aria-label')).toBe('View usage: Unknown account');
    unknown().querySelector<HTMLButtonElement>('button:not(.account-group-open)')!.click();
    expect(document.querySelector<HTMLDialogElement>('#attribution-dialog')!.open).toBe(true); expect(document.querySelector<HTMLSelectElement>('#filter-account')!.value).toBe('');
    unknown().querySelector<HTMLElement>('.account-heading-identity')!.click();
    expect(document.querySelector<HTMLSelectElement>('#filter-account')!.value).toBe(UNKNOWN_ACCOUNT);
  });
  it('filters Yesterday as the previous local calendar date across month and year boundaries', () => {
    const clock = vi.spyOn(Date, 'now');
    for (const [today, yesterday] of [[new Date(2026, 9, 1, 0, 15), '2026-09-30'], [new Date(2027, 0, 1, 23, 45), '2026-12-31']] as const) {
      clock.mockReturnValue(today.getTime());
      render({ ...value, data: { ...value.data!, days: [row(yesterday, 'Codex', 'codex-model', 200), row(today.getFullYear() === 2027 ? '2027-01-01' : '2026-10-01', 'Codex', 'codex-model', 900)] } });
      choose('filter-range', 'yesterday');
      expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('200');
      expect(document.querySelectorAll('#period-breakdown tr.period-row')).toHaveLength(1);
      expect(document.getElementById('custom-dates')!.hidden).toBe(true);
      render({ ...value, data: { ...value.data!, days: [row(yesterday, 'Codex', 'codex-model', 400)] } });
      expect((document.getElementById('filter-range') as HTMLSelectElement).value).toBe('yesterday');
      expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('400');
    }
  });
  it('defaults to today with daily grouping and resets to today after browsing other ranges', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 9, 9, 12).getTime());
    render();
    expect((document.getElementById('filter-range') as HTMLSelectElement).value).toBe('today');
    expect((document.getElementById('filter-group') as HTMLSelectElement).value).toBe('day');
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('600');
    expect(document.querySelectorAll('#period-breakdown tr.period-row')).toHaveLength(1);
    expect(document.querySelectorAll('#period-breakdown tr.model-row')).toHaveLength(1);
    // A single day has no timeline, so its models are labelled bars and need no legend or column chart.
    expect(document.querySelectorAll('.chart-column')).toHaveLength(0); expect(document.querySelector('#chart-legend')!.children).toHaveLength(0);
    expect([...document.querySelectorAll('.model-bar')].map(bar => bar.querySelector('strong')!.textContent)).toEqual(['600']);
    expect(document.querySelector('#period-breakdown td.total-cell')!.getAttribute('title')).toBe('600');
    choose('filter-range', 'all'); expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('1,200');
    document.getElementById('reset-filters')!.click();
    expect((document.getElementById('filter-range') as HTMLSelectElement).value).toBe('today');
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('600');
    render({ ...value, status: 'loading' });
    expect((document.getElementById('filter-range') as HTMLSelectElement).value).toBe('today');
    expect(document.getElementById('dashboard')!.getAttribute('aria-busy')).toBe('true');
  });
  it('opens dashboard first, renders global totals/accounts, and filters provider/model without losing controls on refresh', () => {
    render(); choose('filter-range', 'all'); expect(document.getElementById('dashboard')!.hidden).toBe(false); expect(document.getElementById('preferences')!.hidden).toBe(true);
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('1,200');
    expect(document.querySelectorAll('#period-breakdown tr.model-row')).toHaveLength(0);
    document.getElementById('period-toggle-all')!.click(); expect(document.querySelectorAll('#period-breakdown tr.model-row')).toHaveLength(3);
    expect(document.querySelectorAll('#chart-legend > span')).toHaveLength(2);
    const swatches = () => [...document.querySelectorAll<HTMLElement>('#chart-legend .model-swatch')].map(item => item.style.background);
    const colors = swatches(); expect(new Set(colors).size).toBe(2);
    expect(document.querySelector('#accounts')!.textContent).toContain('claude@example.test');
    expect(document.querySelector('#accounts')!.textContent).toContain('75% left');
    choose('filter-provider', 'Codex'); expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('800');
    expect(colors).toContain(swatches()[0]); expect(swatches()).toHaveLength(1);
    expect(document.querySelectorAll('#filter-model option')).toHaveLength(2);
    choose('filter-model', 'codex-model'); render({ ...value, status: 'loading' });
    expect((document.getElementById('filter-model') as HTMLSelectElement).value).toBe('codex-model');
    expect((document.getElementById('refresh') as HTMLButtonElement).disabled).toBe(false);
    choose('filter-provider', 'Claude'); expect((document.getElementById('filter-model') as HTMLSelectElement).value).toBe('');
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('400');
  });
  it('regroups all usage by week/month and applies custom date ranges without inflating totals', () => {
    render(); choose('filter-range', 'all'); choose('filter-group', 'month');
    expect(document.querySelector('#period-title')!.textContent).toBe('Monthly breakdown by model');
    expect(document.querySelectorAll('#period-breakdown tr.period-row')).toHaveLength(2);
    const toggleAll = document.getElementById('period-toggle-all')!; expect(toggleAll.textContent).toBe('Expand all'); toggleAll.click(); expect(toggleAll.textContent).toBe('Collapse all');
    const toggle = document.querySelector<HTMLButtonElement>('#period-breakdown .period-toggle')!, models = document.querySelectorAll('#period-breakdown tr.model-row').length;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    toggle.closest('tr')!.querySelector<HTMLElement>('.quota-share-cell')!.click();
    expect(document.querySelectorAll('#period-breakdown tr.model-row').length).toBeLessThan(models);
    const collapsedToggle = document.querySelector<HTMLButtonElement>('#period-breakdown .period-toggle')!;
    expect(collapsedToggle.getAttribute('aria-expanded')).toBe('false');
    collapsedToggle.focus();
    collapsedToggle.click();
    expect(document.activeElement?.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelectorAll('#period-breakdown tr.model-row')).toHaveLength(models);
    document.getElementById('period-toggle-all')!.click(); expect(document.querySelectorAll('#period-breakdown tr.model-row')).toHaveLength(0);
    document.getElementById('period-toggle-all')!.click(); expect(document.querySelectorAll('#period-breakdown tr.model-row')).toHaveLength(models);
    choose('filter-group', 'week'); expect(document.querySelector('#period-caption')!.textContent).toContain('Monday');
    choose('filter-range', 'custom'); choose('filter-from', '2026-10-01'); choose('filter-to', '2026-10-31');
    expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('1,000');
    choose('filter-to', '2026-09-01'); expect(document.getElementById('dashboard-error')!.hidden).toBe(false);
    document.getElementById('reset-filters')!.click(); choose('filter-range', 'all'); expect(document.querySelector('#totals strong')!.getAttribute('title')).toBe('1,200');
  });
  it('edits preferences through the host bridge and a repeated status-bar open returns to Dashboard', () => {
    render(); document.querySelector<HTMLButtonElement>('[data-page="preferences"]')!.click();
    const sections = [...document.querySelectorAll('#preferences > section')];
    expect(sections.map(section => section.querySelectorAll('.preference-card').length)).toEqual([1, 1, 1]);
    expect(sections.map(section => section.querySelectorAll('.preference-card > .preference-row').length)).toEqual([9, 1, 2]);
    const toggle = document.getElementById('show-status-quota') as HTMLInputElement; toggle.checked = false; toggle.dispatchEvent(new Event('change'));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { showQuotaInStatusBar: false } });
    choose('default-grouping', 'month'); expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { grouping: 'month' } });
    expect((document.getElementById('claude-conversation-target') as HTMLSelectElement).value).toBe('official');
    choose('claude-conversation-target', 'agentTandem'); expect(postMessage).toHaveBeenLastCalledWith({ type: 'preferences', value: { claudeConversationTarget: 'agentTandem' } });
    expect(document.getElementById('manage-clis')).toBeNull();
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'dashboard' } }));
    expect(document.getElementById('dashboard')!.hidden).toBe(false);
    document.getElementById('refresh')!.click(); expect(postMessage).toHaveBeenLastCalledWith({ type: 'refresh', value: undefined });
  });
  it('offers to delete kept token history only when some exists, and marks conversations whose transcript is gone', () => {
    render(value); choose('filter-range', 'all');
    expect(document.querySelector('#usage-coverage')!.textContent).not.toContain('Delete kept token history');
    const days = [row('2026-10-14', 'Codex', 'model', 200)];
    render({ ...value, data: { ...value.data!, days, retained: { conversations: 2, tokens: 1234 }, conversations: [{ key: 'Codex:gone', id: 'gone', provider: 'Codex', firstAt: 1, lastAt: 2, days, transcriptDeleted: true }] } });
    expect(document.querySelector('#usage-coverage')!.textContent).toContain('1,234 tokens from 2 conversations');
    postMessage.mockClear();
    [...document.querySelectorAll<HTMLButtonElement>('#usage-coverage button')].find(button => button.textContent === 'Delete kept token history…')!.click();
    expect(postMessage.mock.calls.at(-1)![0]).toMatchObject({ type: 'purgeRetainedUsage' });
    document.querySelector<HTMLButtonElement>('#conversation-breakdown .conversation-link')!.click();
    expect(document.querySelector('#conversation-meta')!.textContent).toContain('Transcript deleted, tokens kept');
  });
  it('renders empty/error/incomplete states, never treats model/account text as HTML, and pages long periods', () => {
    render({ ...value, status: 'error', error: 'History unavailable', data: { ...value.data!, days: [], unreadableFiles: 1 } });
    choose('filter-range', 'all');
    expect(document.querySelector('#usage-chart')!.textContent).toContain('No recorded usage');
    expect(document.querySelector('#usage-coverage')!.textContent).toContain('Incomplete coverage');
    expect(document.querySelector('#dashboard-error')!.textContent).toBe('History unavailable');
    const days = Array.from({ length: 75 }, (_, i) => row(`2026-${String(Math.floor(i / 25) + 1).padStart(2, '0')}-${String(i % 25 + 1).padStart(2, '0')}`, 'Codex', '<img src=x onerror=alert(1)>', 200));
    render({ ...value, data: { ...value.data!, days } }); document.getElementById('period-toggle-all')!.click();
    expect(document.querySelector('#period-breakdown img:not(.provider-icon)')).toBeNull(); expect(document.querySelector('#period-breakdown .model-name')!.textContent).toContain('<img');
    expect(document.querySelector('#chart-legend img')).toBeNull(); expect(document.querySelector('#chart-legend')!.textContent).toContain('<img');
    expect(document.querySelectorAll('#period-breakdown tr.period-row')).toHaveLength(60);
    document.querySelector<HTMLButtonElement>('#period-breakdown > button')!.click(); expect(document.querySelectorAll('#period-breakdown tr.period-row')).toHaveLength(75);
    expect(document.querySelectorAll('.chart-column')).toHaveLength(30);
    render({ ...value, data: { ...value.data!, days: days.slice(0, 1) } });
    expect(document.querySelector('.model-bar')!.textContent).toContain('<img'); expect(document.querySelector('.model-bar img:not(.provider-icon)')).toBeNull();
  });
});
