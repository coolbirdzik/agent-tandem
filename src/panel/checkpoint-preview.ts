// Confirmation of a checkpoint restore.
import type { ViewState } from '../core/types';
import { icon } from '../ui/atoms/icon';
import { createElement as create } from '../ui/foundation/dom';
import { button, send } from './context';
import { checkpointDialog } from './dialogs';

let checkpointPreviewRevision = '';
export function renderCheckpointPreview(state: ViewState, reviewDisabled: boolean) {
  const nextCheckpointPreview = JSON.stringify([state.checkpointPreview, reviewDisabled]);
  const checkpointPreviewChanged = nextCheckpointPreview !== checkpointPreviewRevision;
  if (checkpointPreviewChanged) {
    checkpointPreviewRevision = nextCheckpointPreview;
    const pane = checkpointDialog, preview = state.checkpointPreview;
    pane.replaceChildren();
    if (preview) {
      const heading = create('div', undefined, 'review-heading');
      const title = create('h2', preview.undo ? 'Undo last restore' : 'Restore checkpoint');
      title.id = 'checkpoint-preview-title'; title.tabIndex = -1; title.autofocus = true;
      heading.append(icon('history'), title);
      pane.append(heading, create('p', `${new Date(preview.createdAt).toLocaleString()} · ${preview.files.length} files will change`, 'meta'));
      pane.append(create('p', preview.files.length ? (preview.scoped ? 'Revert only the files touched from this turn onward. Unrelated manual edits stay untouched.' : 'Restore code to this saved point, including later edits to these files from any chat or editor. Your chat history stays available.') : 'Your code already matches this checkpoint.', 'checkpoint-description'));
      const files = create('div', undefined, 'checkpoint-files'); files.setAttribute('aria-label', 'Files affected by restore');
      let displayed = 0;
      const more = button('Show more files', () => appendFiles());
      const appendFiles = () => {
        for (const file of preview.files.slice(displayed, displayed + 100)) {
          const row = create('div', undefined, 'checkpoint-file');
          row.append(create('span', file.path, 'checkpoint-path'), create('span', file.kind === 'added' ? 'Restore' : file.kind === 'deleted' ? 'Remove' : 'Reset', 'kind'));
          files.append(row);
        }
        displayed += 100; more.hidden = displayed >= preview.files.length;
      };
      appendFiles(); pane.append(files, more);
      const actions = create('div', undefined, 'confirmation-actions');
      const cancel = button('Cancel', () => send('closeCheckpointPreview'), reviewDisabled);
      cancel.classList.add('modal-cancel'); cancel.dataset.focusKey = 'cancel-checkpoint';
      const restore = button(preview.undo ? 'Undo restore' : 'Restore code', () => send('restoreCheckpoint', { project: state.project!, id: preview.id, token: preview.token }), reviewDisabled || !preview.files.length);
      restore.classList.add('primary'); restore.dataset.focusKey = 'confirm-checkpoint';
      actions.append(restore, cancel); pane.append(actions);
    }
  }
}
