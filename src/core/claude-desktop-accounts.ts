import { access, cp, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import type { AccountIdentity, ProviderAccountStatus } from '../providers/account-status';
import type { RollbackProgress } from './account-switch';

/**
 * Claude Desktop (Electron) keeps its sign-in in the browser profile: `config.json` OAuth caches,
 * cookies, Local Storage and IndexedDB. A saved account is a copy of only those login-state items,
 * like cockpit-tools. MCP servers (`claude_desktop_config.json`), the device id (`ant-did`),
 * window state, sessions and every other setting stay untouched.
 */
export const CLAUDE_DESKTOP = 'Claude Desktop' as const;
const execute = promisify(execFile);
const exists = async (file: string) => access(file).then(() => true, () => false);
/** Login-owned `config.json` keys. Every other key is a device or UI preference and is kept. */
export const isClaudeDesktopAuthKey = (key: string) => ['oauth:tokenCache', 'oauth:tokenCacheV2', 'lastKnownAccountUuid', 'coworkTrustedDeviceToken'].includes(key) || key.startsWith('coworkTrustedDeviceToken:');
/** Profile items copied into a saved account, relative to the user data directory. */
export const CLAUDE_DESKTOP_ITEMS = ['Local State', 'Preferences', 'Cookies', 'Cookies-journal', 'Cookies-wal', 'Cookies-shm',
  'Default/Cookies', 'Default/Cookies-journal', 'Default/Cookies-wal', 'Default/Cookies-shm',
  'Default/Network/Cookies', 'Default/Network/Cookies-journal', 'Default/Network/Cookies-wal', 'Default/Network/Cookies-shm',
  'Network', 'DIPS', 'DIPS-wal', 'SharedStorage', 'SharedStorage-wal', 'WebStorage', 'Local Storage', 'IndexedDB', 'Session Storage', 'Service Worker'] as const;
/** Settings-like items kept when a saved account lacks them; missing login state means signed out, not "keep the previous account". */
const keepWhenMissing = new Set<string>(['Local State', 'Preferences']);
const CONFIG = 'config.json', CONFIG_BACKUP = 'config.json.bak';
/** Every live path a switch may change, so a rollback can restore exactly these. */
const touched = [...CLAUDE_DESKTOP_ITEMS, CONFIG, CONFIG_BACKUP];
const SNAPSHOT = 'claude-desktop';
const COOKIE_FILES = ['Network/Cookies', 'Cookies', 'Default/Network/Cookies', 'Default/Cookies'];
const RUNNING = 'Quit Claude Desktop completely (including its tray icon) before saving or switching its sign-in.';

export async function claudeDesktopHome(): Promise<string> {
  const override = process.env.CLAUDE_DESKTOP_USER_DATA_DIR?.trim();
  if (override) return override;
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Claude');
  if (process.platform !== 'win32') return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Claude');
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  // Microsoft Store builds keep data in Claude-Data/claude_<publisher>; older MSIX builds virtualized it under Packages.
  const candidates: string[] = [];
  const children = async (folder: string, pattern: RegExp) => (await readdir(folder).catch(() => [] as string[])).filter(name => pattern.test(name)).map(name => path.join(folder, name));
  candidates.push(...await children(path.join(local, 'Claude-Data'), /^claude_[a-z0-9]+$/i), path.join(roaming, 'Claude'));
  candidates.push(...(await children(path.join(local, 'Packages'), /^claude_[a-z0-9]+$/i)).map(folder => path.join(folder, 'LocalCache', 'Roaming', 'Claude')));
  let fallback: string | undefined;
  for (const folder of candidates) {
    if (!await exists(path.join(folder, CONFIG))) continue;
    fallback ??= folder;
    for (const cookies of COOKIE_FILES) if (await exists(path.join(folder, cookies))) return folder;
  }
  return fallback ?? candidates[0] ?? path.join(roaming, 'Claude');
}

/** Positive match on the desktop app's install path. The Claude Code CLI is also `claude.exe` and must never count. */
export function isClaudeDesktopExecutable(file: string) {
  const value = file.replace(/\//g, '\\').toLowerCase();
  return value.endsWith('\\claude.exe') && (/\\windowsapps\\claude_[^\\]+\\/.test(value) || /\\anthropicclaude\\/.test(value) || /\\programs\\claude\\/.test(value));
}
export async function claudeDesktopRunning(home?: string): Promise<boolean> {
  if (process.platform === 'win32') {
    // A running app holds Network/Cookies exclusively, whatever its install path.
    if (home) for (const cookies of COOKIE_FILES) {
      try { const handle = await open(path.join(home, cookies), 'r'); await handle.close(); }
      catch (error) { if (['EBUSY', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) return true; }
    }
    const { stdout } = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\" | ForEach-Object { $_.ExecutablePath }"], { windowsHide: true, timeout: 15000 });
    return stdout.split(/\r?\n/).some(line => isClaudeDesktopExecutable(line.trim()));
  }
  const { stdout } = await execute('ps', ['-A', '-o', 'comm='], { timeout: 8000 });
  return stdout.split('\n').some(line => {
    const command = line.trim().toLowerCase();
    return command.includes('/claude.app/contents/') || path.basename(command) === 'claude-desktop';
  });
}
/** How to open the installed app, or undefined to ask for an executable. */
export async function claudeDesktopLaunch(): Promise<{ command: string; args: string[] } | undefined> {
  if (process.platform === 'darwin') return { command: 'open', args: ['-a', 'Claude'] };
  if (process.platform !== 'win32') return undefined;
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  // Store executables cannot be started directly; launch the registered package entry.
  const family = (await readdir(path.join(local, 'Packages')).catch(() => [] as string[])).find(name => /^claude_[a-z0-9]+$/i.test(name));
  if (family) return { command: 'explorer.exe', args: [`shell:AppsFolder\\${family}!Claude`] };
  const legacy = path.join(local, 'AnthropicClaude', 'claude.exe');
  return await exists(legacy) ? { command: legacy, args: [] } : undefined;
}

async function readConfig(folder: string): Promise<Record<string, unknown> | undefined> {
  let content: string;
  try { content = await readFile(path.join(folder, CONFIG), 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  let value: unknown;
  try { value = JSON.parse(content); } catch { throw new Error('Claude Desktop config.json is unreadable.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Claude Desktop config.json is unreadable.');
  return value as Record<string, unknown>;
}
const authConfig = (config: Record<string, unknown> = {}) => Object.fromEntries(Object.entries(config).filter(([key]) => isClaudeDesktopAuthKey(key)));
const accountUuid = (config?: Record<string, unknown>) => {
  const value = config?.lastKnownAccountUuid;
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : undefined;
};
const hasToken = (config?: Record<string, unknown>) => ['oauth:tokenCache', 'oauth:tokenCacheV2'].some(key => typeof config?.[key] === 'string' && !!config[key]);

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const ignoredEmail = (email: string) => {
  const [local, domain = ''] = email.split('@');
  return (local?.length ?? 0) < 2 || !domain.includes('.') || /placeholder|noreply|no-reply/.test(email) || /sentry|^w3\.org$|^schema\.org$|^chromium\.org$/.test(domain);
};
/**
 * The web app caches the account (`email_address`, `memberships`, ...) in IndexedDB and Local Storage.
 * Only an email written next to the signed-in account UUID is trusted, so an invited member or
 * another cached account is never shown as this sign-in.
 */
export async function claudeDesktopEmail(folder: string, uuid: string): Promise<string | undefined> {
  const files: string[] = [];
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (files.length >= 600) return;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(file); else if (entry.isFile() && entry.name !== 'LOCK') files.push(file);
    }
  };
  for (const dir of ['IndexedDB', 'Local Storage', 'Session Storage']) await walk(path.join(folder, dir));
  const counts = new Map<string, number>();
  for (const file of files) {
    let bytes: Buffer;
    try { const info = await stat(file); if (!info.size || info.size > 8 * 1024 * 1024) continue; bytes = await readFile(file); } catch { continue; }
    const text = bytes.toString('latin1').replace(/[^\x20-\x7e]/g, ' ');
    if (!text.includes(uuid)) continue;
    for (const match of text.matchAll(EMAIL)) {
      const email = match[0].toLowerCase(), before = text.slice(Math.max(0, match.index - 900), match.index), around = text.slice(Math.max(0, match.index - 900), match.index + 2200);
      if (ignoredEmail(email) || !before.includes(uuid) || !/email_address|display_name|full_name|memberships|organization/.test(around)) continue;
      counts.set(email, (counts.get(email) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Recursive copy that skips LevelDB `LOCK` files, which belong to the process holding the database. */
async function copyItem(source: string, target: string) {
  await rm(target, { recursive: true, force: true });
  await mkdir(path.dirname(target), { recursive: true });
  await cp(source, target, { recursive: true, force: true, filter: file => path.basename(file) !== 'LOCK' });
}
const lockedError = (error: unknown) => ['EBUSY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '') ? new Error(RUNNING) : error;

export interface ClaudeDesktopSignIn { version: 1; provider: typeof CLAUDE_DESKTOP; accountUuid: string; revision: string; savedAt: number }
interface Journal { target: string; originals: string[]; applying: boolean; committed: boolean }

export class ClaudeDesktopAccounts {
  private emails = new Map<string, string | undefined>();
  constructor(private running: (home: string) => Promise<boolean> = claudeDesktopRunning) {}
  /** A saved account's copy of the login state inside its private profile folder. */
  snapshotDir(profileHome: string) { return path.join(profileHome, SNAPSHOT); }
  /** Cheap read of who a profile folder is signed in to: config.json, plus an email scan cached per account. */
  async identity(folder: string): Promise<AccountIdentity> {
    const config = await readConfig(folder), uuid = accountUuid(config);
    if (!uuid || !hasToken(config)) return { signedIn: false, method: 'Claude Desktop account' };
    const key = `${path.resolve(folder)}\n${uuid}`;
    if (!this.emails.has(key) || !this.emails.get(key)) this.emails.set(key, await claudeDesktopEmail(folder, uuid).catch(() => undefined));
    const email = this.emails.get(key);
    return { signedIn: true, id: createHash('sha256').update(`claude-desktop:${uuid}`).digest('hex'), method: 'Claude Desktop account', ...(email ? { email } : {}) };
  }
  async status(folder: string): Promise<ProviderAccountStatus> {
    return { status: 'ready', account: await this.identity(folder), updatedAt: Date.now(), quota: { status: 'unavailable', windows: [], detail: 'View quota in the app. Sign-in is read from native storage.' } };
  }
  /** Saved manifest: a content marker only. It never holds tokens. */
  async manifest(profileHome: string): Promise<ClaudeDesktopSignIn> {
    const value = JSON.parse(await readFile(path.join(profileHome, 'sign-in.json'), 'utf8')) as ClaudeDesktopSignIn;
    if (value?.version !== 1 || value.provider !== CLAUDE_DESKTOP || typeof value.accountUuid !== 'string') throw new Error('Saved Claude Desktop sign-in is unreadable. Save it again.');
    return value;
  }
  private async revision(folder: string) {
    const hash = createHash('sha256').update(JSON.stringify(authConfig(await readConfig(folder))));
    for (const cookies of COOKIE_FILES) { const content = await readFile(path.join(folder, cookies)).catch(() => undefined); if (content) hash.update(cookies).update(content); }
    return hash.digest('hex');
  }
  private async ready(home: string) {
    if (await this.running(home)) throw new Error(RUNNING);
    await this.recover(home);
  }
  /**
   * Copy the live login state into `staging`. The app must be closed: Chromium holds its cookie
   * database open, and a live copy of LevelDB folders can be torn.
   */
  async capture(home: string, staging: string): Promise<AccountIdentity> {
    await this.ready(home);
    const config = await readConfig(home);
    if (!accountUuid(config) || !hasToken(config)) throw new Error('No Claude Desktop sign-in found. Sign in in the app first.');
    await rm(staging, { recursive: true, force: true }); await mkdir(staging, { recursive: true, mode: 0o700 });
    try {
      for (const item of CLAUDE_DESKTOP_ITEMS) if (await exists(path.join(home, item))) await copyItem(path.join(home, item), path.join(staging, item));
      await writeFile(path.join(staging, CONFIG), JSON.stringify(authConfig(config)), { mode: 0o600 });
    } catch (error) { await rm(staging, { recursive: true, force: true }); throw lockedError(error); }
    const identity = await this.identity(staging);
    if (!identity.signedIn) { await rm(staging, { recursive: true, force: true }); throw new Error('No Claude Desktop sign-in found. Sign in in the app first.'); }
    return identity;
  }
  /** Replace a saved account's copy with a captured one. */
  async commit(staging: string, profileHome: string) {
    const target = this.snapshotDir(profileHome), old = `${target}.${randomUUID()}.old`;
    const uuid = accountUuid(await readConfig(staging));
    if (!uuid) throw new Error('No Claude Desktop sign-in found. Sign in in the app first.');
    await mkdir(profileHome, { recursive: true, mode: 0o700 });
    if (await exists(target)) await rename(target, old);
    try { await rename(staging, target); } catch (error) { if (await exists(old)) await rename(old, target); throw error; }
    await rm(old, { recursive: true, force: true });
    const manifest: ClaudeDesktopSignIn = { version: 1, provider: CLAUDE_DESKTOP, accountUuid: uuid, revision: await this.revision(target), savedAt: Date.now() };
    await writeFile(path.join(profileHome, 'sign-in.json'), JSON.stringify(manifest), { mode: 0o600 });
  }
  private journals(home: string) { return path.join(home, '.agenttandem-auth'); }
  /** Finish or undo a switch interrupted by a crash, before anything reads or writes the profile. */
  async recover(home: string) {
    const root = this.journals(home);
    for (const name of await readdir(root).catch(() => [] as string[])) {
      const folder = path.join(root, name);
      let journal: Journal | undefined;
      try { journal = JSON.parse(await readFile(path.join(folder, 'journal.json'), 'utf8')) as Journal; } catch { /* Interrupted before any live file changed. */ }
      // A failed restore throws and keeps the transaction for the next attempt.
      if (journal?.applying && !journal.committed) await this.restore(home, folder, journal.originals);
      await rm(folder, { recursive: true, force: true });
    }
  }
  private async restore(home: string, transaction: string, originals: string[]) {
    for (const item of touched) {
      const live = path.join(home, item);
      if (originals.includes(item)) await copyItem(path.join(transaction, 'rollback', item), live);
      else await rm(live, { recursive: true, force: true });
    }
  }
  /**
   * Switch the default profile to a saved account. Only login-state items and auth keys in
   * `config.json` change. The previous state is kept until the next switch for rollback.
   */
  async apply(profileHome: string, home: string, onRollback?: RollbackProgress): Promise<() => Promise<void>> {
    const source = this.snapshotDir(profileHome), saved = await readConfig(source).catch(() => undefined), uuid = accountUuid(saved);
    if (!uuid || !hasToken(saved)) throw new Error('This saved Claude Desktop sign-in is incomplete. Save it again.');
    await this.ready(home);
    const live = await readConfig(home);
    if (!live) throw new Error('Open Claude Desktop once before switching its default sign-in.');
    const transaction = path.join(this.journals(home), randomUUID()), journalFile = path.join(transaction, 'journal.json');
    const originals: string[] = [];
    for (const item of touched) if (await exists(path.join(home, item))) originals.push(item);
    const journal: Journal = { target: home, originals, applying: false, committed: false };
    const save = () => writeFile(journalFile, JSON.stringify(journal), { mode: 0o600 });
    await mkdir(transaction, { recursive: true, mode: 0o700 }); await save();
    try { for (const item of originals) await copyItem(path.join(home, item), path.join(transaction, 'rollback', item)); }
    catch (error) { await rm(transaction, { recursive: true, force: true }); throw lockedError(error); }
    journal.applying = true; await save();
    const rollback = async () => {
      onRollback?.('running');
      try { await this.restore(home, transaction, originals); await rm(transaction, { recursive: true, force: true }); onRollback?.('success'); }
      catch (error) { onRollback?.('error'); throw error; }
    };
    try {
      for (const item of CLAUDE_DESKTOP_ITEMS) {
        if (await exists(path.join(source, item))) await copyItem(path.join(source, item), path.join(home, item));
        else if (!keepWhenMissing.has(item)) await rm(path.join(home, item), { recursive: true, force: true });
      }
      // A leftover backup could bring the previous account back on the next launch.
      await rm(path.join(home, CONFIG_BACKUP), { force: true });
      const merged = { ...Object.fromEntries(Object.entries(live).filter(([key]) => !isClaudeDesktopAuthKey(key))), ...authConfig(saved) };
      await writeFile(path.join(home, CONFIG), JSON.stringify(merged, null, 2), { mode: 0o600 });
      if (accountUuid(await readConfig(home)) !== uuid) throw new Error('Claude Desktop sign-in verification failed.');
      journal.committed = true; await save();
    } catch (error) { await rollback(); throw lockedError(error); }
    return rollback;
  }
}
