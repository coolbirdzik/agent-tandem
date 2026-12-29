// Confirmation and approval dialogs; at most one is open.
import type { ViewState } from '../core/types';
import { createElement as create } from '../ui/foundation/dom';
import { setModalOpen } from '../ui/foundation/modal';
import { element, send } from './context';

export const revertDialog = element<HTMLDialogElement>('revert-preview');
export const checkpointDialog = element<HTMLDialogElement>('checkpoint-preview');
export const approvalDialog = element<HTMLDialogElement>('agent-approval');
export const approvalPrompts = element('agent-approval-prompts');
export const approvalStop = element<HTMLButtonElement>('agent-approval-stop');
export const dialogs = [revertDialog, checkpointDialog, approvalDialog];
export function bindDialogs() {
  revertDialog.oncancel = event => { event.preventDefault(); revertDialog.querySelector<HTMLButtonElement>('.modal-cancel')?.click(); };
  checkpointDialog.oncancel = event => { event.preventDefault(); checkpointDialog.querySelector<HTMLButtonElement>('.modal-cancel')?.click(); };
  approvalDialog.oncancel = event => event.preventDefault();
  approvalStop.onclick = () => send('stopChat');
}
export function renderDialogs(state: ViewState, nextScreen: string, composerHidden: boolean) {
  const activeDialog = approvalPrompts.children.length ? approvalDialog
    : state.revertPreview && nextScreen === 'changes' ? revertDialog
    : state.checkpointPreview && !composerHidden ? checkpointDialog : undefined;
  for (const dialog of dialogs) if (dialog !== activeDialog) setModalOpen(dialog, false);
  if (activeDialog) {
    setModalOpen(activeDialog, true);
    const error = activeDialog.querySelector<HTMLElement>('.confirmation-error');
    if (!state.error) error?.remove();
    else if (error) {
      if (error.textContent !== state.error) error.textContent = state.error;
    } else {
      const alert = create('p', undefined, 'confirmation-error');
      alert.setAttribute('role', 'alert');
      activeDialog.firstElementChild?.after(alert);
      alert.textContent = state.error;
    }
    if (!activeDialog.contains(document.activeElement)) activeDialog.querySelector<HTMLElement>('[autofocus]')?.focus({ preventScroll: true });
  }
}
