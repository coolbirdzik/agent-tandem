import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PROVIDER_GLYPHS, QUOTA_GLYPHS, QUOTA_WINDOW_GLYPHS, compactCountdown, quotaGlyphCharacter, quotaStatuses } from '../src/core/quota-status';
import { quotaPeriod, quotaWindowText } from '../src/core/quota-windows';
import { statusBarPreferences, statusBarPreferenceChanges } from '../src/core/status-bar-preferences';

const state = { composeProvider: 'Claude' as const, accounts: {
  Codex: { status: 'ready' as const, account: { signedIn: true, email: 'codex@test', plan: 'plus', method: 'ChatGPT' }, quota: { status: 'available' as const,
    windows: [{ id: '5h', label: '5h', usedPercent: 25, resetsAt: Date.now() + 86400000 }, { id: '7d', label: '7d', usedPercent: 10 }, { id: 'reserve', label: 'Reserve', usedPercent: 0 }], bankedResets: { availableCount: 2 } } },
  Claude: { status: 'ready' as const, quota: { status: 'available' as const, windows: [{ id: '5h', label: '5h', usedPercent: 90 }] } },
} };
it('shows both agents and all quota windows by default, independent of the selected chat agent', () => {
  const statuses = quotaStatuses(state, statusBarPreferences());
  expect(statuses.map(value => value.provider)).toEqual(['Codex', 'Claude']);
  expect(statuses[0]!.text).toContain('Reserve 100%'); expect(statuses[0]!.text).toContain('↻ 2');
  expect(statuses[1]!.text).toBe('$(agent-tandem-claude) $(agent-tandem-quota-window-5h) 10%');
});
it.each([['active', 'Claude'], ['codex', 'Codex'], ['claude', 'Claude']] as const)('supports %s visibility', (mode, provider) => {
  expect(quotaStatuses(state, statusBarPreferences({ providers: mode })).map(value => value.provider)).toEqual([provider]);
});
it('follows the conversation provider in active mode', () => {
  const statuses = quotaStatuses({ ...state, conversation: { conversation: { provider: 'Codex' } } as any }, statusBarPreferences({ providers: 'active' }));
  expect(statuses.map(value => value.provider)).toEqual(['Codex']);
});
it('customizes text and field order while retaining all quota and banked reset details on hover', () => {
  const status = quotaStatuses(state, statusBarPreferences({ providers: 'codex', fields: ['account', 'plan', 'reset', 'quota'], quotaWindows: 'main' }))[0]!;
  expect(status.text).toContain('$(agent-tandem-codex) codex@test · plus · $(agent-tandem-quota-window-5h) 75% · in '); expect(status.text).not.toContain('reset'); expect(status.text).not.toContain('Reserve'); expect(status.text).not.toContain('banked');
  expect(status.tooltip).toContain('Reserve: 100% remaining'); expect(status.tooltip).toContain('Banked resets: 2 available');
  expect(quotaStatuses(state, statusBarPreferences({ fields: [] }))[1]!.text).toBe('$(agent-tandem-claude)');
});
it('keeps unknown provider quota visible without inventing a percentage', () => {
  expect(quotaStatuses({}, statusBarPreferences()).map(value => value.text)).toEqual(['$(agent-tandem-codex) Quota —', '$(agent-tandem-claude) Quota —']);
});
it('puts each reset countdown on its own quota window in compact styles and keeps spelled-out text mode', () => {
  const now = Date.now(), windows = [{ id: '5h', label: '5h', usedPercent: 25, resetsAt: now + 134 * 60000 + 30000 }, { id: '7d', label: '7d', usedPercent: 60, resetsAt: now + (3 * 1440 + 240) * 60000 + 30000 }];
  const accounts = { Codex: { status: 'ready' as const, quota: { status: 'available' as const, windows } } };
  const show = (style: 'compact' | 'minimal' | 'text', fields: ('quota' | 'reset')[] = ['quota', 'reset']) => quotaStatuses({ accounts }, statusBarPreferences({ providers: 'codex', style, fields }))[0]!.label;
  expect(show('compact')).toBe('$(agent-tandem-quota-window-5h) 75% · in 2h14m · $(agent-tandem-quota-window-7d) 40% · in 3d4h');
  expect(show('minimal')).toBe('$(agent-tandem-quota-level-6)$(agent-tandem-quota-level-3) 40% · in 3d4h');
  expect(show('compact', ['reset'])).toBe('$(agent-tandem-quota-window-5h) · in 2h14m · $(agent-tandem-quota-window-7d) · in 3d4h');
  expect(show('text')).toBe('5h 75% · 7d 40% · 5h reset 2h 14m · 7d reset 3d 4h');
});
it.each([[0, 'now'], [30000, '<1m'], [5 * 60000, '5m'], [60 * 60000, '1h'], [61 * 60000, '1h1m'], [25 * 3600000, '1d1h'], [2 * 86400000, '2d']] as const)('shortens a reset %s ms away to %s', (ms, text) => {
  expect(compactCountdown(1000 + ms, 1000)).toBe(text);
});
it('accepts empty, theme and hex agent colors and drops anything else', () => {
  expect(statusBarPreferences({ codexColor: 'charts.blue', claudeColor: '#A1b2C3' })).toMatchObject({ codexColor: 'charts.blue', claudeColor: '#A1b2C3' });
  expect(statusBarPreferences({ codexColor: 'red', claudeColor: 'url(x)' })).toMatchObject({ codexColor: '', claudeColor: '' });
  expect(statusBarPreferenceChanges({ codexColor: '', claudeColor: 'charts.orange' })).toEqual([{ key: 'statusBarCodexColor', value: '' }, { key: 'statusBarClaudeColor', value: 'charts.orange' }]);
  for (const color of ['blue', '#fff', 'charts.pink', 3]) expect(() => statusBarPreferenceChanges({ codexColor: color })).toThrow('Invalid status bar');
});
it('validates all custom settings before persistence and rejects unknown fields', () => {
  expect(statusBarPreferenceChanges({ fields: ['quota', 'quota', 'account'], alignment: 'left' })).toEqual([{ key: 'statusBarFields', value: ['quota', 'account'] }, { key: 'statusBarAlignment', value: 'left' }]);
  for (const value of [null, [], { providers: 'unknown' }, { fields: ['token'] }, { fields: 'quota' }, { alignment: 'middle' }, { quotaWindows: 'none' }, { style: 'bad' }, { unknown: true }, { providers: 'both', alignment: false }]) {
    expect(() => statusBarPreferenceChanges(value)).toThrow('Invalid status bar');
  }
});
it('supports icons only with full hover data and verbose detail labels without agent names in text mode', () => {
  const icons = quotaStatuses(state, statusBarPreferences({ style: 'icons' }));
  expect(icons.map(value => value.text)).toEqual(['$(agent-tandem-codex)', '$(agent-tandem-claude)']);
  expect(icons[0]!.tooltip).toContain('Codex · codex@test · plus'); expect(icons[0]!.tooltip).toContain('Banked resets: 2 available');
  expect(icons[1]!.tooltip).toContain('Claude Code'); expect(icons[1]!.tooltip).toContain('5h: 10% remaining');
  const full = quotaStatuses(state, statusBarPreferences({ style: 'text' }));
  expect(full[0]!.text).toContain('$(agent-tandem-codex) 5h 75%'); expect(full[0]!.text).toContain('2 banked resets');
  expect(full[0]!.label).not.toContain('Codex'); expect(full[1]!.label).not.toContain('Claude Code');
});
it('persists progress mode and shows each remaining quota window with compact banked resets', () => {
  expect(statusBarPreferenceChanges({ style: 'progress' })).toEqual([{ key: 'statusBarStyle', value: 'progress' }]);
  const status = quotaStatuses(state, statusBarPreferences({ style: 'progress', providers: 'codex', quotaWindows: 'main' }))[0]!;
  expect(status.text).toBe('$(agent-tandem-codex) $(agent-tandem-quota-window-5h) ███▊░ 75% · $(agent-tandem-quota-window-7d) ████▌ 90% · ↻ 2');
  expect(status.tooltip).toContain('5h: 75% remaining'); expect(status.tooltip).toContain('Reserve: 100% remaining');
});
it.each([[0, '█████ 100%'], [0.1, '████▉ 99.9%'], [27.5, '███▋░ 72.5%'], [99.9, '▏░░░░ 0.1%'], [100, '░░░░░ 0%']] as const)('shows fractional progress and percentages while reserving endpoints (used %s%%)', (usedPercent, bar) => {
  const [status] = quotaStatuses({ accounts: { Codex: { status: 'ready', quota: { status: 'available', windows: [{ id: '5h', label: '5h', usedPercent }] } } } }, statusBarPreferences({ providers: 'codex', style: 'progress' }));
  expect(status!.text).toBe(`$(agent-tandem-codex) $(agent-tandem-quota-window-5h) ${bar}`);
});
it('shows a quota ring per window and a minimal column meter with only the lowest percentage', () => {
  expect(statusBarPreferenceChanges({ style: 'rings' })).toEqual([{ key: 'statusBarStyle', value: 'rings' }]);
  expect(statusBarPreferenceChanges({ style: 'minimal' })).toEqual([{ key: 'statusBarStyle', value: 'minimal' }]);
  const [rings] = quotaStatuses(state, statusBarPreferences({ style: 'rings', providers: 'codex', quotaWindows: 'main' }));
  expect(rings!.text).toBe('$(agent-tandem-codex) $(agent-tandem-quota-window-5h) $(agent-tandem-quota-ring-6) 75% · $(agent-tandem-quota-window-7d) $(agent-tandem-quota-ring-7) 90% · ↻ 2');
  const [minimal] = quotaStatuses(state, statusBarPreferences({ style: 'minimal', providers: 'codex' }));
  expect(minimal!.text).toBe('$(agent-tandem-codex) $(agent-tandem-quota-level-6)$(agent-tandem-quota-level-7)$(agent-tandem-quota-level-8) 75% · ↻ 2');
  expect(minimal!.tooltip).toContain('7d: 90% remaining'); expect(minimal!.tooltip).toContain('Reserve: 100% remaining');
});
it.each([[0, 8], [0.1, 7], [50, 4], [99.9, 1], [100, 0]] as const)('reserves empty and full quota glyphs for the exact endpoints (used %s%%)', (usedPercent, eighths) => {
  const [status] = quotaStatuses({ accounts: { Codex: { status: 'ready', quota: { status: 'available', windows: [{ id: '5h', label: '5h', usedPercent }] } } } }, statusBarPreferences({ providers: 'codex', style: 'minimal' }));
  expect(status!.label).toBe(`$(agent-tandem-quota-level-${eighths}) ${Math.round(100 - usedPercent)}%`);
});
it('contributes every quota glyph as a product icon at the character the settings preview renders', () => {
  const icons = JSON.parse(readFileSync('package.json', 'utf8')).contributes.icons as Record<string, { default: { fontPath: string; fontCharacter: string } }>;
  for (const kind of Object.keys(QUOTA_GLYPHS)) for (let eighths = 0; eighths <= 8; eighths++) {
    const reference = `$(agent-tandem-quota-${kind}-${eighths})`, icon = icons[reference.slice(2, -1)]!;
    expect(icon.default.fontPath).toBe('./media/status-bar-icons-v4.ttf');
    expect(String.fromCodePoint(parseInt(icon.default.fontCharacter.slice(1), 16))).toBe(quotaGlyphCharacter(reference));
  }
  expect(quotaGlyphCharacter('$(agent-tandem-codex)')).toBeUndefined();
  for (const [name, code] of Object.entries(PROVIDER_GLYPHS)) expect(icons[`agent-tandem-${name}`]!.default).toEqual({ fontPath: './media/status-bar-icons-v4.ttf', fontCharacter: `\\${code.toString(16).toUpperCase()}` });
  for (const [label, code] of Object.entries(QUOTA_WINDOW_GLYPHS)) {
    const reference = `$(agent-tandem-quota-window-${label})`, icon = icons[reference.slice(2, -1)]!;
    expect(icon.default.fontPath).toBe('./media/status-bar-icons-v4.ttf');
    expect(parseInt(icon.default.fontCharacter.slice(1), 16)).toBe(code);
    expect(quotaGlyphCharacter(reference)).toBe(String.fromCodePoint(code));
  }
});
it('does not invent progress bars when quota is loading, unavailable or credit based', () => {
  const preferences = statusBarPreferences({ style: 'progress' });
  expect(quotaStatuses({}, preferences)[0]!.label).toBe('Quota —');
  expect(quotaStatuses({ accounts: { Codex: { status: 'loading' }, Claude: { status: 'ready', quota: { status: 'available', windows: [], credits: '$5' } } } }, preferences).map(status => status.label)).toEqual(['…', '$5']);
});
it('shows Kimi coding quota, platform balance and missing keys in the status bar', () => {
  const preferences = statusBarPreferences({ providers: 'custom', apps: ['Kimi Code', 'Kimi Platform'] });
  const profile = (provider: 'Kimi Code' | 'Kimi Platform', quota: object) => ({ id: provider, provider, label: provider, createdAt: 1, active: true, status: { status: 'ready', account: { signedIn: true, id: provider, method: 'API key · kimi.ai' }, quota } }) as any;
  const statuses = quotaStatuses({ managedAccounts: [
    profile('Kimi Code', { status: 'available', windows: [{ id: 'limit_5h', label: '5h', usedPercent: 30 }, { id: 'limit_month_total', label: 'Monthly', usedPercent: 80 }] }),
    profile('Kimi Platform', { status: 'available', windows: [], credits: 'Balance: $49.59' }),
  ] }, preferences);
  expect(statuses.map(status => status.label)).toEqual(['$(agent-tandem-quota-window-5h) 70% · $(agent-tandem-quota-window-30d) 20%', 'Kimi Platform · Balance: $49.59']);
  expect(statuses.map(status => status.icon)).toEqual(['agent-tandem-kimi', 'agent-tandem-kimi']); expect(statuses[0]!.tooltip).toContain('Kimi Code');
  expect(statuses[0]!.tone).toBe('warning'); expect(statuses[1]!.tooltip).not.toContain('has not been reported');
  expect(quotaStatuses({}, preferences)[0]!.text).toBe('$(agent-tandem-kimi) No API key');
});
it('badges daily and monthly windows, keeping the limit name around them', () => {
  const label = (style: 'compact' | 'text') => quotaStatuses({ accounts: { Codex: { status: 'ready', quota: { status: 'available', windows: [
    { id: 'day', label: '1d', usedPercent: 10 }, { id: 'month', label: '30d', usedPercent: 20 }, { id: 'extra', label: 'Extra usage · Monthly', usedPercent: 30 }, { id: 'year', label: '365d', usedPercent: 40 },
  ] } } } }, statusBarPreferences({ providers: 'codex', style }))[0]!.label;
  expect(label('compact')).toBe('$(agent-tandem-quota-window-1d) 90% · $(agent-tandem-quota-window-30d) 80% · Extra usage · $(agent-tandem-quota-window-30d) 70% · 365d 60%');
  expect(label('text')).toContain('30d 80%');
  expect(['1d', 'Spark · 30d', 'Monthly'].map(quotaWindowText)).toEqual(['daily', 'Spark · monthly', 'Monthly']);
});
it('matches near-exact window lengths to a period the way Codex does', () => {
  expect(['299m', '24h', '10079m', '730h', '31d', 'Monthly'].map(quotaPeriod)).toEqual(['5h', '1d', '7d', '30d', '30d', '30d']);
  expect(['1h', '3h', '14d', '365d', 'Reserve', ''].map(quotaPeriod)).toEqual(Array(6).fill(undefined));
  expect(quotaWindowText('Model · 730h')).toBe('Model · monthly');
});
it('supports custom status bar apps including Antigravity, Cursor and Claude Desktop', () => {
  expect(statusBarPreferenceChanges({ providers: 'custom', apps: ['Codex', 'Antigravity', 'Cursor', 'Antigravity'] })).toEqual([
    { key: 'statusBarProviders', value: 'custom' },
    { key: 'statusBarApps', value: ['Codex', 'Antigravity', 'Cursor'] },
  ]);
  expect(() => statusBarPreferenceChanges({ apps: ['UnknownApp'] })).toThrow('Invalid status bar');
  const statuses = quotaStatuses({
    accounts: {
      Antigravity: { status: 'ready', account: { signedIn: true, email: 'dev@agy.test', method: 'Antigravity account' }, quota: { status: 'available', windows: [{ id: 'gemini:5h', label: 'Gemini · 5h', usedPercent: 10 }, { id: 'gemini:7d', label: 'Gemini · 7d', usedPercent: 5 }] } },
      Cursor: { status: 'ready', account: { signedIn: true, email: 'dev@cursor.test', method: 'Cursor account' }, quota: { status: 'unavailable', windows: [] } },
      'Claude Desktop': { status: 'ready', account: { signedIn: true, email: 'dev@claude.test', method: 'Claude Desktop account' }, quota: { status: 'unavailable', windows: [] } },
    },
  }, statusBarPreferences({ providers: 'custom', apps: ['Antigravity', 'Cursor', 'Claude Desktop'] }));
  expect(statuses.map(s => s.provider)).toEqual(['Antigravity', 'Cursor', 'Claude Desktop']);
  expect(statuses[0]!.text).toBe('$(agent-tandem-gemini) Gemini · $(agent-tandem-quota-window-5h) 90% · $(agent-tandem-quota-window-7d) 95%');
  expect(statuses[1]!.text).toBe('$(symbol-event) Cursor · dev@cursor.test');
  expect(statuses[2]!.text).toBe('$(agent-tandem-claude) Claude Desktop · dev@claude.test');
});
