import { PRICING_CHECKED_AT, PRICING_SOURCES } from './core/api-pricing';
import { resetClock } from './core/quota-status';
import { type StatusBarField, statusBarPreferences } from './core/status-bar-preferences';
import type { UsageDashboardState, UsageGrouping } from './core/usage-dashboard';
import type { ConversationProvider } from './providers/conversations';
import { createElement as node } from './ui/foundation/dom';
import { formatNumber as number } from './ui/foundation/format';
import { accountConnection, bindAccounts, renderAccountSwitch, renderManagedAccounts } from './settings/accounts';
import { bindAttribution, renderAttribution } from './settings/attribution';
import { bindClis } from './settings/clis';
import { bindClaudeStorage, renderClaudeStorage } from './settings/claude-storage';
import { el, send, shared } from './settings/context';
import { bindConversationCleanup, renderNativeHistory, renderNativeProgress } from './settings/conversation-cleanup';
import { bindConversations } from './settings/conversations';
import { bindFilters, dateRange, usageFilters } from './settings/filters';
import { bindNavigation, currentPage, page } from './settings/navigation';
import { bindPreferences, renderStatusBarPreview, statusBarColorControls, syncStatusBarAppCheckboxes } from './settings/preferences';
import { renderAccounts, renderQuotaEstimates, renderQuotaPace } from './settings/quota';
import { bindStorage, renderStorage, renderStorageStatus } from './settings/storage';
import { bindStorageHistory } from './settings/storage-history';
import { bindStorageOverview, renderDataPolicies, renderStorageOverview } from './settings/storage-overview';
import { renderStorageProgress } from './settings/storage-progress';
import { renderAccountGroups, renderApiActivity, renderUsage } from './settings/usage';

bindNavigation();
bindFilters();
bindStorage();
bindAccounts();
bindClaudeStorage();
bindConversations();
bindAttribution();
bindStorageOverview();
bindConversationCleanup();
bindStorageHistory();
bindClis();
bindPreferences();
el('open-vscode-settings').onclick = () => send('vscodeSettings');
el('refresh').onclick = () => send('refresh');

