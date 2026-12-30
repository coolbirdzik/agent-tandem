// Drafts, message editing and sending.
import type { ChatAttachment } from '../core/attachments';
import type { ViewState } from '../core/types';
import type { AccessMode } from '../providers/access';
import type { ChatEdit } from '../providers/chat';
import type { ConversationProvider } from '../providers/conversations';
import { ChatAttachments } from '../ui/molecules/chat-attachments';
import { chatAccess, chatEffort, chatFastMode, chatInput, chatModel, chatProvider, fastModeChip } from './composer-elements';
import { closeComposerPopover } from './composer-popovers';
import { element, newChatButton, send, shared } from './context';
import { resetReturnViews } from './navigation';
import { persistDrafts } from './review';

interface EditDraft extends ChatEdit { previousDraft: string; previousAttachments?: ChatAttachment[] }
// Composer text/edit state belongs to this view lifetime, never an earlier opening.
const drafts = new Map<string, string>();
const edits = new Map<string, EditDraft>();
export let draftKey = '';
export let submitted: { id: string; key: string; text: string; attachments: ChatAttachment[]; edit?: EditDraft } | undefined;
let accepted: { id: string; key: string; text: string; attachments: ChatAttachment[]; project?: string; edit?: EditDraft } | undefined;
let appliedRevertKey = '';
export const attachmentComposer = new ChatAttachments(element('chat-attachments'), chatInput, element('chat-form'), element<HTMLInputElement>('attachment-picker'), () => draftKey, composerControls);
function invalidModel() {
  const provider = chatProvider.value as ConversationProvider;
  const catalog = shared.lastState?.modelCatalogs?.[provider];
  return (!!chatModel.value && (catalog?.status !== 'ready' || !catalog.choices.some(choice => choice.id === chatModel.value))) ||
    (!!chatEffort.value && (catalog?.status !== 'ready' || !catalog.choices.find(choice => choice.id === chatModel.value)?.reasoningEfforts?.some(choice => choice.id === chatEffort.value)));
}
const draftIdentity = (state: ViewState) => `${state.project ?? ''}:${state.conversation?.conversation.id ? state.conversation.conversation.key : `new:${state.composeProvider ?? 'Codex'}`}`;
function saveDraft() { if (draftKey) drafts.set(draftKey, chatInput.value); persistDrafts(); }
export function composerControls() {
  const running = shared.lastState?.chat?.status === 'running' || shared.lastState?.chat?.phase === 'finishing';
  const edit = edits.get(draftKey);
  const stale = !!edit && (edit.revision !== shared.lastState?.conversation?.conversation.revision || !shared.lastState.conversation.messages.some(message => message.id === edit.messageId && message.role === 'user'));
  const submit = element<HTMLButtonElement>('chat-send');
  chatFastMode.disabled = !shared.lastState?.project || chatProvider.value !== 'Codex' || !!running || !!shared.lastState?.review?.busy || !!shared.lastState?.reviewBusy || !!submitted || !!shared.lastState?.cliManager?.busy;
  fastModeChip.disabled = chatFastMode.disabled;
  const queue = canQueue();
  submit.disabled = !shared.lastState?.project || (running && !queue) || (!queue && shared.lastState.review?.busy) || shared.lastState.reviewBusy || !!submitted || shared.lastState.cliManager?.busy || (!chatInput.value.trim() && !attachmentComposer.items.length) || attachmentComposer.busy || stale || (!queue && invalidModel());
  submit.title = queue ? 'Queue message (Enter)' : edit ? 'Send edited message in a new branch (Enter)' : 'Send message (Enter)'; submit.setAttribute('aria-label', queue ? 'Queue message' : edit ? 'Send edited message' : 'Send message');
  submit.querySelector('.codicon')?.setAttribute('class', `codicon codicon-${queue ? 'add' : 'arrow-up'}`);
  element('chat-edit-banner').hidden = !edit;
  element('chat-edit-label').textContent = stale ? 'Conversation changed. Cancel and edit the message again.' : 'Editing message · send creates a new branch';
  element<HTMLButtonElement>('chat-edit-cancel').disabled = !!submitted;
  element<HTMLButtonElement>('attach-files').disabled = !shared.lastState?.project || !!submitted;
}
function canQueue() {
  return !!shared.lastState?.chat && (shared.lastState.chat.status === 'running' || shared.lastState.chat.phase === 'finishing') && shared.lastState.chat.phase !== 'stopping' && shared.lastState.conversation?.conversation.key === shared.lastState.chat.conversationKey && !edits.has(draftKey);
}
export function cancelEdit() {
  const edit = edits.get(draftKey); if (!edit || submitted) return;
  edits.delete(draftKey); chatInput.value = edit.previousDraft; attachmentComposer.set(edit.previousAttachments ?? []); saveDraft(); composerControls(); chatInput.focus();
}
export function editMessage(messageId: string) {
  if (!shared.lastState?.conversation?.conversation.id || shared.lastState.chat?.status === 'running' || shared.lastState.chat?.phase === 'finishing' || shared.lastState.review?.busy || shared.lastState.reviewBusy || submitted) return;
  const message = shared.lastState.conversation.messages.find(message => message.id === messageId && message.role === 'user');
  if (!message) return;
  const previousDraft = edits.get(draftKey)?.previousDraft ?? chatInput.value;
  const previousAttachments = edits.get(draftKey)?.previousAttachments ?? attachmentComposer.items;
  edits.set(draftKey, { messageId, revision: shared.lastState.conversation.conversation.revision, previousDraft, previousAttachments });
  attachmentComposer.set(message.attachments ?? []);
  chatInput.value = message.text; saveDraft(); composerControls(); chatInput.focus(); chatInput.setSelectionRange(chatInput.value.length, chatInput.value.length);
}
function submitChat() {
  const queue = canQueue();
  if (shared.activeSubagent || !shared.lastState?.project || (!queue && (shared.lastState.chat?.status === 'running' || shared.lastState.chat?.phase === 'finishing' || shared.lastState.review?.busy || invalidModel())) || shared.lastState.reviewBusy || submitted || shared.lastState.cliManager?.busy || attachmentComposer.busy || (!chatInput.value.trim() && !attachmentComposer.items.length)) return;
  const edit = edits.get(draftKey);
  if (edit && edit.revision !== shared.lastState.conversation?.conversation.revision) return;
  const id = crypto.randomUUID(); submitted = { id, key: draftKey, text: chatInput.value, attachments: [...attachmentComposer.items], edit };
  closeComposerPopover();
  send('sendChat', { requestId: id, project: shared.lastState.project, provider: chatProvider.value as ConversationProvider,
    text: chatInput.value, model: chatModel.value, reasoningEffort: chatEffort.value, accessMode: chatAccess.value as AccessMode, conversationKey: shared.lastState.conversation?.conversation.id ? shared.lastState.conversation.conversation.key : undefined,
    ...(submitted.attachments.length ? { attachments: submitted.attachments } : {}),
    ...(chatProvider.value === 'Codex' ? { fastMode: chatFastMode.getAttribute('aria-checked') === 'true' } : {}),
    ...(edit ? { edit: { messageId: edit.messageId, revision: edit.revision } } : {}) });
  composerControls();
}
export function newChat() {
  closeComposerPopover(); saveDraft(); shared.historyVisible = false; shared.chatFocus = 'composer';
  resetReturnViews(); shared.pendingConversation = undefined;
  send('newChat', chatProvider.value); chatInput.focus();
}
/** Forget the message being sent when the workspace changes. */
export function resetSubmission() { submitted = undefined; accepted = undefined; }
/** Discard the draft of the empty chat from which a conversation was opened. */
export function discardOpenedDraft(state: ViewState) {
  const openedDraftKey = draftIdentity(state);
  drafts.delete(openedDraftKey); edits.delete(openedDraftKey); attachmentComposer.delete(openedDraftKey);
  if (draftKey === openedDraftKey) chatInput.value = '';
}
/** Follow the message being sent and the draft that belongs to the open conversation. */
export function syncDrafts(state: ViewState) {
  if (submitted && state.chatQueue?.items.some(item => item.requestId === submitted!.id)) {
    attachmentComposer.clearSent(submitted.key, submitted.attachments);
    if (drafts.get(submitted.key) === submitted.text) drafts.delete(submitted.key);
    if (draftKey === submitted.key && chatInput.value === submitted.text) chatInput.value = '';
    submitted = undefined; persistDrafts();
  }
  if (submitted && state.chat?.requestId === submitted.id) {
    accepted = { id: submitted.id, key: submitted.key, text: submitted.text, attachments: submitted.attachments, project: state.project, edit: submitted.edit };
    attachmentComposer.clearSent(submitted.key, submitted.attachments);
    // Clear only the accepted text; preserve edits made while the host was accepting it.
    if (drafts.get(submitted.key) === submitted.text) drafts.delete(submitted.key);
    if (draftKey === submitted.key && chatInput.value === submitted.text) chatInput.value = '';
    if (submitted.edit) {
      edits.delete(submitted.key);
      if (!drafts.has(submitted.key) && submitted.edit.previousDraft) drafts.set(submitted.key, submitted.edit.previousDraft);
      if (submitted.edit.previousAttachments?.length) attachmentComposer.set([...attachmentComposer.items, ...submitted.edit.previousAttachments], submitted.key);
    }
    submitted = undefined;
  } else if (submitted && state.error) submitted = undefined;
  const nextDraftKey = draftIdentity(state);
  if (nextDraftKey !== draftKey) {
    const continuingAttachments = accepted?.id === state.chat?.requestId && state.chat?.status === 'running' && accepted?.project === state.project && state.conversation?.conversation.key === state.chat?.conversationKey ? attachmentComposer.items : undefined;
    const continuingDraft = accepted?.id === state.chat?.requestId && state.chat?.status === 'running' && accepted?.project === state.project && state.conversation?.conversation.key === state.chat?.conversationKey ? chatInput.value : undefined;
    if (!(accepted?.edit && accepted.key === draftKey && accepted.id === state.chat?.requestId && !chatInput.value)) saveDraft();
    draftKey = nextDraftKey; chatInput.value = continuingDraft ?? drafts.get(draftKey) ?? ''; saveDraft();
    if (continuingAttachments?.length) attachmentComposer.set(continuingAttachments);
  }
  if (accepted && state.chat?.requestId === accepted.id && state.chat.status === 'failed' && !state.chat.phase) {
    const failedDraft = `${accepted.project ?? ''}:${state.conversation?.conversation.id ? state.chat.conversationKey : `new:${state.chat.provider}`}`;
    if (draftKey === failedDraft && !chatInput.value) chatInput.value = accepted.text;
    if (!drafts.get(failedDraft)) drafts.set(failedDraft, accepted.text);
    if (accepted.attachments.length) {
      const existing = attachmentComposer.forKey(failedDraft);
      attachmentComposer.set([...existing, ...accepted.attachments.filter(item => !existing.some(current => current.name === item.name && current.data === item.data))], failedDraft);
    }
    if (accepted.edit && draftKey === accepted.key) { edits.set(draftKey, accepted.edit); chatInput.value = accepted.text; }
    accepted = undefined; saveDraft();
  }
}
/** Put a reverted message back in the composer, and take it out again after Redo. */
export function applySessionRevert(state: ViewState, activeRevert: ViewState['sessionRevert']) {
  const nextRevertKey = activeRevert ? `${activeRevert.conversationKey}:${activeRevert.messageId}:${activeRevert.createdAt}` : '';
  if (nextRevertKey !== appliedRevertKey) {
    appliedRevertKey = nextRevertKey;
    if (activeRevert && state.conversation?.conversation.id) {
      const targetMessage = state.conversation.messages.find(message => message.id === activeRevert.messageId && message.role === 'user');
      if (targetMessage) {
        const previousDraft = edits.get(draftKey)?.previousDraft ?? chatInput.value;
        const previousAttachments = edits.get(draftKey)?.previousAttachments ?? attachmentComposer.items;
        edits.set(draftKey, { messageId: targetMessage.id, revision: state.conversation.conversation.revision, previousDraft, previousAttachments });
        attachmentComposer.set(targetMessage.attachments ?? []);
        chatInput.value = targetMessage.text; saveDraft(); composerControls(); chatInput.focus(); chatInput.setSelectionRange(chatInput.value.length, chatInput.value.length);
      }
    } else if (!activeRevert && edits.has(draftKey)) {
      cancelEdit();
    }
  }
}
export function bindComposer() {
  element('attach-files').onclick = () => element<HTMLInputElement>('attachment-picker').click();
  element('chat-edit-cancel').onclick = cancelEdit;
  chatInput.addEventListener('input', () => { saveDraft(); composerControls(); });
  chatInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); submitChat(); }
  });
  element('chat-form').addEventListener('submit', event => { event.preventDefault(); submitChat(); });
  if (newChatButton) newChatButton.onclick = newChat;
  chatProvider.onchange = newChat;
}
