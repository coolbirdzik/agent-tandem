// Account summary, message queue and agent activity.
import type { ViewState } from '../core/types';
import type { ConversationProvider } from '../providers/conversations';
import { isMacKeyboard, shortcutMarkup, shortcuts } from '../ui/foundation/keyboard-shortcuts';
import { ChatQueueView } from '../ui/organisms/chat-queue';
import { ProviderAccounts } from '../ui/organisms/provider-accounts';
import { chatInput, chatProvider } from './composer-elements';
import { element, newChatButton, send, shared } from './context';
import { approvalStop } from './dialogs';

const providerAccounts = new ProviderAccounts(element('provider-accounts'), provider => { if (shared.lastState?.project) send('refreshAccount', { project: shared.lastState.project, provider }); });
const queueView = new ChatQueueView(element('chat-queue'), action => send('queueAction', action));
export function bindActivity() {
  element('chat-stop').onclick = () => send('stopChat');
  element('activity-stop').onclick = () => send('stopChat');
  element('stop').onclick = () => send(shared.lastState?.chat?.status === 'running' ? 'stopChat' : 'stop');
}
interface ActivityView { chatRunning: boolean; transcriptVisible: boolean; composerHidden: boolean; conversationsVisible: boolean }
export function renderActivity(state: ViewState, { chatRunning, transcriptVisible, composerHidden, conversationsVisible }: ActivityView) {
  providerAccounts.render(state.accounts, state.project, chatProvider.value as ConversationProvider, conversationsVisible);
  queueView.render(state.chatQueue, !!chatRunning || !!state.reviewBusy || !!state.cliManager?.busy);
  if (newChatButton) newChatButton.disabled = chatRunning || !!state.review?.busy || !!state.reviewBusy;
  chatInput.disabled = !state.project;
  if (transcriptVisible) element('chat-queue').hidden = true;
  element('chat-composer').hidden = composerHidden;
  element('pending-changes').hidden = composerHidden;
  element('chat-stop').hidden = !chatRunning || state.chat?.phase === 'finishing';
  const activity = element('agent-activity'); activity.hidden = !chatRunning || transcriptVisible;
  const waiting = !!state.chat?.prompts.length;
  const activityState = state.chat?.phase === 'stopping' ? 'stopping' : waiting ? 'waiting' : state.chat?.phase ?? 'working';
  const activityLabel = activityState === 'stopping' ? 'Stopping…' : waiting ? 'Waiting for you…' : activityState === 'preparing' ? 'Preparing…' : activityState === 'finishing' ? 'Saving changes…' : state.chat?.activity ?? 'Working…';
  activity.dataset.state = activityState; activity.dataset.provider = state.chat?.provider ?? '';
  element('activity-provider').textContent = state.chat?.provider === 'Claude' ? 'Claude Code' : 'Codex';
  const activityIcon = element<HTMLImageElement>('activity-provider-icon');
  activityIcon.dataset.provider = state.chat?.provider ?? 'Codex';
  const iconSource = state.chat?.provider === 'Claude' ? document.body.dataset.claudeIcon! : document.body.dataset.codexIcon!;
  if (activityIcon.getAttribute('src') !== iconSource) activityIcon.src = iconSource;
  if (element('activity-label').textContent !== activityLabel) element('activity-label').textContent = activityLabel;
  element<HTMLButtonElement>('activity-stop').disabled = activityState === 'finishing' || activityState === 'stopping';
  element<HTMLButtonElement>('chat-stop').disabled = activityState === 'stopping';
  approvalStop.disabled = !chatRunning || activityState === 'finishing' || activityState === 'stopping';
  element('conversation').setAttribute('aria-busy', String(chatRunning && state.conversation?.conversation.key === state.chat?.conversationKey));
  const chatStatus = element('chat-status'); chatStatus.setAttribute('aria-live', chatRunning ? 'off' : 'polite');
  const chatStatusLabel = chatRunning ? activityLabel : state.chat?.status === 'interrupted' ? 'Stopped' : state.chat?.status === 'failed' ? 'Failed · retry' : '';
  if (chatStatus.dataset.label !== chatStatusLabel) {
    chatStatus.dataset.label = chatStatusLabel;
    chatStatus.textContent = chatStatusLabel;
    if (!chatStatusLabel) chatStatus.innerHTML = `${shortcutMarkup(shortcuts.send, isMacKeyboard(navigator.platform))} to send`;
  }
  const stop = element<HTMLButtonElement>('stop');
  stop.hidden = !state.running && (!chatRunning || state.chat?.phase === 'finishing');
  stop.disabled = state.chat?.phase === 'stopping';
  stop.title = chatRunning ? 'Stop agent' : 'Stop demo'; stop.setAttribute('aria-label', stop.title);
}
