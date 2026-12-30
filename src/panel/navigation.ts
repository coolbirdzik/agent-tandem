// Moving between the chat, history and review views.
import type { ViewState } from '../core/types';
import { cancelEdit } from './composer';
import { activeComposerPopover, closeComposerPopover } from './composer-popovers';
import { element, historyButton, page, type PanelView, send, shared, sidebarNavigation } from './context';
import { dialogs } from './dialogs';
import { resetHistoryFilters } from './history';
import { closeSubagent } from './subagents';

const panelTitles = { changes: 'Review', history: 'Conversations' };
export let currentScreen: PanelView = 'conversations';
const returnViews: PanelView[] = [];
let backDestination: PanelView | undefined;
export const screenScroll = new Map<string, number>();
/** Forget where Back leads. */
export function resetReturnViews() { returnViews.length = 0; backDestination = undefined; }
export function showHistory(show: boolean) {
  shared.activeSubagent = undefined;
  if (show && !shared.historyVisible) {
    resetHistoryFilters();
  }
  shared.historyVisible = show;
  if (shared.lastState?.screen !== 'conversations') send('screen', 'conversations');
  else if (shared.lastState) page.render(shared.lastState);
}

function sidebarBackView() {
  return returnViews.at(-1) ?? (currentScreen === 'conversations' ? undefined : 'conversations');
}

function goBack(view: PanelView) {
  backDestination = view;
  const screen = view === 'history' ? 'conversations' : view;
  if (screen === 'conversations') shared.historyVisible = view === 'history';
  if (shared.lastState && (shared.lastState.screen ?? 'conversations') === screen) page.render(shared.lastState);
  else send('screen', screen);
}

function renderSidebarHeader(navigation: HTMLButtonElement, state: ViewState, view: PanelView) {
  const title = view === 'conversations'
    ? shared.activeSubagent?.label ?? (state.conversation?.conversation.title || (state.project ? 'New chat' : 'Open a workspace'))
    : panelTitles[view];
  const heading = element('panel-title');
  if (heading.textContent !== title) {
    heading.textContent = title;
    heading.title = title;
  }
  const back = shared.activeSubagent ? 'conversations' : sidebarBackView();
  if (!back && document.activeElement === navigation) heading.focus({ preventScroll: true });
  navigation.hidden = !back;
  if (back) {
    const label = shared.activeSubagent ? 'Back to parent chat' : back === 'conversations' ? 'Back to chat' : `Back to ${panelTitles[back]}`;
    if (navigation.getAttribute('aria-label') !== label) {
      navigation.title = label;
      navigation.setAttribute('aria-label', label);
    }
  }
  element('conversation-count').hidden = view !== 'history';
  element('review-count').hidden = view !== 'changes';
  element('history-refresh').hidden = view !== 'history';
  element('review-refresh').hidden = view !== 'changes';
}

export function focusChat() {
  closeComposerPopover();
  shared.chatFocus = 'composer';
  showHistory(false);
}
interface ScreenChange { viewKey: PanelView; nextScreen: string; previousScroll: number; projectChanged: boolean; conversationChanged: boolean; openedFromHistory: boolean; transcriptVisible: boolean }
/** Show the requested view, remembering the scroll position and the way back. */
export function renderNavigation(state: ViewState, { viewKey, nextScreen, previousScroll, projectChanged, conversationChanged, openedFromHistory, transcriptVisible }: ScreenChange) {
  const screenChanged = viewKey !== currentScreen;
  if (screenChanged) {
    if (sidebarNavigation && !projectChanged) {
      if (viewKey === backDestination) returnViews.pop();
      else if (viewKey === 'conversations' && !openedFromHistory) returnViews.length = 0;
      else returnViews.push(currentScreen);
      backDestination = undefined;
    }
    screenScroll.set(currentScreen, previousScroll); currentScreen = viewKey;
  } else if (conversationChanged && viewKey === 'conversations') returnViews.length = 0;
  document.querySelectorAll<HTMLButtonElement>('[data-screen]').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.screen === nextScreen)));
  for (const section of ['conversations', 'changes']) element(`screen-${section}`).hidden = section !== nextScreen;
  element('history-view').hidden = !shared.historyVisible;
  element('thread-view').hidden = shared.historyVisible || transcriptVisible;
  element('subagent-thread').hidden = !transcriptVisible;
  historyButton?.setAttribute('aria-pressed', String(shared.historyVisible && nextScreen === 'conversations'));
  element<HTMLButtonElement>('history-refresh').disabled = !state.project || !!state.syncing;
  if (sidebarNavigation) renderSidebarHeader(sidebarNavigation, state, viewKey);
  else {
    const root = element('root-name'); root.textContent = state.projectName ?? state.project?.split(/[\\/]/).filter(Boolean).at(-1) ?? 'Workspace'; root.title = state.project ?? 'No folder open';
  }
  return screenChanged;
}
export function bindNavigation() {
  if (sidebarNavigation) sidebarNavigation.onclick = () => {
    if (shared.activeSubagent) { closeSubagent(); return; }
    const back = sidebarBackView();
    if (back) goBack(back);
  };
  document.querySelector<HTMLButtonElement>('#focus-chat')?.addEventListener('click', focusChat);
  if (historyButton) historyButton.onclick = () => showHistory(true);
  document.querySelector<HTMLButtonElement>('#history-close')?.addEventListener('click', () => showHistory(false));
  document.querySelectorAll<HTMLButtonElement>('[data-screen]').forEach(node => { node.onclick = () => { send('screen', node.dataset.screen); }; });
  window.addEventListener('keydown', event => {
    if (dialogs.some(dialog => dialog.open)) return;
    if (event.key === 'Escape' && activeComposerPopover) { event.preventDefault(); event.stopPropagation(); closeComposerPopover(true); return; }
    if (event.key !== 'Escape') return;
    if (shared.activeSubagent) { event.preventDefault(); closeSubagent(); }
    else if (sidebarNavigation && currentScreen === 'history') goBack(sidebarBackView() ?? 'conversations');
    else if (shared.historyVisible) showHistory(false);
    else cancelEdit();
  });
}
