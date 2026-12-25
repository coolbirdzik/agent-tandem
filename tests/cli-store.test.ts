import { chmod, mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLIStore } from '../src/core/cli-store';
import { allowedCLI, defaultCLI, cliRequest, TOOL_CLI_PROVIDERS } from '../src/providers/cli-registry';
import { quotaExecutable, toolCLIExecutables, toolCLIInfo } from '../src/providers/tool-cli';
import { supersededExtensionCLI } from '../src/providers/cli-locations';

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'agenttandem-cli-registry-'));
  const store = new CLIStore(directory);
  const codex = { provider: 'Codex' as const, name: 'Terminal Codex', executable: path.join(directory, 'codex.exe'), version: 'codex-cli 1.0' };
  const claude = { provider: 'Claude' as const, name: 'Claude native', executable: path.join(directory, 'claude.exe'), version: '1.0 (Claude Code)' };
  const registry = await store.initialize([codex, claude]);
  return { directory, store, codex, claude, registry };
}
describe('managed CLI list', () => {
  it('persists independent provider entries, names, enabled flags and defaults', async () => {
    const f = await fixture(), codexId = f.registry.entries[0]!.id;
    let registry = await f.store.edit(f.registry.revision, codexId, { ...f.codex, name: 'My Codex' });
    registry = await f.store.setDefault(registry.revision, 'Codex', codexId);
    const reopened = await new CLIStore(f.directory).read();
    expect(defaultCLI(reopened, 'Codex')?.name).toBe('My Codex');
    expect(defaultCLI(reopened, 'Claude')).toBeUndefined();
    expect(allowedCLI(reopened, 'Claude', f.claude.executable).enabled).toBe(true);
  });
  it('rejects disabled CLI/default use and never substitutes another enabled installation', async () => {
    const f = await fixture(), id = f.registry.entries[0]!.id;
    let registry = await f.store.setDefault(f.registry.revision, 'Codex', id);
    registry = await f.store.toggle(registry.revision, id, false);
    expect(() => allowedCLI(registry, 'Codex', f.codex.executable)).toThrow('disabled');
    expect(() => defaultCLI(registry, 'Codex')).toThrow('disabled');
    await expect(f.store.setDefault(registry.revision, 'Codex', id)).rejects.toThrow('enabled');
  });
  it('removes only the managed entry, preserves its executable and leaves a removed default blocked', async () => {
    const f = await fixture(), id = f.registry.entries[0]!.id;
    await writeFile(f.codex.executable, 'UNCHANGED');
    let registry = await f.store.setDefault(f.registry.revision, 'Codex', id);
    registry = await f.store.remove(registry.revision, id);
    expect(await readFile(f.codex.executable, 'utf8')).toBe('UNCHANGED');
    expect(() => allowedCLI(registry, 'Codex', f.codex.executable)).toThrow('not in');
    expect(() => defaultCLI(registry, 'Codex')).toThrow('removed');
    registry = await f.store.setDefault(registry.revision, 'Codex', '');
    expect(defaultCLI(registry, 'Codex')).toBeUndefined();
  });
  it('does not re-enable disabled entries on scan and enables newly discovered entries', async () => {
    const f = await fixture(), id = f.registry.entries[0]!.id;
    let registry = await f.store.toggle(f.registry.revision, id, false);
    registry = await f.store.scan(registry.revision, [f.codex, { ...f.codex, name: 'Portable', executable: path.join(f.directory, 'portable.exe') }]);
    expect(registry.entries.filter(entry => entry.provider === 'Codex').map(entry => entry.enabled)).toEqual([false, true]);
    expect((await f.store.initialize([f.codex])).entries.find(entry => entry.id === id)?.enabled).toBe(false);
  });
  it('rejects duplicate paths, wrong provider defaults and stale concurrent writes', async () => {
    const f = await fixture();
    await expect(f.store.add(f.registry.revision, f.codex)).rejects.toThrow('already');
    await expect(f.store.setDefault(f.registry.revision, 'Claude', f.registry.entries[0]!.id)).rejects.toThrow('enabled');
    const results = await Promise.allSettled([f.store.toggle(f.registry.revision, f.registry.entries[0]!.id, false), f.store.remove(f.registry.revision, f.registry.entries[1]!.id)]);
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    expect((await f.store.read()).entries).toHaveLength(2);
  });
  it('refreshes versions and clears repaired errors on scan while preserving names, IDs and choices', async () => {
    const f = await fixture(), id = f.registry.entries[0]!.id;
    let registry = await f.store.edit(f.registry.revision, id, { ...f.codex, name: 'My Codex' });
    registry = await f.store.setDefault(registry.revision, 'Codex', id);
    registry = await f.store.toggle(registry.revision, id, false);
    registry = await f.store.mutate(registry.revision, value => { value.entries[0]!.error = 'Old executable missing'; });
    registry = await f.store.scan(registry.revision, [{ ...f.codex, version: 'codex-cli 2.0' }]);
    expect(registry.entries[0]).toEqual({ ...f.codex, name: 'My Codex', id, enabled: false, version: 'codex-cli 2.0', error: undefined });
    expect(registry.defaults.Codex).toBe(id);
    expect((await new CLIStore(f.directory).read()).entries[0]!.version).toBe('codex-cli 2.0');
  });
  it('prunes missing executables but keeps existing, default and selected entries', async () => {
    const f = await fixture(), row = (name: string) => ({ ...f.codex, name, executable: path.join(f.directory, `${name}.exe`) });
    await writeFile(row('present').executable, '');
    let registry = await f.store.scan(f.registry.revision, [row('present'), row('gone'), row('selected')]);
    registry = await f.store.setDefault(registry.revision, 'Codex', registry.entries[0]!.id);
    const pruned = await f.store.pruneMissing(entry => entry.name === 'selected');
    expect(pruned.entries.map(entry => entry.name)).toEqual(['Terminal Codex', 'present', 'selected']);
    expect(pruned.defaults).toEqual(registry.defaults);
    expect(pruned.revision).not.toBe(registry.revision);
    expect((await new CLIStore(f.directory).read()).entries).toEqual(pruned.entries);
  });
  it('does not rewrite the list when nothing is missing or before initialization', async () => {
    const f = await fixture();
    await Promise.all([f.codex, f.claude].map(entry => writeFile(entry.executable, '')));
    expect((await f.store.pruneMissing(() => false)).revision).toBe(f.registry.revision);
    const fresh = new CLIStore(path.join(f.directory, 'fresh'));
    expect((await fresh.pruneMissing(() => false)).initialized).toBe(false);
    expect((await fresh.read()).initialized).toBe(false);
  });
  it('fails closed on corrupt preferences instead of recreating an enabled list', async () => {
    const f = await fixture(); await writeFile(path.join(f.directory, 'registry.json'), '{broken');
    await expect(f.store.read()).rejects.toThrow('Could not read');
    await expect(f.store.initialize([f.codex])).rejects.toThrow('Could not read');
  });
  it('validates management messages and native paths', async () => {
    expect(() => cliRequest({ revision: 'r', provider: 'Codex', action: 'toggle', enabled: 'yes' })).toThrow();
    expect(() => cliRequest({ revision: 'r', provider: 'Claude', action: 'execute', executable: 'a' })).toThrow();
    const f = await fixture(); await expect(f.store.add(f.registry.revision, { ...f.codex, executable: 'relative.exe' })).rejects.toThrow('absolute');
  });
});

