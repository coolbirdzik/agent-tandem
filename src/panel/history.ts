// Conversation history: search, filters, pinned rows and day groups.
import type { ViewState } from '../core/types';
import { icon } from '../ui/atoms/icon';
import { providerIcon } from '../ui/atoms/provider-icon';
import { createElement as create, reconcileChildren } from '../ui/foundation/dom';
import { conversationAccordion } from '../ui/molecules/conversation-accordion';
import { emptyState } from '../ui/molecules/empty-state';
import { button, element, page, send, shared } from './context';
import { dayLabel, localDay, relativeTime } from './dates';

let providerFilter = 'all';
const historyDayExpansion = new Map<number, boolean>();
let historyPinnedExpansion = true;
/** Show every provider and clear the search. */
export function resetHistoryFilters() {
  providerFilter = 'all';
  element<HTMLInputElement>('conversation-search').value = '';
}
export function bindHistory() {
  element('history-native').onclick = () => send('openNativeConversations');
  element('history-refresh').onclick = () => send('refreshConversations');
  element<HTMLSelectElement>('history-workspace').onchange = () => { if (shared.lastState) page.render(shared.lastState); };
  element('conversation-search').oninput = () => { if (shared.lastState) page.render(shared.lastState); };
  document.querySelectorAll<HTMLButtonElement>('[data-provider]').forEach(node => { node.onclick = () => { providerFilter = node.dataset.provider!; if (shared.lastState) page.render(shared.lastState); }; });
}
/** Returns whether any conversation can be opened from history. */
export function renderHistory(state: ViewState, today: number) {
  const workspacePicker = element<HTMLSelectElement>('history-workspace');
  const pathKey = (value: string) => {
    const normalized = value.replace(/\\/g, '/').replace(/\/$/, '');
    return /^[a-z]:\//i.test(normalized) || normalized.startsWith('//') ? normalized.toLowerCase() : normalized;
  };
  const historyConversations = (state.conversations ?? []).filter(item => !item.hiddenFromHistory);
  const workspacePaths = new Map<string, string>();
  for (const item of historyConversations) workspacePaths.set(pathKey(item.cwd), item.cwd);
  const workspaceSignature = JSON.stringify([state.project, [...workspacePaths]]);
  if (workspacePicker.dataset.signature !== workspaceSignature) {
    const selected = workspacePicker.value;
    workspacePicker.dataset.signature = workspaceSignature;
    const current = create('option', `Current workspace${state.projectName ? ` · ${state.projectName}` : ''}`); current.value = '';
    current.title = state.project ?? 'No workspace open'; current.dataset.icon = 'root-folder';
    workspacePicker.replaceChildren(current, ...[...workspacePaths].sort((a, b) => a[1].localeCompare(b[1])).map(([key, cwd]) => {
      const option = create('option', cwd); option.value = key; option.title = cwd; option.dataset.icon = 'folder'; return option;
    }));
    workspacePicker.value = workspacePaths.has(selected) ? selected : '';
  }
  workspacePicker.disabled = !state.project;
  workspacePicker.title = workspacePicker.selectedOptions[0]?.title ?? '';
  const workspaceConversations = historyConversations.filter(item => !workspacePicker.value || pathKey(item.cwd) === workspacePicker.value);
  document.querySelectorAll<HTMLButtonElement>('.history-filters [data-provider]').forEach(node => {
    const provider = node.dataset.provider!;
    const count = workspaceConversations.filter(item => provider === 'all' || item.provider === provider).length;
    const label = provider === 'all' ? 'All' : provider === 'Claude' ? 'Claude Code' : 'Codex';
    if (node.dataset.count !== String(count)) {
      node.dataset.count = String(count);
      node.replaceChildren(create('span', label), create('span', String(count), 'history-provider-count'));
    }
    node.setAttribute('aria-label', `${label}: ${count} conversations`);
    node.setAttribute('aria-pressed', String(provider === providerFilter));
  });
  const query = element<HTMLInputElement>('conversation-search').value.trim().toLocaleLowerCase();
  const conversations = workspaceConversations.filter(item => (providerFilter === 'all' || item.provider === providerFilter) && `${item.title} ${item.provider}`.toLocaleLowerCase().includes(query));
  element('conversation-count').textContent = String(conversations.length);
  const list = element('conversations');
  const rows = new Map([...list.querySelectorAll<HTMLButtonElement>('.conversation-link')].map(row => [row.dataset.focusKey!, row]));
  const pinnedKeys = new Set(state.pinnedConversations);
  const pinnedRows: HTMLElement[] = [];
  const existingPinned = list.querySelector<HTMLDetailsElement>('.history-pinned');
  const existingDays = new Map([...list.querySelectorAll<HTMLDetailsElement>('.history-day')].map(group => [Number(group.dataset.day), group]));
  const previousQuery = list.dataset.query;
  // Search opens matching days temporarily. Remember the browsing state before filtering.
  if (!previousQuery) for (const [day, group] of existingDays) historyDayExpansion.set(day, group.open);
  if (!previousQuery && existingPinned) historyPinnedExpansion = existingPinned.open;
  if (query !== previousQuery) list.dataset.query = query;
  const nextSections: HTMLElement[] = [];
  if (!conversations.length) {
    const title = !state.syncedAt && state.syncing ? 'Reading history…' : query ? 'No matches' : 'No conversations yet';
    const signature = JSON.stringify([title, query, state.project]);
    const existing = list.firstElementChild as HTMLElement | null;
    const empty = existing?.dataset.emptySignature === signature ? existing : emptyState(title, query ? 'Try another search or provider.' : 'Saved Claude Code and Codex sessions for this workspace appear here.', 'history');
    empty.dataset.emptySignature = signature; nextSections.push(empty);
  }
  const days = new Map<number, HTMLElement[]>();
  for (const conversation of conversations) {
    let link = rows.get(conversation.key);
    let row = link?.parentElement;
    if (!link) {
      link = button('', () => { shared.pendingConversation = conversation.provider === 'Claude' && shared.lastState?.claudeConversationTarget !== 'agentTandem' ? undefined : conversation.key; send('conversation', conversation.key); });
      link.className = 'conversation-link'; link.dataset.focusKey = conversation.key;
      link.append(providerIcon(conversation.provider), create('span', '', 'conversation-title'), create('span', '', 'conversation-time'));
      row = create('div', undefined, 'conversation-row');
      const pin = button('', () => send('toggleConversationPin', conversation.key));
      pin.className = 'conversation-pin'; pin.dataset.focusKey = `pin:${conversation.key}`; pin.append(icon('pin'));
      row.append(link, pin);
    }
    const pinned = pinnedKeys.has(conversation.key);
    const pin = row!.querySelector<HTMLButtonElement>('.conversation-pin')!;
    const pinLabel = pinned ? 'Unpin conversation' : 'Pin conversation';
    if (pin.title !== pinLabel) { pin.title = pinLabel; pin.setAttribute('aria-label', pinLabel); }
    if (pin.getAttribute('aria-pressed') !== String(pinned)) pin.setAttribute('aria-pressed', String(pinned));
    link.setAttribute('aria-pressed', String(state.conversation?.conversation.key === conversation.key));
    const title = link.querySelector<HTMLElement>('.conversation-title')!, time = link.querySelector<HTMLElement>('.conversation-time')!;
    if (title.textContent !== conversation.title) {
      title.textContent = conversation.title;
      title.title = conversation.title;
    }
    const label = relativeTime(conversation.updatedAt);
    if (time.textContent !== label) time.textContent = label;
    if (time.dataset.updatedAt !== String(conversation.updatedAt)) {
      time.dataset.updatedAt = String(conversation.updatedAt);
      time.title = new Date(conversation.updatedAt).toLocaleString();
    }
    if (pinned) { pinnedRows.push(row!); continue; }
    const midnight = localDay(conversation.updatedAt);
    const day = Number.isNaN(midnight) ? -Infinity : midnight;
    const dayRows = days.get(day);
    if (dayRows) dayRows.push(row!);
    else days.set(day, [row!]);
  }
  if (pinnedRows.length) {
    const group = existingPinned ?? conversationAccordion('history-pinned', 'Pinned', 'history-pinned-rows', 'pin');
    if (!existingPinned || previousQuery !== query) group.open = !!query || historyPinnedExpansion;
    const count = group.querySelector('.meta')!;
    if (count.textContent !== String(pinnedRows.length)) count.textContent = String(pinnedRows.length);
    const summary = group.querySelector('summary')!;
    const label = `Pinned, ${pinnedRows.length} ${pinnedRows.length === 1 ? 'conversation' : 'conversations'}`;
    if (summary.getAttribute('aria-label') !== label) summary.setAttribute('aria-label', label);
    reconcileChildren(group.querySelector<HTMLElement>('.history-pinned-rows')!, pinnedRows);
    nextSections.push(group);
  }
  if (days.size) {
    const orderedDays = [...days].sort(([a], [b]) => b - a);
    const newestDay = orderedDays[0]?.[0];
    for (const [day, dayRows] of orderedDays) {
      const label = day === -Infinity ? 'Unknown date' : dayLabel(day, today);
      const existing = existingDays.get(day);
      const group = existing ?? conversationAccordion('history-day', label, 'history-day-rows');
      if (!existing) group.dataset.day = String(day);
      const title = group.querySelector('.conversation-accordion-title')!;
      if (title.textContent !== label) title.textContent = label;
      const count = group.querySelector('.meta')!;
      if (count.textContent !== String(dayRows.length)) count.textContent = String(dayRows.length);
      const summary = group.querySelector('summary')!;
      const accessibleLabel = `${label}, ${dayRows.length} ${dayRows.length === 1 ? 'conversation' : 'conversations'}`;
      if (summary.getAttribute('aria-label') !== accessibleLabel) summary.setAttribute('aria-label', accessibleLabel);
      if (!existing || previousQuery !== query) group.open = !!query || (historyDayExpansion.get(day) ?? day === newestDay);
      reconcileChildren(group.querySelector<HTMLElement>('.history-day-rows')!, dayRows);
      nextSections.push(group);
    }
  }
  reconcileChildren(list, nextSections);
  return historyConversations.length > 0;
}
