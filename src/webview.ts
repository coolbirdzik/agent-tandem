// Chat and review panel. Sections live in src/panel/.
import type { SubagentTranscript, ViewState } from './core/types';
import { bindActivity, renderActivity } from './panel/activity';
import { renderChangePreview } from './panel/change-preview';
import { renderCheckpointPreview } from './panel/checkpoint-preview';
import { applySessionRevert, bindComposer, composerControls, discardOpenedDraft, newChat, resetSubmission, syncDrafts } from './panel/composer';
import { chatInput } from './panel/composer-elements';
import { bindComposerOptions, clearPendingAccess, renderComposerOptions } from './panel/composer-options';
import { bindComposerPopovers, closeComposerPopover, positionComposerPopover } from './panel/composer-popovers';
import { api, dropdowns, element, page, send, shared } from './panel/context';
import { bindConversation, renderConversation } from './panel/conversation';
import { localDay } from './panel/dates';
import { bindDialogs, renderDialogs } from './panel/dialogs';
import { bindHistory, renderHistory, resetHistoryFilters } from './panel/history';
import { bindMessageNavigation, messageAnchors, messageNav, selectedMessage, updateMessageNav } from './panel/message-navigation';
import { bindNavigation, currentScreen, focusChat, renderNavigation, resetReturnViews, screenScroll, showHistory } from './panel/navigation';
import { renderPrompts } from './panel/prompts';
import { bindReview, renderReview } from './panel/review';
import { bindSubagents, renderSubagents, renderSubagentTranscript } from './panel/subagents';

let currentProject: string | undefined;
let parentChatScroll = 0;
let reviewPreviewRevision = '';

