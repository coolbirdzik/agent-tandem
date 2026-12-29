import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({}));
import { gitDiffTitle, gitTitledChange } from '../src/host/git-image-changes';

const change = (path: string) => { const uri = { path, toString: () => `file://${path}` } as never; return { uri, originalUri: uri }; };
const repository = (index: string[], working: string[], untracked?: string[]) =>
  ({ state: { indexChanges: index.map(change), workingTreeChanges: working.map(change), untrackedChanges: untracked?.map(change) } });

describe('Git image diff titles', () => {
  it('reads the file and side from Git titles', () => {
    expect(gitDiffTitle('a.png (Working Tree)')).toEqual({ name: 'a.png', resourceGroupType: 2 });
    expect(gitDiffTitle('photo (1).png (Index)')).toEqual({ name: 'photo (1).png', resourceGroupType: 1 });
  });
  it('ignores commit comparisons, other files and other titles', () => {
    for (const title of ['a.png', 'a.png (1a2b3c4)', 'a.png (1a2b3c4) ↔ a.png (Working Tree)', 'note.txt (Working Tree)', 'a.png (Deleted)']) {
      const found = gitDiffTitle(title);
      expect(found && gitTitledChange(found, [repository(['/p/a.png'], ['/p/a.png', '/p/note.txt'])])).toBeUndefined();
    }
  });
  it('finds the changed image on the named side only', () => {
    const repositories = [repository(['/p/b.png'], ['/p/a.png'], ['/p/new.png'])];
    expect(gitTitledChange({ name: 'a.png', resourceGroupType: 2 }, repositories)?.resourceUri.path).toBe('/p/a.png');
    expect(gitTitledChange({ name: 'new.png', resourceGroupType: 2 }, repositories)?.resourceUri.path).toBe('/p/new.png');
    expect(gitTitledChange({ name: 'b.png', resourceGroupType: 1 }, repositories)?.resourceUri.path).toBe('/p/b.png');
    expect(gitTitledChange({ name: 'a.png', resourceGroupType: 1 }, repositories)).toBeUndefined();
  });
  it('does not guess between changed images with the same name', () => {
    expect(gitTitledChange({ name: 'a.png', resourceGroupType: 2 }, [repository([], ['/p/a.png']), repository([], ['/q/a.png'])])).toBeNull();
  });
});
