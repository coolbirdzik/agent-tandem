import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as VSCode from 'vscode';
import type { ViewState } from '../src/core/types';
import type { ReviewConversation } from '../src/core/review-conversations';
import type { ReviewFile, ReviewState } from '../src/core/review';
import { reviewTree, reviewViewMode } from '../src/core/review-tree';
import { ReviewTree } from '../src/host/review-tree';
import { confirmNativeRevert } from '../src/host/review-confirmation';

const host = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => any>(), execute: vi.fn(async (..._args: unknown[]) => undefined),
  collapse: undefined as undefined | ((event: any) => void), expand: undefined as undefined | ((event: any) => void), defaultMode: 'list',
  view: { badge: undefined as unknown },
}));
vi.mock('vscode', () => ({
  EventEmitter: class { event = vi.fn(); fire = vi.fn(); dispose() {} },
  TreeItem: class { constructor(public label: string, public collapsibleState: number) {} },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon: class { static File = { id: 'file' }; static Folder = { id: 'folder' }; constructor(public id: string) {} },
  Uri: { file: (fsPath: string) => ({ fsPath }), joinPath: (base: { fsPath: string }, file: string) => ({ fsPath: `${base.fsPath}/${file}` }) },
  window: { createTreeView: () => Object.assign(host.view, { dispose() {}, onDidCollapseElement: (listener: typeof host.collapse) => { host.collapse = listener; return { dispose() {} }; }, onDidExpandElement: (listener: typeof host.expand) => { host.expand = listener; return { dispose() {} }; } }) },
  workspace: { isTrusted: true, getConfiguration: () => ({ get: () => host.defaultMode }) },
  commands: { executeCommand: host.execute, registerCommand: (id: string, handler: (...args: any[]) => any) => { host.handlers.set(id, handler); return { dispose() {} }; } },
}));
const claude = { key: 'Claude:one', id: 'one', title: 'Fix login', provider: 'Claude' as const };
const codex = { key: 'Codex:two', id: 'two', title: 'Tests', provider: 'Codex' as const };
const file = (path: string, conversations: ReviewConversation[] = [claude]): ReviewFile => ({ path, kind: 'modified', binary: false, captures: [{ from: 1, to: 2, conversations }] });
const review: ReviewState = { revision: 'r1', busy: false, files: [file('z.ts'), file('src/nested/a.ts'), file('tests/a.ts'), file('src/b.ts')] };
const request = { project: '/project', revision: 'r1', group: claude.key };
beforeEach(() => { host.handlers.clear(); host.execute.mockClear(); host.defaultMode = 'list'; });
function fixture(saved: Record<string, unknown> = {}) {
  const state: ViewState = { project: '/project', sessions: [], providers: [], running: false, screen: 'conversations', review };
  let busy = false;
  const storage = { get: (key: string, fallback?: unknown) => saved[key] ?? fallback, update: vi.fn(async (key: string, value: unknown) => { saved[key] = value; }) };
  const report = vi.fn();
  const tree = new ReviewTree(storage as unknown as VSCode.Memento, () => state, () => busy, report);
  return { tree, state, storage, report, setBusy: () => { busy = true; tree.update(); } };
}