// Window listeners run in this order, so Escape closes a popover before it leaves the view.
bindDialogs();
bindConversation();
bindComposerPopovers();
bindHistory();
bindReview();
bindComposer();
bindComposerOptions();
bindActivity();
bindNavigation();
bindSubagents();
bindMessageNavigation();
page.render = render;
function render(state: ViewState) {
  const conversationKey = state.conversation?.conversation.key;
  const conversationChanged = shared.lastState?.conversation?.conversation.key !== conversationKey;
  const conversationOpened = shared.lastState?.conversationOpenRevision !== state.conversationOpenRevision;
  if (shared.lastState?.project !== state.project || conversationChanged ||
    (shared.lastState?.conversation?.conversation.provider ?? shared.lastState?.composeProvider) !== (state.conversation?.conversation.provider ?? state.composeProvider)) closeComposerPopover();
  if (conversationOpened) shared.historyVisible = false;
  shared.lastState = state;
  const projectChanged = currentProject !== state.project;
  if (projectChanged) {
    currentProject = state.project; element<HTMLSelectElement>('history-workspace').value = ''; shared.historyVisible = false; shared.pendingConversation = undefined;
    resetReturnViews(); resetSubmission(); clearPendingAccess(); resetHistoryFilters();
    screenScroll.clear();
  }
  const openedFromHistory = !!shared.pendingConversation && conversationKey === shared.pendingConversation && currentScreen === 'history';
  if (shared.pendingConversation && conversationKey === shared.pendingConversation) {
    discardOpenedDraft(state);
    shared.historyVisible = false; shared.pendingConversation = undefined;
  }
  const focusKey = (document.activeElement as HTMLElement | null)?.dataset.focusKey;
  const opened = new Set([...document.querySelectorAll('details[open]')].map(node => node.id));
  const scroller = document.querySelector<HTMLElement>('.scroll-body')!;
  const subagentThread = element('subagent-thread');
  const transcriptWasVisible = !subagentThread.hidden;
  const nextScreen = state.screen ?? 'conversations';
  if (shared.activeSubagent && (shared.activeSubagent.selection.project !== state.project || shared.activeSubagent.selection.parentKey !== conversationKey ||
    nextScreen !== 'conversations' || shared.historyVisible || conversationOpened)) shared.activeSubagent = undefined;
  const transcriptVisible = !!shared.activeSubagent;
  const previousScroll = transcriptWasVisible && !transcriptVisible && !conversationChanged && !projectChanged ? parentChatScroll : scroller.scrollTop;
  if (transcriptVisible && !transcriptWasVisible) parentChatScroll = previousScroll;
  if (transcriptWasVisible && !transcriptVisible) element('subagent-conversation').replaceChildren();
  const atBottom = scroller.scrollHeight - scroller.clientHeight - previousScroll < 40;
  const viewKey = nextScreen === 'conversations' && shared.historyVisible ? 'history' : nextScreen;
  const composerHidden = viewKey !== 'conversations' || transcriptVisible;
  const screenChanged = renderNavigation(state, { viewKey, nextScreen, previousScroll, projectChanged, conversationChanged, openedFromHistory, transcriptVisible });
  element('sync-errors').textContent = state.syncErrors?.join('\n') ?? '';
  element('error').textContent = state.error ?? '';
  syncDrafts(state);
  const chatRunning = state.chat?.status === 'running' || state.chat?.phase === 'finishing';
  renderComposerOptions(state, chatRunning, composerHidden);
  renderActivity(state, { chatRunning, transcriptVisible, composerHidden, conversationsVisible: viewKey === 'conversations' });
  composerControls();
  const reviewInProgress = chatRunning || !!state.reviewBusy, reviewDisabled = reviewInProgress || !!state.review?.busy;
  renderReview(state, { viewKey, conversationKey, chatRunning, reviewInProgress, reviewDisabled });
  renderCheckpointPreview(state, reviewDisabled);
  const nextReviewPreview = JSON.stringify(state.reviewPreview);
  const reviewPreviewChanged = nextReviewPreview !== reviewPreviewRevision;
  if (reviewPreviewChanged) {
    reviewPreviewRevision = nextReviewPreview;
    const pane = element('review-preview'); pane.replaceChildren(); pane.hidden = true;
  }
  renderPrompts(state);
  const today = localDay(Date.now());
  const hasHistory = renderHistory(state, today);
  const activeRevert = state.sessionRevert && state.conversation && state.sessionRevert.conversationKey === state.conversation.conversation.key ? state.sessionRevert : undefined;
  applySessionRevert(state, activeRevert);
  const { chatChanged, sameConversation } = renderConversation(state, { today, projectChanged, chatRunning, reviewDisabled, hasHistory, activeRevert, opened });
  const subagentsAppeared = renderSubagents(state);
  const changeChanged = renderChangePreview(state, opened);
  positionComposerPopover();
  dropdowns.sync();
  if (focusKey) [...document.querySelectorAll<HTMLElement>('[data-focus-key]')].find(node => node.dataset.focusKey === focusKey)?.focus({ preventScroll: true });
  const anchors = messageAnchors();
  // Apply the navigator's extra thread padding before restoring the scroll position.
  messageNav.hidden = viewKey !== 'conversations' || transcriptVisible || anchors.length < 2;
  if (transcriptVisible) scroller.scrollTop = transcriptWasVisible ? previousScroll : 0;
  else if (transcriptWasVisible && !screenChanged && !conversationChanged && !projectChanged) scroller.scrollTop = previousScroll;
  else if (reviewPreviewChanged && state.reviewPreview && nextScreen === 'conversations' && !shared.historyVisible) scroller.scrollTop = scroller.scrollHeight;
  else if (((chatChanged && !sameConversation) || screenChanged) && nextScreen === 'conversations' && !shared.historyVisible) scroller.scrollTop = scroller.scrollHeight;
  else if (screenChanged) scroller.scrollTop = screenScroll.get(viewKey) ?? 0;
  else if (changeChanged && nextScreen === 'changes') scroller.scrollTop = 0;
  else if ((chatChanged || subagentsAppeared) && sameConversation && atBottom && !selectedMessage && nextScreen === 'conversations' && !shared.historyVisible) scroller.scrollTop = scroller.scrollHeight;
  else scroller.scrollTop = previousScroll;
  updateMessageNav(anchors);
  if (shared.chatFocus && nextScreen === 'conversations' && !transcriptVisible) {
    const target = shared.chatFocus === 'history' ? element('conversation-search') : chatInput;
    target.focus({ preventScroll: true });
    shared.chatFocus = undefined;
  }
  renderDialogs(state, nextScreen, composerHidden);
}
window.addEventListener('message', event => {
  if (event.data?.type === 'state' && event.data.state) render(event.data.state as ViewState);
  if (event.data?.type === 'subagentTranscript' && shared.activeSubagent && event.data.requestId === shared.activeSubagent.selection.requestId) {
    renderSubagentTranscript(event.data.transcript as SubagentTranscript);
  }
  if (event.data?.type === 'headerAction') {
    switch (event.data.action) {
      case 'newChat':
        if (shared.lastState?.chat?.status !== 'running' && shared.lastState?.chat?.phase !== 'finishing' && !shared.lastState?.review?.busy && !shared.lastState?.reviewBusy) newChat();
        break;
      case 'history': shared.chatFocus = 'history'; showHistory(true); break;
      case 'focusChat': focusChat(); break;
      case 'review': send('screen', 'changes'); break;
    }
  }
});
api.postMessage({ type: 'ready' });
