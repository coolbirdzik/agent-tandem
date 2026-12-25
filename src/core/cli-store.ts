import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { emptyCLIRegistry, cliPathKey, isChatCLI, isRunnableCLI, TOOL_CLI_PROVIDERS, type CLIEntry, type CLIProvider, type CLIRegistry, type ToolCLIProvider } from '../providers/cli-registry';

export function nativeCLIPath(file: string) {
  if (!file || !path.isAbsolute(file) || /[\x00-\x1f]/.test(file) || (process.platform === 'win32' && path.extname(file).toLowerCase() !== '.exe')) throw new Error('Choose an absolute native CLI executable path (.exe on Windows).');
  return path.resolve(file);
}
/** Only a missing path counts: permission and other errors can be temporary or repairable. */
async function executableMissing(file: string) {
  try { await stat(file); return false; }
  catch (error) { return ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? ''); }
}
export type CLIRegistration = Omit<CLIEntry, 'id' | 'enabled'>;
export class CLIStore {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(readonly directory: string) {}
  private get filename() { return path.join(this.directory, 'registry.json'); }
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const job = this.queue.then(operation); this.queue = job.catch(() => undefined); return job;
  }
  private async load(): Promise<CLIRegistry> {
    let data: any;
    try { data = JSON.parse(await readFile(this.filename, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyCLIRegistry(); throw new Error('Could not read the managed CLI list. Restore its registry file before running agents.'); }
    try {
      if (data.version !== 1 || data.initialized !== true || typeof data.revision !== 'string' || !data.revision || !Array.isArray(data.entries) || !data.defaults || ['Codex', 'Claude'].some(provider => typeof data.defaults[provider] !== 'string')) throw new Error();
      // Earlier versions reject a list with other providers in `entries`, so those are stored under `tools`.
      const { tools, ...registry } = data;
      const known = (provider: unknown) => TOOL_CLI_PROVIDERS.includes(provider as ToolCLIProvider);
      data = { ...registry, entries: [...data.entries, ...(Array.isArray(tools?.entries) ? tools.entries : []).filter((entry: CLIEntry) => known(entry?.provider))],
        defaults: { ...Object.fromEntries(Object.entries(tools?.defaults ?? {}).filter(([provider, id]) => known(provider) && typeof id === 'string')), ...data.defaults } };
      const ids = new Set<string>(), paths = new Set<string>();
      for (const entry of data.entries) {
        if (!entry || typeof entry.id !== 'string' || !entry.id || ids.has(entry.id) || (!isChatCLI(entry.provider) && !known(entry.provider)) || typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 80 || typeof entry.version !== 'string' || typeof entry.executable !== 'string' || typeof entry.enabled !== 'boolean') throw new Error();
        const key = `${entry.provider}:${cliPathKey(nativeCLIPath(entry.executable))}`;
        if (paths.has(key)) throw new Error(); ids.add(entry.id); paths.add(key);
      }
    } catch { throw new Error('The managed CLI list is invalid. Restore its registry file before running agents.'); }
    return data as CLIRegistry;
  }
  private async write(value: CLIRegistry) {
    value.revision = randomUUID(); value.initialized = true;
    const { Codex, Claude, ...toolDefaults } = value.defaults;
    const stored = { ...value, entries: value.entries.filter(row => isChatCLI(row.provider)), defaults: { Codex, Claude },
      tools: { entries: value.entries.filter(row => !isChatCLI(row.provider)), defaults: toolDefaults } };
    await mkdir(this.directory, { recursive: true });
    const temporary = `${this.filename}.${randomUUID()}.tmp`;
    try { await writeFile(temporary, JSON.stringify(stored), { flag: 'wx' }); await rename(temporary, this.filename); }
    finally { await unlink(temporary).catch(() => undefined); }
    return value;
  }
  read() { return this.serial(() => this.load()); }
  initialize(entries: CLIRegistration[]) { return this.serial(async () => {
    const value = await this.load(); if (value.initialized) return value;
    for (const entry of entries) this.register(value, entry, true);
    return this.write(value);
  }); }
  /** Add the CLIs of providers this list has never covered. Removed entries are not added back. */
  discover(providers: readonly ToolCLIProvider[], entries: CLIRegistration[]) { return this.serial(async () => {
    const value = await this.load(), missing = providers.filter(provider => value.defaults[provider] === undefined);
    if (!value.initialized || !missing.length) return value;
    for (const entry of entries) if (missing.some(provider => provider === entry.provider)) this.register(value, entry, true);
    for (const provider of missing) value.defaults[provider] = '';
    return this.write(value);
  }); }
  private register(value: CLIRegistry, entry: CLIRegistration, enabled: boolean) {
    const executable = nativeCLIPath(entry.executable), name = entry.name.trim();
    if (!name || name.length > 80 || /[\x00-\x1f]/.test(name)) throw new Error('Enter a CLI name (up to 80 characters).');
    const existing = value.entries.find(row => row.provider === entry.provider && cliPathKey(row.executable) === cliPathKey(executable));
    if (existing) return existing;
    const row = { ...entry, executable, name, id: randomUUID(), enabled }; value.entries.push(row); return row;
  }
  mutate(revision: string, operation: (value: CLIRegistry) => void) { return this.serial(async () => {
    const value = await this.load();
    if (value.revision !== revision) throw new Error('The CLI list changed. Refresh and try again.');
    operation(value); return this.write(value);
  }); }
  add(revision: string, entry: CLIRegistration) { return this.mutate(revision, value => {
    const existing = value.entries.find(row => row.provider === entry.provider && cliPathKey(row.executable) === cliPathKey(nativeCLIPath(entry.executable)));
    if (existing) throw new Error('This executable is already in the managed list. Edit or enable its existing entry.');
    this.register(value, entry, true);
  }); }
  scan(revision: string, entries: CLIRegistration[]) { return this.mutate(revision, value => {
    for (const entry of entries) {
      const row = this.register(value, entry, true);
      // Keep user names, selections and enabled flags when an install updates in place.
      row.version = entry.version; row.error = entry.error;
    }
  }); }
  edit(revision: string, id: string, entry: CLIRegistration) { return this.mutate(revision, value => {
    const row = value.entries.find(row => row.id === id && row.provider === entry.provider); if (!row) throw new Error('This CLI entry no longer exists.');
    const executable = nativeCLIPath(entry.executable), name = entry.name.trim();
    if (!name || name.length > 80 || /[\x00-\x1f]/.test(name)) throw new Error('Enter a CLI name.');
    if (value.entries.some(other => other.id !== id && other.provider === entry.provider && cliPathKey(other.executable) === cliPathKey(executable))) throw new Error('This executable is already in the managed list.');
    Object.assign(row, entry, { executable, name, error: undefined });
  }); }
  toggle(revision: string, id: string, enabled: boolean) { return this.mutate(revision, value => {
    const row = value.entries.find(row => row.id === id); if (!row) throw new Error('This CLI entry no longer exists.'); row.enabled = enabled;
  }); }
  remove(revision: string, id: string) { return this.mutate(revision, value => {
    if (!value.entries.some(row => row.id === id)) throw new Error('This CLI entry no longer exists.');
    value.entries = value.entries.filter(row => row.id !== id);
    // Keep a removed default unresolved instead of switching to another binary.
  }); }
  /** Drop entries whose executable is gone, except defaults and entries the caller still uses. */
  pruneMissing(selected: (entry: CLIEntry) => boolean) { return this.serial(async () => {
    const value = await this.load(); if (!value.initialized) return value;
    const missing = await Promise.all(value.entries.map(row => value.defaults[row.provider] !== row.id && !selected(row) && executableMissing(row.executable)));
    if (!missing.some(Boolean)) return value;
    value.entries = value.entries.filter((_, index) => !missing[index]);
    return this.write(value);
  }); }
  /** Move entries of older extension versions to the current one, so defaults and project choices follow the upgrade.
   * Entries that a project selects by path only are left alone, because that setting would not follow. */
  followUpgrade(provider: CLIProvider, current: { executable: string; version: string }, options: {
    superseded: (executable: string) => boolean; selection: (entry: CLIEntry) => 'id' | 'path' | undefined; name: (version: string) => string;
  }) { return this.serial(async () => {
    const value = await this.load(); if (!value.initialized) return value;
    const executable = nativeCLIPath(current.executable), rows = value.entries.filter(row => row.provider === provider);
    const old = rows.filter(row => options.superseded(row.executable) && options.selection(row) !== 'path'); if (!old.length) return value;
    const listed = rows.find(row => cliPathKey(row.executable) === cliPathKey(executable)), group = listed ? [listed, ...old] : old;
    const kept = group.find(row => options.selection(row) === 'id') ?? group.find(row => row.id === value.defaults[provider]) ?? listed ?? old.at(-1)!;
    // Two open projects can select different old entries by id; only one can take the new path.
    const merged = group.filter(row => row === kept || row === listed || options.selection(row) !== 'id');
    if (merged.some(row => row.id === value.defaults[provider])) value.defaults[provider] = kept.id;
    if (kept.name === options.name(kept.version)) kept.name = options.name(current.version);
    Object.assign(kept, { executable, version: current.version, error: undefined, enabled: merged.some(row => row.enabled) });
    value.entries = value.entries.filter(row => row === kept || !merged.includes(row));
    return this.write(value);
  }); }
  setDefault(revision: string, provider: CLIProvider, id: string) { return this.mutate(revision, value => {
    if (!isRunnableCLI(provider)) throw new Error(`AgentTandem does not run the ${provider} CLI.`);
    if (id && !value.entries.some(row => row.id === id && row.provider === provider && row.enabled && !row.error)) throw new Error('Choose an enabled CLI under Default.');
    value.defaults[provider] = id;
  }); }
}
