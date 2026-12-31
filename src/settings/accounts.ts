// Saved accounts, connecting an account and the switch log.
import { ACCOUNT_PROVIDERS, type AccountProvider, accountProviderDetail, accountProviderName, isChatAccount, isKeyAccount } from '../core/account-providers';
import { claudeSignInWindow } from '../core/claude-sign-in-window';
import { quotaPace, quotaTicks } from '../core/quota-pace';
import { quotaWindowText } from '../core/quota-windows';
import type { UsageProvider } from '../core/usage-dashboard';
import { createElement as node } from '../ui/foundation/dom';
import { formatNumber as number } from '../ui/foundation/format';
import { setModalOpen } from '../ui/foundation/modal';
import { bankedResetPopover } from '../ui/molecules/banked-reset-popover';
import { accountAppIcon, claudeResetControls, codexResetControls, renderAccountHeading } from './account-status';
import { openClaudeStorage } from './claude-storage';
import { dropdowns, el, send, shared } from './context';

let observedSwitchId: string | undefined;
function showSwitchDialog() {
  const dialog = el<HTMLDialogElement>('account-switch-dialog');
  if (!dialog.open) { if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); }
}
function hideSwitchDialog() {
  const dialog = el<HTMLDialogElement>('account-switch-dialog');
  if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
  el('account-switch-view').focus();
}
export function accountConnection(open: boolean) {
  const connection = el<HTMLDialogElement>('account-connection');
  dropdowns.close();
  setModalOpen(connection, open); el('account-connect').setAttribute('aria-expanded', String(open));
  if (open) {
    el('account-connection-error').hidden = true;
    const provider = el<HTMLSelectElement>('account-provider');
    if (shared.accountPlatform) provider.value = shared.accountPlatform;
    renderAccountConnection(); dropdowns.focus(provider);
  } else { shared.accountConnectionPending = false; el('account-connect').focus(); }
}
let accountConnectionBackdropPress = false;
function renderAccountConnection() {
  const provider = el<HTMLSelectElement>('account-provider').value as AccountProvider;
  el('account-add').textContent = isChatAccount(provider) ? 'Sign in' : isKeyAccount(provider) ? 'Enter API key' : `Open ${provider}`;
  el('account-connection-detail').textContent = provider === 'Kimi Code' ? 'Enter the API key of your Kimi Code plan to see its 5-hour, weekly and monthly quota. The key is saved on this computer.' : provider === 'Kimi Platform' ? 'Enter an API key from the official Kimi Platform (pay as you go) to see its balance. The key is saved on this computer.' : isChatAccount(provider) ? 'Sign in in a separate CLI profile, or save the account you already use.' : provider === 'Claude Desktop' ? 'Sign in in Claude Desktop, quit it (including its tray icon), then save its current sign-in here. Quota stays in the app.' : provider === 'Antigravity' ? 'Sign in in Antigravity, then save its current sign-in here. Active quota is read via the official agy CLI; close all Antigravity windows and CLI sessions before switching.' : `Sign in in ${provider}, then save its current sign-in here. Quota stays in the app.`;
  el('account-import').title = isChatAccount(provider) ? 'Import native CLI account JSON' : provider === 'Claude Desktop' ? 'Claude Desktop sign-ins are saved from the app, not imported' : 'Import an AgentTandem desktop sign-in JSON';
  // Claude Desktop saves a whole profile folder bound to this computer, never a JSON file.
  el<HTMLButtonElement>('account-import').hidden = provider === 'Claude Desktop' || isKeyAccount(provider);
  el<HTMLButtonElement>('account-save').hidden = isKeyAccount(provider);
  dropdowns.sync();
}
export function renderManagedAccounts() {
  const root = el('managed-account-list'); root.replaceChildren();
  const busy = !!shared.state?.accountsBusy;
  const storage = el<HTMLButtonElement>('claude-storage-default');
  storage.hidden = !shared.state?.claudeKeychainAvailable || (!!shared.accountPlatform && shared.accountPlatform !== 'Claude');
  storage.disabled = busy;
  el('account-connection').setAttribute('aria-busy', String(busy));
  el('account-connection-status').textContent = busy ? 'Updating accounts…' : '';
  for (const id of ['accounts-refresh', 'account-add', 'account-save', 'account-import', 'account-provider', 'account-connect']) el<HTMLButtonElement>(id).disabled = busy;
  // Background passes run often and can take a minute. Only a requested refresh blocks another one.
  const renewing = shared.state?.accountsRenewing, refreshing = !!shared.state?.accountsRefreshing || !!renewing;
  el<HTMLButtonElement>('accounts-refresh').disabled = busy || !!renewing;
  el('accounts-refresh').querySelector('.codicon')?.classList.toggle('codicon-modifier-spin', renewing === 'all');
  el('managed-accounts').setAttribute('aria-busy', String(busy || refreshing)); renderAccountConnection();
  el('accounts-notice').textContent = busy ? 'Updating accounts…' : refreshing ? 'Refreshing sign-ins and quota…' : shared.state?.accountsError ? '' : shared.state?.accountSwitchBlocked || shared.state?.accountsNotice || '';
  el('accounts-error').hidden = !shared.state?.accountsError; el('accounts-error').textContent = shared.state?.accountsError || '';
  const all = shared.state?.managedAccounts ?? [], platforms = el('account-platforms'); platforms.replaceChildren();
  for (const provider of ['', ...ACCOUNT_PROVIDERS] as const) {
    const button = node('button', undefined, 'account-platform'); button.setAttribute('aria-pressed', String(shared.accountPlatform === provider));
    if (provider) button.append(accountAppIcon(provider)); else { const icon = node('span', undefined, 'codicon codicon-apps'); icon.setAttribute('aria-hidden', 'true'); button.append(icon); }
    button.append(node('span', provider ? accountProviderName(provider) : 'All apps'), node('small', String(all.filter(row => !provider || row.provider === provider).length)));
    button.onclick = () => { shared.accountPlatform = provider; renderManagedAccounts(); if (el<HTMLDialogElement>('account-connection').open && provider) { el<HTMLSelectElement>('account-provider').value = provider; renderAccountConnection(); } };
    platforms.append(button);
  }
  const search = el<HTMLInputElement>('account-search').value.trim().toLowerCase();
  const profiles = all.filter(row => (!shared.accountPlatform || row.provider === shared.accountPlatform) && (!search || [row.label, row.provider, row.identity?.email, row.status?.account?.email, row.identity?.plan].join(' ').toLowerCase().includes(search))).sort((a, b) => Number(!!b.active) - Number(!!a.active) || a.provider.localeCompare(b.provider) || a.label.localeCompare(b.label));
  el('account-count').textContent = `${profiles.length}${profiles.length !== all.length ? ` / ${all.length}` : ''}`;
  if (!profiles.length) {
    const empty = node('div', undefined, 'account-empty'); empty.append(node('span', undefined, 'codicon codicon-account'), node('h3', all.length ? 'No matching accounts' : 'Keep your accounts together'), node('p', all.length ? 'Try another app or search.' : 'Add a sign-in or save the account already open in your CLI or editor.', 'muted'));
    const add = node('button', all.length ? 'Clear filters' : 'Add your first account', 'quiet'); add.disabled = busy; add.onclick = () => { if (all.length) { shared.accountPlatform = ''; el<HTMLInputElement>('account-search').value = ''; renderManagedAccounts(); } else accountConnection(true); }; empty.append(add); root.append(empty); return;
  }
  for (const profile of profiles) {
    const item = node('article', undefined, 'managed-account'); item.dataset.active = String(!!profile.active); item.dataset.provider = profile.provider;
    const identity = profile.status?.account || profile.identity;
    const statusText = profile.active ? 'Active' : profile.status?.status === 'error' ? 'Needs attention' : identity?.signedIn ? 'Saved' : 'Not signed in';
    const heading = renderAccountHeading(profile.provider, identity, profile.label, { text: statusText, state: profile.active ? 'active' : profile.status?.status === 'error' ? 'error' : 'saved' });
    item.append(heading);
    const windows = node('div', undefined, 'managed-account-quota');
    for (const window of profile.status?.quota?.windows ?? []) {
      const row = node('div'), label = node('span', `${quotaWindowText(window.label)} · ${Math.round((100 - window.usedPercent) * 10) / 10}% left`), meter = node('progress'); meter.max = 100; meter.value = Math.max(0, 100 - window.usedPercent); meter.setAttribute('aria-label', `${profile.label} ${window.label} quota remaining`);
      if (window.resetsAt) label.title = `Resets ${new Date(window.resetsAt).toLocaleString()}`;
      row.append(label, meter);
      const tick = (isChatAccount(profile.provider) || profile.provider === 'Antigravity') ? quotaTicks(profile.provider as UsageProvider, profile.status).find(t => t.windowId === window.id) : undefined;
      if (isChatAccount(profile.provider)) {
        const rate = tick ? quotaPace(shared.state?.quotaTicks ?? [], tick).percentPerHour : undefined;
        const percentPerHour = rate !== undefined && Number.isFinite(rate) ? rate : 0;
        row.append(node('small', `${number(Math.round(percentPerHour * 10) / 10)}% / hour`, 'muted'));
      }
      windows.append(row);
    }
    if (isKeyAccount(profile.provider) && profile.status?.quota?.credits) windows.append(node('p', profile.status.quota.credits));
    { const banked = bankedResetPopover(profile.status?.quota?.bankedResets); if (banked) windows.append(banked); }
    // Cached quota must not hide why a refresh failed.
    if (windows.children.length && profile.status?.status === 'error' && profile.status.error) windows.append(node('p', profile.status.error, 'account-error'));
    const reset = profile.active && codexResetControls(profile.provider, profile.status); if (reset) windows.append(reset);
    if (!windows.children.length) windows.append(node('p', profile.status?.error || (isKeyAccount(profile.provider) ? profile.status?.quota?.detail || 'Refresh to check this API key' : isChatAccount(profile.provider) ? profile.status?.quota?.detail || 'Refresh to check sign-in and quota' : profile.provider === 'Antigravity' ? profile.status?.quota?.detail || (profile.active ? 'Refresh to check Antigravity quota via agy CLI' : 'Quota cached when active · switch to refresh') : profile.provider === 'Cursor' ? profile.status?.quota?.detail || (profile.active ? 'Refresh to check Cursor quota' : 'Quota cached when active · switch to refresh') : 'Sign-in saved locally · quota in app'), 'muted'));
    const limitResets = profile.active && claudeResetControls(profile.provider, profile.status); if (limitResets) windows.append(limitResets);
    item.append(windows);
    const deadline = signInDeadline(profile.signInExpiresAt); if (deadline) item.append(deadline);
    const actions = node('div', undefined, 'actions'), keyed = isKeyAccount(profile.provider);
    for (const [action, label] of [['switch', profile.active ? 'Active' : keyed ? 'Show in status bar' : 'Switch account'], ['refreshAccount', 'Refresh'], [isChatAccount(profile.provider) || keyed ? 'login' : 'open', keyed ? 'Update key' : isChatAccount(profile.provider) ? 'Sign in' : 'Open app'], ['rename', 'Rename'], ['remove', 'Remove']]) {
      const switching = action === 'switch' && shared.state?.accountSwitch?.status === 'running' && shared.state.accountSwitch.profileId === profile.id;
      const renewingRow = action === 'refreshAccount' && renewing === profile.id;
      const button = node('button', switching ? 'Switching…' : renewingRow ? 'Refreshing…' : label, action === 'switch' ? '' : 'quiet'); button.disabled = busy || (action === 'switch' && (!!profile.active || !!shared.state?.accountSwitchBlocked)) || (action === 'refreshAccount' && !!renewing);
      if (action === 'refreshAccount') button.title = keyed ? 'Read quota with this API key' : profile.active ? (profile.provider === 'Antigravity' ? 'Refresh active Antigravity quota via agy CLI' : profile.provider === 'Cursor' ? 'Refresh active Cursor quota' : 'Read this account from the active CLI sign-in') : isChatAccount(profile.provider) ? 'Renew this saved sign-in now and refresh its quota' : profile.provider === 'Antigravity' ? 'Check this saved sign-in locally (inactive accounts are never polled)' : 'Check this saved sign-in';
      if (switching || renewingRow) { const spinner = node('span', undefined, 'codicon codicon-loading account-switch-spinner'); spinner.setAttribute('aria-hidden', 'true'); button.prepend(spinner); }
      button.onclick = () => send('accountAction', { action, id: profile.id });
      if (action === 'switch') button.title = shared.state?.accountSwitchBlocked || (keyed ? 'Show this API key in the status bar' : isChatAccount(profile.provider) ? 'Updates the default native CLI sign-in' : profile.provider === 'Claude Desktop' ? 'Quit Claude Desktop (including its tray icon), switch, then reopen' : profile.provider === 'Antigravity' ? 'Close all Antigravity windows and CLI sessions, switch, then reopen' : 'Close all app windows, switch, then reopen');
      if (action === 'remove') button.classList.add('account-remove');
      actions.append(button);
    }
    if (profile.provider === 'Claude' && shared.state?.claudeKeychainAvailable) {
      const storage = node('button', 'Sign-in storage', 'quiet'); storage.disabled = busy;
      storage.dataset.claudeStorageProfile = profile.id; storage.setAttribute('aria-haspopup', 'dialog');
      storage.onclick = () => openClaudeStorage(profile.id, profile.label);
      actions.insertBefore(storage, actions.querySelector('.account-remove'));
    }
    item.append(actions); const footer = node('small', profile.status?.updatedAt ? `${profile.status.quotaCached ? 'Cached quota' : 'Checked'} ${new Date(profile.status.updatedAt).toLocaleString()}` : accountProviderDetail(profile.provider), 'account-checked muted'); item.append(footer); root.append(item);
  }
}
function signInDeadline(expiresAt?: number) {
  if (!expiresAt) return;
  const { stage, earliest, latest } = claudeSignInWindow(expiresAt), days = Math.floor((earliest - Date.now()) / 86400000);
  const first = new Date(earliest).toLocaleDateString(), date = new Date(latest).toLocaleDateString();
  const line = node('small', stage === 'expired' ? `Sign-in expired ${date}. Sign in again to keep this account.`
    : stage === 'ending' ? `Sign-in can end any time now, by ${date}. Sign in again to keep this account.`
      : `Sign-in ends between ${first} and ${date} · ${days < 1 ? 'less than a day' : `${days} day${days === 1 ? '' : 's'}`} left`, 'account-deadline muted');
  line.dataset.level = stage === 'expired' ? 'expired' : stage === 'ok' ? 'ok' : 'low';
  line.title = 'Set when you signed in. Refreshing renews the access token but cannot extend it; Sign in again before the first date. Each computer needs its own sign-in.';
  return line;
}
export function renderAccountSwitch() {
  const operation = shared.state?.accountSwitch; el('account-switch-view').hidden = !operation;
  if (!operation) return;
  const running = operation.status === 'running';
  el('account-switch-view').textContent = running ? 'View switch progress' : 'View switch log';
  const title = operation.status === 'success' ? 'Account switched' : running ? 'Switching account' : operation.outcome === 'switched' ? 'Switched · refresh failed' : 'Switch failed';
  el('account-switch-title').textContent = title;
  el('account-switch-target').textContent = [operation.provider && accountProviderName(operation.provider), operation.label].filter(Boolean).join(' · ');
  el('account-switch-icon').className = `codicon codicon-${running ? 'loading account-switch-spinner' : operation.status === 'success' ? 'check' : 'error'}`;
  el('account-switch-dialog').dataset.status = operation.status;
  el('account-switch-result').textContent = running ? operation.logs.at(-1)?.message || 'Preparing account switch.' : operation.status === 'success' ? operation.notice || 'The default native sign-in has changed.' : operation.outcome === 'restored' ? 'Your previous sign-in was restored.' : operation.outcome === 'notChanged' ? 'The native sign-in was not changed.' : operation.outcome === 'switched' ? 'The sign-in changed. Refresh accounts to update the dashboard.' : operation.outcome === 'recoveryRequired' ? 'Restore failed. Sign in again in the native app.' : 'Check the native sign-in before retrying.';
  el('account-switch-error').hidden = !operation.error; el('account-switch-error').textContent = operation.error || '';
  const log = el('account-switch-log'), wasAtBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 28;
  log.replaceChildren();
  for (const entry of operation.logs) {
    const row = node('li'), at = node('time', new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })); at.dateTime = new Date(entry.at).toISOString(); row.dataset.level = entry.level;
    const glyph = node('span', undefined, `codicon codicon-${entry.level === 'success' ? 'check' : entry.level === 'error' ? 'error' : 'circle-small-filled'}`); glyph.setAttribute('aria-hidden', 'true'); row.append(at, glyph, node('span', entry.message)); log.append(row);
  }
  if (wasAtBottom) log.scrollTop = log.scrollHeight;
  el('account-switch-duration').textContent = operation.finishedAt ? `Finished in ${Math.max(0.1, (operation.finishedAt - operation.startedAt) / 1000).toFixed(1)}s` : 'You can hide this window while the switch continues.';
  el('account-switch-close').textContent = running ? 'Hide' : 'Close';
  el('account-switch-login').hidden = !(operation.status === 'error' && operation.signInNeeded);
  // A chat-provider switch only reaches the editor extension after it restarts.
  el('account-switch-reload').hidden = !(operation.status === 'success' && operation.provider && isChatAccount(operation.provider));
  if (operation.id !== observedSwitchId) { observedSwitchId = operation.id; if (running) showSwitchDialog(); }
}

