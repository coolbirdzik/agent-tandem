import * as vscode from 'vscode';
import { conversationGroups, type ConversationFilter, type ConversationGroup, type WorkspaceConversation, WorkspaceConversations } from '../core/conversation-tree';

type Node = ConversationGroup | WorkspaceConversation;
const isRow = (node: Node): node is WorkspaceConversation => 'conversation' in node;
export class ConversationTree implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private readonly view: vscode.TreeView<Node>;
  private readonly subscriptions: vscode.Disposable[] = [];
  private provider: ConversationFilter;
  private collapsed: Set<string>;
  private saving: Promise<unknown> = Promise.resolve();
  private signature?: string;
  constructor(private readonly storage: vscode.Memento, readonly index: WorkspaceConversations, private readonly pins: () => string[], private readonly report: (error: unknown) => void) {
    const saved = storage.get('conversations.provider');
    this.provider = saved === 'Claude' || saved === 'Codex' ? saved : 'all';
    this.collapsed = new Set(storage.get<string[]>('conversations.collapsed', []));
    this.view = vscode.window.createTreeView('agentTandem.conversations', { treeDataProvider: this, showCollapseAll: true });
    const save = (node: Node, collapsed: boolean) => {
      if (isRow(node)) return;
      if (collapsed) this.collapsed.add(node.id); else this.collapsed.delete(node.id);
      this.persist('conversations.collapsed', [...this.collapsed].slice(-1000));
    };
    this.subscriptions.push(this.view, this.emitter, this.view.onDidCollapseElement(e => save(e.element, true)), this.view.onDidExpandElement(e => save(e.element, false)), this.view.onDidChangeVisibility(e => { if (e.visible) void index.refresh().catch(report); }));
    for (const provider of ['all', 'Claude', 'Codex'] as const) this.subscriptions.push(vscode.commands.registerCommand(`agentTandem.conversations.${provider}`, () => {
      this.provider = provider; this.persist('conversations.provider', provider); this.update();
    }));
    this.subscriptions.push(vscode.commands.registerCommand('agentTandem.conversations.refresh', () => index.refresh()));
    this.update();
  }
  private persist(key: string, value: unknown) { this.saving = this.saving.then(() => this.storage.update(key, value)).catch(this.report); }
  get visible() { return this.view.visible; }
  async focus() { await vscode.commands.executeCommand('agentTandem.conversations.focus'); await this.index.refresh(); }
  update() {
    const counts = { all: this.index.rows.length, Claude: this.index.rows.filter(row => row.conversation.provider === 'Claude').length, Codex: this.index.rows.filter(row => row.conversation.provider === 'Codex').length };
    const signature = JSON.stringify([this.index.rows, this.index.errors, this.index.loading, this.pins(), this.provider, new Date().toDateString()]);
    if (signature === this.signature) return;
    this.signature = signature;
    this.view.description = `${counts[this.provider]} · ${this.provider === 'all' ? 'All' : this.provider === 'Claude' ? 'Claude Code' : 'Codex'}`;
    this.view.message = this.index.errors.length ? this.index.errors.join('\n') : this.index.loading && !counts.all ? 'Reading history…' : !(vscode.workspace.workspaceFolders ?? []).some(folder => folder.uri.scheme === 'file') ? 'Open a workspace to see conversations.' : !counts[this.provider] ? this.provider === 'all' ? 'No saved conversations.' : 'No conversations for this provider.' : undefined;
    void vscode.commands.executeCommand('setContext', 'agentTandem.conversationsProvider', this.provider).then(undefined, this.report);
    this.emitter.fire(undefined);
  }
  getChildren(node?: Node): Node[] { return node ? isRow(node) ? [] : node.conversations : conversationGroups(this.index.rows, this.pins(), this.provider); }
  getTreeItem(node: Node): vscode.TreeItem {
    if (!isRow(node)) {
      const item = new vscode.TreeItem(node.label, this.collapsed.has(node.id) ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded);
      item.id = node.id; item.description = String(node.conversations.length); item.contextValue = 'conversationGroup';
      if (node.id === 'pinned') item.iconPath = new vscode.ThemeIcon('pinned');
      return item;
    }
    const c = node.conversation, pinned = this.pins().includes(c.key);
    const item = new vscode.TreeItem(c.title, vscode.TreeItemCollapsibleState.None);
    item.id = c.key;
    item.iconPath = new vscode.ThemeIcon(
      c.provider === 'Claude' ? 'agent-tandem-conversation-claude' : 'agent-tandem-conversation-codex',
    );
    const minutes = Math.max(0, Math.floor((Date.now() - c.updatedAt) / 60000));
    item.description = minutes < 1 ? 'now' : minutes < 60 ? `${minutes}m ago` : minutes < 1440 ? `${Math.floor(minutes / 60)}h ago` : `${Math.floor(minutes / 1440)}d ago`;
    item.tooltip = `${c.title}\n${c.provider === 'Claude' ? 'Claude Code' : 'Codex'} · ${new Date(c.updatedAt).toLocaleString()}\n${c.cwd}`;
    item.contextValue = pinned ? 'conversationPinned' : 'conversation';
    item.command = { command: 'agentTandem.conversations.open', title: 'Open conversation', arguments: [c.key] };
    return item;
  }
  dispose() { this.index.dispose(); for (const subscription of this.subscriptions) subscription.dispose(); }
}
