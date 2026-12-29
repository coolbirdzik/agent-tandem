// Saved changes of one recorded step.
import type { ViewState } from '../core/types';
import { createElement as create } from '../ui/foundation/dom';
import { button, element, send } from './context';

let changeRevision = '';
/** Returns whether the preview changed. */
export function renderChangePreview(state: ViewState, opened: ReadonlySet<string>) {
  const nextChange = JSON.stringify([state.changePreview, !!state.review?.externalTracking]);
  const changeChanged = nextChange !== changeRevision;
  if (changeChanged) {
    changeRevision = nextChange;
    const preview = element('change-preview'); preview.replaceChildren();
    const change = state.changePreview;
    if (change) {
      const heading = create('div', undefined, 'change-heading');
      heading.append(create('h2', change.title), create('div', `${change.files.length} changed files · saved snapshots`, 'meta')); preview.append(heading);
      if (change.files.length) {
        const files = create('select', undefined, 'change-files'); files.setAttribute('aria-label', 'Changed file');
        for (const file of change.files) { const option = create('option', `${file.kind} · ${file.path}`); option.value = file.path; files.append(option); }
        files.value = change.file?.change.path ?? ''; files.onchange = () => send('previewFile', files.value); preview.append(files);
        const editor = button('Open diff in editor ↗', () => send(change.cumulative ? 'editor-cumulative' : 'editor-file', { ...change.selection, file: change.file?.change.path })); editor.dataset.focusKey = 'open-diff-editor'; preview.append(editor);
      } else preview.append(create('p', 'No code changes at this step.'));
      if (change.output) { const output = create('details'); output.id = 'change-output'; output.open = opened.has(output.id) || !change.files.length; output.append(create('summary', 'Step output'), create('pre', change.output)); preview.append(output); }
    }
  }
  return changeChanged;
}
