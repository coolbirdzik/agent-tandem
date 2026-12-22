import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const ui = vi.hoisted(() => ({ pick: vi.fn(), input: vi.fn() }));
vi.mock('vscode', () => ({ window: { showQuickPick: ui.pick, showInputBox: ui.input } }));
import { AccountManager } from '../src/host/account-manager';
import { AccountProfiles } from '../src/core/account-profiles';
import { kimiBalance, kimiCodeQuota, readKimiAccount, type KimiKey } from '../src/providers/kimi-quota';

const key = (value: string, region: KimiKey['region'] = 'global'): KimiKey => ({ version: 1, region, key: value });
const respond = (body: unknown, init?: ResponseInit) => vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(JSON.stringify(body), init));
const reading = { usages: { limit_5h: { used_ratio: 0.3, reset_time: '2026-12-20T18:00:00Z' }, limit_month_total: { used_ratio: '0.4' } } };

describe('Kimi account data', () => {
  it('reads current and older coding quota payloads, clamped to the meter range', () => {
    expect(kimiCodeQuota({ usages: { ...reading.usages, limit_7d: { used_ratio: 1.2 } } }).windows).toEqual([
      { id: 'limit_5h', label: '5h', usedPercent: 30, resetsAt: Date.parse('2026-12-20T18:00:00Z') },
      { id: 'limit_7d', label: '7d', usedPercent: 100 }, { id: 'limit_month_total', label: 'Monthly', usedPercent: 40 }]);
    expect(kimiCodeQuota({ usage: { limit: '100', used: '25' }, limits: [{ window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' }, detail: { limit: '200', remaining: '50', resetTime: '2026-12-20T18:00:00Z' } }] }).windows).toEqual([
      { id: 'limit:5h', label: '5h', usedPercent: 75, resetsAt: Date.parse('2026-12-20T18:00:00Z') }, { id: 'usage', label: '7d', usedPercent: 25 }]);
    expect(kimiCodeQuota({})).toMatchObject({ status: 'unavailable', windows: [] });
  });
  it('shows the platform balance in the currency of its site', () => {
    expect(kimiBalance({ data: { available_balance: 49.58894 } }, '$').credits).toBe('Balance: $49.59');
    expect(kimiBalance({ data: { available_balance: -3 } }, '¥').credits).toBe('Balance: -¥3.00');
    expect(kimiBalance({}, '$').status).toBe('unavailable');
  });
  it('sends each key only to the host of its own site', async () => {
    for (const [provider, region, url] of [['Kimi Code', 'global', 'https://api.kimi.ai/coding/v1/usages'], ['Kimi Code', 'china', 'https://api.kimi.com/coding/v1/usages'],
      ['Kimi Platform', 'global', 'https://api.moonshot.ai/v1/users/me/balance'], ['Kimi Platform', 'china', 'https://api.moonshot.cn/v1/users/me/balance']] as const) {
      const request = respond({}); await readKimiAccount(provider, key('sk-private-key', region), undefined, request as unknown as typeof fetch);
      expect(request).toHaveBeenCalledOnce(); expect(request.mock.calls[0]![0]).toBe(url);
      expect(request.mock.calls[0]![1]).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer sk-private-key' } });
    }
  });
  it('explains failures without echoing the key or the response', async () => {
    const read = (request: unknown, signal?: AbortSignal) => readKimiAccount('Kimi Code', key('sk-private-key'), signal, request as typeof fetch).catch(error => error);
    const rejected = await read(respond({ error: { message: 'sk-private-key is wrong' } }, { status: 401 }));
    expect(rejected.message).toContain('kimi.ai rejected'); expect(rejected.message).not.toContain('sk-private-key');
    const limited = await read(respond({}, { status: 429, headers: { 'retry-after': '120' } })); expect(limited.retryAfterAt).toBeGreaterThan(Date.now() + 100000);
    expect((await read(vi.fn(async () => { throw new Error('connect sk-private-key'); }))).message).toContain('Check your connection');
    const abort = new AbortController(); abort.abort(); const unused = respond({}); await read(unused, abort.signal); expect(unused).not.toHaveBeenCalled();
  });
});

describe('Kimi accounts', () => {
  const roots: string[] = [];
  afterEach(async () => { vi.clearAllMocks(); await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });
  async function fixture(request = respond(reading)) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-kimi-')); roots.push(root);
    const store = new AccountProfiles(root), openDesktop = vi.fn();
    const read = vi.fn(async (profile: any) => {
      if (typeof profile === 'string') throw new Error(`Unexpected native read of ${profile}`);
      return readKimiAccount(profile.provider, await store.readKey(profile), undefined, request as unknown as typeof fetch);
    });
    const manager = new AccountManager(store, { busy: () => true, project: () => undefined, current: () => undefined, read, executable: vi.fn(), changed: vi.fn(), update: vi.fn(), openDesktop,
      watchedDesktopProviders: () => ['Kimi Code', 'Kimi Platform'], readKey: (provider, value) => readKimiAccount(provider, value, undefined, request as unknown as typeof fetch) });
    const enter = (value: string, action: object = { action: 'add', provider: 'Kimi Code' }) => {
      ui.pick.mockImplementationOnce(async (items: any[]) => items[0]); ui.input.mockResolvedValueOnce(value); return manager.action(action);
    };
    return { root, store, manager, read, enter, openDesktop };
  }
  it('saves an entered key in its private profile and shows its quota without exposing it', async () => {
    const f = await fixture(); await f.enter('  sk-private-aaaa ');
    expect(ui.input.mock.calls[0]![0]).toMatchObject({ password: true });
    const [row] = f.manager.state.managedAccounts!;
    expect(row).toMatchObject({ provider: 'Kimi Code', label: 'Kimi Code (…aaaa)', active: true, status: { quota: { windows: [{ label: '5h', usedPercent: 30 }, { label: 'Monthly', usedPercent: 40 }] } } });
    expect(JSON.parse(await readFile(path.join(f.store.home(row!.id), 'api-key.json'), 'utf8'))).toEqual(key('sk-private-aaaa'));
    expect(JSON.stringify(f.manager.state)).not.toContain('sk-private'); expect(await readFile(path.join(f.root, 'accounts.json'), 'utf8')).not.toContain('sk-private');
    await f.enter('sk-private-aaaa'); expect(f.manager.state.managedAccounts).toHaveLength(1);
    await f.manager.action({ action: 'remove', id: row!.id }); await expect(readFile(path.join(f.store.home(row!.id), 'api-key.json'))).rejects.toThrow();
  });
  it('does not save a rejected or cancelled key', async () => {
    const f = await fixture(respond({}, { status: 401 })); await f.enter('sk-private-aaaa');
    expect(f.manager.state.accountsError).toContain('rejected'); expect((await f.store.read()).profiles).toEqual([]);
    await f.enter(''); expect(f.manager.state.accountsError).toBeUndefined(); expect((await f.store.read()).profiles).toEqual([]);
  });
  it('keeps other account actions available while the key prompt is open', async () => {
    const f = await fixture(); let submit!: (value: string) => void;
    ui.pick.mockImplementationOnce(async (items: any[]) => items[0]); ui.input.mockImplementationOnce(() => new Promise(resolve => { submit = resolve; }));
    const adding = f.manager.action({ action: 'add', provider: 'Kimi Code' });
    await vi.waitFor(() => expect(ui.input).toHaveBeenCalled());
    expect(f.manager.state.accountsBusy).toBeFalsy(); await f.manager.action({ action: 'refresh' }); expect(f.manager.state.accountsError).toBeUndefined();
    submit('sk-private-aaaa'); await adding; expect(f.manager.state.managedAccounts).toHaveLength(1); expect(f.manager.state.accountsBusy).toBe(false);
  });
  it('switches the shown key during an agent turn, keeps it after a restart and replaces a key in place', async () => {
    const f = await fixture(); await f.enter('sk-private-aaaa'); await f.enter('sk-private-bbbb');
    const id = (label: string) => f.manager.state.managedAccounts!.find(row => row.label.includes(label))!.id, second = id('bbbb');
    await f.manager.action({ action: 'switch', id: second });
    expect(f.manager.state.accountsError).toBeUndefined(); expect(f.manager.state.accountSwitch).toBeUndefined();
    expect(f.manager.state.managedAccounts!.filter(row => row.active).map(row => row.id)).toEqual([second]);
    expect((await new AccountProfiles(f.root).read()).profiles.find(row => row.selected)?.id).toBe(second);
    await f.enter('sk-private-cccc', { action: 'login', id: second });
    expect((await f.store.readKey(await f.store.get(second))).key).toBe('sk-private-cccc'); expect((await f.store.get(second)).selected).toBe(true);
    expect((await f.store.get(second)).label).toBe('Kimi Code (…cccc)'); await f.store.rename(second, 'Work');
    await f.enter('sk-private-dddd', { action: 'login', id: second }); expect((await f.store.get(second)).label).toBe('Work');
    await f.enter('sk-private-aaaa', { action: 'login', id: second }); expect(f.manager.state.accountsError).toContain('already saved');
  });
  it('refreshes saved keys without ever reading or opening a native app', async () => {
    const f = await fixture(); await f.enter('sk-private-aaaa'); const [row] = f.manager.state.managedAccounts!;
    await f.manager.action({ action: 'refreshAccount', id: row!.id });
    expect(f.read).toHaveBeenCalledOnce(); expect(f.read.mock.calls[0]![0]).toMatchObject({ id: row!.id }); expect(f.manager.state.managedAccounts![0]!.status?.status).toBe('ready');
    for (const action of ['importCurrent', 'importFile', 'open']) { await f.manager.action({ action, provider: 'Kimi Code' }); expect(f.manager.state.accountsError).toContain('Enter an API key'); }
    expect(f.openDesktop).not.toHaveBeenCalled(); await expect(f.store.importCurrent('Kimi Code')).rejects.toThrow('no native sign-in');
  });
});