describe('Native Review model', () => {
  it('groups conversations, shared and unassigned files, prioritizing the selected conversation', () => {
    const groups = reviewTree('/project', { ...review, files: [file('a'), file('b', [codex]), file('c', [claude, codex]), file('d', [])] }, 'list', codex.key, [codex.key]);
    expect(groups.map(node => node.request.group)).toEqual([codex.key, claude.key, 'shared', 'unassigned']);
    expect(groups[0]).toMatchObject({ label: 'Tests', conversation: codex.key });
    expect(groups[3]).toMatchObject({ canLink: true });
    expect(groups[3]!.children[0]!.request).toMatchObject({ file: 'd', group: 'unassigned' });
  });
  it('constructs sorted nested folders and preserves identity across modes and revisions', () => {
    const tree = reviewTree('/project', review, 'tree')[0]!;
    expect(tree.children.map(node => node.label)).toEqual(['src', 'tests', 'z.ts']);
    expect(tree.children[0]!.children.map(node => node.label)).toEqual(['nested', 'b.ts']);
    const a = tree.children[0]!.children[0]!.children[0]!;
    expect(a.request).toEqual({ ...request, file: 'src/nested/a.ts' });
    const list = reviewTree('/project', { ...review, revision: 'r2' }, 'list')[0]!;
    expect(list.id).toBe(tree.id);
    expect(list.children.find(node => node.path === a.path)!.id).toBe(a.id);
    expect(list.children.filter(node => node.label === 'a.ts').map(node => node.id)).toHaveLength(2);
    expect(new Set(list.children.map(node => node.id)).size).toBe(4);
    expect(reviewTree('/other', review, 'tree')[0]!.id).not.toBe(tree.id);
  });
  it('retains binary/deleted files and manual-link capabilities', () => {
    const binary = { ...file('image.png'), binary: true, kind: 'deleted' as const, captures: [{ from: 1, to: 2, conversations: [claude], assignment: 'manual' as const }] };
    const group = reviewTree('/project', { ...review, files: [binary] }, 'list')[0]!;
    expect(group.canUnlink).toBe(true);
    expect(group.children[0]).toMatchObject({ canUnlink: true, files: [binary] });
  });
  it('validates saved modes and uses the SCM default only when no valid preference exists', () => {
    expect(reviewViewMode(undefined, 'tree')).toBe('tree');
    expect(reviewViewMode('list', 'tree')).toBe('list');
    expect(reviewViewMode('invalid', 'invalid')).toBe('list');
  });
});

