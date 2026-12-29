// Assigning usage history to accounts.
import { UNKNOWN_ACCOUNT, usageAccount, usageAccountLabel } from '../core/usage-account';
import { type UsageAssignmentScope, validAssignmentScope } from '../core/usage-attribution';
import { usageBreakdown } from '../core/usage-dashboard';
import type { ConversationProvider } from '../providers/conversations';
import { createElement as node } from '../ui/foundation/dom';
import { formatNumber as number } from '../ui/foundation/format';
import { datePickers, dropdowns, el, send, shared } from './context';
import { dateRange, usageFilters } from './filters';

function assignmentScope(): UsageAssignmentScope {
  return { provider: el<HTMLSelectElement>('attribution-provider').value as ConversationProvider,
    conversationId: el<HTMLSelectElement>('attribution-conversation').value || undefined,
    from: el<HTMLInputElement>('attribution-from').value || undefined, to: el<HTMLInputElement>('attribution-to').value || undefined };
}
function renderAttributionPreview() {
  const scope = assignmentScope(), valid = validAssignmentScope(scope);
  const days = scope.conversationId ? shared.state?.data?.conversations?.find(row => row.provider === scope.provider && row.id === scope.conversationId)?.days ?? [] : shared.state?.data?.days ?? [];
  const totals = usageBreakdown(days.filter(row => !row.account || !!row.accountSource), { grouping: 'day', provider: scope.provider, from: scope.from, to: scope.to }).totals;
  el('attribution-preview').textContent = valid ? `${number(totals.total)} tokens · ${number(totals.requests)} requests eligible. The latest matching assignment applies to existing and future eligible history until removed.`
    : 'Choose a conversation, or enter both dates for all conversations. Dates are inclusive; leave them blank to cover an entire conversation.';
  el<HTMLButtonElement>('attribution-save').disabled = !shared.state?.data || !!shared.state.attributionBusy || !valid || !el<HTMLSelectElement>('attribution-account').value || !totals.total;
}
let attributionOpener: HTMLElement | undefined;
export function openAttribution(provider: ConversationProvider, conversationId?: string) {
  attributionOpener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : undefined;
  el<HTMLSelectElement>('attribution-provider').value = provider; renderAttribution();
  el<HTMLSelectElement>('attribution-conversation').value = conversationId ?? '';
  const range = conversationId ? {} : dateRange();
  if (!conversationId) {
    const days = (shared.state?.data?.days ?? []).filter(row => row.provider === provider && (!row.account || !!row.accountSource) &&
      (!range.from || row.day >= range.from) && (!range.to || row.day <= range.to)).map(row => row.day).sort();
    range.from ??= days[0]; range.to ??= days.at(-1);
  }
  el<HTMLInputElement>('attribution-from').value = range.from ?? '';
  el<HTMLInputElement>('attribution-to').value = range.to ?? '';
  renderAttributionPreview();
  const dialog = el<HTMLDialogElement>('attribution-dialog');
  if (!dialog.open) { if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); }
  dropdowns.sync(); dropdowns.focus(el<HTMLSelectElement>('attribution-account'));
}
function closeAttribution() {
  const dialog = el<HTMLDialogElement>('attribution-dialog');
  dropdowns.closeWithin(dialog);
  if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
  // Account cards are rebuilt on render, so the opener may be gone; fall back to the Details entry.
  datePickers.sync();
  (attributionOpener?.isConnected ? attributionOpener : el('panel-details').hidden ? document.querySelector<HTMLElement>('[role=tab][aria-selected=true]') : el('attribution-open'))?.focus();
  attributionOpener = undefined;
}
export function renderAttribution() {
  const provider = el<HTMLSelectElement>('attribution-provider').value as ConversationProvider;
  const accountSelect = el<HTMLSelectElement>('attribution-account'), previousAccount = accountSelect.value;
  const accounts = new Map<string, string>();
  for (const row of shared.state?.data?.days ?? []) if (row.provider === provider && row.account) accounts.set(row.account.id, usageAccountLabel(row.account));
  const current = usageAccount(provider, shared.state?.accounts?.[provider]?.account);
  if (current) accounts.set(current.id, `${usageAccountLabel(current)} · Active CLI`);
  for (const profile of shared.state?.managedAccounts ?? []) if (profile.provider === provider) {
    const account = usageAccount(provider, profile.status?.account || profile.identity);
    if (account) accounts.set(account.id, `${profile.label} · ${usageAccountLabel(account)}`);
  }
  accountSelect.replaceChildren(new Option('Choose account', ''), new Option('Keep unknown · disable inference', UNKNOWN_ACCOUNT));
  for (const [id, label] of accounts) accountSelect.add(new Option(label, id));
  accountSelect.value = previousAccount === UNKNOWN_ACCOUNT || accounts.has(previousAccount) ? previousAccount : '';
  const conversationSelect = el<HTMLSelectElement>('attribution-conversation'), previousConversation = conversationSelect.value;
  conversationSelect.replaceChildren(new Option('Date range · all conversations', ''));
  for (const row of shared.state?.data?.conversations ?? []) if (row.provider === provider && row.id !== 'unknown') conversationSelect.add(new Option(`${shared.state?.conversationTitles?.[row.key] || row.id} · ${row.project || provider}`, row.id));
  if ([...conversationSelect.options].some(option => option.value === previousConversation)) conversationSelect.value = previousConversation;
  el('attribution-form').setAttribute('aria-busy', String(!!shared.state?.attributionBusy));
  el('attribution-form').querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select').forEach(input => { input.disabled = !!shared.state?.attributionBusy; });
  datePickers.sync();
  el('attribution-status').textContent = shared.state?.attributionBusy ? 'Saving history assignment…' : shared.state?.attributionNotice ?? '';
  el('attribution-error').hidden = !shared.state?.attributionError; el('attribution-error').textContent = shared.state?.attributionError ?? '';
  const list = el('attribution-assignments'), assignments = shared.state?.data?.assignments ?? []; list.replaceChildren();
  el('attribution-entry-summary').textContent = `${assignments.length ? `${assignments.length} saved ${assignments.length === 1 ? 'assignment' : 'assignments'}` : 'No saved assignments'} · Assign history without account evidence to an account, or keep it unknown.`;
  if (!assignments.length) list.append(node('p', 'No saved assignments yet.', 'muted'));
  for (const row of assignments) {
    const item = node('div', undefined, 'attribution-assignment'), label = node('span');
    const scope = row.responseIds ? `${row.responseIds.length} selected responses` : `${row.from || 'Start'} – ${row.to || 'No end date'}`;
    label.textContent = `${row.provider} · ${row.conversationId ? shared.state?.conversationTitles?.[`${row.provider}:${row.conversationId}`] || row.conversationId : 'All conversations'} · ${scope} → ${row.account ? usageAccountLabel(row.account) : 'Keep unknown'} · User confirmed`;
    const remove = node('button', 'Remove assignment', 'quiet'); remove.disabled = !!shared.state?.attributionBusy;
    remove.onclick = () => send('usageAttribution', { action: 'remove', id: row.id }); item.append(label, remove); list.append(item);
  }
  renderAttributionPreview();
  dropdowns.sync();
}
// Close on backdrop only when the press also started there, so a drag out of a field keeps the draft.
let attributionBackdropPress = false;

