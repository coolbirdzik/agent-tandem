import * as vscode from 'vscode';
import type { ViewState } from '../core/types';
import { quotaStatuses } from '../core/quota-status';
import { STATUS_BAR_CONFIGURATION, statusBarPreferences, type StatusBarPreferences } from '../core/status-bar-preferences';
import { ACCOUNT_PROVIDERS, accountProviderName, type AccountProvider } from '../core/account-providers';
import type { ProviderAccountStatus } from '../providers/account-status';
import type { UsageDashboardState } from '../core/usage-dashboard';
import { quotaAccountHover } from './quota-account-hover';

export function readStatusBarPreferences(config: vscode.WorkspaceConfiguration): StatusBarPreferences {
  return statusBarPreferences(Object.fromEntries(Object.entries(STATUS_BAR_CONFIGURATION).map(([key, setting]) => [key, config.get(setting)])));
}

export class QuotaStatusBar implements vscode.Disposable {
  constructor(private refreshSaved?: () => Promise<void>) {}
  private items = new Map<AccountProvider, vscode.StatusBarItem>();
  private rendered = new Map<AccountProvider, string>();
  private visible = new Set<AccountProvider>();
  private hide(provider: AccountProvider, item: vscode.StatusBarItem) {
    if (this.visible.delete(provider)) item.hide();
  }
  private alignment?: StatusBarPreferences['alignment'];
  private orderKey = '';
  update(state: ViewState, dashboard?: UsageDashboardState, desktopAccounts?: Partial<Record<AccountProvider, ProviderAccountStatus>>) {
    const config = vscode.workspace.getConfiguration('agentTandem'), preferences = readStatusBarPreferences(config);
    if (!config.get('showQuotaInStatusBar', true)) { for (const [provider, item] of this.items) this.hide(provider, item); return; }
    const accounts: Partial<Record<AccountProvider, ProviderAccountStatus>> = { ...desktopAccounts, ...state.accounts };
    const values = quotaStatuses({ ...state, accounts, managedAccounts: dashboard?.managedAccounts }, preferences);
    const nextOrder = values.map(value => value.provider).join('|');
    const orderChanged = preferences.providers === 'custom' && !!this.orderKey && this.orderKey !== nextOrder;
    if (this.alignment !== preferences.alignment || orderChanged) {
      this.dispose(); this.alignment = preferences.alignment;
    }
    this.orderKey = nextOrder;
    const ensureItem = (provider: AccountProvider, orderIndex: number) => {
      const existing = this.items.get(provider);
      if (existing) return existing;
      const index = preferences.providers === 'custom' ? orderIndex : Math.max(0, ACCOUNT_PROVIDERS.indexOf(provider));
      const id = provider.toLowerCase().replace(/\s+/g, '-');
      const item = vscode.window.createStatusBarItem(`agentTandem.quota.${id}`, preferences.alignment === 'left' ? vscode.StatusBarAlignment.Left : vscode.StatusBarAlignment.Right, 25 - index);
      item.name = `AgentTandem ${accountProviderName(provider)} quota`;
      item.command = { command: 'agentTandem.quickAccounts', title: 'Quota & quick account switch', arguments: [provider] };
      this.items.set(provider, item);
      // Optional proposed API. Stable/marketplace builds retain the cached tooltip
      // and the regular background refresh when hover callbacks are unavailable.
      if (this.refreshSaved && 'tooltip2' in item) {
        try {
          (item as vscode.StatusBarItem & { tooltip2: (token: vscode.CancellationToken) => Promise<vscode.MarkdownString | string | undefined> }).tooltip2 = async token => {
            // Show the cached hover immediately; a slow refresh must not delay it. Fresh data replaces the tooltip on the next update.
            if (!token.isCancellationRequested) void this.refreshSaved!().catch(() => undefined);
            return item.tooltip;
          };
        } catch { /* Proposal not enabled in this host. */ }
      }
      return item;
    };
    for (const [provider, item] of this.items) if (!values.some(value => value.provider === provider)) this.hide(provider, item);
    for (const [orderIndex, value] of values.entries()) {
      const item = ensureItem(value.provider, orderIndex);
      const hover = quotaAccountHover(value.provider, { ...dashboard, accounts });
      const signature = JSON.stringify([value, hover.value, preferences.codexColor, preferences.claudeColor]);
      const show = !this.visible.has(value.provider);
      if (this.rendered.get(value.provider) === signature) {
        if (show) { item.show(); this.visible.add(value.provider); }
        continue;
      }
      this.rendered.set(value.provider, signature);
      if (item.text !== value.text) item.text = value.text;
      if ((item.tooltip as vscode.MarkdownString | undefined)?.value !== hover.value) item.tooltip = hover;
      const alert = value.tone === 'exhausted' ? 'error' : value.tone === 'warning' ? 'warning' : undefined;
      const background = alert ? `statusBarItem.${alert}Background` : undefined;
      if (item.backgroundColor?.id !== background) item.backgroundColor = background ? new vscode.ThemeColor(background) : undefined;
      // A chosen agent color replaces the default agent/quota color; low quota alerts still win so they stay readable.
      const custom = value.provider === 'Claude' || value.provider === 'Claude Desktop' ? preferences.claudeColor : value.provider === 'Codex' ? preferences.codexColor : '';
      const brandColor = value.provider === 'Claude' || value.provider === 'Claude Desktop' ? 'charts.orange' : value.provider === 'Antigravity' ? 'charts.blue' : undefined;
      const color = !alert && custom ? custom : alert ? `statusBarItem.${alert}Foreground` : brandColor ?? (value.tone === 'healthy' ? 'charts.green' : value.tone === 'loading' ? 'charts.blue' : 'statusBar.foreground');
      if ((typeof item.color === 'string' ? item.color : item.color?.id) !== color) item.color = color.startsWith('#') ? color : new vscode.ThemeColor(color);
      if (item.accessibilityInformation?.label !== value.tooltip) item.accessibilityInformation = { label: value.tooltip };
      if (show) { item.show(); this.visible.add(value.provider); }
    }
  }
  dispose() { for (const item of this.items.values()) item.dispose(); this.items.clear(); this.rendered.clear(); this.visible.clear(); this.alignment = undefined; }
}
