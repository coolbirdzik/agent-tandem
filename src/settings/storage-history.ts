// Restore history selection and deletion.
import type { UsageDashboardState } from '../core/usage-dashboard';
import { CheckboxRangeSelection } from '../ui/foundation/checkbox-range';
import { createElement as node } from '../ui/foundation/dom';
import { setModalOpen } from '../ui/foundation/modal';
import { loadingRows } from '../ui/molecules/loading-placeholder';
import { dropdowns, el, send, shared } from './context';
import { capitalize, fileSize, joinWords, plural } from './labels';
import { cleanKindLabels, doneCard, planFileList, planFiles, waitForPreview } from './storage';

const selectedHistory = new Set<string>();
const historyRange = new CheckboxRangeSelection();
let historySignature = '';
export let historyPreviewToken: string | undefined;
const historyDialog = el<HTMLDialogElement>('storage-history-plan');
const cancelHistory = el<HTMLButtonElement>('storage-history-cancel');
function visibleHistory(storage: UsageDashboardState['storage']) {
  const project = el<HTMLSelectElement>('storage-project').value, kind = el<HTMLSelectElement>('storage-kind').value;
  return (storage?.histories ?? []).filter(group => (!project || group.projectId === project) && (!kind || group.kind === kind));
}
type QuickSelect = 'space' | 'week' | 'month';
type StoredHistoryRow = NonNullable<NonNullable<UsageDashboardState['storage']>['histories']>[number];
/** Presets replace the selection within the current filters. "Space" takes the largest histories that together free 80% of what the visible ones can. */
function quickSelection(groups: StoredHistoryRow[], preset: QuickSelect) {
  if (preset !== 'space') { const cutoff = Date.now() - (preset === 'week' ? 7 : 30) * 86_400_000; return groups.filter(group => group.updatedAt < cutoff); }
  const ranked = groups.filter(group => group.reclaimable > 0).sort((a, b) => b.reclaimable - a.reclaimable), goal = ranked.reduce((sum, group) => sum + group.reclaimable, 0) * 0.8;
  let freed = 0; return ranked.filter(group => { const take = freed < goal; freed += group.reclaimable; return take; });
}
export function renderStorageHistories(storage: UsageDashboardState['storage']) {
  const projectFilter = el<HTMLSelectElement>('storage-project'), kindFilter = el<HTMLSelectElement>('storage-kind');
  // Deletion progress has its own renderer; don't rebuild the history list on every tick.
  const signature = JSON.stringify([storage && { ...storage, progress: undefined }, [...selectedHistory], projectFilter.value, kindFilter.value]);
  if (signature === historySignature) return;
  historySignature = signature;
  const busy = !storage || ['idle', 'loading', 'cleaning'].includes(storage.status), blocked = busy || !!storage?.cleanupBlocked || !!storage?.error;
  const locked = blocked || !!storage?.historyPlan;
  const groups = storage?.histories ?? [], project = projectFilter.value;
  if (storage?.histories) for (const id of selectedHistory) if (!groups.some(group => group.id === id)) selectedHistory.delete(id);
  projectFilter.replaceChildren(new Option('All projects', ''));
  for (const [id, name] of new Map(groups.map(group => [group.projectId, group.project]))) projectFilter.add(new Option(name, id));
  if ([...projectFilter.options].some(option => option.value === project)) projectFilter.value = project;
  const visible = visibleHistory(storage), selected = groups.filter(group => selectedHistory.has(group.id));
  const rangeRows = visible.map(group => ({ key: group.id, disabled: locked }));
  projectFilter.disabled = kindFilter.disabled = locked; el<HTMLSelectElement>('storage-quick-select').disabled = locked || !visible.length;
  dropdowns.sync();
  el<HTMLButtonElement>('storage-select-visible').disabled = locked || !visible.length;
  el<HTMLButtonElement>('storage-clear-selection').disabled = locked || !selected.length;
  el<HTMLButtonElement>('storage-history-preview').disabled = locked || !selected.length;
  el('storage-selection').textContent = selected.length ? `${selected.length} selected · ${historyCounts(selected)} · frees at least ${fileSize(selected.reduce((sum, group) => sum + group.reclaimable, 0))}` : 'No history selected';
  const list = el('storage-histories'); list.replaceChildren();
  if (busy && !storage?.histories) loadingRows(list, 3);
  else if (!visible.length) list.append(node('p', groups.length ? 'No restore history matches these filters.' : blocked ? 'Restore history could not be read. Refresh to try again.' : 'No saved restore history yet. New messages in AgentTandem create checkpoints.', 'storage-empty'));
  for (const group of visible) {
    const row = node('label', undefined, 'storage-history-row'), checkbox = node('input');
    checkbox.type = 'checkbox'; checkbox.checked = selectedHistory.has(group.id); checkbox.disabled = locked;
    checkbox.setAttribute('aria-label', `Select ${group.label} in ${group.project}`); checkbox.dataset.historyId = group.id;
    historyRange.bind(checkbox, row, group.id, rangeRows, selectedHistory, () => {
      const scroll = list.scrollTop;
      renderStorageHistories(shared.state?.storage);
      list.scrollTop = scroll;
      [...list.querySelectorAll<HTMLInputElement>('input')].find(input => input.dataset.historyId === group.id)?.focus({ preventScroll: true });
    });
    const copy = node('span', undefined, 'storage-history-copy');
    const detail = group.kind === 'tracking' ? `${group.count ? `Baseline and ${plural(group.count, 'restore point')} · ` : ''}Deleting stops change tracking for this project · Last saved` : `${group.kind === 'undo' ? 'Restore backup' : `${group.count} message checkpoint${group.count === 1 ? '' : 's'}`} · Last saved`;
    copy.append(node('strong', group.label), node('small', group.project), node('small', `${detail} ${new Date(group.updatedAt).toLocaleString()}`));
    if (group.missingFiles) copy.append(node('small', `Incomplete history · ${plural(group.missingFiles, 'snapshot file')} missing`));
    const bytes = node('span', fileSize(group.reclaimable), 'storage-history-size'); bytes.append(node('small', `of ${fileSize(group.bytes)} referenced`));
    bytes.title = 'Space freed by deleting only this history. Data shared with other history or Review stays; deleting those together can free more.';
    row.append(checkbox, copy, bytes); list.append(row);
  }
  const preview = storage?.historyPlan;
  if (!preview || pendingDiscard?.token !== preview.token) pendingDiscard = undefined;
  el<HTMLButtonElement>('storage-history-delete').disabled = blocked || !preview || !!pendingDiscard || (!!preview.reviewScope && !planFiles(preview) && !preview.records.length);
  cancelHistory.disabled = busy;
  if (preview) {
    const kinds = preview.kinds, lost = kinds ? [kinds.includes('checkpoints') && 'every message checkpoint', kinds.includes('undo') && 'every restore backup'].filter((item): item is string => !!item) : [];
    const tracking = preview.histories.filter(group => group.kind === 'tracking').length;
    const stops = tracking ? `Change tracking stops in ${plural(tracking, 'project')}; turn it on again in Review to capture a new baseline. ` : '';
    el('storage-history-plan-heading').textContent = kinds ? `Clean up ${joinWords(kinds.map(kind => cleanKindLabels[kind].toLowerCase()))}` : 'Delete selected restore history';
    el('storage-history-delete-label').textContent = kinds ? 'Clean up' : 'Delete history';
    const filesSummary = `${fileSize(preview.bytes)} reclaimable · ${planFiles(preview).toLocaleString()} snapshot ${planFiles(preview) === 1 ? 'file' : 'files'}`;
    el('storage-history-plan-summary').textContent = kinds?.length === 1 && kinds.includes('unused')
      ? filesSummary : `${historyCounts(preview.histories)} · ${filesSummary}`;
    el('storage-history-impact').textContent = kinds
      ? `${lost.length ? `${capitalize(joinWords(lost))} will be permanently unavailable. ` : ''}${stops}${kinds.includes('unused') ? 'Unused snapshots are removed. ' : ''}Your code, chat messages${tracking ? ' and pending review stay' : ', pending review and tracking baselines stay'} as they are.`
      : `${preview.histories.some(group => group.count > 0) ? 'The selected checkpoints and restore backups will be permanently unavailable. ' : ''}${stops}Your code, chat messages and pending review stay as they are. Shared data still needed by Review or other checkpoints is kept.`;
    // Clearing pending review frees little and loses Revert, so it is an opt-in inside the "Clean all" preview.
    // A new preview takes as long as the first one; until it arrives, keep showing the choice just made.
    const discard = el<HTMLInputElement>('storage-history-discard-box'), kept = storage?.retainedReviews ?? [];
    el('storage-history-discard').hidden = preview.reviewScope !== 'all' && preview.reviewScope !== 'discard';
    discard.checked = pendingDiscard?.checked ?? preview.reviewScope === 'discard'; discard.disabled = busy || !!pendingDiscard;
    el('storage-history-discard-detail').textContent = pendingDiscard ? 'Updating preview…' : kept.length
      ? `${plural(kept.reduce((sum, review) => sum + review.files, 0), 'saved comparison')} in ${plural(kept.length, 'project')} · ${fileSize(kept.reduce((sum, review) => sum + review.bytes, 0))}. Agent changes waiting for review can then no longer be reverted. Your files are not changed.`
      : 'Nothing is waiting for review right now.';
    discard.onchange = () => { pendingDiscard = { token: preview.token, checked: discard.checked }; historySignature = ''; send('previewReviewCleanup', { scope: discard.checked ? 'discard' : 'all' }); renderStorageHistories(shared.state?.storage); };
    if (preview.reviewScope) {
      const all = preview.reviewScope === 'all';
      el('storage-history-plan-heading').textContent = all ? 'Clean all review snapshots & tracking' : 'Clean accepted / unused review snapshots';
      el('storage-history-delete-label').textContent = all ? 'Clean all' : 'Clean accepted';
      el('storage-history-impact').textContent = all
        ? `All message checkpoints and restore backups will be permanently unavailable. ${stops}Unreferenced review snapshots are removed. Pending review and its revert Undo stay protected. Your code, chat messages and recorded demos are kept.`
        : 'Removes review snapshots no longer referenced after Accept or other review actions. Tracking baselines, pending review, checkpoints and Undo stay protected. Captures made in the last 10 minutes are kept. Your code, chat messages and recorded demos are kept.';
      if (preview.reviewScope === 'discard') {
        el('storage-history-plan-heading').textContent = 'Clear saved review data';
        el('storage-history-delete-label').textContent = 'Clear saved review data';
        el('storage-history-impact').textContent = 'Permanently removes saved comparisons and revert Undo for the projects below, plus all message checkpoints and restore backups. These changes can no longer be reverted from Review. Change tracking stops. Workspace files, chat messages and recorded demos are kept. Recent captures and data still referenced elsewhere are kept.';
      }
      if (preview.recentSnapshots) {
        const recent = preview.recentSnapshots;
        el('storage-history-impact').append(document.createTextNode(` The file copies required by ${plural(recent.count, 'recent snapshot')} stay protected for at least 10 minutes, including with Clean all. If unused, they can be removed by running cleanup again after ${new Date(recent.eligibleAt).toLocaleTimeString()}.`));
      }
    }
    const owners = el('storage-history-plan-groups'); owners.replaceChildren();
    for (const group of preview.histories) owners.append(node('li', `${group.project} · ${group.label} · ${group.kind === 'tracking' ? `stops tracking${group.count ? ` · ${plural(group.count, 'restore point')}` : ''}` : `${group.count} restore points`}`));
    for (const review of preview.discardedReviews ?? []) owners.append(node('li', `${review.project} · ${plural(review.files, 'saved comparison')} · ${plural(review.undo, 'revert Undo file')}`));
    const files = el('storage-history-plan-files'); planFileList(files, preview);
    if (!planFiles(preview)) files.append(node('li', preview.reviewScope && !preview.records.length
      ? 'Nothing to clean yet. Remaining snapshots are protected or less than 10 minutes old.'
      : 'These snapshots are shared with retained history or Review. Only the selected restore points will be removed.'));
  }
  setModalOpen(historyDialog, !!preview);
  historyPreviewToken = preview?.token;
  const result = el('storage-history-result'); result.replaceChildren();
  if (storage?.historyResult) {
    const r = storage.historyResult;
    result.append(doneCard(r.bytes));
    result.append(node('p', `Deleted ${r.checkpointsRemoved} restore points${r.trackingStopped ? ` · stopped change tracking in ${plural(r.trackingStopped, 'project')}` : ''} · ${fileSize(r.bytes)} freed${r.skipped ? ` · ${r.skipped} changed or newly protected files kept` : ''}.`));
    if (r.failures.length) { const failures = node('ul'); for (const failure of r.failures) failures.append(node('li', failure)); result.append(node('p', 'Some data could not be deleted:'), failures); }
  }
}
/** The pending-review choice made in a "Clean all" preview whose replacement is still being prepared. */
let pendingDiscard: { token: string; checked: boolean } | undefined;
/** Restore points (including tracking timeline points), plus the tracking baselines included. */
function historyCounts(groups: StoredHistoryRow[]) {
  const tracking = groups.filter(group => group.kind === 'tracking').length;
  return `${groups.reduce((sum, group) => sum + group.count, 0)} restore points${tracking ? ` · ${plural(tracking, 'tracking baseline')}` : ''}`;
}

