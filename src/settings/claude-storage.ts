import type { UsageDashboardState } from '../core/usage-dashboard';
import { createElement as node } from '../ui/foundation/dom';
import { setModalOpen } from '../ui/foundation/modal';
import { el, send, shared } from './context';

let profileId: string | undefined;
const sources = { keychain: 'macOS Keychain', file: 'Local credentials file', none: 'No local credentials' };
const health = { present: 'Credentials present', renewal: 'Access token needs renewal', ended: 'Sign-in ended', missing: 'Sign-in missing' };

function render(result: UsageDashboardState['claudeStorage']) {
  const storage = result?.storage, checking = !result || !!result.busy;
  const details = el('claude-storage-details');
  details.hidden = !storage; details.replaceChildren();
  if (storage) {
    for (const [label, value] of [['Account', storage.email], ['Storage Claude Code uses', sources[storage.source]], ['Local status', health[storage.health]]]) {
      if (value) details.append(node('dt', label), node('dd', value));
    }
  }
  const alternate = el('claude-storage-alternate');
  alternate.hidden = !storage?.hasUnusedEntry;
  alternate.textContent = storage?.hasUnusedEntry
    ? `A separate Keychain entry named claude-code-user also exists.${storage.canRemoveUnusedEntry ? '' : ' Sign in again before removing it.'}` : '';
  const error = el('claude-storage-error');
  error.hidden = !result?.error; error.textContent = result?.error ?? '';
  el('claude-storage-status').textContent = checking ? 'Checking local sign-in storage…' : result?.notice ?? '';
  const busy = checking || !!shared.state?.accountsBusy;
  el<HTMLButtonElement>('claude-storage-check').disabled = busy;
  const remove = el<HTMLButtonElement>('claude-storage-remove');
  remove.hidden = !storage?.canRemoveUnusedEntry; remove.disabled = busy;
  const recover = el<HTMLButtonElement>('claude-storage-recover');
  recover.hidden = !result?.recover; recover.disabled = busy || !!shared.state?.accountSwitchBlocked;
  recover.title = shared.state?.accountSwitchBlocked || (result?.recover ? `Restore ${result.recover.label} in the default Claude Code CLI` : '');
  const login = el<HTMLButtonElement>('claude-storage-login');
  login.hidden = !!result?.recover || (storage?.health !== 'ended' && storage?.health !== 'missing'); login.disabled = busy;
}

export function renderClaudeStorage() {
  if (!el<HTMLDialogElement>('claude-storage-dialog').open) return;
  const result = shared.state?.claudeStorage;
  render(result?.profileId === profileId ? result : undefined);
}

function check(action: 'inspectClaudeStorage' | 'removeClaudeUnusedEntry') {
  render(undefined);
  send('accountAction', { action, ...(profileId ? { id: profileId } : {}) });
}

export function openClaudeStorage(id?: string, label = 'Default Claude Code sign-in') {
  profileId = id;
  el('claude-storage-scope').textContent = label;
  setModalOpen(el<HTMLDialogElement>('claude-storage-dialog'), true);
  check('inspectClaudeStorage');
}

function close() {
  setModalOpen(el<HTMLDialogElement>('claude-storage-dialog'), false);
  const trigger = profileId ? [...document.querySelectorAll<HTMLButtonElement>('[data-claude-storage-profile]')].find(button => button.dataset.claudeStorageProfile === profileId) : el('claude-storage-default');
  trigger?.focus();
}

export function bindClaudeStorage() {
  el('claude-storage-default').onclick = () => openClaudeStorage();
  el('claude-storage-close').onclick = close;
  el('claude-storage-dialog').addEventListener('cancel', event => { event.preventDefault(); close(); });
  el('claude-storage-check').onclick = () => check('inspectClaudeStorage');
  el('claude-storage-remove').onclick = () => check('removeClaudeUnusedEntry');
  el('claude-storage-recover').onclick = () => {
    const id = shared.state?.claudeStorage?.recover?.id;
    if (id) { close(); send('accountAction', { action: 'switch', id, restoreClaudeStorage: true }); }
  };
  el('claude-storage-login').onclick = () => {
    const id = profileId ?? shared.state?.claudeStorage?.reauthProfileId;
    close(); send('accountAction', id ? { action: 'login', id } : { action: 'add', provider: 'Claude' });
  };
}
