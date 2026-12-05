import * as vscode from 'vscode';
import path from 'node:path';
import type { ViewState } from '../core/types';
import { reviewTree, reviewViewMode, type ReviewNode, type ReviewViewMode } from '../core/review-tree';

/** A native tree lets VS Code resolve icons, typography, focus, and accessibility. */
export class ReviewTree implements vscode.TreeDataProvider<ReviewNode>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<ReviewNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private readonly view: vscode.TreeView<ReviewNode>;
  private readonly subscriptions: vscode.Disposable[] = [];
  private mode: ReviewViewMode;
  private collapsed: Set<string>;
  private roots: ReviewNode[] = [];
  private signature?: string;
  private saving: Promise<unknown> = Promise.resolve();
  constructor(private readonly storage: vscode.Memento, private readonly state: () => ViewState,
    private readonly busy: () => boolean, private readonly report: (error: unknown) => void) {
    this.mode = reviewViewMode(storage.get('review.viewMode'), vscode.workspace.getConfiguration('scm').get('defaultViewMode'));
    this.collapsed = new Set(storage.get<string[]>('review.collapsed', []));
    this.view = vscode.window.createTreeView('agentTandem.review', { treeDataProvider: this, showCollapseAll: true });
    const save = (node: ReviewNode, collapsed: boolean) => {
      if (collapsed) this.collapsed.add(node.id); else this.collapsed.delete(node.id);
      const ids = [...this.collapsed].slice(-1000);
      this.saving = this.saving.then(() => storage.update('review.collapsed', ids)).catch(report);
    };
    this.subscriptions.push(this.view, this.emitter, this.view.onDidCollapseElement(e => save(e.element, true)), this.view.onDidExpandElement(e => save(e.element, false)));
    for (const mode of ['list', 'tree'] as const) this.register(`viewAs${mode === 'list' ? 'List' : 'Tree'}`, async () => {
      this.mode = mode; this.signature = undefined; this.update(); await storage.update('review.viewMode', mode);
    });
    for (const [action, command] of [
      ['open', 'previewReview'], ['accept', 'acceptChanges'], ['revert', 'nativeRevert'],
      ['link', 'linkReviewConversation'], ['unlink', 'unlinkReviewConversation'],
      ['openAll', 'previewReview'], ['acceptAll', 'acceptChanges'], ['revertAll', 'nativeRevert'],
      ['acceptFile', 'acceptChanges'], ['revertFile', 'nativeRevert'],
    ] as const) this.register(action, async node => {
      const state = this.state();
      if (node && !this.isCurrent(node, state)) throw new Error('The project or review changed. Choose the current changes again.');
      const request = node?.request ?? (state.project && state.review ? { project: state.project, revision: state.review.revision } : undefined);
      if (!request) throw new Error('Choose a pending change.');
      return vscode.commands.executeCommand(`agentTandem.${command}`, request);
    });
    this.register('openFile', async node => {
      if (!node || !this.isCurrent(node, this.state()) || node.kind !== 'file' || !node.path || node.files[0]?.kind === 'deleted') {
        throw new Error('Choose a current workspace file.');
      }
      return vscode.commands.executeCommand('vscode.open', vscode.Uri.joinPath(vscode.Uri.file(node.request.project), node.path));
    });
    this.register('conversation', async node => {
      if (!node || !this.isCurrent(node, this.state()) || !node.conversation) throw new Error('Choose a current conversation group.');
      return vscode.commands.executeCommand('agentTandem.openPreferredConversation', node.conversation);
    });
    this.update();
  }
  private register(action: string, handler: (node?: ReviewNode) => unknown) {
    this.subscriptions.push(vscode.commands.registerCommand(`agentTandem.reviewTree.${action}`, async (node?: ReviewNode) => {
      try { return await handler(node); } catch (error) { this.report(error); }
    }));
  }
  private isCurrent(node: ReviewNode, state: ViewState) {
    return node.request.project === state.project && node.request.revision === state.review?.revision;
  }
  async focus() { await vscode.commands.executeCommand('agentTandem.review.focus'); }
  update() {
    const state = this.state(), active = this.busy(), busy = active || !!state.review?.busy;
    const signature = JSON.stringify([state.project, state.review, state.conversations?.map(c => c.key), state.conversation?.conversation.key, active, busy, vscode.workspace.isTrusted, state.error, this.mode]);
    if (signature === this.signature) return;
    this.signature = signature;
    this.roots = state.project && state.review ? reviewTree(state.project, state.review, this.mode, state.conversation?.conversation.key, state.conversations?.map(c => c.key)) : [];
    const count = state.review?.files.length ?? 0;
    this.view.description = `${count} ${count === 1 ? 'file' : 'files'}`;
    this.view.badge = count ? { value: count, tooltip: `${count} ${count === 1 ? 'file' : 'files'} pending review` } : undefined;
    this.view.message = state.error || (!state.project ? 'Open a workspace to review changes.' : !count ? 'No pending changes.' : undefined);
    for (const [key, value] of Object.entries({ reviewViewMode: this.mode, reviewHasFiles: !!count, reviewCanDecide: !!count && !busy && vscode.workspace.isTrusted, reviewCanRefresh: !!state.project && !active, reviewHasUndo: !!state.review?.undo && !busy && vscode.workspace.isTrusted })) {
      void vscode.commands.executeCommand('setContext', `agentTandem.${key}`, value).then(undefined, this.report);
    }
    this.emitter.fire(undefined);
  }
  getChildren(node?: ReviewNode) { return node ? node.children : this.roots; }
  getTreeItem(node: ReviewNode): vscode.TreeItem {
    const item = new vscode.TreeItem(node.label, node.kind === 'file' ? vscode.TreeItemCollapsibleState.None : this.collapsed.has(node.id) ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded);
    item.id = node.id;
    item.contextValue = [node.kind, node.canLink ? 'canLink' : '', node.canUnlink ? 'canUnlink' : '', node.conversation ? 'conversation' : ''].filter(Boolean).join(';');
    if (node.kind === 'group') {
      item.iconPath = new vscode.ThemeIcon(node.request.group === 'shared' ? 'git-merge' : node.request.group === 'unassigned' ? 'folder-opened' : node.provider === 'Claude' ? 'agent-tandem-claude' : node.provider === 'Codex' ? 'agent-tandem-codex' : 'comment-discussion');
      item.tooltip = node.label;
    } else {
      item.resourceUri = vscode.Uri.joinPath(vscode.Uri.file(node.request.project), node.path!);
      item.iconPath = node.kind === 'folder' ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
      item.tooltip = node.path;
      if (node.kind === 'file') {
        const file = node.files[0]!;
        if (file.kind !== 'deleted') item.contextValue += ';openable';
        const parent = path.posix.dirname(file.path);
        item.description = this.mode === 'list' && parent !== '.' ? parent : undefined;
        item.tooltip = `${file.path}\n${file.kind}${file.binary ? ' · Binary' : ''}${file.additions !== undefined ? ` · +${file.additions} −${file.deletions ?? 0}` : ''}`;
        item.command = { command: 'agentTandem.reviewTree.open', title: 'View changes', arguments: [node] };
      }
    }
    return item;
  }
  dispose() { for (const item of this.subscriptions) item.dispose(); }
}
