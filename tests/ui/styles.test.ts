import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const media = path.join(process.cwd(), 'media');
const sheets = readdirSync(media).filter(file => file.endsWith('.css'));
const read = (file: string) => readFileSync(path.join(media, file), 'utf8');
const references = (file: string) => [...read(file).matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map(match => match[1]!).filter(target => !target.startsWith('data:'));

describe('Webview styles', () => {
  it('references only files that ship in media', () => {
    expect(sheets.flatMap(file => references(file).filter(target => !existsSync(path.join(media, target))).map(target => `${file} -> ${target}`))).toEqual([]);
  });

  it('gives every surface the shared theme and scroll styles', () => {
    for (const file of ['panel.css', 'settings.css', 'review-editor.css']) expect(references(file)).toEqual(expect.arrayContaining(['./theme.css', './scroll-overlay.css']));
  });

  it.each([['panel.css', 'preview-panel.mjs'], ['settings.css', 'preview-settings.mjs']])('serves every file that %s needs, directly or through imports, in %s', (sheet, script) => {
    const source = readFileSync(path.join(process.cwd(), 'scripts', script), 'utf8');
    const needed = new Set<string>(), visit = (file: string) => {
      if (needed.has(file)) return;
      needed.add(file);
      if (file.endsWith('.css')) references(file).forEach(target => visit(path.posix.normalize(target)));
    };
    visit(sheet);
    expect([...needed].filter(file => !source.includes(`'/media/${file}'`))).toEqual([]);
  });

  it('keeps dark colors off high contrast light, whose body also has the vscode-high-contrast class', () => {
    const dark = sheets.flatMap(file => read(file).replace(/\/\*[\s\S]*?\*\//g, '').split('}').filter(rule => /color-scheme:\s*dark|invert\(1\)/.test(rule)).map(rule => `${file}: ${rule.split('{')[0]!.trim()}`));
    expect(dark.length).toBeGreaterThan(0);
    expect(dark.filter(rule => /\.vscode-high-contrast(?!-light|:not\(\.vscode-high-contrast-light\))/.test(rule))).toEqual([]);
  });

  it('honors the VS Code reduce motion class', () => {
    expect(read('theme.css')).toMatch(/body\.vscode-reduce-motion \*[^{]*\{ animation: none !important; transition: none !important; \}/);
  });
});