/** Attach this section's controls. The page calls it once at startup. */
export function bindAccounts() {
  el('accounts-refresh').onclick = () => send('accountAction', { action: 'refresh', force: true });
  el('account-switch-view').onclick = showSwitchDialog;
  el('account-switch-close').onclick = hideSwitchDialog;
  el('account-switch-login').onclick = () => { const id = shared.state?.accountSwitch?.profileId; hideSwitchDialog(); if (id) send('accountAction', { action: 'login', id }); };
  el('account-switch-reload').onclick = () => { hideSwitchDialog(); send('reloadAfterSwitch'); };
  el('account-switch-dialog').addEventListener('cancel', event => { event.preventDefault(); hideSwitchDialog(); });
  el('account-connect').onclick = () => accountConnection(true);
  el('account-connect-close').onclick = () => accountConnection(false);
  el('account-connection').addEventListener('cancel', event => { event.preventDefault(); accountConnection(false); });
  el('account-connection').addEventListener('mousedown', event => { accountConnectionBackdropPress = event.target === event.currentTarget; });
  el('account-connection').addEventListener('click', event => { if (accountConnectionBackdropPress && event.target === event.currentTarget) accountConnection(false); accountConnectionBackdropPress = false; });
  el('account-provider').onchange = renderAccountConnection;
  el('account-search').oninput = renderManagedAccounts;
  for (const [id, action] of [['account-add', 'add'], ['account-save', 'importCurrent'], ['account-import', 'importFile']]) el(id!).onclick = () => {
    shared.accountConnectionPending = true; el('account-connection-error').hidden = true;
    send('accountAction', { action, provider: el<HTMLSelectElement>('account-provider').value });
  };
}