/** Attach this section's controls. The page calls it once at startup. */
export function bindAttribution() {
  el('attribution-provider').onchange = renderAttribution;
  el('attribution-open').onclick = () => { const p = usageFilters().provider; openAttribution(p && p !== 'Antigravity' ? p : 'Codex'); };
  el('attribution-close').onclick = closeAttribution;
  el('attribution-cancel').onclick = closeAttribution;
  el('attribution-dialog').addEventListener('cancel', event => { event.preventDefault(); closeAttribution(); });
  el('attribution-dialog').addEventListener('mousedown', event => { attributionBackdropPress = event.target === event.currentTarget; });
  el('attribution-dialog').addEventListener('click', event => { if (attributionBackdropPress && event.target === event.currentTarget) closeAttribution(); attributionBackdropPress = false; });
  for (const id of ['attribution-conversation', 'attribution-account', 'attribution-from', 'attribution-to']) el(id).onchange = renderAttributionPreview;
  el('attribution-form').onsubmit = event => {
    event.preventDefault();
    const scope = assignmentScope(), accountId = el<HTMLSelectElement>('attribution-account').value;
    if (!shared.state?.attributionBusy && validAssignmentScope(scope) && accountId) send('usageAttribution', { action: 'assign', scope, accountId: accountId === UNKNOWN_ACCOUNT ? null : accountId });
  };
}
