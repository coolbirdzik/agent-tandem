import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtemp, mkdir, rm, readFile, writeFile, access, readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ClaudeDesktopAccounts, isClaudeDesktopExecutable } from '../src/core/claude-desktop-accounts';
import { AccountProfiles } from '../src/core/account-profiles';

const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
const ONE = '11111111-1111-4111-8111-111111111111', TWO = '22222222-2222-4222-8222-222222222222';
async function write(file: string, content: string) { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, content); }
const read = (file: string) => readFile(file, 'utf8');
const missing = (file: string) => access(file).then(() => false, () => true);
/** A Claude Desktop user data folder signed in to one account, with app settings that must survive a switch. */
async function profile(home: string, uuid: string, email: string, extra: Record<string, unknown> = {}) {
  await write(path.join(home, 'config.json'), JSON.stringify({ locale: 'en-US', 'dxt:allowlistEnabled:x': true, lastKnownAccountUuid: uuid, 'oauth:tokenCache': `token-${email}`, 'oauth:tokenCacheV2': `token2-${email}`, [`coworkTrustedDeviceToken:${uuid}`]: `device-${email}`, ...extra }));
  await write(path.join(home, 'Network', 'Cookies'), `cookies-${email}`);
  await write(path.join(home, 'Local State'), `state-${email}`);
  await write(path.join(home, 'Local Storage', 'leveldb', '000003.log'), `\u0001{"uuid":"${uuid}","full_name":"Person","email_address":"${email}","memberships":[{"organization":{"name":"Team"}}]}`);
  await write(path.join(home, 'IndexedDB', 'https_claude.ai_0.indexeddb.leveldb', 'LOCK'), '');
  await write(path.join(home, 'IndexedDB', 'https_claude.ai_0.indexeddb.leveldb', '000005.ldb'), `idb-${email}`);
}
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tandem-claude-desktop-')); roots.push(root);
  const home = path.join(root, 'Claude');
  await profile(home, ONE, 'one@test.dev');
  await write(path.join(home, 'claude_desktop_config.json'), '{"mcpServers":{"keep":{}}}');
  await write(path.join(home, 'ant-did'), 'device-id');
  await write(path.join(home, 'window-state.json'), '{"x":1}');
  return { root, home };
}

