// Pending changes: the Review view, the summary above the composer, and Revert.
import type { ReviewFile, ReviewRequest } from '../core/review';
import { fileConversations, hasManualConversationLink, hasUnassignedCaptures, reviewGroup } from '../core/review-groups';
import type { ViewState } from '../core/types';
import { icon } from '../ui/atoms/icon';
import { providerIcon } from '../ui/atoms/provider-icon';
import { createElement as create } from '../ui/foundation/dom';
import { emptyState } from '../ui/molecules/empty-state';
import { api, button, element, send } from './context';
import { revertDialog } from './dialogs';

let reviewCollapsed = api.getState?.()?.reviewCollapsed ?? false;
let reviewRevision = '';
let revertPreviewRevision = '';
const savedGroups = api.getState?.()?.collapsedReviewGroups;
const collapsedReviewGroups = new Set<string>(Array.isArray(savedGroups) ? savedGroups.filter(item => typeof item === 'string').slice(-200) : []);
export function persistDrafts() { api.setState?.({ reviewCollapsed, collapsedReviewGroups: [...collapsedReviewGroups].slice(-200) }); }
const reviewToggle = element<HTMLButtonElement>('review-toggle');
/** An empty review stays collapsed without changing the user's preference. */
function applyReviewCollapsed() {
  const collapsed = reviewToggle.disabled || reviewCollapsed;
  element('pending-changes').classList.toggle('collapsed', collapsed);
  element('review-body').hidden = collapsed;
  reviewToggle.setAttribute('aria-expanded', String(!collapsed));
  if (reviewToggle.disabled) {
    reviewToggle.removeAttribute('title');
    reviewToggle.removeAttribute('aria-label');
  } else {
    reviewToggle.title = collapsed ? 'Show changed files' : 'Hide changed files';
    reviewToggle.setAttribute('aria-label', `${reviewToggle.title}: ${reviewToggle.textContent}`);
  }
}
function setReviewCollapsed(value: boolean) { reviewCollapsed = value; persistDrafts(); applyReviewCollapsed(); }
function reviewFileRow(state: ViewState, file: ReviewFile, disabled: boolean, group: string, surface: 'review' | 'changes' = 'review') {
  const request = (): ReviewRequest => ({ project: state.project!, revision: state.review!.revision, file: file.path, group });
  const row = create('div', undefined, 'review-file');
  const link = button('', () => send('previewReview', request()));
  link.className = 'review-file-link'; link.title = `View ${file.path} changes in the VS Code editor`; link.dataset.focusKey = `${surface}:${file.path}`;
  const label = create('span', undefined, 'review-file-label');
  label.append(icon(file.kind === 'added' ? 'new-file' : file.kind === 'deleted' ? 'trash' : 'edit'), create('span', file.path, 'review-file-path'));
  link.append(label);
  const actions = create('div', undefined, 'review-file-actions');
  for (const [available, type, label, mark] of [
    [hasUnassignedCaptures(file), 'linkReviewConversation', 'Link to conversation', 'link'],
    [hasManualConversationLink(file), 'unlinkReviewConversation', 'Remove manual link', 'close'],
  ] as const) if (available) {
    const action = button('', () => send(type, request()), disabled);
    action.className = 'review-file-action'; action.append(icon(mark)); action.title = `${label}: ${file.path}`;
    action.setAttribute('aria-label', action.title); action.dataset.focusKey = `${surface}:${type}:${file.path}`; actions.append(action);
  }
  for (const [type, name, title] of [['previewRevert', 'discard', 'Revert'], ['acceptChanges', 'check', 'Accept']] as const) {
    const action = button('', () => send(type, request()), disabled);
    action.className = 'review-file-action'; action.append(icon(name)); action.title = `${title} ${file.path}`; action.setAttribute('aria-label', action.title); action.dataset.focusKey = `${surface}:${type}:${file.path}`; actions.append(action);
  }
  const stats = create('span', undefined, 'review-stats');
  if (file.additions !== undefined) stats.append(create('span', `+${file.additions}`, 'review-added'), create('span', `−${file.deletions ?? 0}`, 'review-deleted'));
  else stats.textContent = file.binary ? 'Binary' : file.kind;
  row.append(link, actions, stats);
  return row;
}
function renderConversationChanges(state: ViewState, disabled: boolean) {
  const pane = element('conversation-changes'); pane.replaceChildren();
  const review = state.review;
  const count = review?.files.length ?? 0;
  element('review-count').textContent = String(count);
  const bulk = create('div', undefined, 'review-actions changes-bulk-actions');
  bulk.setAttribute('role', 'group'); bulk.setAttribute('aria-label', 'Workspace review actions');
  const requestAll = (): ReviewRequest => ({ project: state.project!, revision: review!.revision });
  for (const [type, label, mark, description] of [
    ['previewReview', 'View all', 'diff-multiple', 'View all pending workspace changes in the editor'],
    ['previewRevert', 'Revert all', 'discard-all', 'Preview reverting all pending workspace changes across conversation groups'],
    ['acceptChanges', 'Accept all', 'check-all', 'Keep the code and mark all pending workspace changes reviewed across conversation groups'],
  ]) {
    const action = button(label!, () => send(type!, requestAll()), !state.project || !count || (type !== 'previewReview' && disabled));
    action.prepend(icon(mark!)); action.title = description!; action.setAttribute('aria-label', description!);
    action.dataset.focusKey = `workspace-review:${type}`;
    if (type === 'acceptChanges') action.classList.add('review-accept');
    bulk.append(action);
  }
  pane.append(bulk);
  if (review?.undo) {
    const undo = create('div', undefined, 'revert-undo');
    undo.append(icon('history'), create('span', `Last Revert · ${review.undo.files.length} ${review.undo.files.length === 1 ? 'file' : 'files'}`));
    const action = button('Undo', () => send('undoRevert', { project: state.project!, id: review.undo!.id }), disabled); action.dataset.focusKey = 'undo-revert'; undo.append(action); pane.append(undo);
  }
  if (!review?.files.length) {
    pane.append(emptyState(review?.busy ? 'Capturing changes…' : 'No pending changes', review?.externalTracking ? 'Saved edits will appear here, grouped by conversation when native edit history matches. Changes made before tracking started are the baseline.' : 'Resume Tracking in the status bar to capture new edits.', 'diff')); return;
  }
  const groups = new Map<string, ReviewFile[]>();
  for (const file of review.files) { const key = reviewGroup(file); groups.set(key, [...(groups.get(key) ?? []), file]); }
  const selected = state.conversation?.conversation.key;
  const rank = (key: string) => key === selected ? -1 : key === 'shared' ? 1 : key === 'unassigned' ? 2 : 0;
  for (const [key, files] of [...groups].sort(([a], [b]) => rank(a) - rank(b))) {
    const sources = [...new Map(files.flatMap(fileConversations).map(source => [source.key, source])).values()];
    const source = sources[0], named = key !== 'shared' && key !== 'unassigned';
    const hasManualLinks = files.some(hasManualConversationLink);
    const card = create('section', undefined, 'conversation-change-group'); card.dataset.group = key;
    const header = create('div', undefined, 'conversation-change-header');
    const heading = button('', () => {
      const collapsed = !body.hidden; body.hidden = collapsed;
      if (collapsed) collapsedReviewGroups.add(identity); else collapsedReviewGroups.delete(identity);
      persistDrafts();
      heading.setAttribute('aria-expanded', String(!collapsed));
    }); heading.className = 'conversation-change-heading';
    const identity = `${state.project}:${key}`;
    const body = create('div', undefined, 'conversation-change-body'); body.hidden = collapsedReviewGroups.has(identity);
    body.id = `review-group-${pane.childElementCount}`; heading.setAttribute('aria-controls', body.id); heading.setAttribute('aria-expanded', String(!body.hidden)); heading.dataset.focusKey = `review-group:${key}`;
    const identityLabel = create('span', undefined, 'conversation-change-identity');
    identityLabel.append(
      named && source ? providerIcon(source.provider) : icon(key === 'shared' ? 'git-merge' : 'folder-opened'),
      create('span', named ? source!.title : key === 'shared' ? 'Shared workspace changes' : 'Unassigned workspace changes', 'conversation-change-title'),
    );
    heading.append(identityLabel, create('span', `${files.length}`, 'count'), icon('chevron-down'));
    header.append(heading);
    if (named && state.conversations?.some(item => item.key === key)) {
      const open = button('', () => send('conversation', key));
      open.className = 'icon-button review-chat-link';
      open.title = 'Open conversation';
      open.setAttribute('aria-label', open.title);
      open.dataset.focusKey = `review-group-open:${key}`;
      open.append(icon('comment-discussion'));
      header.append(open);
    }
    card.append(header);
    if (named) {
      const details = [key === selected ? 'Current conversation' : '', hasManualLinks ? 'Includes manual links' : ''].filter(Boolean);
      if (details.length) {
        const caption = create('p', details.join(' · '), 'review-caption conversation-change-caption');
        caption.title = source!.id || 'New conversation';
        body.append(caption);
      }
    } else body.append(create('p', key === 'shared' ? 'Multiple conversations or mixed edits. Review these files together.' : 'No automatic conversation match. Link these files to the conversation that produced them, or review them here.', 'review-caption'));
    const actions = create('div', undefined, 'review-actions');
    const request = (): ReviewRequest => ({ project: state.project!, revision: review.revision, group: key });
    actions.append(button('View changes', () => send('previewReview', request())), button('Revert group', () => send('previewRevert', request()), disabled), button('Accept group', () => send('acceptChanges', request()), disabled));
    if (files.some(hasUnassignedCaptures)) actions.append(button('Link to conversation', () => send('linkReviewConversation', request()), disabled));
    if (hasManualLinks) actions.append(button('Remove manual links', () => send('unlinkReviewConversation', request()), disabled));
    body.append(actions);
    const list = create('div', undefined, 'review-files');
    for (const file of files) list.append(reviewFileRow(state, file, disabled, key, 'changes'));
    body.append(list); card.append(body); pane.append(card);
  }
}
function renderRevertPreview(state: ViewState, disabled: boolean) {
  const pane = revertDialog, preview = state.revertPreview;
  pane.replaceChildren();
  if (!preview) return;
  const stale = preview.request.project !== state.project || preview.request.revision !== state.review?.revision;
  const title = create('h2', preview.hunk ? 'Revert this change?' : `Revert ${preview.files.length} ${preview.files.length === 1 ? 'file' : 'files'}?`);
  title.id = 'revert-preview-title'; title.tabIndex = -1; title.autofocus = true; pane.append(title);
  pane.append(create('p', stale ? 'Changes updated. Cancel and preview the current review again.' : 'Restore saved code in this scope. Undo will be available after Revert.', 'review-caption'));
  const list = create('ul', undefined, 'revert-scope');
  for (const file of preview.files) {
    const row = create('li'); row.append(icon(file.kind === 'added' ? 'trash' : file.kind === 'deleted' ? 'new-file' : 'discard'));
    const view = button(file.path, () => send('previewReview', { ...preview.request, file: file.path }), stale); view.title = 'Inspect the saved before and after snapshots'; row.append(view);
    row.append(create('span', preview.hunk ? 'Selected change' : file.kind === 'added' ? 'Delete' : file.kind === 'deleted' ? 'Restore' : 'Restore baseline', 'meta')); list.append(row);
  }
  pane.append(list);
  const actions = create('div', undefined, 'confirmation-actions');
  const confirm = button('Confirm Revert', () => send('confirmRevert', { token: preview.token }), disabled || stale); confirm.className = 'primary'; confirm.dataset.focusKey = 'confirm-revert';
  const cancel = button('Cancel', () => send('cancelRevert'), disabled); cancel.classList.add('modal-cancel'); cancel.dataset.focusKey = 'cancel-revert';
  actions.append(confirm, cancel); pane.append(actions);
}
export function bindReview() {
  element('review-refresh').onclick = () => send('refreshReview');
  element('review-latest').onclick = () => send('reviewLatest');
  element('review-native').onclick = () => send('openNativeReview');
  reviewToggle.onclick = () => setReviewCollapsed(!reviewCollapsed);
}
interface ReviewView { viewKey: string; conversationKey?: string; chatRunning: boolean; reviewInProgress: boolean; reviewDisabled: boolean }
export function renderReview(state: ViewState, { viewKey, conversationKey, chatRunning, reviewInProgress, reviewDisabled }: ReviewView) {
  const review = state.review;
  element('history-native').hidden = viewKey !== 'history';
  element('review-native').hidden = viewKey !== 'changes';
  element('review-latest').hidden = viewKey !== 'changes' || !review?.files.length;
  const reviewRefresh = element<HTMLButtonElement>('review-refresh');
  reviewRefresh.disabled = reviewInProgress;
  reviewRefresh.title = review?.busy && !reviewInProgress ? 'Retry change capture' : 'Refresh review';
  reviewRefresh.setAttribute('aria-label', reviewRefresh.title);
  const nextRevertPreview = JSON.stringify([state.revertPreview, state.project, review?.revision, reviewDisabled]);
  if (nextRevertPreview !== revertPreviewRevision) {
    revertPreviewRevision = nextRevertPreview;
    renderRevertPreview(state, reviewDisabled);
  }
  const reviewFiles = conversationKey ? review?.files.filter(file => reviewGroup(file) === conversationKey) ?? [] : [];
  const nextReview = JSON.stringify([state.project, review, chatRunning, !!state.reviewBusy, conversationKey]);
  if (nextReview !== reviewRevision) {
    reviewRevision = nextReview;
    renderConversationChanges(state, reviewDisabled);
    const body = element('review-body');
    const actions = element('pending-review-actions');
    const total = element('review-total');
    const previousReviewScroll = body.querySelector('.review-files')?.scrollTop ?? 0;
    body.replaceChildren();
    actions.replaceChildren();
    total.replaceChildren();
    reviewToggle.disabled = !reviewFiles.length;
    actions.hidden = reviewToggle.disabled;
    element('review-toggle-label').textContent = `${reviewFiles.length} ${reviewFiles.length === 1 ? 'file' : 'files'} pending review`;
    const totals = reviewFiles.reduce((sum, file) => ({ added: sum.added + (file.additions ?? 0), deleted: sum.deleted + (file.deletions ?? 0) }), { added: 0, deleted: 0 });
    total.hidden = !totals.added && !totals.deleted;
    if (!total.hidden) total.append(create('span', `+${totals.added}`, 'review-added'), create('span', `−${totals.deleted}`, 'review-deleted'));
    if (review && conversationKey && reviewFiles.length) {
      const request = (): ReviewRequest => ({ project: state.project!, revision: review.revision, group: conversationKey });
      const view = button('View changes', () => send('previewReview', request()));
      view.title = 'View all changes in the VS Code editor'; view.setAttribute('aria-label', view.title);
      const revert = button('Revert all', () => send('previewRevert', request()), reviewDisabled);
      revert.prepend(icon('discard-all'));
      revert.title = 'Revert all pending changes'; revert.setAttribute('aria-label', revert.title);
      const accept = button('Accept all', () => send('acceptChanges', request()), reviewDisabled);
      accept.prepend(icon('check-all'));
      accept.title = 'Accept all pending changes'; accept.setAttribute('aria-label', accept.title); accept.classList.add('review-accept');
      actions.append(view, revert, accept);
      if (review.busy || state.reviewBusy) {
        body.append(create('p', review.busy ? 'Capturing agent changes…' : 'Updating changes…', 'review-caption'));
      }
      const files = create('div', undefined, 'review-files');
      for (const file of reviewFiles) files.append(reviewFileRow(state, file, reviewDisabled, conversationKey));
      body.append(files); files.scrollTop = previousReviewScroll;
    }
    applyReviewCollapsed();
  }
}