/** Attach this section's controls. The page calls it once at startup. */
export function bindStorageHistory() {
  historyDialog.oncancel = event => { event.preventDefault(); cancelHistory.click(); };
  el('storage-project').onchange = el('storage-kind').onchange = () => { historyRange.reset(); renderStorageHistories(shared.state?.storage); };
  el('storage-select-visible').onclick = () => { historyRange.reset(); for (const group of visibleHistory(shared.state?.storage)) selectedHistory.add(group.id); renderStorageHistories(shared.state?.storage); };
  el('storage-clear-selection').onclick = () => { selectedHistory.clear(); historyRange.reset(); renderStorageHistories(shared.state?.storage); };
  el('storage-quick-select').onchange = () => {
    const quick = el<HTMLSelectElement>('storage-quick-select'), preset = quick.value as QuickSelect | '';
    quick.value = ''; if (!preset) return;
    selectedHistory.clear(); historyRange.reset(); for (const group of quickSelection(visibleHistory(shared.state?.storage), preset)) selectedHistory.add(group.id);
    renderStorageHistories(shared.state?.storage);
  };
  el('storage-history-preview').onclick = () => { waitForPreview(); send('previewHistoryDeletion', { ids: [...selectedHistory] }); };
  cancelHistory.onclick = () => send('storage');
  el('storage-history-delete').onclick = () => { if (shared.state?.storage?.historyPlan) send('deleteHistory', { token: shared.state.storage.historyPlan.token }); };
}