describe('extension upgrades', () => {
  const file = (root: string, version: string) => path.join(root, `anthropic.claude-code-${version}-darwin-arm64`, 'resources/native-binary/claude.exe');
  it('treats only older versions in the same extension folder as superseded', () => {
    const current = path.join('/home/a/.vscode/extensions', 'anthropic.claude-code-2.1.358-darwin-arm64');
    expect(supersededExtensionCLI(file('/home/a/.vscode/extensions', '2.1.99'), current)).toBe(true);
    for (const other of [file('/home/a/.vscode/extensions', '2.1.358'), file('/home/a/.vscode/extensions', '2.1.400'), file('/home/a/.cursor/extensions', '2.1.99'), '/home/a/.local/bin/claude',
      '/home/a/.vscode/extensions/openai.chatgpt-1.0.0-darwin-arm64/bin/macos-aarch64/codex']) expect(supersededExtensionCLI(other, current)).toBe(false);
  });
  async function upgraded(...versions: string[]) {
    const f = await fixture(), entry = (version: string) => ({ provider: 'Claude' as const, name: `Claude ${version}`, executable: file(f.directory, version), version });
    const registry = await f.store.scan(f.registry.revision, versions.map(entry)), id = (version: string) => registry.entries.find(row => row.version === version)!.id;
    const follow = (selection: (row: { id: string }) => 'id' | 'path' | undefined = () => undefined) => f.store.followUpgrade('Claude', entry('3.0.0'),
      { superseded: executable => supersededExtensionCLI(executable, path.join(f.directory, 'anthropic.claude-code-3.0.0-darwin-arm64')), selection, name: version => `Claude ${version}` });
    const rows = async () => (await f.store.read()).entries.filter(row => row.executable !== f.codex.executable && row.executable !== f.claude.executable);
    return { ...f, registry, id, follow, rows };
  }
  it('moves the default to the new version and drops older duplicates', async () => {
    const f = await upgraded('1.0.0', '2.0.0', '3.0.0');
    await f.store.setDefault(f.registry.revision, 'Claude', f.id('1.0.0'));
    const registry = await f.follow();
    expect(await f.rows()).toEqual([{ id: f.id('1.0.0'), provider: 'Claude', name: 'Claude 3.0.0', executable: file(f.directory, '3.0.0'), version: '3.0.0', enabled: true }]);
    expect(defaultCLI(registry, 'Claude')?.version).toBe('3.0.0');
    expect((await f.follow()).revision).toBe(registry.revision);
  });
  it('keeps the project entry, repoints the default, and preserves custom names and disabled entries', async () => {
    const f = await upgraded('1.0.0', '2.0.0');
    let registry = await f.store.setDefault(f.registry.revision, 'Claude', f.id('1.0.0'));
    registry = await f.store.mutate(registry.revision, value => { for (const row of value.entries) if (row.version === '2.0.0') row.name = 'Mine'; });
    registry = await f.store.toggle(registry.revision, f.id('1.0.0'), false);
    await f.store.toggle(registry.revision, f.id('2.0.0'), false);
    registry = await f.follow(row => row.id === f.id('2.0.0') ? 'id' : undefined);
    expect(await f.rows()).toMatchObject([{ id: f.id('2.0.0'), name: 'Mine', version: '3.0.0', enabled: false }]);
    expect(registry.defaults.Claude).toBe(f.id('2.0.0'));
  });
  it('leaves entries that a project selects by path', async () => {
    const f = await upgraded('1.0.0');
    expect((await f.follow(row => row.id === f.id('1.0.0') ? 'path' : undefined)).revision).toBe(f.registry.revision);
  });
});

