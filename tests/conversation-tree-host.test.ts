import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { ConversationTree } from '../src/host/conversation-tree';
import { WorkspaceConversations } from '../src/core/conversation-tree';

const host = vi.hoisted(() => ({
  commands: new Map<string, (...args: any[]) => any>(), execute: vi.fn(async (..._args: unknown[]) => undefined),
  collapse: undefined as ((event: any) => void) | undefined,
  view: { visible: false, description: '', message: undefined as string | undefined, badge: undefined as unknown },
}));
vi.mock('vscode', () => ({
  EventEmitter: class { event = vi.fn(); fire = vi.fn(); dispose() {} },
  TreeItem: class { constructor(public label: string, public collapsibleState: number) {} },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon: class { constructor(public id: string) {} },
  window: { createTreeView: () => Object.assign(host.view, { dispose() {}, onDidCollapseElement: (listener: typeof host.collapse) => { host.collapse = listener; return { dispose() {} }; }, onDidExpandElement: () => ({ dispose() {} }), onDidChangeVisibility: () => ({ dispose() {} }) }) },
  workspace: { workspaceFolders: [{ uri: { scheme: 'file' } }] },
  commands: { executeCommand: host.execute, registerCommand: (id: string, handler: (...args: any[]) => any) => { host.commands.set(id, handler); return { dispose() {} }; } },
}));
const codex = { key: 'Codex:one', id: 'one', provider: 'Codex' as const, title: 'Fix parser', cwd: '/workspace', updatedAt: Date.now(), revision: '1' };
const claude = { ...codex, provider: 'Claude' as const, key: 'Claude:two', id: 'two' };
beforeEach(() => { host.commands.clear(); host.execute.mockClear(); });
async function fixture(saved: Record<string, unknown> = {}) {
  let pins: string[] = [];
  const index = new WorkspaceConversations(() => ({ list: async () => ({ conversations: [codex, claude], errors: [] }) }), () => {});
  index.setRoots(['/workspace']); await index.refresh();
  const storage = { get: (key: string, fallback?: unknown) => saved[key] ?? fallback, update: vi.fn(async (key: string, value: unknown) => { saved[key] = value; }) };
  const tree = new ConversationTree(storage as unknown as vscode.Memento, index, () => pins, vi.fn());
  return { tree, index, storage, setPins: (next: string[]) => { pins = next; tree.update(); } };
}
describe('native Conversations host', () => {
  it('restores provider filtering and publishes the active filter context and counts', async () => {
    const { tree } = await fixture({ 'conversations.provider': 'Claude' });
    expect(tree.getChildren().flatMap(node => 'conversations' in node ? node.conversations : [])).toHaveLength(1);
    expect(host.execute).toHaveBeenCalledWith('setContext', 'agentTandem.conversationsProvider', 'Claude');
    expect(host.view.description).toBe('1 · Claude Code');
    expect(host.view.badge).toBeUndefined();
    await host.commands.get('agentTandem.conversations.all')!();
    expect(host.view.description).toBe('2 · All');
    expect(host.view.badge).toBeUndefined();
  });
  it('uses provider glyphs and stable key routing and reflects shared pin changes', async () => {
    const { tree, setPins } = await fixture();
    const item = tree.getTreeItem({ conversation: codex, project: '/workspace' });
    expect(item.iconPath).toMatchObject({ id: 'agent-tandem-conversation-codex' });
    expect(tree.getTreeItem({ conversation: claude, project: '/workspace' }).iconPath)
      .toMatchObject({ id: 'agent-tandem-conversation-claude' });
    expect(item.command).toMatchObject({ command: 'agentTandem.conversations.open', arguments: [codex.key] });
    expect(item.contextValue).toBe('conversation');
    setPins([codex.key]);
    expect(tree.getChildren()[0]).toMatchObject({ id: 'pinned' });
    expect(tree.getTreeItem({ conversation: codex, project: '/workspace' }).contextValue).toBe('conversationPinned');
  });
  it('restores collapsed groups and persists subsequent collapses', async () => {
    const { tree, storage } = await fixture({ 'conversations.collapsed': ['pinned'] });
    const group = { id: 'pinned', label: 'Pinned', conversations: [] };
    expect(tree.getTreeItem(group).collapsibleState).toBe(1);
    expect(tree.getTreeItem(group).iconPath).toMatchObject({ id: 'pinned' });
    expect(tree.getTreeItem({ ...group, id: 'day:0', label: 'Today' }).iconPath).toBeUndefined();
    host.collapse!({ element: { ...group, id: 'other' } });
    await Promise.resolve(); await Promise.resolve();
    expect(storage.update).toHaveBeenCalledWith('conversations.collapsed', ['pinned', 'other']);
  });
  it('focuses the contributed view and refreshes its independent index', async () => {
    const { tree, index } = await fixture();
    const refresh = vi.spyOn(index, 'refresh');
    await tree.focus();
    expect(host.execute).toHaveBeenCalledWith('agentTandem.conversations.focus');
    expect(refresh).toHaveBeenCalledOnce();
  });
});
