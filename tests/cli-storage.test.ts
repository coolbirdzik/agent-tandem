import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cliStorage, selectCliCaches } from '../src/core/cli-storage';
import { StorageManager, type StoredFile } from '../src/core/storage';

const folders: string[] = [];
afterEach(async () => { for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true }); });
const home = `accounts/profiles/${randomUUID()}`, second = `accounts/profiles/${randomUUID()}`;
const catalog = 'cache/remote_plugin_catalog/1234567890abcdef.json', models = 'cache/model-catalog/team-cc.json';
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'agent-tandem-cli-storage-'));
  folders.push(root);
  const put = async (name: string, value = 'data') => {
    const file = path.join(root, name); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, value); return file;
  };
  return { manager: new StorageManager(root), put, root };
}

describe('CLI profile storage', () => {
  it('only clears explicitly selected profile caches and accounts for the bytes once', async () => {
    const { manager, put } = await fixture();
    const selected = await put(home + '/' + catalog);
    const keep = await Promise.all([
      home + '/' + models, second + '/' + catalog, 'accounts-backup-crash-test/profiles/' + randomUUID() + '/' + catalog,
      'accounts/staging/auth.json', 'accounts/accounts.json', 'usage/history-cache/dashboard.json', 'accounts/profiles/invalid/' + catalog,
      ...['auth.json', 'plugins/cache/public/plugin/index.js', 'skills/synced/skill/SKILL.md', 'cache/private.json', 'cache/model-catalog/auth.json',
        'cache/remote_plugin_catalog/auth.json', 'skills/.trash/unknown/file', 'plugins/.remote-plugin-install-staging/unknown/file',
        'plugins/.remote-plugin-install-staging/remote-plugin-bundle-new/recent', 'skills/.trash/123-456-skill/SKILL.md'].map(file => home + '/' + file),
    ].map(name => put(name)));
    const before = await manager.inspect(), groups = before.cliData!;
    expect(before.categories!.reduce((sum, row) => sum + row.bytes, 0)).toBe(before.total);
    expect(before.categories!.find(row => row.label === 'CLI cache & tools')!.bytes).toBe(groups.reduce((n, g) => n + g.bytes, 0));
    expect(groups.filter(g => g.key)).toHaveLength(3);
    expect(JSON.stringify(groups)).not.toContain('private.json');
    const key = groups.find(g => home.endsWith(g.profileId) && g.kind === 'pluginCatalog')!.key;
    for (const keys of [undefined, [], ['../auth.json'], [key, key], [key, 'bogus']]) expect(() => selectCliCaches(groups, keys)).toThrow();
    expect(await manager.cleanupCliCaches(selectCliCaches(groups, [key]))).toEqual({ removed: 1, bytes: 4, skipped: 0, failed: 0 });
    await expect(readFile(selected)).rejects.toMatchObject({ code: 'ENOENT' });
    for (const file of keep) expect(await readFile(file, 'utf8')).toBe('data');
    expect((await manager.usage()).total).toBe(before.total! - 4);
  });
  it('protects each complete temporary download for a day and trashed skill for a week', () => {
    const day = 86400000, now = 20 * day;
    const file = (relative: string, days: number): StoredFile => ({
      relative: home + '/' + relative, bytes: 10, modified: 0, changed: now - days * day, inode: 1,
    });
    const install = 'plugins/.remote-plugin-install-staging/remote-plugin-bundle-';
    const inventory = [file(install + 'new/a', 5), file(install + 'new/b', .5), file(install + 'new/c', 5), file(install + 'old/a', 1),
      file('skills/.trash/123-456-old/SKILL.md', 7), file('skills/.trash/123-456-new/SKILL.md', 6)];
    const { groups, candidates } = cliStorage(inventory, now);
    expect(groups).toMatchObject([{ kind: 'installers', files: 4, availableFiles: 1, available: 10 }, { kind: 'trash', files: 2, availableFiles: 1 }]);
    expect([...candidates.values()].flat()).toEqual([inventory[3], inventory[4]]);
    expect(cliStorage(inventory.reverse(), now).candidates).toEqual(candidates);
  });
  it('skips a whole changed group, cleans other confirmed groups and refuses linked replacements', async () => {
    const { manager, put, root } = await fixture();
    const first = await put(home + '/' + catalog), other = await put(home + '/cache/remote_plugin_catalog/aaaaaaaaaaaaaaaa.json');
    await put(second + '/' + models);
    const selected = (await manager.inspect()).cliData!;
    await writeFile(first, 'newer');
    expect(await manager.cleanupCliCaches(selected)).toEqual({ removed: 1, bytes: 4, skipped: 2, failed: 0 });
    expect(await readFile(first, 'utf8')).toBe('newer');
    expect(await readFile(other, 'utf8')).toBe('data');
    const next = (await manager.inspect()).cliData!;
    await link(first, path.join(root, 'alias'));
    await expect(manager.cleanupCliCaches(next)).rejects.toThrow('Linked storage file');
    expect(await readFile(first, 'utf8')).toBe('newer');
  });
});