describe('CLIs of other providers', () => {
  const agy = (directory: string, name = 'agy') => ({ provider: 'Antigravity' as const, name, executable: path.join(directory, `${name}.exe`), version: '1.1.10' });
  it('discovers new providers once and keeps them out of the entries earlier versions read', async () => {
    const f = await fixture(), file = path.join(f.directory, 'registry.json');
    // A list saved by an earlier version has no tools field.
    const { tools: _, ...earlier } = JSON.parse(await readFile(file, 'utf8')); await writeFile(file, JSON.stringify(earlier));
    expect((await f.store.read()).defaults.Antigravity).toBeUndefined();
    let registry = await f.store.discover(TOOL_CLI_PROVIDERS, [agy(f.directory)]);
    expect(registry.entries.at(-1)).toMatchObject({ provider: 'Antigravity', enabled: true });
    const stored = JSON.parse(await readFile(file, 'utf8'));
    expect(stored.entries.map((entry: { provider: string }) => entry.provider)).toEqual(['Codex', 'Claude']);
    expect(stored.defaults).toEqual({ Codex: '', Claude: '' });
    expect(await new CLIStore(f.directory).read()).toEqual(registry);
    registry = await f.store.remove(registry.revision, registry.entries.at(-1)!.id);
    expect((await f.store.discover(TOOL_CLI_PROVIDERS, [agy(f.directory)])).revision).toBe(registry.revision);
  });
  it('enables scanned tool CLIs and rejects choices for CLIs that are never run', async () => {
    const f = await fixture(), registry = await f.store.scan(f.registry.revision, [agy(f.directory)]);
    expect(registry.entries.at(-1)!.enabled).toBe(true);
    await expect(f.store.setDefault(registry.revision, 'Kimi Code', '')).rejects.toThrow('does not run');
    expect(() => cliRequest({ revision: 'r', provider: 'Antigravity', action: 'use' })).toThrow('does not run');
    expect(() => cliRequest({ revision: 'r', provider: 'Kimi Code', action: 'default' })).toThrow('does not run');
    expect(cliRequest({ revision: 'r', provider: 'Kimi Code', action: 'scan' }).provider).toBe('Kimi Code');
  });
  describe.skipIf(process.platform === 'win32')('on disk', () => {
    afterEach(() => { vi.unstubAllEnvs(); });
    async function executable(file: string, output: string) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, `#!/bin/sh\nprintf '${output}'\n`); await chmod(file, 0o755); return file;
    }
    it('lists a linked CLI once and reads only its version number', async () => {
      const f = await fixture(), target = await executable(path.join(f.directory, 'versions/2026.12.23/cursor-agent'), 'Update ready\\n2026.12.23-045d656\\n');
      const first = path.join(f.directory, 'one'), second = path.join(f.directory, 'two');
      for (const folder of [first, second]) { await mkdir(folder); await symlink(target, path.join(folder, 'cursor-agent')); }
      await symlink(target, path.join(first, 'agent'));
      vi.stubEnv('PATH', [first, second].join(path.delimiter));
      const files = await toolCLIExecutables('Cursor');
      expect(files.filter(file => file.startsWith(f.directory))).toEqual([path.join(first, 'cursor-agent')]);
      expect((await toolCLIInfo('Cursor', path.join(first, 'agent'))).version).toBe('2026.12.23-045d656');
      await expect(toolCLIInfo('Kimi Code', target)).rejects.toThrow('not Kimi Code');
    });
    it('reads Antigravity quota with the default, then the first enabled CLI', async () => {
      const f = await fixture(), one = await executable(path.join(f.directory, 'one/agy'), '1.0.0'), two = await executable(path.join(f.directory, 'two/agy'), '1.1.0');
      vi.stubEnv('PATH', [path.dirname(one), path.dirname(two)].join(path.delimiter));
      expect(await quotaExecutable(f.registry, 'Antigravity')).toBe(one);
      let registry = await f.store.scan(f.registry.revision, [one, two].map(file => ({ ...agy(f.directory), executable: file })));
      const id = (file: string) => registry.entries.find(entry => entry.executable === file)!.id;
      registry = await f.store.toggle(registry.revision, id(one), false);
      expect(await quotaExecutable(registry, 'Antigravity')).toBe(two);
      registry = await f.store.toggle(registry.revision, id(one), true);
      registry = await f.store.setDefault(registry.revision, 'Antigravity', id(two));
      expect(await quotaExecutable(registry, 'Antigravity')).toBe(two);
    });
  });
});
