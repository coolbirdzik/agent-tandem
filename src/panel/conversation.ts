// The open conversation.
import type { ViewState } from '../core/types';
import { icon } from '../ui/atoms/icon';
import { createElement as create, reconcileChildren } from '../ui/foundation/dom';
import { attachmentCards } from '../ui/molecules/chat-attachments';
import { renderMessageText, renderToolMessage } from '../ui/molecules/chat-message';
import { emptyState } from '../ui/molecules/empty-state';
import { providerBadge } from '../ui/molecules/provider-badge';
import { editMessage } from './composer';
import { button, element, send, sidebarNavigation } from './context';
import { relativeTime } from './dates';
import { clearMessageSelection, selectedMessage, updateMessageNav } from './message-navigation';
import { showHistory } from './navigation';
import { messageTime, transcriptRows } from './transcript';

let conversationRevision = '';
const messageSignatures = new WeakMap<HTMLElement, string>();
const expandedMessages = new Set<string>();
const collapsedMessageHeight = 320;
const messageFolds = new Map<HTMLElement, () => void>();
const messageResize = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
  for (const entry of entries) messageFolds.get(entry.target as HTMLElement)?.();
}) : undefined;
export function bindConversation() {
  window.addEventListener('resize', () => { for (const update of messageFolds.values()) update(); });
}
interface ConversationView { today: number; projectChanged: boolean; chatRunning: boolean; reviewDisabled: boolean; hasHistory: boolean; activeRevert: ViewState['sessionRevert']; opened: ReadonlySet<string> }
export function renderConversation(state: ViewState, { today, projectChanged, chatRunning, reviewDisabled, hasHistory, activeRevert, opened }: ConversationView) {
  const revision = JSON.stringify([today, state.project, state.conversation?.conversation.key, state.conversation?.conversation.revision, state.conversation?.notice, state.conversation?.messages, state.conversation ? '' : !state.syncedAt && state.syncing, reviewDisabled, state.checkpoints, state.checkpointUndo, activeRevert]);
  const chatChanged = revision !== conversationRevision;
  const sameConversation = !projectChanged && !!state.conversation && element('conversation').dataset.key === state.conversation.conversation.key;
  if (chatChanged) {
    conversationRevision = revision;
    const chat = element('conversation'), heading = element('thread-heading');
    const existingMessages = new Map(sameConversation ? [...chat.querySelectorAll<HTMLElement>('.message[data-message-id]')].map(node => [node.dataset.messageId!, node]) : []);
    const nextMessages: HTMLElement[] = [];
    if (!sameConversation || !state.conversation) chat.replaceChildren();
    chat.dataset.key = state.conversation?.conversation.key ?? ''; heading.hidden = !state.conversation;
    if (selectedMessage?.key !== chat.dataset.key) clearMessageSelection();
    if (!state.conversation) {
      heading.replaceChildren(); delete heading.dataset.signature;
      chat.append(emptyState(!state.project ? 'Open a workspace' : 'What are we building?', !state.project ? 'Open a folder in VS Code to chat with Claude Code or Codex.' : 'Choose your agent below and send a message to start working on this project.', !state.project ? 'folder-opened' : 'comment-discussion', hasHistory ? () => showHistory(true) : undefined));
    } else {
      const provider = state.conversation.conversation.provider;
      const missingCheckpoint = !chatRunning && state.conversation.messages.some(message => message.role === 'user' && !state.checkpoints?.some(entry => entry.messageId === message.id));
      const headingSignature = JSON.stringify([state.project, state.conversation.conversation.key, provider, state.conversation.conversation.title, state.conversation.messages.length, relativeTime(state.conversation.conversation.updatedAt), state.checkpointUndo, activeRevert, reviewDisabled, missingCheckpoint]);
      if (heading.dataset.signature !== headingSignature) {
        heading.dataset.signature = headingSignature; heading.replaceChildren();
        heading.append(providerBadge(provider));
        if (!sidebarNavigation) heading.append(create('h2', state.conversation.conversation.title));
        heading.append(create('div', `${state.conversation.messages.length} messages · ${relativeTime(state.conversation.conversation.updatedAt)}`, 'thread-meta'));
        if (activeRevert) {
          const redo = button('Redo', () => send('redoRevert'), reviewDisabled);
          redo.classList.add('session-redo', 'checkpoint-undo'); redo.prepend(icon('redo')); redo.title = 'Restore the reverted messages and files'; redo.dataset.focusKey = 'redo-revert'; heading.append(redo);
        } else if (state.checkpointUndo) {
          const undo = button('Undo restore', () => send('previewCheckpoint', { project: state.project!, id: state.checkpointUndo!.id }), reviewDisabled);
          undo.classList.add('checkpoint-undo'); undo.title = 'Preview code from before the last restore'; undo.dataset.focusKey = 'undo-checkpoint'; heading.append(undo);
        }
        if (missingCheckpoint) {
          const hint = create('p', 'Messages without a saved checkpoint cannot restore code. Messages sent here, and messages sent from any chat while change tracking is on, have one; earlier messages do not.', 'checkpoint-hint');
          heading.append(hint);
        }
      }
      if (state.conversation.notice) nextMessages.push(create('p', state.conversation.notice, 'empty'));
      if (!state.conversation.messages.length) nextMessages.push(create('p', 'This session has no saved messages yet.', 'empty'));
      const revertIndex = activeRevert ? state.conversation.messages.findIndex(message => message.id === activeRevert.messageId) : -1;
      const visibleMessages = revertIndex >= 0 ? state.conversation.messages.slice(0, revertIndex) : state.conversation.messages;
      for (const message of visibleMessages) {
        const checkpoint = state.checkpoints?.find(entry => entry.messageId === message.id);
        const signature = JSON.stringify([message, provider, state.project, state.conversation.conversation.id, reviewDisabled, checkpoint, state.chat?.requestId === message.id ? state.chat.phase : undefined]);
        const existing = existingMessages.get(message.id);
        if (existing && messageSignatures.get(existing) === signature) { nextMessages.push(existing); continue; }
        const node = create('article', undefined, `message ${message.role}`);
        node.dataset.messageId = message.id; messageSignatures.set(node, signature);
        const time = messageTime(node, message.timestamp);
        if (message.role === 'user') {
          node.tabIndex = -1; node.dataset.focusKey = `message:${chat.dataset.key}:${message.id}`;
          node.setAttribute('aria-label', `Your message: ${message.text.slice(0, 100)}`);
          if (selectedMessage?.id === message.id) node.classList.add('message-focused');
        }
        if (message.role === 'tool') {
          node.append(renderToolMessage(message, sameConversation && opened.has(`tool-${message.id}`), time));
        } else {
          const author = create('div', undefined, 'message-author');
          author.append(message.role === 'user' ? create('span', 'You') : providerBadge(provider));
          if (time && message.role !== 'user') author.append(time);
          node.append(author);
          const body = message.role === 'user' ? node.appendChild(create('div', undefined, 'message-bubble')) : node;
          const content = renderMessageText(message.text);
          body.append(content);
          if (message.attachments?.length) {
            const cards = create('div', undefined, 'message-attachments chat-attachments');
            attachmentCards(cards, message.attachments);
            body.append(cards);
          }
          if (message.role === 'user') {
            const key = JSON.stringify([state.project, chat.dataset.key, message.id]);
            content.id = `message-content-${message.id}`;
            const toggle = button('', () => {
              if (expandedMessages.has(key)) expandedMessages.delete(key);
              else expandedMessages.add(key);
              update(); updateMessageNav();
            });
            toggle.className = 'message-toggle'; toggle.hidden = true;
            toggle.dataset.focusKey = `message-toggle:${message.id}`;
            toggle.setAttribute('aria-controls', content.id);
            const update = () => {
              const expanded = expandedMessages.has(key);
              content.classList.toggle('message-collapsed', !expanded);
              const overflowing = content.scrollHeight > collapsedMessageHeight;
              if (toggle.hidden !== !overflowing) toggle.hidden = !overflowing;
              toggle.setAttribute('aria-expanded', String(expanded));
              const label = expanded ? 'Show less' : 'Show more';
              if (toggle.textContent !== label) toggle.replaceChildren(create('span', label), icon(expanded ? 'chevron-up' : 'chevron-down'));
            };
            content.classList.toggle('message-collapsed', !expandedMessages.has(key));
            content.after(toggle);
            messageFolds.set(content, update); messageResize?.observe(content);

            const preparing = state.chat?.requestId === message.id && state.chat.phase === 'preparing';
            const restore = button('Restore code', () => { if (checkpoint) send('previewCheckpoint', { project: state.project!, id: checkpoint.id }); }, reviewDisabled || !checkpoint);
            restore.className = 'message-restore'; restore.prepend(icon('history'));
            restore.title = checkpoint ? `Restore code to before this message · ${new Date(checkpoint.createdAt).toLocaleString()}` : preparing ? 'Preparing checkpoint before the agent runs…' : 'No saved checkpoint for this message. Checkpoints exist for messages sent from AgentTandem and for messages sent from any chat while change tracking is on.';
            restore.setAttribute('aria-label', checkpoint ? 'Preview checkpoint before this message' : preparing ? 'Restore unavailable: preparing checkpoint' : 'Restore unavailable: no saved checkpoint for this message');
            restore.dataset.focusKey = `checkpoint:${message.id}`; restore.dataset.checkpointAvailable = String(!!checkpoint);
            const revert = checkpoint && state.conversation.conversation.id
              ? button('Revert', () => send('revertToMessage', { project: state.project!, id: checkpoint.id }), reviewDisabled)
              : undefined;
            if (revert) {
              revert.className = 'message-revert'; revert.prepend(icon('discard'));
              revert.title = 'Revert code & chat to before this message · puts prompt in composer';
              revert.setAttribute('aria-label', 'Revert code and chat to before this message');
              revert.dataset.focusKey = `revert:${message.id}`;
            }
            const edit = button('', () => editMessage(message.id), reviewDisabled || !state.conversation.conversation.id);
            edit.className = 'icon-button message-edit'; edit.append(icon('edit')); edit.title = 'Edit and resend'; edit.setAttribute('aria-label', 'Edit and resend message'); edit.dataset.focusKey = `edit:${message.id}`;
            const actions = create('div', undefined, 'message-actions');
            if (time) actions.append(time);
            actions.append(restore, ...(revert ? [revert] : []), edit);
            node.append(actions);
          }
        }
        nextMessages.push(node);
      }
      if (activeRevert) {
        const banner = create('div', undefined, 'session-revert-banner');
        const label = create('span', `Reverted ${activeRevert.revertedCount} ${activeRevert.revertedCount === 1 ? 'message' : 'messages'} (${activeRevert.scoped ? 'turn files only' : 'workspace'}) · Edit and send to branch, or Redo to restore.`);
        const redo = button('Redo', () => send('redoRevert'), reviewDisabled);
        redo.className = 'session-redo'; redo.prepend(icon('redo'));
        banner.append(label, redo);
        nextMessages.push(banner);
      }
      reconcileChildren(chat, transcriptRows(chat, nextMessages, today));
      for (const update of messageFolds.values()) update();
    }
    for (const content of messageFolds.keys()) if (!chat.contains(content)) { messageResize?.unobserve(content); messageFolds.delete(content); }
  }

  return { chatChanged, sameConversation };
}
