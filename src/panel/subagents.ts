// Subagent list and transcript.
import type { SubagentTranscript, ViewState } from '../core/types';
import { createElement as create } from '../ui/foundation/dom';
import { attachmentCards } from '../ui/molecules/chat-attachments';
import { renderMessageText, renderToolMessage } from '../ui/molecules/chat-message';
import { button, element, page, send, shared, sidebarNavigation, subagentBack } from './context';
import { localDay } from './dates';
import { messageTime, transcriptRows } from './transcript';

export function bindSubagents() {
  if (subagentBack) subagentBack.onclick = closeSubagent;
}
export function closeSubagent() {
  if (!shared.activeSubagent || !shared.lastState) return;
  const focusKey = `subagent:${shared.activeSubagent.selection.agentId}`;
  shared.activeSubagent = undefined;
  page.render(shared.lastState);
  [...element('subagent-list').querySelectorAll('button')].find(button => button.dataset.focusKey === focusKey)?.focus({ preventScroll: true });
}
export function renderSubagents(state: ViewState) {
  const details = element<HTMLDetailsElement>('conversation-subagents');
  const parentKey = state.conversation?.conversation.key;
  const group = state.subagents?.parentKey === parentKey ? state.subagents : undefined;
  const identity = JSON.stringify([state.project, parentKey]);
  if (details.dataset.parent !== identity) {
    details.dataset.parent = identity;
    details.open = parentKey !== undefined;
  }
  const appeared = details.hidden && !!group?.entries.length;
  details.hidden = !group?.entries.length;
  const signature = JSON.stringify([identity, group?.entries]);
  if (details.dataset.signature === signature) return appeared;
  details.dataset.signature = signature;
  const count = element('subagent-count');
  count.textContent = String(group?.entries.length ?? 0);
  const list = element('subagent-list');
  const project = state.project;
  list.replaceChildren();
  if (!group || !project) return appeared;
  for (const entry of group.entries) {
    const row = create('li');
    const open = button(entry.label, () => {
      if (!shared.lastState) return;
      const selection = { project, parentKey: group.parentKey, agentId: entry.id, requestId: crypto.randomUUID() };
      shared.activeSubagent = { selection, label: entry.label };
      if (subagentBack) element('subagent-title').textContent = entry.label;
      renderSubagentTranscript();
      page.render(shared.lastState);
      (sidebarNavigation ?? subagentBack)?.focus({ preventScroll: true });
      send('selectSubagent', selection);
    });
    open.type = 'button';
    open.dataset.focusKey = `subagent:${entry.id}`;
    open.title = entry.id;
    row.append(open);
    list.append(row);
  }
  return appeared;
}
export function renderSubagentTranscript(transcript?: SubagentTranscript) {
  const chat = element('subagent-conversation');
  chat.replaceChildren();
  const status = !transcript ? 'Loading transcript…' : transcript.status === 'error' ? transcript.message
    : transcript.notice ?? (transcript.messages.length ? undefined : 'This subagent has no saved messages yet.');
  if (status) {
    const notice = create('p', status, transcript?.status === 'error' ? 'error' : 'meta subagent-notice');
    notice.setAttribute('role', 'status');
    chat.append(notice);
  }
  if (transcript?.status !== 'ready') return;
  const messages = transcript.messages.map(message => {
    const node = create('article', undefined, `message ${message.role}`);
    node.dataset.messageId = message.id;
    const time = messageTime(node, message.timestamp);
    if (message.role === 'tool') {
      const tool = renderToolMessage(message, false, time);
      tool.id = `subagent-${tool.id}`;
      node.append(tool);
    } else {
      const body = message.role === 'user' ? node.appendChild(create('div', undefined, 'message-bubble')) : node;
      const author = create('div', undefined, 'message-author');
      author.append(create('span', message.role === 'user' ? 'Input' : shared.activeSubagent?.label));
      if (time) author.append(time);
      body.append(author, renderMessageText(message.text));
      if (message.attachments?.length) {
        const cards = create('div', undefined, 'message-attachments chat-attachments');
        attachmentCards(cards, message.attachments);
        body.append(cards);
      }
    }
    return node;
  });
  chat.append(...transcriptRows(chat, messages, localDay(Date.now())));
}
