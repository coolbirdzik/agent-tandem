import { createHash } from 'node:crypto';
import type { StoredFile } from './storage';

const labels = {
  pluginCatalog: 'Plugin catalog', modelCatalog: 'Model catalog', installers: 'Temporary plugin downloads',
  trash: 'Deleted skills', skills: 'Installed and synced skills', plugins: 'Installed plugins', other: 'Other CLI files',
};
export interface CliStorageGroup {
  profileId: string; kind: keyof typeof labels; label: string; bytes: number; files: number;
  available: number; availableFiles: number;
  /** Only eligible groups have a key. It changes with the exact set of files the user saw. */
  key?: string;
}
const profilePath = /^accounts\/profiles\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\/((?:cache|skills|plugins)\/.+)$/i;
export const isCliData = (relative: string) => profilePath.test(relative);
const day = 86400000;

/** Only recognize known CLI layouts in AgentTandem's private profile homes. In particular,
 * plugins/cache contains installed code. Never treat it as disposable based on its name. */
function classify(name: string): { kind: CliStorageGroup['kind']; unit?: string; minAge?: number } {
  if (/^cache\/remote_plugin_catalog\/[a-f0-9]{16}\.json$/i.test(name)) return { kind: 'pluginCatalog', unit: name };
  if (/^cache\/model-catalog\/[a-z0-9_-]+-cc(?:\.headless-failed)?\.json$/i.test(name)) return { kind: 'modelCatalog', unit: name };
  const installer = /^(plugins\/\.remote-plugin-install-staging\/remote-plugin-bundle-[a-zA-Z0-9_-]+)\//.exec(name);
  if (installer) return { kind: 'installers', unit: installer[1], minAge: day };
  const trash = /^(skills\/\.trash\/\d+-\d+-[a-zA-Z0-9_-]+)\//.exec(name);
  if (trash) return { kind: 'trash', unit: trash[1], minAge: 7 * day };
  if (name.startsWith('skills/') && !name.startsWith('skills/.trash/')) return { kind: 'skills' };
  if (name.startsWith('plugins/') && !name.startsWith('plugins/.remote-plugin-install-staging/')) return { kind: 'plugins' };
  return { kind: 'other' };
}

/** The webview only gets totals and keys. Keep paths and the deletion list on the host. */
export function cliStorage(inventory: StoredFile[], now: number) {
  const rows = new Map<string, { group: CliStorageGroup; units: Map<string, StoredFile[]> }>();
  for (const file of inventory) {
    const match = profilePath.exec(file.relative);
    if (!match) continue;
    const profileId = match[1]!, { kind, unit, minAge = 0 } = classify(match[2]!);
    const id = profileId + ':' + kind;
    let row = rows.get(id);
    if (!row) {
      row = { group: { profileId, kind, label: labels[kind], bytes: 0, files: 0, available: 0, availableFiles: 0 }, units: new Map() };
      rows.set(id, row);
    }
    row.group.bytes += file.bytes;
    row.group.files++;
    if (!unit) continue;
    // A single recent file protects its entire download or trashed skill, even if the CLI preserved old mtimes.
    const files = row.units.get(unit); // An empty array marks a protected unit, regardless of scan order.
    if (now - Math.max(file.modified, file.changed) < minAge) row.units.set(unit, []);
    else if (!files) row.units.set(unit, [file]);
    else if (files.length) files.push(file);
  }
  const groups: CliStorageGroup[] = [], candidates = new Map<string, StoredFile[]>();
  for (const { group, units } of rows.values()) {
    const files = [...units.values()].flat();
    if (files.length) {
      const hash = createHash('sha256');
      files.sort((a, b) => a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0);
      for (const file of files) {
        group.available += file.bytes;
        hash.update(JSON.stringify([file.relative, file.inode, file.modified, file.changed, file.bytes]));
      }
      group.key = hash.digest('hex');
      group.availableFiles = files.length;
      candidates.set(group.key, files);
    }
    groups.push(group);
  }
  return { groups, candidates };
}

export function selectCliCaches(groups: CliStorageGroup[], keys: unknown) {
  if (!Array.isArray(keys) || !keys.length || keys.length > groups.length) throw new Error('Choose CLI caches to clear.');
  const requested = new Set(keys), selected = groups.filter(row => row.key && requested.has(row.key));
  if (selected.length !== keys.length) throw new Error('CLI data changed. Refresh Storage and select the caches again.');
  return selected;
}