describe('Native Review provider', () => {
  it('badges pending files and clears the badge when review is empty or unavailable', () => {
    const { tree, state } = fixture();
    expect(host.view.badge).toEqual({ value: 4, tooltip: '4 files pending review' });
    state.review = { ...review, files: [file('one.ts')] };
    tree.update();
    expect(host.view.badge).toEqual({ value: 1, tooltip: '1 file pending review' });
    state.review = { ...review, files: [] };
    tree.update();
    expect(host.view.badge).toBeUndefined();
    state.review = review;
    tree.update();
    expect(host.view.badge).toMatchObject({ value: 4 });
    state.review = undefined;
    tree.update();
    expect(host.view.badge).toBeUndefined();
    tree.dispose();
  });
  it('uses provider icons for conversation groups even when their saved chat is unavailable', () => {
    const { tree, state } = fixture();
    state.review = { ...review, files: [file('claude.ts'), file('codex.ts', [codex]), file('shared.ts', [claude, codex]), file('unassigned.ts', [])] };
    tree.update();
    const groups = tree.getChildren();
    expect(groups.map(node => tree.getTreeItem(node).iconPath)).toEqual([
      { id: 'agent-tandem-claude' }, { id: 'agent-tandem-codex' }, { id: 'git-merge' }, { id: 'folder-opened' },
    ]);
    expect(groups[0]!.conversation).toBeUndefined();
    expect(groups[1]!.conversation).toBeUndefined();
    tree.dispose();
  });
  it('uses resource URIs and themed file/folder icons, with disambiguating list paths', async () => {
    const { tree } = fixture();
    const group = tree.getChildren()[0]!, node = group.children.find(node => node.path === 'tests/a.ts')!;
    expect(tree.getTreeItem(node)).toMatchObject({ label: 'a.ts', description: 'tests · M', resourceUri: { fsPath: '/project/tests/a.ts' }, iconPath: { id: 'file' } });
    await host.handlers.get('agentTandem.reviewTree.viewAsTree')!();
    expect(tree.getTreeItem(tree.getChildren()[0]!.children[0]!)).toMatchObject({ label: 'src', iconPath: { id: 'folder' }, collapsibleState: 2 });
    tree.dispose();
  });
  it('persists mode and collapsed folders and restores them for the same workspace', async () => {
    const saved: Record<string, unknown> = {};
    const { tree } = fixture(saved);
    await host.handlers.get('agentTandem.reviewTree.viewAsTree')!();
    const folder = tree.getChildren()[0]!.children[0]!;
    host.collapse!({ element: folder });
    await Promise.resolve(); await Promise.resolve();
    tree.dispose();
    const restored = fixture(saved);
    expect(saved['review.viewMode']).toBe('tree');
    expect(restored.tree.getTreeItem(restored.tree.getChildren()[0]!.children[0]!)).toMatchObject({ id: folder.id, collapsibleState: 1 });
    restored.tree.dispose();
  });
  it('routes exact group/file selections and rejects stale rows after a revision or project change', async () => {
    const { tree, state, report } = fixture();
    const group = tree.getChildren()[0]!, leaf = group.children[0]!;
    await host.handlers.get('agentTandem.reviewTree.openFile')!(leaf);
    expect(host.execute).toHaveBeenLastCalledWith('vscode.open', expect.objectContaining({ fsPath: '/project/' + leaf.path }));
    await host.handlers.get('agentTandem.reviewTree.open')!(leaf);
    expect(host.execute).toHaveBeenLastCalledWith('agentTandem.previewReview', leaf.request);
    await host.handlers.get('agentTandem.reviewTree.accept')!(leaf);
    expect(host.execute).toHaveBeenLastCalledWith('agentTandem.acceptChanges', leaf.request);
    await host.handlers.get('agentTandem.reviewTree.revert')!(group);
    expect(host.execute).toHaveBeenLastCalledWith('agentTandem.nativeRevert', request);
    state.review = { ...review, revision: 'r2' }; tree.update(); host.execute.mockClear();
    await host.handlers.get('agentTandem.reviewTree.accept')!(leaf);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('changed') }));
    expect(host.execute).not.toHaveBeenCalled();
    state.project = '/other';
    await host.handlers.get('agentTandem.reviewTree.revert')!(group);
    expect(host.execute).not.toHaveBeenCalled();
    tree.dispose();
  });
  it('routes workspace, linking, and preferred-conversation actions without widening their scope', async () => {
    const { tree, state } = fixture();
    state.conversations = [{ ...claude, cwd: '/project', updatedAt: 1, revision: 'c1' }];
    tree.update();
    const group = tree.getChildren()[0]!, leaf = group.children[0]!;
    await host.handlers.get('agentTandem.reviewTree.openAll')!();
    expect(host.execute).toHaveBeenLastCalledWith('agentTandem.previewReview', { project: '/project', revision: 'r1' });
    await host.handlers.get('agentTandem.reviewTree.link')!(leaf);
    expect(host.execute).toHaveBeenLastCalledWith('agentTandem.linkReviewConversation', leaf.request);
    await host.handlers.get('agentTandem.reviewTree.unlink')!(group);
    expect(host.execute).toHaveBeenLastCalledWith('agentTandem.unlinkReviewConversation', group.request);
    await host.handlers.get('agentTandem.reviewTree.conversation')!(group);
    expect(host.execute).toHaveBeenLastCalledWith('agentTandem.openPreferredConversation', claude.key);
    tree.dispose();
  });
  it('publishes availability for busy and empty states and Undo without pending files', () => {
    const { tree, setBusy } = fixture();
    expect(host.execute).toHaveBeenCalledWith('setContext', 'agentTandem.reviewCanDecide', true);
    setBusy();
    expect(host.execute).toHaveBeenCalledWith('setContext', 'agentTandem.reviewCanDecide', false);
    tree.dispose();
    const empty = fixture();
    empty.state.review = { ...review, files: [], undo: { id: 'undo', createdAt: 1, files: ['old.ts'] } }; empty.tree.update();
    expect(empty.tree.getChildren()).toEqual([]);
    expect(host.execute).toHaveBeenCalledWith('setContext', 'agentTandem.reviewHasUndo', true);
    expect(host.execute).toHaveBeenCalledWith('setContext', 'agentTandem.reviewHasFiles', false);
    empty.tree.dispose();
  });
});

describe('Native Revert confirmation', () => {
  it('does nothing on cancellation and refuses selections changed while the modal was open', async () => {
    const decide = vi.fn();
    await confirmNativeRevert(request, ['a.ts'], async () => false, () => true, decide);
    expect(decide).not.toHaveBeenCalled();
    await expect(confirmNativeRevert(request, ['a.ts'], async () => true, () => false, decide)).rejects.toThrow('changed');
    expect(decide).not.toHaveBeenCalled();
  });
  it('passes the confirmed scope to the existing decision handler', async () => {
    const decide = vi.fn(), confirm = vi.fn(async () => true);
    await confirmNativeRevert(request, ['a.ts', 'b.ts'], confirm, () => true, decide);
    expect(confirm).toHaveBeenCalledWith(['a.ts', 'b.ts']);
    expect(decide).toHaveBeenCalledWith(request);
  });
});