describe('Claude Desktop sign-ins', () => {
  it('recognizes the desktop app by install path and never the Claude Code CLI', () => {
    expect(isClaudeDesktopExecutable(String.raw`C:\Program Files\WindowsApps\Claude_19.9903.1.0_x64__pzs8sxrjxfjjc\app\Claude.exe`)).toBe(true);
    expect(isClaudeDesktopExecutable(String.raw`L:\WindowsApps\Claude_19.1.0.0_x64__pzs8sxrjxfjjc\app\claude.exe`)).toBe(true);
    expect(isClaudeDesktopExecutable(String.raw`C:\Users\me\AppData\Local\AnthropicClaude\app-0.9.0\claude.exe`)).toBe(true);
    for (const cli of [String.raw`c:\Users\me\.vscode\extensions\anthropic.claude-code-2.1.346-win32-x64\resources\native-binary\claude.exe`, String.raw`C:\Users\me\.local\bin\claude.exe`, String.raw`C:\Users\me\AppData\Local\Claude-Data\claude_pzs8sxrjxfjjc\claude-code\2.1.0\claude.exe`, ''])
      expect(isClaudeDesktopExecutable(cli)).toBe(false);
  });

  it('reads identity from config.json and trusts only an email stored next to the signed-in account', async () => {
    const { home } = await fixture(), adapter = new ClaudeDesktopAccounts(async () => false);
    await write(path.join(home, 'Session Storage', '000001.log'), `{"email_address":"other@test.dev","memberships":[]}`);
    const identity = await adapter.identity(home);
    expect(identity).toMatchObject({ signedIn: true, method: 'Claude Desktop account', email: 'one@test.dev' });
    expect(JSON.stringify(identity)).not.toContain('token');
    await write(path.join(home, 'config.json'), JSON.stringify({ lastKnownAccountUuid: ONE }));
    expect((await adapter.identity(home)).signedIn).toBe(false);
  });

  it('switches only login state and auth keys, then rolls back exactly', async () => {
    const { root, home } = await fixture(), adapter = new ClaudeDesktopAccounts(async () => false);
    const saved = path.join(root, 'profiles', 'two'), other = path.join(root, 'other');
    await profile(other, TWO, 'two@test.dev');
    await adapter.capture(other, path.join(root, 'staging')); await adapter.commit(path.join(root, 'staging'), saved);
    // A saved copy holds only login items and auth keys: no MCP servers, device id or app settings.
    expect(JSON.parse(await read(path.join(adapter.snapshotDir(saved), 'config.json')))).not.toHaveProperty('locale');
    expect(await missing(path.join(adapter.snapshotDir(saved), 'IndexedDB', 'https_claude.ai_0.indexeddb.leveldb', 'LOCK'))).toBe(true);
    await rm(path.join(adapter.snapshotDir(saved), 'IndexedDB'), { recursive: true });
    await write(path.join(home, 'config.json.bak'), '{"lastKnownAccountUuid":"stale"}');
    const before = await read(path.join(home, 'config.json'));

    const progress = vi.fn(), rollback = await adapter.apply(saved, home, progress);
    const config = JSON.parse(await read(path.join(home, 'config.json')));
    expect(config).toMatchObject({ locale: 'en-US', 'dxt:allowlistEnabled:x': true, lastKnownAccountUuid: TWO, 'oauth:tokenCache': 'token-two@test.dev', [`coworkTrustedDeviceToken:${TWO}`]: 'device-two@test.dev' });
    expect(config).not.toHaveProperty(`coworkTrustedDeviceToken:${ONE}`);
    expect(await read(path.join(home, 'Network', 'Cookies'))).toBe('cookies-two@test.dev');
    // Missing login state in a saved account means signed out there, never the previous account's data.
    expect(await missing(path.join(home, 'IndexedDB'))).toBe(true);
    expect(await missing(path.join(home, 'config.json.bak'))).toBe(true);
    for (const [file, value] of [['claude_desktop_config.json', '{"mcpServers":{"keep":{}}}'], ['ant-did', 'device-id'], ['window-state.json', '{"x":1}']]) expect(await read(path.join(home, file!))).toBe(value);
    expect((await adapter.identity(home)).email).toBe('two@test.dev');

    await rollback(); expect(progress.mock.calls).toEqual([['running'], ['success']]);
    expect(await read(path.join(home, 'config.json'))).toBe(before);
    expect(await read(path.join(home, 'Network', 'Cookies'))).toBe('cookies-one@test.dev');
    expect(await read(path.join(home, 'IndexedDB', 'https_claude.ai_0.indexeddb.leveldb', '000005.ldb'))).toBe('idb-one@test.dev');
    expect(await read(path.join(home, 'config.json.bak'))).toContain('stale');
  });

  it('refuses to save or switch while the app is running, before writing anything', async () => {
    const { root, home } = await fixture(), running = new ClaudeDesktopAccounts(async () => true);
    const before = await read(path.join(home, 'config.json'));
    await expect(running.capture(home, path.join(root, 'staging'))).rejects.toThrow('Quit Claude Desktop');
    await mkdir(path.join(root, 'saved', 'claude-desktop'), { recursive: true });
    await write(path.join(root, 'saved', 'claude-desktop', 'config.json'), JSON.stringify({ lastKnownAccountUuid: TWO, 'oauth:tokenCache': 'x' }));
    await expect(running.apply(path.join(root, 'saved'), home)).rejects.toThrow('Quit Claude Desktop');
    expect(await read(path.join(home, 'config.json'))).toBe(before);
    expect(await missing(path.join(home, '.agenttandem-auth'))).toBe(true);
  });

  it('restores a switch interrupted mid-write before the next save', async () => {
    const { root, home } = await fixture(), adapter = new ClaudeDesktopAccounts(async () => false);
    const transaction = path.join(home, '.agenttandem-auth', 'crashed');
    await write(path.join(transaction, 'rollback', 'Network', 'Cookies'), 'cookies-one@test.dev');
    await write(path.join(transaction, 'rollback', 'config.json'), await read(path.join(home, 'config.json')));
    await write(path.join(transaction, 'journal.json'), JSON.stringify({ target: home, originals: ['Network', 'config.json'], applying: true, committed: false }));
    await write(path.join(home, 'Network', 'Cookies'), 'half-written');
    await write(path.join(home, 'Service Worker', 'x'), 'new item');
    await adapter.capture(home, path.join(root, 'staging'));
    expect(await read(path.join(home, 'Network', 'Cookies'))).toBe('cookies-one@test.dev');
    expect(await missing(path.join(home, 'Service Worker'))).toBe(true);
    expect(await readdir(path.join(home, '.agenttandem-auth'))).toEqual([]);
  });

  it('saves, deduplicates, switches and removes profiles without tokens in the registry', async () => {
    const { root, home } = await fixture(), adapter = new ClaudeDesktopAccounts(async () => false);
    const store = new AccountProfiles(path.join(root, 'accounts'), () => home, undefined, undefined, adapter);
    const first = await store.importCurrent('Claude Desktop'), again = await store.importCurrent('Claude Desktop');
    expect(again.id).toBe(first.id); expect((await store.read()).profiles).toHaveLength(1);
    expect(await read(path.join(store.root, 'accounts.json'))).not.toContain('token');
    expect(await read(path.join(store.home(first.id), 'sign-in.json'))).not.toContain('token');
    expect((await store.desktopStatus(first)).account?.email).toBe('one@test.dev');
    await expect(store.importCurrent('Claude Desktop', { signedIn: true, method: 'Claude Desktop account', email: 'someone@test.dev' })).rejects.toThrow('different account');

    // Sign in to another account in the app, then save it as a second profile.
    await rm(home, { recursive: true }); await profile(home, TWO, 'two@test.dev');
    const second = await store.importCurrent('Claude Desktop');
    expect(second.id).not.toBe(first.id); expect((await store.read()).profiles).toHaveLength(2);
    const revision = await store.authRevision(first);
    const rollback = await store.apply(first.id);
    expect((await adapter.identity(home)).email).toBe('one@test.dev');
    await rollback(); expect((await adapter.identity(home)).email).toBe('two@test.dev');
    expect(await store.authRevision(first)).toBe(revision);

    await expect(store.importFile('Claude Desktop', path.join(home, 'config.json'))).rejects.toThrow('cannot be imported');
    await store.remove(first.id);
    expect(await missing(adapter.snapshotDir(store.home(first.id)))).toBe(true);
    expect((await adapter.identity(home)).email).toBe('two@test.dev');
  }, 30000);
});
