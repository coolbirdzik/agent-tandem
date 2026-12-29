// Day dividers and tool groups, shared by conversation and subagent transcripts.
import { createElement as create, reconcileChildren } from '../ui/foundation/dom';
import { conversationAccordion } from '../ui/molecules/conversation-accordion';
import { calendarDayNumber, dayFormat, localDay, relativeDayFormat } from './dates';

const messageTimeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
export function messageTime(node: HTMLElement, timestamp?: string) {
  if (!timestamp) return;
  const date = Date.parse(timestamp);
  if (!Number.isFinite(date)) return;
  node.dataset.day = String(localDay(date));
  const time = create('time', messageTimeFormat.format(date), 'message-time');
  time.dateTime = new Date(date).toISOString();
  return time;
}
export function transcriptRows(chat: HTMLElement, messages: HTMLElement[], today: number) {
  const existing = new Map([...chat.querySelectorAll<HTMLDetailsElement>(':scope > .conversation-tools')].map(group => [group.dataset.firstToolId, group]));
  const dividers = new Map([...chat.querySelectorAll<HTMLElement>(':scope > .message-day')].map(divider => [divider.dataset.firstMessageId, divider]));
  const rows: HTMLElement[] = [];
  const todayNumber = calendarDayNumber(today);
  let day: string | undefined;
  let tools: HTMLElement[] = [];
  const appendGroup = () => {
    if (!tools.length) return;
    const firstToolId = tools[0]!.dataset.messageId;
    let group = existing.get(firstToolId);
    if (!group) {
      group = conversationAccordion('conversation-tools', 'Tools', 'tool-list', 'tools');
      group.dataset.firstToolId = firstToolId;
    }
    const count = group.querySelector('.meta')!;
    if (count.textContent !== String(tools.length)) count.textContent = String(tools.length);
    reconcileChildren(group.querySelector<HTMLElement>('.tool-list')!, tools);
    rows.push(group);
    tools = [];
  };
  for (const message of messages) {
    const messageDay = message.dataset.day;
    if (messageDay !== undefined && messageDay !== day) {
      appendGroup();
      day = messageDay;
      const relative = relativeDayFormat.format(calendarDayNumber(Number(day)) - todayNumber, 'day');
      const label = relative.charAt(0).toLocaleUpperCase() + relative.slice(1);
      const divider = dividers.get(message.dataset.messageId) ?? create('div', undefined, 'message-day');
      divider.dataset.firstMessageId = message.dataset.messageId;
      if (divider.dataset.day !== day) {
        divider.dataset.day = day;
        divider.setAttribute('role', 'separator');
        divider.title = dayFormat.format(Number(day));
      }
      if (divider.getAttribute('aria-label') !== label) {
        divider.textContent = label;
        divider.setAttribute('aria-label', label);
      }
      rows.push(divider);
    }
    if (message.classList.contains('tool')) {
      tools.push(message);
      continue;
    }
    const assistant = message.classList.contains('assistant');
    // Give a recorded tool run the following agent message as an anchor within the same turn.
    if (!assistant) appendGroup();
    rows.push(message);
    if (assistant) appendGroup();
  }
  appendGroup();
  return rows;
}
