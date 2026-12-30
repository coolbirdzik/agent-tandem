// Provider, access, model, reasoning and fast mode choices.
import type { ViewState } from '../core/types';
import { accessChoices, type AccessMode, type AccessSelection } from '../providers/access';
import type { ConversationProvider } from '../providers/conversations';
import { effortLabel, type EffortSelection } from '../providers/effort';
import type { FastModeSelection } from '../providers/fast-mode';
import type { ModelSelection } from '../providers/models';
import { createElement as create } from '../ui/foundation/dom';
import { ContextStatus } from '../ui/molecules/context-status';
import { attachmentComposer, submitted } from './composer';
import { chatAccess, chatEffort, chatFastMode, chatModel, chatProvider, fastModeChip, modelTrigger } from './composer-elements';
import { activeComposerPopover, closeComposerPopover, renderReasoningSlider } from './composer-popovers';
import { element, page, send, shared } from './context';

const contextStatus = new ContextStatus(element('chat-context'));
let pendingAccess: AccessSelection | undefined;
let pendingModel: ModelSelection | undefined;
let pendingEffort: EffortSelection | undefined;
let pendingFastMode: FastModeSelection | undefined;
let effortRevision = '';
let modelRevision = "";
export function clearPendingAccess() { pendingAccess = undefined; }
function setFastMode(enabled: boolean) {
  if (!shared.lastState?.project || chatFastMode.disabled || submitted || chatProvider.value !== 'Codex') return;
  pendingFastMode = { project: shared.lastState.project, provider: 'Codex', enabled };
  send('setFastMode', pendingFastMode);
  page.render({ ...shared.lastState, error: undefined });
}
export function bindComposerOptions() {
  chatAccess.onchange = () => {
    if (!shared.lastState?.project || chatAccess.disabled) return;
    pendingAccess = { project: shared.lastState.project, provider: chatProvider.value as ConversationProvider, mode: chatAccess.value as AccessMode };
    send('setAccessMode', pendingAccess);
    if (shared.lastState) page.render({ ...shared.lastState, error: undefined });
  };
  chatModel.onchange = () => {
    if (!shared.lastState?.project || chatModel.disabled || submitted) return;
    pendingModel = { project: shared.lastState.project, provider: chatProvider.value as ConversationProvider, model: chatModel.value };
    send('setModel', pendingModel);
    page.render({ ...shared.lastState, error: undefined });
  };
  chatEffort.onchange = () => {
    if (!shared.lastState?.project || chatEffort.disabled || submitted) return;
    pendingEffort = { project: shared.lastState.project, provider: chatProvider.value as ConversationProvider, model: chatModel.value, effort: chatEffort.value };
    send('setReasoningEffort', pendingEffort);
    page.render({ ...shared.lastState, error: undefined });
  };
  chatFastMode.onclick = () => setFastMode(chatFastMode.getAttribute('aria-checked') !== 'true');
  fastModeChip.onclick = () => {
    if (fastModeChip.hidden) return;
    const restoreFocus = document.activeElement === fastModeChip;
    setFastMode(false);
    if (restoreFocus && fastModeChip.hidden) modelTrigger.focus();
  };
  element('models-refresh').onclick = () => {
    if (!shared.lastState?.project || submitted || element<HTMLButtonElement>('models-refresh').disabled) return;
    send('refreshModels', { project: shared.lastState.project, provider: chatProvider.value as ConversationProvider, model: '' });
  };
}
export function renderComposerOptions(state: ViewState, chatRunning: boolean, composerHidden: boolean) {
  chatProvider.value = state.conversation?.conversation.provider ?? state.composeProvider ?? 'Codex';
  attachmentComposer.render();
  chatProvider.disabled = chatRunning || !!state.conversation?.conversation.id;
  const provider = chatProvider.value as ConversationProvider;
  if (pendingAccess && (pendingAccess.project !== state.project || pendingAccess.provider !== provider || state.accessModes?.[provider] === pendingAccess.mode || state.error)) pendingAccess = undefined;
  if (chatAccess.dataset.provider !== provider) {
    chatAccess.dataset.provider = provider;
    chatAccess.replaceChildren(...accessChoices[provider].map(choice => { const option = create('option', choice.label); option.value = choice.mode; option.title = choice.description; option.dataset.icon = ({default:'shield', 'read-only':'eye', 'accept-edits':'edit', plan:'list-tree', auto:'sparkle', 'dont-ask':'lock', 'full-access':'unlock'} as Record<AccessMode, string>)[choice.mode]; return option; }));
  }
  chatAccess.value = chatRunning && state.chat?.provider === provider ? state.chat.accessMode ?? 'default' : pendingAccess?.mode ?? state.accessModes?.[provider] ?? 'default';
  chatAccess.disabled = !state.project || chatRunning || !!state.review?.busy || !!state.reviewBusy || !!state.cliManager?.busy || !!submitted;
  if (pendingFastMode && (pendingFastMode.project !== state.project || provider !== 'Codex' || state.codexFastMode === pendingFastMode.enabled || state.error)) pendingFastMode = undefined;
  const fast = provider === 'Codex' && (chatRunning ? state.chat?.fastMode ?? false : pendingFastMode?.enabled ?? state.codexFastMode ?? false);
  element('fast-mode-field').hidden = provider !== 'Codex';
  chatFastMode.setAttribute('aria-checked', String(fast));
  fastModeChip.hidden = !fast;
  if (pendingModel && (pendingModel.project !== state.project || pendingModel.provider !== provider || state.selectedModels?.[provider] === pendingModel.model || state.error)) pendingModel = undefined;
  const selectedModel = chatRunning && state.chat?.provider === provider ? state.chat.model ?? '' : pendingModel?.model ?? state.selectedModels?.[provider] ?? '';
  const catalog = state.modelCatalogs?.[provider];
  const missing = !!selectedModel && !catalog?.choices.some(choice => choice.id === selectedModel);
  const signature = JSON.stringify([provider, catalog?.choices, missing ? selectedModel : '']);
  if (signature !== modelRevision) {
    modelRevision = signature;
    const defaultOption = create('option', 'Provider default'); defaultOption.value = '';
    const options = (catalog?.choices ?? []).map(choice => { const option = create('option', choice.label); option.value = choice.id; option.title = choice.description ?? choice.id; return option; });
    if (missing) { const option = create('option', `${selectedModel} (unavailable)`); option.value = selectedModel; option.disabled = true; options.push(option); }
    chatModel.replaceChildren(defaultOption, ...options);
  }
  chatModel.value = selectedModel;
  chatModel.disabled = chatAccess.disabled;
  const modelDescription = catalog?.choices.find(choice => choice.id === selectedModel)?.description ?? (selectedModel || 'Use the native provider configuration or default model.');
  chatModel.title = [modelDescription, catalog?.cli?.version, catalog?.cli?.executable].filter(Boolean).join('\n');
  element('models-refresh').title = catalog?.cli ? `Refresh models from ${catalog.cli.version}\n${catalog.cli.executable}` : 'Refresh available models';
  element<HTMLButtonElement>('models-refresh').disabled = chatAccess.disabled || catalog?.status === 'loading';
  const selectedChoice = catalog?.choices.find(choice => choice.id === selectedModel);
  if (pendingEffort && (pendingEffort.project !== state.project || pendingEffort.provider !== provider || pendingEffort.model !== selectedModel || state.selectedEfforts?.[provider]?.[selectedModel] === pendingEffort.effort || state.error)) pendingEffort = undefined;
  const selectedEffort = chatRunning && state.chat?.provider === provider ? state.chat.reasoningEffort ?? '' : pendingEffort?.effort ?? state.selectedEfforts?.[provider]?.[selectedModel] ?? '';
  const efforts = selectedChoice?.reasoningEfforts ?? [], effortMissing = !!selectedEffort && !efforts.some(choice => choice.id === selectedEffort);
  const nextEffort = JSON.stringify([provider, selectedModel, efforts, effortMissing ? selectedEffort : '']);
  if (effortRevision !== nextEffort) {
    effortRevision = nextEffort;
    const auto = create('option', 'Auto'); auto.value = '';
    chatEffort.replaceChildren(auto, ...efforts.map(choice => { const option = create('option', choice.label); option.value = choice.id; option.title = choice.description ?? ''; return option; }));
    if (effortMissing) { const option = create('option', `${effortLabel(selectedEffort)} (unavailable)`); option.value = selectedEffort; option.disabled = true; chatEffort.append(option); }
  }
  chatEffort.value = selectedEffort;
  chatEffort.disabled = chatAccess.disabled || (!efforts.length && !selectedEffort);
  chatEffort.title = !selectedModel ? 'Choose a model to set reasoning effort.' : !efforts.length ? 'This CLI does not report reasoning effort levels for this model.' :
    efforts.find(choice => choice.id === selectedEffort)?.description ?? `Use CLI settings with Auto.${selectedChoice?.defaultReasoningEffort ? ` Suggested model default: ${effortLabel(selectedChoice.defaultReasoningEffort)}.` : ''}`;
  renderReasoningSlider();
  const modelStatus = element('model-status');
  modelStatus.textContent = catalog?.status === 'loading' ? 'Loading models…' : catalog?.error ?? (missing ? 'Selected model unavailable. Refresh or choose Provider default.' : effortMissing ? 'Reasoning effort unavailable. Choose Auto or refresh models.' : '');
  modelStatus.hidden = !modelStatus.textContent; modelStatus.dataset.error = String(catalog?.status === 'error' || ((missing || effortMissing) && catalog?.status === 'ready'));
  element('model-trigger-label').textContent = selectedChoice?.label ?? (selectedModel || `${provider === 'Claude' ? 'Claude' : 'Codex'} default`);
  modelTrigger.title = [chatModel.title, `Reasoning: ${selectedEffort ? effortLabel(selectedEffort) : 'Auto'}`].filter(Boolean).join('\n');
  modelTrigger.disabled = chatModel.disabled;
  modelTrigger.setAttribute('aria-label', `Choose model: ${element('model-trigger-label').textContent}, ${selectedEffort ? effortLabel(selectedEffort) : 'Auto'}`);
  if (activeComposerPopover?.trigger.disabled || composerHidden) closeComposerPopover();
  chatAccess.title = accessChoices[provider].find(choice => choice.mode === chatAccess.value)?.description ?? '';
  element('access-caption').textContent = chatAccess.value === 'full-access' ? 'No tool approvals' : chatAccess.value === 'dont-ask' ? 'Deny if approval needed' : '';
  element('composer-permissions').dataset.mode = chatAccess.value;
  // A model switch invalidates the old context capacity and cache estimate.
  const previousModel = state.selectedModels?.[provider] ?? '';
  contextStatus.render(state.conversation?.usage, (!!pendingModel && selectedModel !== previousModel) ||
    (state.conversation?.usage?.selectedModel !== undefined && state.conversation.usage.selectedModel !== selectedModel));
}