let initialized = false;
let usageRenderSignature = '';
let accountsRenderSignature = '';
function render(value: UsageDashboardState) {
  const connectionProcessed = shared.accountConnectionPending && shared.state?.accountsBusy && !value.accountsBusy;
  if (value.conversationCleanup?.status === 'cleaning' || value.conversationCleanup?.status === 'error') shared.nativeDeletePending = false;
  renderNativeHistory(value.conversationCleanup);
  renderStorage(value.storage);
  renderStorageOverview(value); renderDataPolicies(value);
  shared.state = value;
  if (!initialized) { initialized = true; el<HTMLSelectElement>('filter-group').value = value.preferences.grouping; }
  el<HTMLInputElement>('show-status-quota').checked = value.preferences.showQuotaInStatusBar;
  const statusBar = statusBarPreferences(value.preferences.statusBar);
  el<HTMLSelectElement>('status-bar-providers').value = statusBar.providers;
  syncStatusBarAppCheckboxes(statusBar.providers, statusBar.apps);
  el<HTMLSelectElement>('status-bar-windows').value = statusBar.quotaWindows;
  el<HTMLSelectElement>('status-bar-alignment').value = statusBar.alignment;
  el<HTMLSelectElement>('status-bar-style').value = statusBar.style;
  for (const [key, agent] of Object.entries(statusBarColorControls)) {
    const color = statusBar[key as keyof typeof statusBarColorControls], select = el<HTMLSelectElement>(`status-bar-${agent}-color`), custom = el<HTMLInputElement>(`status-bar-${agent}-custom`);
    select.value = color.startsWith('#') ? 'custom' : color; custom.hidden = select.value !== 'custom';
    if (color.startsWith('#')) custom.value = color.toLowerCase();
  }
  document.querySelectorAll<HTMLInputElement>('[data-status-field]').forEach(input => { input.checked = statusBar.fields.includes(input.dataset.statusField as StatusBarField); });
  renderStatusBarPreview();
  el<HTMLSelectElement>('default-grouping').value = value.preferences.grouping;
  el<HTMLSelectElement>('claude-conversation-target').value = value.preferences.claudeConversationTarget ?? 'official';
  // The history scan repeats in the background; a click joins a running one, and account quota is always read again.
  el<HTMLButtonElement>('refresh').disabled = value.status === 'loading' && !value.data;
  el('dashboard').setAttribute('aria-busy', String(value.status === 'loading'));
  el('dashboard').dataset.loading = String(value.status === 'loading');
  el('dashboard-status').textContent = value.status === 'loading' ? 'Reading local CLI history…' : value.data ? `Updated ${resetClock(value.data.updatedAt)}` : 'Usage history has not been loaded.';
  el('dashboard-status').title = value.data ? `${new Date(value.data.updatedAt).toLocaleString()} · ${value.data.timezone}` : '';
  // Rebuilding the cards between press and release loses the click, so leave them alone when nothing in them changed.
  const accountsSignature = JSON.stringify([value.managedAccounts, value.accountsBusy, value.accountsRefreshing, value.accountsRenewing, value.accountsError, value.accountsNotice,
    value.accountSwitch, value.accountSwitchBlocked, value.claudeKeychainAvailable, value.accounts, value.quotaTicks, Math.floor(Date.now() / 60000)]);
  if (accountsSignature !== accountsRenderSignature) { accountsRenderSignature = accountsSignature; renderManagedAccounts(); }
  renderAccountSwitch(); renderClaudeStorage(); renderAttribution();
  if (connectionProcessed) {
    shared.accountConnectionPending = false;
    if (value.accountsError) {
      el('account-connection-error').textContent = value.accountsError; el('account-connection-error').hidden = false;
    } else accountConnection(false);
  }
  const signature = JSON.stringify([value.status, value.data && { ...value.data, recent: undefined }, value.error,
    value.accounts?.Codex?.account, value.accounts?.Claude?.account, value.managedAccounts?.map(profile => [profile.provider, profile.label, profile.status?.account || profile.identity]),
    value.conversationTitles, value.usageWindow && [value.usageWindow.from, value.usageWindow.to, value.usageWindow.days]]);
  // Account/quota updates need estimates, but leave history tables and filters intact.
  if (signature !== usageRenderSignature) { usageRenderSignature = signature; renderUsage(); }
  else renderApiActivity({ ...dateRange(), provider: el<HTMLSelectElement>('filter-provider').value as ConversationProvider || undefined,
    accountId: el<HTMLSelectElement>('filter-account').value || undefined, model: el<HTMLSelectElement>('filter-model').value || undefined,
    grouping: el<HTMLSelectElement>('filter-group').value as UsageGrouping });
  renderAccounts(); renderQuotaEstimates(); renderQuotaPace(); renderAccountGroups(usageFilters());
  const root = el('usage-coverage'), coverage = node('details', undefined, 'usage-details');
  coverage.append(node('summary', 'Data & pricing details')); root.replaceChildren(coverage);
  coverage.append(node('div', 'Local usage includes saved history across projects, archived sessions and subagents. Other devices and deleted history are excluded. Input includes cache; output includes reported reasoning.'));
  coverage.append(node('div', 'Native response and turn evidence takes priority, including account switches within one conversation. A Claude response account is never copied to other responses. Codex creator IDs do not identify the account for later turns. Claude bridge owners and a sole known Claude account can infer historical ownership. Other responses without account evidence stay under Unknown account. User-confirmed conversation or date assignments apply only where native evidence is missing and can be removed. Local quota estimates use native evidence only; Device estimates also include inferred, user-confirmed and unknown history.'));
  const pricing = node('div', `API equivalent uses published standard global token rates last updated ${PRICING_CHECKED_AT}, not historical invoices. Prompt-length premiums are estimated per response; older session-wide billing cannot be reconstructed. Fast modes, tool fees, taxes and regional premiums are excluded. Unspecified Claude cache writes use the 5-minute rate. Sources: `);
  for (const provider of ['Codex', 'Claude', 'Antigravity'] as const) { const link = node('a', provider === 'Codex' ? 'OpenAI API pricing' : provider === 'Claude' ? 'Claude API pricing' : 'Gemini API pricing'); link.href = PRICING_SOURCES[provider]; pricing.append(link, document.createTextNode(' ')); }
  coverage.append(pricing);
  if (value.data) {
    const d = value.data, skipped = d.unreadableFiles + d.malformedLines + d.oversizedLines + d.undatedRecords;
    coverage.append(node('div', `${number(d.files)} history files · ${number(d.duplicates)} repeated response records counted once${skipped ? ` · Incomplete coverage: ${d.unreadableFiles} unreadable files, ${d.malformedLines} malformed lines, ${d.oversizedLines} oversized lines, ${d.undatedRecords} undated usage records` : ''}`));
    if (d.retained) {
      const kept = node('div', `Kept after their transcripts were deleted: ${number(d.retained.tokens)} tokens from ${number(d.retained.conversations)} conversation${d.retained.conversations === 1 ? '' : 's'}. `);
      const purge = node('button', 'Delete kept token history…', 'quiet'); purge.onclick = () => send('purgeRetainedUsage'); kept.append(purge); coverage.append(kept);
    }
  }
  page(currentPage);
}
window.addEventListener('message', event => {
  if (event.data?.type === 'state') render(event.data.state);
  if (event.data?.type === 'conversationCleanupProgress') {
    const cleanup = shared.state?.conversationCleanup, { runId, progress } = event.data;
    if (cleanup?.status === 'cleaning' && typeof runId === 'string' && cleanup.runId === runId) {
      cleanup.dates = progress.dates;
      if (progress.done !== undefined) cleanup.done = progress.done;
      if (progress.total !== undefined) cleanup.total = progress.total;
      renderNativeProgress(cleanup, true);
    }
  }
  if (event.data?.type === 'storageProgress') {
    const storage = shared.state?.storage, { token, progress } = event.data;
    const history = storage?.historyPlan?.token === token;
    if (storage?.status === 'cleaning' && typeof token === 'string' && (history || storage.plan?.token === token)) {
      storage.progress = progress;
      renderStorageProgress(history ? 'storage-history' : 'storage-cleanup', storage, true);
      renderStorageStatus(storage);
    }
  }
  if (event.data?.type === 'dashboard') page('dashboard');
  if (event.data?.type === 'page' && ['storage', 'accounts', 'clis'].includes(event.data.page)) {
    if (event.data.page === 'storage' && ['unused', 'restore'].includes(event.data.storagePage)) shared.currentStoragePage = event.data.storagePage;
    page(event.data.page);
  }
});
el('dashboard').setAttribute('aria-busy', 'true');
el('dashboard').dataset.loading = 'true';
el('dashboard-status').textContent = 'Reading local CLI history…';
el<HTMLButtonElement>('refresh').disabled = true;
renderAccounts();
renderUsage();
renderQuotaEstimates();
send('ready');
