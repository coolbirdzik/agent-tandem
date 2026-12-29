// Status bar preferences and their preview.
import { ACCOUNT_PROVIDERS, type AccountProvider, accountProviderName, isAccountProvider, isChatAccount, isKeyAccount } from '../core/account-providers';
import { quotaAccountHoverHtml } from '../core/quota-account-hover';
import { PROVIDER_GLYPHS, quotaGlyphCharacter, quotaStatuses } from '../core/quota-status';
import { type StatusBarField, type StatusBarPreferences, statusBarPreferences } from '../core/status-bar-preferences';
import { providerIcon } from '../ui/atoms/provider-icon';
import { createElement as node } from '../ui/foundation/dom';
import { accountAppIcon } from './account-status';
import { dropdowns, el, hoverContent, send, shared } from './context';

// Agent text colors: '' (quota status), a theme color id, or #RRGGBB from the custom picker.
export const statusBarColorControls = { codexColor: 'codex', claudeColor: 'claude' } as const;
const statusBarColor = (agent: 'codex' | 'claude') => { const select = el<HTMLSelectElement>(`status-bar-${agent}-color`); return select.value === 'custom' ? el<HTMLInputElement>(`status-bar-${agent}-custom`).value : select.value; };
/** CSS for a status bar color value: theme ids map to the webview's --vscode-* variables. */
const statusBarCss = (value: string) => !value ? '' : value.startsWith('#') ? value : `var(--vscode-${value.replace('.', '-')})`;
function commitStatusBarApps() {
  const apps = selectedStatusBarApps();
  el<HTMLSelectElement>('status-bar-providers').value = 'custom';
  updateCustomAppsOptionLabel(apps);
  renderStatusBarPreview();
  send('preferences', { statusBar: { providers: 'custom', apps } });
}
function updateCustomAppsOptionLabel(apps: AccountProvider[]) {
  const option = document.getElementById('status-bar-custom-option');
  if (option) option.textContent = apps.length ? apps.map(accountProviderName).join(' · ') : 'Antigravity';
}
const statusBarAppsContainer = document.getElementById('status-bar-apps');
let draggedAppChip: HTMLElement | null = null;
function selectedStatusBarApps(): AccountProvider[] {
  return [...document.querySelectorAll<HTMLInputElement>('#status-bar-apps [data-status-app]:checked')].map(input => input.dataset.statusApp as AccountProvider);
}
export function syncStatusBarAppCheckboxes(mode: StatusBarPreferences['providers'], customApps: AccountProvider[] = ['Codex', 'Claude']) {
  const activeApps: AccountProvider[] = mode === 'custom' ? customApps
    : mode === 'both' ? ['Codex', 'Claude']
      : mode === 'claude' ? ['Claude']
        : mode === 'codex' ? ['Codex']
          : [shared.state?.activeProvider ?? 'Codex'];
  updateCustomAppsOptionLabel(mode === 'custom' ? customApps : activeApps);
  if (statusBarAppsContainer) {
    const ordered = [...activeApps, ...ACCOUNT_PROVIDERS.filter(app => !activeApps.includes(app))];
    for (const app of ordered) {
      const chip = statusBarAppsContainer.querySelector<HTMLElement>(`[data-status-app-item="${app}"]`);
      if (chip) statusBarAppsContainer.append(chip);
    }
  }
  document.querySelectorAll<HTMLInputElement>('[data-status-app]').forEach(input => {
    input.checked = activeApps.includes(input.dataset.statusApp as AccountProvider);
  });
}
function selectedStatusBarFields(): StatusBarField[] {
  const selected = [...document.querySelectorAll<HTMLInputElement>('[data-status-field]:checked')].map(input => input.dataset.statusField as StatusBarField);
  // Preserve custom field ordering configured in VS Code settings.
  const previous = shared.state?.preferences.statusBar?.fields ?? [];
  return [...previous.filter(field => selected.includes(field)), ...selected.filter(field => !previous.includes(field))];
}
function renderStatusBarHover(target: Element) {
  const provider = target.getAttribute('data-hover-hint');
  if (!isAccountProvider(provider)) return undefined;
  const content = node('div', undefined, 'quota-account-hover');
  const accounts = { ...shared.state?.desktopAccounts, ...shared.state?.accounts };
  // Only the shared template emits icon syntax. Account strings are already HTML-escaped.
  content.innerHTML = quotaAccountHoverHtml(provider, { ...(shared.state ?? {}), accounts }, 'webview').replace(/\$\(([\w-]+)(~spin)?\)/g, (reference, name: string, spin?: string) => {
    const glyph = quotaGlyphCharacter(reference);
    if (glyph) return `<span class="quota-window-badge" role="img" aria-label="${name.slice(name.lastIndexOf('-') + 1)}">${glyph}</span>`;
    return `<span class="codicon codicon-${name}${spin ? ' codicon-modifier-spin' : ''}" aria-hidden="true"></span>`;
  });
  const avatar = accountAppIcon(provider);
  avatar.classList.add('quota-hover-avatar');
  content.querySelector('.quota-hover-avatar')?.replaceWith(avatar);
  return content;
}
export function renderStatusBarPreview() {
  const enabled = el<HTMLInputElement>('show-status-quota').checked, root = el('status-bar-preview'); root.replaceChildren();
  const iconsOnly = el<HTMLSelectElement>('status-bar-style').value === 'icons';
  document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.status-bar-controls select, .status-bar-controls input:not(#show-status-quota)').forEach(input => { input.disabled = !enabled || (iconsOnly && (input.dataset.statusField !== undefined || input.id === 'status-bar-windows')); });
  dropdowns.sync();
  if (!enabled) { root.append(node('span', 'Status bar hidden', 'muted')); return; }
  const preferences = statusBarPreferences({ providers: el<HTMLSelectElement>('status-bar-providers').value as StatusBarPreferences['providers'], apps: selectedStatusBarApps(), fields: selectedStatusBarFields(), quotaWindows: el<HTMLSelectElement>('status-bar-windows').value as StatusBarPreferences['quotaWindows'], style: el<HTMLSelectElement>('status-bar-style').value as StatusBarPreferences['style'], codexColor: statusBarColor('codex'), claudeColor: statusBarColor('claude') });
  const accounts = { ...shared.state?.desktopAccounts, ...shared.state?.accounts };
  const items = quotaStatuses({ accounts, managedAccounts: shared.state?.managedAccounts, composeProvider: shared.state?.activeProvider }, preferences);
  if (!items.length) { root.append(node('span', 'No apps selected', 'muted')); return; }
  for (const value of items) {
    const item = node('span', undefined, 'status-bar-preview-item');
    const icon = isChatAccount(value.provider) || value.provider === 'Claude Desktop'
      ? providerIcon(value.provider === 'Codex' ? 'Codex' : 'Claude')
      : value.provider === 'Antigravity' ? node('span', String.fromCodePoint(PROVIDER_GLYPHS.gemini), 'status-bar-glyph')
      : isKeyAccount(value.provider) ? node('span', String.fromCodePoint(PROVIDER_GLYPHS.kimi), 'status-bar-glyph')
      : node('span', undefined, `codicon codicon-${value.icon}`);
    icon.setAttribute('aria-hidden', 'true'); item.append(icon);
    item.dataset.hoverHint = value.provider; item.tabIndex = 0;
    const custom = value.provider === 'Claude' || value.provider === 'Claude Desktop' ? preferences.claudeColor : value.provider === 'Codex' ? preferences.codexColor : '';
    const brandColor = value.provider === 'Claude' || value.provider === 'Claude Desktop' ? 'charts.orange' : value.provider === 'Antigravity' ? 'charts.blue' : undefined;
    item.style.color = custom ? statusBarCss(custom) : brandColor ? statusBarCss(brandColor) : value.tone === 'healthy' ? statusBarCss('charts.green') : value.tone === 'loading' ? statusBarCss('charts.blue') : '';
    for (const part of value.label.split(/(\$\([\w-]+\))/).filter(Boolean)) {
      const glyph = quotaGlyphCharacter(part), codicon = /^\$\(([\w-]+)\)$/.exec(part)?.[1];
      if (glyph) item.append(node('span', glyph, 'status-bar-glyph'));
      else if (codicon) { const icon = node('span', undefined, `codicon codicon-${codicon}`); icon.setAttribute('aria-hidden', 'true'); item.append(icon); }
      else item.append(document.createTextNode(part));
    }
    item.setAttribute('role', 'img'); item.setAttribute('aria-label', value.tooltip); root.append(item);
  }
}

/** Attach this section's controls. The page calls it once at startup. */
export function bindPreferences() {
  hoverContent.render = renderStatusBarHover;
  el<HTMLInputElement>('show-status-quota').onchange = () => { renderStatusBarPreview(); send('preferences', { showQuotaInStatusBar: el<HTMLInputElement>('show-status-quota').checked }); };
  el<HTMLSelectElement>('claude-conversation-target').onchange = () => send('preferences', { claudeConversationTarget: el<HTMLSelectElement>('claude-conversation-target').value });
  for (const [key, agent] of Object.entries(statusBarColorControls)) {
    const select = el<HTMLSelectElement>(`status-bar-${agent}-color`), custom = el<HTMLInputElement>(`status-bar-${agent}-custom`);
    // The picker's input event only previews; change (picker closed) saves once.
    const save = () => { custom.hidden = select.value !== 'custom'; renderStatusBarPreview(); send('preferences', { statusBar: { [key]: statusBarColor(agent) } }); };
    select.onchange = save; custom.onchange = save; custom.oninput = () => renderStatusBarPreview();
  }
  for (const [id, key] of [['status-bar-providers', 'providers'], ['status-bar-windows', 'quotaWindows'], ['status-bar-alignment', 'alignment'], ['status-bar-style', 'style']]) {
    el<HTMLSelectElement>(id!).onchange = () => {
      if (key === 'providers') {
        const mode = el<HTMLSelectElement>('status-bar-providers').value as StatusBarPreferences['providers'];
        syncStatusBarAppCheckboxes(mode, shared.state?.preferences.statusBar?.apps ?? ['Codex', 'Claude']);
        if (mode === 'custom') { commitStatusBarApps(); return; }
      }
      renderStatusBarPreview();
      send('preferences', { statusBar: { [key!]: el<HTMLSelectElement>(id!).value } });
    };
  }
  statusBarAppsContainer?.querySelectorAll<HTMLElement>('[data-status-app-item]').forEach(chip => {
    chip.addEventListener('dragstart', event => {
      draggedAppChip = chip;
      chip.classList.add('dragging');
      event.dataTransfer?.setData('text/plain', chip.dataset.statusAppItem || '');
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    });
    chip.addEventListener('dragover', event => {
      if (!draggedAppChip || draggedAppChip === chip) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      const rect = chip.getBoundingClientRect();
      const after = event.clientX > rect.left + rect.width / 2;
      statusBarAppsContainer.insertBefore(draggedAppChip, after ? chip.nextSibling : chip);
      chip.classList.add('drag-over');
    });
    chip.addEventListener('dragleave', () => chip.classList.remove('drag-over'));
    chip.addEventListener('drop', event => {
      event.preventDefault();
      chip.classList.remove('drag-over');
    });
    chip.addEventListener('dragend', () => {
      chip.classList.remove('dragging');
      statusBarAppsContainer.querySelectorAll('.drag-over').forEach(node => node.classList.remove('drag-over'));
      if (draggedAppChip) {
        draggedAppChip = null;
        commitStatusBarApps();
      }
    });
  });
  document.querySelectorAll<HTMLInputElement>('[data-status-app]').forEach(input => {
    input.onchange = () => commitStatusBarApps();
  });
  document.querySelectorAll<HTMLInputElement>('[data-status-field]').forEach(input => {
    input.onchange = () => { renderStatusBarPreview(); send('preferences', { statusBar: { fields: selectedStatusBarFields() } }); };
  });
}
