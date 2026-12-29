import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd(), ui = path.join(root, 'src/ui');
const layers = ['foundation', 'atoms', 'molecules', 'organisms'];
const list = (folder: string) => readdirSync(folder, { recursive: true }).map(String).filter(file => file.endsWith('.ts')).map(file => path.join(folder, file));
const imports = (file: string) => [...readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(match => match[1]!);
const relative = (file: string) => path.relative(root, file).split(path.sep).join('/');
const resolve = (file: string, target: string) => relative(path.resolve(path.dirname(file), target));

describe('Atomic UI structure', () => {
  it('keeps every UI module in a layer', () => {
    expect(list(ui).map(file => path.relative(ui, file).split(path.sep)[0]).filter(layer => !layers.includes(layer!))).toEqual([]);
  });

  it('imports only from the same or a lower layer, and never from pages or the extension host', () => {
    const violations: string[] = [];
    for (const file of list(ui)) {
      const level = layers.indexOf(path.relative(ui, file).split(path.sep)[0]!);
      for (const target of imports(file)) {
        if (target === 'vscode' || target.startsWith('node:')) violations.push(`${relative(file)} -> ${target}`);
        if (!target.startsWith('.')) continue;
        const resolved = resolve(file, target), layer = /^src\/ui\/([^/]+)\//.exec(resolved)?.[1];
        const allowed = layer ? layers.indexOf(layer) <= level : /^(src\/(core|providers)|media)\//.test(resolved);
        if (!allowed) violations.push(`${relative(file)} -> ${resolved}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it.each([['dashboard', 'settings', 'settings'], ['chat panel', 'panel', 'webview']])('keeps %s sections private to their page', (_, folder, entry) => {
    const sections = path.join(root, 'src', folder), outside = list(path.join(root, 'src')).filter(file => !file.startsWith(sections + path.sep) && relative(file) !== `src/${entry}.ts`);
    expect(outside.filter(file => imports(file).some(target => target.startsWith('.') && resolve(file, target).startsWith(`src/${folder}/`))).map(relative)).toEqual([]);
    expect(list(sections).filter(file => imports(file).some(target => target === 'vscode' || (target.startsWith('.') && new RegExp(`^src/(host/|extension$|${entry}$)`).test(resolve(file, target))))).map(relative)).toEqual([]);
  });

  it('shares only the DOM-free shortcut definitions with the extension host', () => {
    const host = [path.join(root, 'src/extension.ts'), ...['host', 'core', 'providers'].flatMap(folder => list(path.join(root, 'src', folder)))];
    const shared = host.flatMap(file => imports(file).filter(target => target.startsWith('.')).map(target => resolve(file, target))).filter(target => target.startsWith('src/ui/'));
    expect([...new Set(shared)]).toEqual(['src/ui/foundation/keyboard-shortcuts']);
    expect(imports(path.join(ui, 'foundation/keyboard-shortcuts.ts'))).toEqual([]);
  });
});
