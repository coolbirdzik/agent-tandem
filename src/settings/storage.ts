// Storage pages, cleanup choices and previews.
import type { CleanupKind } from '../core/storage';
import type { UsageDashboardState } from '../core/usage-dashboard';
import { createElement as node } from '../ui/foundation/dom';
import { loadingRows } from '../ui/molecules/loading-placeholder';
import { usageTable } from '../ui/molecules/usage-table';
import { datePickers, dropdowns, el, send, shared } from './context';
import { duration, fileSize, plural } from './labels';
import { historyPreviewToken, renderStorageHistories } from './storage-history';
import { renderStorageProgress } from './storage-progress';

let nativeScanRequested = false;
export function syncStorageRefresh() {
  const conversations = shared.currentStoragePage === 'conversations';
  const status = conversations ? shared.state?.conversationCleanup?.status : shared.state?.storage?.status;
  el<HTMLButtonElement>('storage-refresh').disabled = status === 'loading' || status === 'cleaning' || (conversations && shared.nativeDeletePending);
}
export function storagePage(value: string) {
  if (value !== shared.currentStoragePage) dropdowns.closeWithin(el('storage'));
  if (value === 'conversations') closeCleanChoices();
  shared.currentStoragePage = value;
  el('storage-conversations-page').hidden = value !== 'conversations';
  el('storage-extension-summary').hidden = value === 'conversations';
  el('storage-clean-all').hidden = value === 'conversations';
  syncStorageRefresh();
  el('data-intro').hidden = el('data-app').hidden = value !== 'unused';
  el('storage-restore-page').hidden = value !== 'restore'; el('storage-unused-page').hidden = value !== 'unused';
  datePickers.sync();
  document.querySelectorAll<HTMLButtonElement>('[data-storage-page]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.storagePage === value)));
  if (value === 'conversations' && (!shared.state?.conversationCleanup || shared.state.conversationCleanup.status === 'idle') && !nativeScanRequested) {
    nativeScanRequested = true; send('scanConversations');
  }
}
const toolbarCleanKinds = new Set<CleanupKind>(['checkpoints', 'undo', 'unused']);
let cleanKinds = toolbarCleanKinds;
let cleanChoicesTrigger: HTMLButtonElement;
const cleanDialog = el<HTMLDialogElement>('storage-clean-choices');
let cleanSignature = '';
export function closeCleanChoices() {
  if (!cleanDialog.open) return;
  if (typeof cleanDialog.close === 'function') cleanDialog.close(); else cleanDialog.removeAttribute('open');
  el('storage-clean-kinds').replaceChildren();
  cleanSignature = '';
  cleanChoicesTrigger.focus();
}
function openCleanChoices(trigger: HTMLButtonElement, kinds: Set<CleanupKind>) {
  if (cleanDialog.open) return;
  cleanChoicesTrigger = trigger;
  cleanKinds = kinds;
  if (typeof cleanDialog.showModal === 'function') cleanDialog.showModal(); else cleanDialog.setAttribute('open', '');
  renderCleanChoices(shared.state?.storage);
  el('storage-clean-choices-heading').focus();
}
const toolbarCleanup = el<HTMLButtonElement>('storage-clean-all');
const previewCleanup = el<HTMLButtonElement>('storage-preview');
/** A plan's full file count: the host sends only the largest files of a big plan. */
export const planFiles = (plan: { files: unknown[]; fileCount?: number }) => plan.fileCount ?? plan.files.length;
/** File list of a plan preview, noting when only the largest files are shown. */
export function planFileList(list: HTMLElement, plan: { files: { relative: string; bytes: number }[]; fileCount?: number }) {
  list.replaceChildren();
  for (const file of plan.files) list.append(node('li', `${file.relative} · ${fileSize(file.bytes)}`));
  const hidden = planFiles(plan) - plan.files.length;
  if (hidden > 0) list.append(node('li', `…and ${hidden.toLocaleString()} smaller files`, 'muted'));
}
/** Headline of a finished cleanup. */
export function doneCard(bytes: number) {
  const card = node('div', undefined, 'storage-done'), icon = node('span', undefined, 'codicon codicon-pass-filled');
  icon.setAttribute('aria-hidden', 'true'); card.append(icon, node('strong', `${fileSize(bytes)} freed`)); return card;
}
export const cleanKindLabels: Record<CleanupKind, string> = { checkpoints: 'Message checkpoints', undo: 'Restore backups', tracking: 'Change tracking', unused: 'Unused snapshots' };
function cleanKindSummary(storage: UsageDashboardState['storage'], kind: CleanupKind): { detail: string; bytes?: number; available: boolean } {
  if (kind === 'unused') { const files = storage?.cleanable?.files ?? 0; return { detail: `${plural(files, 'unused file')} · older than 10 min`, bytes: storage?.cleanable?.bytes, available: files > 0 }; }
  const groups = (storage?.histories ?? []).filter(group => group.kind === kind), points = groups.reduce((sum, group) => sum + group.count, 0);
  return { detail: kind === 'checkpoints' ? `${plural(points, 'restore point')} in ${plural(groups.length, 'conversation')}` : kind === 'tracking' ? `${plural(groups.length, 'project')} · baseline and its restore points · stops change tracking` : plural(groups.length, 'backup'), bytes: storage?.histories ? groups.reduce((sum, group) => sum + group.bytes, 0) : undefined, available: groups.length > 0 };
}
function chosenCleanKinds(storage: UsageDashboardState['storage']) {
  return (Object.keys(cleanKindLabels) as CleanupKind[]).filter(kind => cleanKinds.has(kind) && cleanKindSummary(storage, kind).available);
}
function renderCleanChoices(storage: UsageDashboardState['storage']) {
  if (storage?.historyPlan?.kinds) closeCleanChoices();
  if (!cleanDialog.open) return;
  const busy = !storage || ['idle', 'loading', 'cleaning'].includes(storage.status), locked = busy || !!storage?.error || !!storage?.cleanupBlocked;
  el<HTMLButtonElement>('storage-clean-review').disabled = locked || !chosenCleanKinds(storage).length;
  const kinds = Object.keys(cleanKindLabels) as CleanupKind[], summaries = kinds.map(kind => cleanKindSummary(storage, kind));
  const signature = JSON.stringify([locked, summaries, [...cleanKinds]]);
  if (signature === cleanSignature) return;
  cleanSignature = signature;
  const list = el('storage-clean-kinds'); list.replaceChildren();
  kinds.forEach((kind, index) => {
    const summary = summaries[index]!, row = node('label', undefined, 'storage-history-row'), checkbox = node('input');
    checkbox.type = 'checkbox'; checkbox.checked = summary.available && cleanKinds.has(kind); checkbox.disabled = locked || !summary.available; checkbox.dataset.cleanKind = kind;
    checkbox.onchange = () => {
      if (checkbox.checked) cleanKinds.add(kind); else cleanKinds.delete(kind);
      renderCleanChoices(shared.state?.storage); document.querySelector<HTMLInputElement>(`input[data-clean-kind="${kind}"]`)?.focus();
    };
    const copy = node('span', undefined, 'storage-history-copy'); copy.append(node('strong', cleanKindLabels[kind]), node('small', summary.available ? summary.detail : 'Nothing to clean'));
    const bytes = node('span', summary.bytes === undefined ? '—' : fileSize(summary.bytes), 'storage-history-size');
    if (kind !== 'unused') bytes.title = 'Referenced snapshot size; data shared with kept history or Review stays.';
    row.append(checkbox, copy, bytes); list.append(row);
  });
}
/**
 * A preview scans the whole data folder and checks every snapshot, which takes seconds on a large one. Until it
 * arrives, show that it is being prepared and for how long, instead of a page that seems to ignore the click.
 */
let previewWait: { at: number; token?: string; loading: boolean } | undefined;
let previewWaitTicker: ReturnType<typeof setInterval> | undefined;
export function waitForPreview() {
  previewWait = { at: Date.now(), token: shared.state?.storage?.historyPlan?.token, loading: false };
  storagePage('restore'); renderPreviewWait(shared.state?.storage);
}
function renderPreviewWait(storage: UsageDashboardState['storage']) {
  if (previewWait) {
    // An error left by an earlier preview must not end this wait: only a load that started after the click does. If the
    // host refused before loading (another storage job was running), give up after a few seconds.
    const age = Date.now() - previewWait.at;
    if (storage?.status === 'loading') previewWait.loading = true;
    else if (previewWait.loading || (storage?.historyPlan && storage.historyPlan.token !== previewWait.token) || age > 5000) previewWait = undefined;
    if (previewWait && age > 5 * 60 * 1000) previewWait = undefined;
  }
  const box = el('storage-preview-wait'), shown = box.hidden && !!previewWait; box.hidden = !previewWait;
  if (!previewWait) { if (previewWaitTicker) { clearInterval(previewWaitTicker); previewWaitTicker = undefined; } return; }
  const files = shared.state?.extensionStorage?.files;
  el('storage-preview-wait-hint').textContent = `${files ? `Scanning ${files.toLocaleString()} files` : 'Scanning AgentTandem data'} and checking which snapshots are still in use. Nothing is deleted until you confirm.`;
  const tick = () => {
    const time = document.getElementById('storage-preview-wait-time');
    if (!previewWait || !time) { clearInterval(previewWaitTicker); previewWaitTicker = undefined; return; }
    if (!previewWait.loading && Date.now() - previewWait.at > 5000) { renderPreviewWait(shared.state?.storage); return; }
    time.textContent = duration(Date.now() - previewWait.at);
  };
  tick(); previewWaitTicker ??= setInterval(tick, 1000);
  if (shown) box.scrollIntoView?.({ block: 'nearest' });
}
export function renderStorageStatus(storage: UsageDashboardState['storage']) {
  const removing = storage?.status === 'cleaning' && storage.progress?.phase === 'removing' ? storage.progress : undefined;
  el('storage-status').textContent = removing ? `Removing selected storage data · ${removing.done} / ${removing.total} files…` : storage?.status === 'cleaning' ? 'Removing selected storage data…' : !storage || ['idle', 'loading'].includes(storage.status) ? 'Reading AgentTandem storage…' : '';
}
export function renderStorage(storage: UsageDashboardState['storage']) {
  renderPreviewWait(storage);
  if (storage?.historyPlan && storage.historyPlan.token !== historyPreviewToken) storagePage('restore');
  renderCleanChoices(storage);
  renderStorageHistories(storage);
  renderStorageProgress('storage-cleanup', storage, !!storage?.plan); renderStorageProgress('storage-history', storage, !!storage?.historyPlan);
  const busy = !storage || ['idle', 'loading', 'cleaning'].includes(storage.status);
  el('storage').setAttribute('aria-busy', String(busy));
  el('storage-path').textContent = storage?.root ?? 'Available when connected to the extension';
  renderStorageStatus(storage);
  const error = storage?.error ?? storage?.cleanupBlocked;
  el('storage-error').hidden = !error; el('storage-error').textContent = error ?? '';
  const missing = storage?.missingBlobs ?? 0;
  el('storage-warning').hidden = !missing;
  el('storage-warning').textContent = missing ? `${plural(missing, 'saved snapshot file')} already missing. Some saved comparisons or restore points may be incomplete. Cleanup can continue; remaining referenced files are kept. Choose the affected restore history to remove it.` : '';
  previewCleanup.disabled = busy || !!error || !!storage?.historyPlan?.kinds || !storage?.cleanable?.files;
  el<HTMLButtonElement>('storage-clean-all').disabled = busy || !!error || !!storage?.historyPlan?.kinds || (!storage?.histories?.length && !storage?.cleanable?.files);
  const totals = el('storage-totals'); totals.replaceChildren();
  for (const [label, bytes, detail] of [['Total stored', storage?.total, 'AgentTandem extension data only'], ['Unused snapshots', storage?.cleanable?.bytes, `${storage?.cleanable?.files ?? 0} unused files · older than 10 min · saved review is kept`]] as const) {
    const item = node('div', undefined, 'usage-total'); item.append(node('span', label), node('strong', bytes === undefined ? '—' : fileSize(bytes)), node('small', detail)); totals.append(item);
  }
  if (storage?.categories) {
    const root = el('storage-categories');
    usageTable(root, ['Data', 'Size', 'Files'], storage.categories.map(row => [row.label, fileSize(row.bytes), row.files]));
    storage.categories.forEach((category, index) => {
      if (category.label !== 'Review snapshots & tracking') return;
      const cell = root.querySelectorAll('tbody tr')[index]?.firstElementChild; if (!cell) return;
      for (const review of storage.retainedReviews ?? []) cell.append(node('p', `${review.project} · ${fileSize(review.bytes)} kept by ${plural(review.files, 'saved comparison')}${review.undo ? ` and ${plural(review.undo, 'revert Undo file')}` : ''}`));
    });
  }
  else loadingRows(el('storage-categories'), 3);
  const result = el('storage-result'); result.replaceChildren();
  if (storage?.result) {
    const r = storage.result; result.append(doneCard(r.bytes)); result.append(node('p', `Cleaned ${r.removed} files · ${fileSize(r.bytes)} freed${r.skipped ? ` · ${r.skipped} changed or newly protected files kept` : ''}.`));
    if (r.failures.length) { const list = node('ul'); for (const failure of r.failures) list.append(node('li', failure)); result.append(node('p', `${r.failures.length} files could not be removed:`), list); }
  }
}

/** Attach this section's controls. The page calls it once at startup. */
export function bindStorage() {
  document.querySelectorAll<HTMLButtonElement>('[data-storage-page]').forEach(button => { button.onclick = () => storagePage(button.dataset.storagePage!); });
  el('storage-refresh').onclick = () => send(shared.currentStoragePage === 'conversations' ? 'scanConversations' : 'storage');
  el('storage-reveal').onclick = () => send('revealStorage');
  toolbarCleanup.onclick = () => openCleanChoices(toolbarCleanup, toolbarCleanKinds);
  previewCleanup.onclick = () => openCleanChoices(previewCleanup, new Set<CleanupKind>(['unused']));
  cleanDialog.oncancel = event => { event.preventDefault(); closeCleanChoices(); };
  el('storage-clean-choices-cancel').onclick = closeCleanChoices;
  el('storage-clean-review').onclick = () => {
    const kinds = chosenCleanKinds(shared.state?.storage);
    if (!kinds.length) return;
    closeCleanChoices();
    waitForPreview();
    send('previewCleanAll', { kinds });
  };
}
