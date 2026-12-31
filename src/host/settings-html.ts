import type { PanelResources } from './panel-html';
const attribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const statusBarColorOptions = `<option value="">Quota status (default)</option>
  <option value="statusBar.foreground">Status bar text</option>
  <option value="charts.blue">Blue</option>
  <option value="charts.green">Green</option>
  <option value="charts.orange">Orange</option>
  <option value="charts.purple">Purple</option>
  <option value="charts.red">Red</option>
  <option value="charts.yellow">Yellow</option>
  <option value="custom">Custom…</option>`;
export function settingsHtml(resources: PanelResources) {
  const r = Object.fromEntries(Object.entries(resources).map(([key, value]) => [key, attribute(value)])) as unknown as PanelResources;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${r.cspSource}; font-src ${r.cspSource}; style-src ${r.cspSource}; script-src 'nonce-${r.nonce}';"><title>AgentTandem Dashboard</title><link rel="stylesheet" href="${r.icons}"><link rel="stylesheet" href="${r.style}"></head><body data-codex-icon="${r.codex}" data-claude-icon="${r.claude}">
  <aside id="settings-sidebar" class="settings-sidebar" aria-label="Agent Tandem navigation">
    <header class="settings-header"><button id="sidebar-toggle" type="button" class="quiet" aria-label="Hide tab labels" title="Hide tab labels" aria-expanded="true" aria-controls="settings-pages"><span class="codicon codicon-fold" aria-hidden="true"></span></button></header>
    <nav id="settings-pages" class="settings-pages tandem-segments" aria-label="Dashboard pages"><button data-page="dashboard" aria-label="Dashboard" aria-pressed="true"><span class="codicon codicon-dashboard" aria-hidden="true"></span><span class="settings-page-title">Dashboard</span></button><button data-page="accounts" aria-label="Accounts" aria-pressed="false"><span class="codicon codicon-account" aria-hidden="true"></span><span class="settings-page-title">Accounts</span></button><button data-page="clis" aria-label="CLIs" aria-pressed="false"><span class="codicon codicon-terminal" aria-hidden="true"></span><span class="settings-page-title">CLIs</span></button><button data-page="preferences" aria-label="Preferences" aria-pressed="false"><span class="codicon codicon-settings-gear" aria-hidden="true"></span><span class="settings-page-title">Preferences</span></button><button data-page="storage" aria-label="Storage" aria-pressed="false"><span class="codicon codicon-database" aria-hidden="true"></span><span class="settings-page-title">Storage</span></button></nav>
  </aside>
  <main><section id="dashboard"><div class="page-heading"><div><h1>Dashboard<span id="selection-caption" class="selection-caption"></span></h1></div><div class="dashboard-meta"><div id="dashboard-status" class="dashboard-status" role="status" aria-live="polite"></div><button id="refresh" class="quiet dashboard-refresh" title="Refresh usage and quota"><span class="codicon codicon-refresh" aria-hidden="true"></span>Refresh</button></div></div>
  <div id="dashboard-error" class="dashboard-error" role="alert" hidden></div>
  <div class="filter-bar" role="group" aria-label="Usage filters"><div class="filter-row"><div class="range-group"><div id="range-chips" class="range-chips tandem-segments" role="group" aria-label="Date range"></div><select id="range-more" aria-label="More date ranges"><option value="" disabled>More</option><optgroup label="Calendar"><option value="yesterday">Yesterday</option><option value="year">This year</option><option value="custom">Custom dates…</option></optgroup><optgroup label="Quota cycles"><option value="cycle-5h" data-icon="history">5h cycle</option><option value="cycle-weekly" data-icon="history">7d cycle</option></optgroup></select></div><div class="filter-controls"><div class="scope-select" hidden><select id="filter-range" aria-label="Date range" data-native-only><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="week">This week</option><option value="month">This month</option><option value="year">This year</option><option value="all">All time</option><option value="custom">Custom dates</option><option value="cycle-5h">5h cycle</option><option value="cycle-weekly">Weekly cycle</option></select><select id="filter-provider" aria-label="Provider" data-native-only><option value="">All providers</option><option>Codex</option><option>Claude</option><option value="Antigravity">Gemini</option></select><select id="filter-account" aria-label="Account" data-native-only><option value="">All accounts</option></select></div><select id="filter-model" aria-label="Model" data-searchable data-search-placeholder="Search models…" data-empty-text="No matching models"><option value="">All models</option></select><select id="filter-group" aria-label="Group by"><option value="day">By day</option><option value="week">By week</option><option value="month">By month</option></select><button id="reset-filters" type="button" class="quiet filter-reset" aria-label="Reset filters" title="Reset filters" hidden><span class="codicon codicon-discard" aria-hidden="true"></span></button></div></div><div id="custom-dates" class="custom-dates" hidden><label>From<input id="filter-from" type="date"></label><label>To<input id="filter-to" type="date"></label></div></div>
  <div id="cycle-bar" class="cycle-bar" hidden><button id="cycle-prev" class="quiet cycle-step" aria-label="Previous cycle" title="Previous cycle"><span class="codicon codicon-chevron-left" aria-hidden="true"></span></button><div class="cycle-copy"><strong id="cycle-title"></strong><span id="cycle-meta" class="muted"></span></div><button id="cycle-next" class="quiet cycle-step" aria-label="Next cycle" title="Next cycle"><span class="codicon codicon-chevron-right" aria-hidden="true"></span></button><button id="cycle-current" class="quiet">Current cycle</button></div>
  <div class="dashboard-toolbar settings-subnav"><div class="dashboard-tabs tandem-segments" role="tablist" aria-label="Dashboard sections"><button role="tab" id="tab-overview" data-tab="overview" aria-controls="panel-overview" aria-selected="true" tabindex="0"><span class="codicon codicon-layout" aria-hidden="true"></span>Overview</button><button role="tab" id="tab-quota" data-tab="quota" aria-controls="panel-quota" aria-selected="false" tabindex="-1"><span class="codicon codicon-pulse" aria-hidden="true"></span>Quota</button><button role="tab" id="tab-conversations" data-tab="conversations" aria-controls="panel-conversations" aria-selected="false" tabindex="-1"><span class="codicon codicon-comment-discussion" aria-hidden="true"></span>Conversations</button><button role="tab" id="tab-details" data-tab="details" aria-controls="panel-details" aria-selected="false" tabindex="-1"><span class="codicon codicon-list-flat" aria-hidden="true"></span>Details</button></div><div id="account-picker" class="account-picker"><select id="filter-scope" aria-label="Account" data-show-description data-searchable data-search-placeholder="Search accounts or platforms…"><option value="" title="Every provider and account" data-icon="account">All accounts</option></select></div></div>
  <div id="panel-overview" class="tab-panel" role="tabpanel" aria-labelledby="tab-overview">
  <section id="summary" class="stat-strip" aria-label="Selection summary"></section>
  <section aria-labelledby="activity-title">
    <div class="section-heading"><div><h2><span id="activity-title">Token activity</span> <span class="source-label" data-source="Local">Local</span></h2><p id="chart-caption" class="muted"></p></div><div id="chart-legend" class="chart-legend" aria-label="Models"></div></div>
    <div class="activity-panel"><div class="chart-layout"><div class="chart-scale" aria-hidden="true"><span id="chart-max"></span><span id="chart-mid"></span><span>0</span></div><div id="usage-chart" class="usage-chart" aria-label="Token usage over time"></div></div><div id="provider-breakdown" class="provider-breakdown" aria-label="Usage by provider"></div></div>
  </section>
  <section id="account-overview"><div class="section-heading"><div><h2>Accounts <span class="source-label" data-source="Local">Local</span></h2></div></div><div id="account-groups" class="account-group-grid"></div></section>
  </div><div id="panel-quota" class="tab-panel" role="tabpanel" aria-labelledby="tab-quota" hidden>
  <section class="quota-now"><div class="section-heading"><div><h2>Current quota <span class="source-label" data-source="API">API</span></h2></div></div><section id="accounts" class="dashboard-accounts" aria-label="Accounts and current quota"></section></section>
  <section><div class="section-heading"><div><h2>Quota burn-down <span class="source-label" data-source="API">API</span></h2></div><div id="burn-legend" class="chart-legend burn-legend" aria-hidden="true"></div></div><div id="quota-pace" class="quota-pace-grid"></div></section>
  <section><div class="section-heading"><div><h2>Tokens per 1% quota <span class="source-label">Estimate</span></h2></div></div><div id="quota-estimates" class="quota-estimates"></div><details class="quota-estimate-note usage-details"><summary>How estimates work</summary><p class="muted">Tokens per 1% = recorded tokens ÷ quota percentage points used. Full-cycle capacity extrapolates that rate to 100%. API uses account counters. Local uses account-matched history, and Device can include other sign-ins. Quota also counts other devices and CLIs with a separate config folder (CLAUDE_CONFIG_DIR or CODEX_HOME), so Local and Device estimates read too low if the account is used there.</p></details></section>
  </div><div id="panel-conversations" class="tab-panel" role="tabpanel" aria-labelledby="tab-conversations" hidden>
  <section><div class="section-heading"><h2>Conversations <span class="source-label" data-source="Local">Local</span></h2><label class="settings-search"><span class="codicon codicon-search" aria-hidden="true"></span><input id="conversation-search" type="search" placeholder="Find a conversation or project" aria-label="Find a conversation or project"></label></div><div id="conversation-breakdown" class="table-wrap"></div><dialog id="conversation-detail" class="account-switch-dialog conversation-detail" aria-labelledby="conversation-title">
    <div class="conversation-detail-body"><h3 id="conversation-title" tabindex="-1" autofocus></h3><p id="conversation-meta" class="muted"></p><div id="conversation-totals" class="stat-strip"></div><div id="conversation-quota" class="conversation-quota"></div><div id="conversation-models" class="table-wrap"></div><div id="conversation-days" class="table-wrap"></div></div>
    <div class="actions"><button id="conversation-close" type="button" class="quiet">Close</button><button id="conversation-assign" type="button">Assign this conversation</button></div>
  </dialog></section>
  </div><div id="panel-details" class="tab-panel" role="tabpanel" aria-labelledby="tab-details" hidden>
  <section aria-labelledby="local-usage-title"><div class="section-heading local-usage-heading"><div><h2 id="local-usage-title">Local token usage <span class="source-label" data-source="Local">Local</span></h2></div></div><div id="totals" class="stat-strip"></div></section>
  <section><div class="section-heading"><div><h2 id="period-title">Daily breakdown</h2><p id="period-caption" class="muted"></p></div><button id="period-toggle-all" class="quiet" aria-controls="period-breakdown">Collapse all</button></div><div id="period-breakdown" class="table-wrap"></div></section>
  <section><div class="section-heading"><div><h2>Usage by account <span class="source-label" data-source="Local">Local</span></h2></div></div><div id="account-breakdown" class="table-wrap"></div></section>
  <section aria-labelledby="api-activity-title"><div class="section-heading"><div><h2 id="api-activity-title">API token activity <span class="source-label" data-source="API">API</span></h2></div></div><div id="api-activity"></div></section>
  <section id="usage-attribution" aria-labelledby="attribution-entry-title"><div class="section-heading"><div><h2 id="attribution-entry-title">History assignments</h2><p id="attribution-entry-summary" class="muted"></p></div><button id="attribution-open" class="quiet">Assign history…</button></div></section>
  <footer id="usage-coverage" class="usage-coverage"></footer></div></section>
  <section id="managed-accounts" hidden>
    <div class="page-heading"><div><h1>Accounts</h1><p class="description">One place for your CLI and editor sign-ins.</p></div><div class="actions"><button id="claude-storage-default" class="quiet" aria-haspopup="dialog" hidden>Claude Code storage</button><button id="accounts-refresh" class="quiet" title="Renew every saved sign-in now and refresh available quota"><span class="codicon codicon-refresh" aria-hidden="true"></span>Refresh all</button><button id="account-connect" aria-expanded="false" aria-controls="account-connection"><span class="codicon codicon-add" aria-hidden="true"></span>Add account</button></div></div>
    <nav id="account-platforms" class="account-platforms settings-subnav tandem-segments" aria-label="Filter accounts by app"></nav>
    <div id="accounts-notice" role="status" aria-live="polite" class="dashboard-status"></div><div id="accounts-error" role="alert" class="dashboard-error" hidden></div><button id="account-switch-view" class="quiet" hidden>View switch log</button>
    <div class="account-list-tools"><h2>Saved accounts <span id="account-count" class="muted"></span></h2><label class="settings-search"><span class="codicon codicon-search" aria-hidden="true"></span><input id="account-search" type="search" placeholder="Find an account" aria-label="Find an account"></label></div>
    <div id="managed-account-list" class="managed-account-list"></div><p class="account-footnote muted">CLI switches update the default sign-in. Close IDE windows before switching, then reopen the app.</p>
  </section>
  <section id="clis" hidden>
    <div class="page-heading"><div><h1>Manage CLIs</h1><p class="description">Manage your installed agent CLIs and choose which Codex and Claude Code versions this project uses.</p></div><button id="cli-refresh" class="quiet" title="Refresh CLI installations"><span class="codicon codicon-refresh" aria-hidden="true"></span>Refresh</button></div>
    <p id="cli-manager-status" role="status" aria-live="polite" class="dashboard-status"></p><div id="cli-manager"></div>
    <section class="section provider-checks" aria-labelledby="provider-checks-title"><div class="section-heading"><h2 id="provider-checks-title">Diagnostics</h2><button id="probe" type="button" class="quiet">Check</button></div><div id="providers" aria-label="Provider check results" aria-live="polite"></div></section>
  </section>
  <section id="preferences" hidden>
    <div class="page-heading"><div><h1>Preferences</h1><p class="description">Adjust AgentTandem to your workflow.</p></div></div>
    <section class="section" aria-labelledby="preferences-status-bar">
      <div class="section-heading"><h2 id="preferences-status-bar">Status bar</h2></div>
      <div class="preference-card status-bar-controls">
        <div class="preference-row">
          <h3>Agent quota</h3>
          <p class="muted" id="show-status-quota-description">Hover over an agent for quota, reset and account details. Click an agent to search saved accounts.</p>
          <label class="preference-checkbox"><input id="show-status-quota" type="checkbox" aria-describedby="show-status-quota-description"> Show agent quota in the VS Code status bar</label>
        </div>
        <div class="preference-row">
          <h3>Agents</h3>
          <p class="muted" id="status-bar-providers-description">Toggle apps and drag to reorder how they appear in the status bar.</p>
          <select id="status-bar-providers" aria-label="Agents" aria-describedby="status-bar-providers-description">
            <option value="both">Codex and Claude Code</option>
            <option value="active">Selected chat agent</option>
            <option value="codex">Codex only</option>
            <option value="claude">Claude Code only</option>
            <option value="custom" id="status-bar-custom-option">Antigravity</option>
          </select>
          <div class="status-bar-apps" id="status-bar-apps" role="list" aria-label="Status bar apps (drag to reorder)">
            <label class="status-bar-app-chip" role="listitem" draggable="true" data-status-app-item="Codex"><span class="codicon codicon-gripper status-bar-drag-handle" aria-hidden="true"></span><input type="checkbox" data-status-app="Codex"><span>Codex</span></label>
            <label class="status-bar-app-chip" role="listitem" draggable="true" data-status-app-item="Claude"><span class="codicon codicon-gripper status-bar-drag-handle" aria-hidden="true"></span><input type="checkbox" data-status-app="Claude"><span>Claude Code</span></label>
            <label class="status-bar-app-chip" role="listitem" draggable="true" data-status-app-item="Antigravity"><span class="codicon codicon-gripper status-bar-drag-handle" aria-hidden="true"></span><input type="checkbox" data-status-app="Antigravity"><span>Antigravity</span></label>
            <label class="status-bar-app-chip" role="listitem" draggable="true" data-status-app-item="Cursor"><span class="codicon codicon-gripper status-bar-drag-handle" aria-hidden="true"></span><input type="checkbox" data-status-app="Cursor"><span>Cursor</span></label>
            <label class="status-bar-app-chip" role="listitem" draggable="true" data-status-app-item="Claude Desktop"><span class="codicon codicon-gripper status-bar-drag-handle" aria-hidden="true"></span><input type="checkbox" data-status-app="Claude Desktop"><span>Claude Desktop</span></label>
            <label class="status-bar-app-chip" role="listitem" draggable="true" data-status-app-item="Kimi Code"><span class="codicon codicon-gripper status-bar-drag-handle" aria-hidden="true"></span><input type="checkbox" data-status-app="Kimi Code"><span>Kimi Code</span></label>
            <label class="status-bar-app-chip" role="listitem" draggable="true" data-status-app-item="Kimi Platform"><span class="codicon codicon-gripper status-bar-drag-handle" aria-hidden="true"></span><input type="checkbox" data-status-app="Kimi Platform"><span>Kimi Platform</span></label>
          </div>
        </div>
        <div class="preference-row">
          <h3>Appearance</h3>
          <p class="muted" id="status-bar-style-description">Choose how quota appears beside each agent icon. Progress bars include the remaining percentage, and ↻ shows banked resets in compact and progress modes.</p>
          <select id="status-bar-style" aria-label="Appearance" aria-describedby="status-bar-style-description">
            <option value="compact">Icon + quota (compact)</option>
            <option value="progress">Progress bars</option>
            <option value="rings">Quota rings</option>
            <option value="minimal">Minimal columns (lowest %)</option>
            <option value="icons">Icons only</option>
            <option value="text">Full text</option>
          </select>
        </div>
        <div class="preference-row">
          <h3 id="status-bar-fields-heading">Visible details</h3>
          <p class="muted" id="status-bar-fields-description">Choose which details appear beside each agent. Hover over the icon for full details, including in icons-only mode.</p>
          <fieldset class="status-bar-fields" aria-labelledby="status-bar-fields-heading" aria-describedby="status-bar-fields-description">
            <label class="preference-checkbox"><input type="checkbox" data-status-field="quota"> Remaining quota</label>
            <label class="preference-checkbox"><input type="checkbox" data-status-field="reset"> Quota reset countdown</label>
            <label class="preference-checkbox"><input type="checkbox" data-status-field="bankedResets"> Banked reset count</label>
            <label class="preference-checkbox"><input type="checkbox" data-status-field="account"> Account</label>
            <label class="preference-checkbox"><input type="checkbox" data-status-field="plan"> Plan</label>
          </fieldset>
        </div>
        <div class="preference-row">
          <h3>Quota windows</h3>
          <p class="muted" id="status-bar-windows-description">Show all reported windows or just the first two. Hover over the agent to see every window.</p>
          <select id="status-bar-windows" aria-label="Quota windows" aria-describedby="status-bar-windows-description">
            <option value="all">All reported windows</option><option value="main">First two windows</option>
          </select>
        </div>
        <div class="preference-row">
          <h3>Position</h3>
          <p class="muted" id="status-bar-alignment-description">Choose which side of the VS Code status bar shows agent quota.</p>
          <select id="status-bar-alignment" aria-label="Position" aria-describedby="status-bar-alignment-description">
            <option value="right">Right</option><option value="left">Left</option>
          </select>
        </div>
        <div class="preference-row">
          <h3>Codex text color</h3>
          <p class="muted" id="status-bar-codex-color-description">Use quota status colors, a theme color, or a custom color. Low quota keeps its warning colors.</p>
          <div class="status-bar-color">
            <select id="status-bar-codex-color" aria-label="Codex text color" aria-describedby="status-bar-codex-color-description">${statusBarColorOptions}</select>
            <input type="color" id="status-bar-codex-custom" aria-label="Custom Codex text color" value="#ffffff" hidden>
          </div>
        </div>
        <div class="preference-row">
          <h3>Claude Code text color</h3>
          <p class="muted" id="status-bar-claude-color-description">Use quota status colors, a theme color, or a custom color. Low quota keeps its warning colors.</p>
          <div class="status-bar-color">
            <select id="status-bar-claude-color" aria-label="Claude Code text color" aria-describedby="status-bar-claude-color-description">${statusBarColorOptions}</select>
            <input type="color" id="status-bar-claude-custom" aria-label="Custom Claude Code text color" value="#ffffff" hidden>
          </div>
        </div>
        <div class="preference-row">
          <h3 id="status-bar-preview-heading">Status bar preview</h3>
          <div id="status-bar-preview" class="status-bar-preview" role="group" aria-labelledby="status-bar-preview-heading"></div>
        </div>
      </div>
    </section>
    <section class="section" aria-labelledby="preferences-dashboard">
      <div class="section-heading"><h2 id="preferences-dashboard">Dashboard</h2></div>
      <div class="preference-card">
        <div class="preference-row">
          <h3>Default dashboard grouping</h3>
          <p class="muted" id="default-grouping-description">Choose the default calendar grouping for usage. Weeks start on Monday.</p>
          <select id="default-grouping" aria-label="Default dashboard grouping" aria-describedby="default-grouping-description">
            <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option>
          </select>
        </div>
      </div>
    </section>
    <section class="section" aria-labelledby="preferences-extension">
      <div class="section-heading"><h2 id="preferences-extension">Extension tools</h2></div>
      <div class="preference-card">
        <div class="preference-row">
          <h3>Claude conversation target</h3>
          <p class="muted" id="claude-conversation-target-description">Choose where Claude Code history items and Review’s Open conversation button open the saved chat. Codex chats always open in Agent Tandem.</p>
          <select id="claude-conversation-target" aria-label="Claude conversation target" aria-describedby="claude-conversation-target-description">
            <option value="official">Official Claude Code extension</option><option value="agentTandem">Agent Tandem</option>
          </select>
        </div>
        <div class="preference-row preference-row-with-action">
          <div class="preference-row-copy">
            <h3>VS Code settings</h3>
            <p class="muted">Open the full list of AgentTandem settings in VS Code.</p>
          </div>
          <button id="open-vscode-settings" class="quiet">All extension settings <span class="codicon codicon-link-external" aria-hidden="true"></span></button>
        </div>
      </div>
    </section>
  </section>
  <section id="storage" hidden><div class="page-heading"><div><h1>Storage</h1><p class="description">See what your agent history takes up and free space in one click.</p></div></div><div id="storage-overview" class="storage-overview" aria-live="polite"><div class="storage-overview-card"><span class="storage-overview-label">In use now</span><strong id="storage-in-use-total">—</strong><div id="storage-in-use-bar" class="storage-overview-bar" role="img" aria-label="Storage in use by source"></div><ul id="storage-in-use-legend" class="storage-overview-legend"></ul></div><div class="storage-overview-card storage-freed"><span class="storage-overview-label"><span class="codicon codicon-pass" aria-hidden="true"></span>Freed so far</span><strong id="storage-freed-total">0 B</strong><small id="storage-freed-detail">Nothing cleaned up yet. Deleted conversations and restore history add to this total.</small><small id="storage-freed-last" class="storage-freed-last" hidden></small></div></div>
  <div id="extension-storage-health" class="storage-card extension-storage-health" role="status" hidden></div>
  <details id="antivirus-tip" class="antivirus-tip" hidden><summary><span class="codicon codicon-shield" aria-hidden="true"></span>Antivirus can slow saving and review</summary><div class="antivirus-tip-body"><p>AgentTandem keeps many small snapshot files in its data folder. Real-time antivirus scanning, including Microsoft Defender, checks every write, which can make captures, saves and review feel slow.</p><p>If you notice lag, consider excluding only this folder, not your projects. It is where AgentTandem keeps review snapshots (copies of your project files as they were), restore history, chat attachments and usage data. An excluded folder is no longer scanned, so a malicious file saved there would go unnoticed. Weigh that before you decide.</p><code id="antivirus-tip-path"></code><div class="actions"><button id="antivirus-copy-path" class="quiet"><span class="codicon codicon-copy" aria-hidden="true"></span>Copy folder path</button><button id="antivirus-copy-command" class="quiet"><span class="codicon codicon-terminal-powershell" aria-hidden="true"></span>Copy PowerShell command</button><button id="antivirus-open" class="quiet"><span class="codicon codicon-link-external" aria-hidden="true"></span>Open Windows Security</button><button id="antivirus-dismiss" class="quiet">Got it</button></div><p class="muted">Windows Security → Virus &amp; threat protection → Manage settings → Exclusions → Add or remove exclusions → Add an exclusion → Folder. The PowerShell command must run in an administrator window. With another antivirus, add the same folder to its exclusion list.</p></div></details>
  <div class="storage-toolbar settings-subnav">
    <nav class="storage-navigation tandem-segments" aria-label="Storage categories"><button data-storage-page="conversations" aria-pressed="true"><span class="codicon codicon-comment-discussion" aria-hidden="true"></span>Conversations</button><button data-storage-page="restore" aria-pressed="false"><span class="codicon codicon-history" aria-hidden="true"></span>Restore history</button><button data-storage-page="unused" aria-pressed="false"><span class="codicon codicon-database" aria-hidden="true"></span>Extension data</button></nav>
    <div class="storage-toolbar-actions"><button id="storage-clean-all" class="quiet" hidden aria-haspopup="dialog" aria-controls="storage-clean-choices"><span class="codicon codicon-trash" aria-hidden="true"></span>Cleanup</button><button id="storage-refresh" class="quiet"><span class="codicon codicon-refresh" aria-hidden="true"></span>Refresh</button></div>
  </div>
  <section id="storage-conversations-page" class="native-cleanup" aria-labelledby="native-history-heading"><div class="section-heading native-heading"><div><h2 id="native-history-heading">Conversation history</h2><p id="native-history-overview" class="muted">Your local Codex, Claude Code, and Gemini chats, across all projects.</p></div></div>
  <div id="native-history-workspace" hidden>
    <div class="native-filter-card">
      <div class="native-filter-bar"><div class="native-presets tandem-segments" role="group" aria-label="Choose conversations"><button data-native-preset="old" aria-pressed="true">Old chats</button><button data-native-preset="archived" aria-pressed="false">Archived</button><button data-native-preset="all" aria-pressed="false">All chats</button></div><label class="native-search"><span class="codicon codicon-search" aria-hidden="true"></span><input id="native-history-search" type="search" placeholder="Find a conversation or project" aria-label="Find a conversation or project"></label><label class="native-provider"><select id="native-history-provider" aria-label="Filter by provider"><option value="">All agents</option><option>Codex</option><option value="Claude">Claude Code</option><option value="Antigravity">Gemini</option></select></label></div>
      <div class="storage-history-tools native-date-filters"><label>Last message<select id="native-history-age" aria-label="Last message"><option value="30">30+ days ago</option><option value="7">7+ days ago</option><option value="90">90+ days ago</option><option value="0">Any time</option></select></label><label>Before date<input id="native-history-before" type="date"></label><label>Year<select id="native-history-year" aria-label="Year"><option value="">All years</option></select></label><label>Status<select id="native-history-archive" aria-label="Status"><option value="">All conversations</option><option value="archived">Archived · Codex</option><option value="active">Unarchived</option></select></label></div>
      <div class="native-filter-footer">
        <p id="native-delete-hint" class="muted">Deletes every chat these filters match in one run, including chats not shown yet. Open, recently used or protected chats are kept and listed in the result.</p>
        <button id="native-history-delete-matching" class="danger" aria-describedby="native-delete-hint">Delete all matching</button>
      </div>
    </div>
    <div class="native-list-toolbar">
      <div class="native-list-heading">
        <h3>Choose conversations to remove</h3>
        <span id="native-history-count" class="muted"></span>
      </div>
      <button id="native-history-select" class="quiet">Select visible</button>
    </div>
    <div class="native-column-headings"><span>Conversation</span><button id="native-history-sort" class="quiet" aria-label="Last message, oldest first. Click for newest first.">Last message ↑</button><span>Size</span></div>
  </div>
  <div id="native-history-errors" class="dashboard-error" role="alert" hidden></div><div id="native-history-list" class="native-conversation-list" tabindex="0" aria-label="Conversation history"></div>
  <div id="native-history-selection-bar" class="native-selection-bar" hidden><div><strong id="native-history-selection"></strong><span id="native-history-selection-size" class="muted"></span></div><button id="native-history-clear" class="quiet">Clear</button><button id="native-history-preview" class="danger">Delete selected<span class="codicon codicon-trash" aria-hidden="true"></span></button></div>
  <div id="native-history-running" class="native-running" hidden><progress id="native-history-progress" max="100" aria-label="Conversation cleanup progress"></progress></div><p id="native-history-status" class="native-operation-status muted" role="status" aria-live="polite"></p>
  <div id="native-history-plan" class="native-deletion-preview" role="region" aria-labelledby="native-history-plan-heading" hidden><div class="native-review-heading"><span class="codicon codicon-trash" aria-hidden="true"></span><div><p class="eyebrow">REVIEW YOUR SELECTION</p><h3 id="native-history-plan-heading">Delete these conversations?</h3></div></div><p id="native-history-plan-summary"></p><p class="muted">Deletion is permanent. These chats and their listed subagent history will no longer be available to resume.</p><ul id="native-history-plan-conversations" class="native-review-list"></ul><details><summary>View exact files</summary><ul id="native-history-plan-files" class="storage-files"></ul></details><div class="native-review-actions"><button id="native-history-cancel" class="quiet"><span class="codicon codicon-arrow-left" aria-hidden="true"></span>Back to selection</button><button id="native-history-delete" class="danger"><span class="codicon codicon-trash" aria-hidden="true"></span>Delete conversations</button></div></div>
  <details class="native-help"><summary>What gets cleaned up?</summary><p class="muted">Delete selected removes your selection; Delete all matching removes every chat the current filters match, such as a whole year. Both delete immediately and show a summary when done. Open chats, queued messages and sessions updated within 10 minutes are kept. A chat whose subagent history is newer than your cutoff is kept too. When a message timestamp is unavailable, the file update time is used and marked with ~. Claude Code has no archive flag. Native usage totals may decrease after deletion; restore checkpoints are managed separately. Close other apps and terminals using this history before deleting.</p><p id="native-history-roots" class="muted"></p></details></section>
  <div id="storage-extension-summary" hidden><div id="data-intro" class="data-heading"><h2>AgentTandem data</h2><p class="muted">Everything this extension keeps on this machine, and who decides when it is removed.</p></div>
  <div id="storage-status" role="status" aria-live="polite" class="dashboard-status"></div><div id="storage-error" role="alert" class="dashboard-error" hidden></div><p id="storage-warning" role="status" class="muted" hidden></p>
  <dialog id="storage-clean-choices" class="account-switch-dialog storage-confirmation-dialog" aria-labelledby="storage-clean-choices-heading" aria-describedby="storage-clean-choices-description"><h2 id="storage-clean-choices-heading" tabindex="-1" autofocus>Choose what to clean up</h2><p id="storage-clean-choices-description" class="muted">Your code, chat messages and pending review are always kept. Change tracking (each project's baseline and its tracking restore points) is removed only when you choose it, and tracking then stops for those projects. You review the exact files before anything is deleted.</p><div id="storage-clean-kinds"></div><div class="actions"><button id="storage-clean-review"><span class="codicon codicon-search" aria-hidden="true"></span>Review cleanup</button><button id="storage-clean-choices-cancel" class="quiet">Cancel</button></div></dialog>
  <div id="data-app">
  <div class="data-policy-card">
    <ul id="data-policies" class="data-policies" aria-label="Saved data and cleanup rules"></ul>
    <div class="storage-location">
      <div class="data-policy-main">
        <div class="data-policy-title"><strong>Data folder</strong></div>
        <p id="storage-path"></p>
      </div>
      <button id="storage-reveal" class="quiet"><span class="codicon codicon-folder-opened" aria-hidden="true"></span>Reveal</button>
    </div>
  </div>
  <details class="data-details"><summary>Technical breakdown</summary><div id="storage-totals" class="usage-totals"></div><div id="storage-categories" class="table-wrap"></div></details></div>
  </div>
  <section id="storage-restore-page" class="section storage-history" aria-labelledby="storage-history-heading" hidden><div class="section-heading"><div><h2 id="storage-history-heading">Restore history</h2><p class="muted">Saved checkpoints by conversation and change tracking baselines by project, sorted by the space deleting each one frees. Snapshot data shared with other history or Review is kept until nothing uses it.</p></div><button id="storage-history-preview" class="quiet"><span class="codicon codicon-trash" aria-hidden="true"></span>Review deletion</button></div>
  <div class="storage-history-tools"><label>Project<select id="storage-project" aria-label="Project"><option value="">All projects</option></select></label><label>History type<select id="storage-kind" aria-label="History type"><option value="">All history</option><option value="checkpoints">Message checkpoints</option><option value="undo">Restore backups</option><option value="tracking">Change tracking</option></select></label><label>Quick select<select id="storage-quick-select" aria-label="Quick select"><option value="">Choose…</option><option value="space">Biggest space savers</option><option value="week">Not saved in 7+ days</option><option value="month">Not saved in 30+ days</option></select></label><button id="storage-select-visible" class="quiet">Select visible</button><button id="storage-clear-selection" class="quiet">Clear selection</button><span id="storage-selection" role="status" aria-live="polite"></span></div>
  <div id="storage-histories" class="storage-histories"></div>
  <div id="storage-preview-wait" class="storage-progress storage-preview-wait" role="status" hidden><div class="storage-progress-label"><span>Preparing cleanup preview…</span><span id="storage-preview-wait-time"></span></div><progress max="100" aria-label="Preparing cleanup preview"></progress><p id="storage-preview-wait-hint" class="storage-progress-hint"></p></div>
  <div id="storage-history-result" role="status" aria-live="polite"></div></section>
  <section id="storage-unused-page" aria-labelledby="storage-unused-heading" hidden>
  <div class="storage-card"><span class="codicon codicon-trash" aria-hidden="true"></span><div><strong id="storage-unused-heading">Clean up unused files</strong><p>Automatic cleanup removes unused snapshots and file blobs after an hour. You can clean them up sooner once they are more than 10 minutes old.</p></div><button id="storage-preview" class="quiet" aria-haspopup="dialog" aria-controls="storage-clean-choices"><span class="codicon codicon-search" aria-hidden="true"></span>Preview cleanup</button></div>
  <div id="storage-cleanup-progress" class="storage-progress" hidden><ol id="storage-cleanup-progress-steps" class="storage-steps" aria-hidden="true"></ol><div class="storage-progress-label"><span id="storage-cleanup-progress-phase" role="status" aria-live="polite"></span><span id="storage-cleanup-progress-count"></span></div><progress id="storage-cleanup-progress-bar" max="100" aria-labelledby="storage-cleanup-progress-phase"></progress><p id="storage-cleanup-progress-hint" class="storage-progress-hint"></p></div>
  <div id="storage-result" role="status" aria-live="polite"></div></section></section>
  </main>
  <dialog id="storage-history-plan" class="account-switch-dialog storage-confirmation-dialog" aria-labelledby="storage-history-plan-heading" aria-describedby="storage-history-plan-summary storage-history-impact"><h2 id="storage-history-plan-heading">Delete selected restore history</h2><p id="storage-history-plan-summary"></p><p id="storage-history-impact" class="storage-deletion-impact"></p><ul id="storage-history-plan-groups"></ul><label id="storage-history-discard" class="storage-discard-toggle" hidden><input type="checkbox" id="storage-history-discard-box"><span><strong>Also clear pending review</strong><small id="storage-history-discard-detail"></small></span></label><details><summary>Snapshot files to remove</summary><ul id="storage-history-plan-files" class="storage-files"></ul></details><div id="storage-history-progress" class="storage-progress" hidden><ol id="storage-history-progress-steps" class="storage-steps" aria-hidden="true"></ol><div class="storage-progress-label"><span id="storage-history-progress-phase" role="status" aria-live="polite"></span><span id="storage-history-progress-count"></span></div><progress id="storage-history-progress-bar" max="100" aria-labelledby="storage-history-progress-phase"></progress><p id="storage-history-progress-hint" class="storage-progress-hint"></p></div><div class="actions"><button id="storage-history-delete" class="danger"><span class="codicon codicon-trash" aria-hidden="true"></span><span id="storage-history-delete-label">Delete history</span></button><button id="storage-history-cancel" class="quiet" autofocus>Cancel</button></div></dialog>
  <dialog id="account-connection" class="account-switch-dialog account-connection" aria-labelledby="account-connection-title" aria-describedby="account-connection-detail">
    <div class="account-connection-heading"><h2 id="account-connection-title">Connect an account</h2><button id="account-connect-close" class="quiet attribution-close" aria-label="Close connect account"><span class="codicon codicon-close" aria-hidden="true"></span></button></div>
    <p id="account-connection-detail" class="muted"></p>
    <div class="account-toolbar"><label>App<select id="account-provider" aria-label="App"><option>Codex</option><option value="Claude">Claude Code</option><option>Claude Desktop</option><option>Cursor</option><option>Antigravity</option><option>Kimi Code</option><option>Kimi Platform</option></select></label><button id="account-add">Sign in</button><button id="account-save" class="quiet">Save current sign-in</button><button id="account-import" class="quiet">Import JSON</button></div>
    <div id="account-connection-status" class="dashboard-status" role="status" aria-live="polite"></div><div id="account-connection-error" class="dashboard-error" role="alert" hidden></div>
  </dialog>
  <dialog id="claude-storage-dialog" class="account-switch-dialog claude-storage-dialog" aria-labelledby="claude-storage-title" aria-describedby="claude-storage-scope">
    <div class="account-switch-heading"><span class="codicon codicon-lock" aria-hidden="true"></span><div><p id="claude-storage-scope" class="muted"></p><h2 id="claude-storage-title">Claude Code sign-in storage</h2></div></div>
    <p id="claude-storage-status" class="dashboard-status" role="status" aria-live="polite"></p>
    <p id="claude-storage-error" class="dashboard-error" role="alert" hidden></p>
    <dl id="claude-storage-details" hidden></dl>
    <p id="claude-storage-alternate" class="muted" hidden></p>
    <div class="account-switch-actions"><button id="claude-storage-recover" hidden>Restore saved sign-in</button><button id="claude-storage-login" hidden>Sign in</button><button id="claude-storage-remove" class="quiet" hidden>Remove alternate entry…</button><button id="claude-storage-check" class="quiet">Check again</button><button id="claude-storage-close" class="quiet" autofocus>Close</button></div>
  </dialog>
  <dialog id="account-switch-dialog" class="account-switch-dialog" aria-labelledby="account-switch-title" aria-describedby="account-switch-result">
    <div class="account-switch-heading"><span id="account-switch-icon" class="codicon codicon-loading account-switch-spinner" aria-hidden="true"></span><div><p id="account-switch-target" class="muted"></p><h2 id="account-switch-title">Switching account</h2></div></div>
    <p id="account-switch-result" role="status" aria-live="polite"></p><p id="account-switch-error" class="dashboard-error" role="alert" hidden></p>
    <ol id="account-switch-log" class="account-switch-log" aria-label="Account switch activity"></ol>
    <div class="account-switch-footer"><span id="account-switch-duration" class="muted"></span><span class="account-switch-actions"><button id="account-switch-login" title="Sign in to this account again, then switch to it" hidden>Sign in</button><button id="account-switch-reload" title="Restart the extension host so the editor extension uses the new sign-in" hidden>Reload</button><button id="account-switch-close" class="quiet">Hide</button></span></div>
  </dialog>
  <dialog id="native-cleanup-dialog" class="account-switch-dialog native-cleanup-dialog" aria-labelledby="native-cleanup-title" aria-describedby="native-cleanup-summary">
    <div class="account-switch-heading"><span id="native-cleanup-icon" class="codicon codicon-loading account-switch-spinner" aria-hidden="true"></span><div><p id="native-cleanup-scope" class="muted"></p><h2 id="native-cleanup-title">Deleting conversations</h2></div></div>
    <p id="native-cleanup-summary" role="status" aria-live="polite"></p><progress id="native-cleanup-progress" max="100" aria-labelledby="native-cleanup-summary"></progress>
    <div id="native-cleanup-details" class="native-cleanup-details"></div>
    <div class="account-switch-footer"><span id="native-cleanup-note" class="muted"></span><button id="native-cleanup-close">Done</button></div>
  </dialog>
  <dialog id="attribution-dialog" class="account-switch-dialog attribution-dialog" aria-labelledby="attribution-title" aria-describedby="attribution-description"><div class="attribution-dialog-body">
    <div class="attribution-dialog-heading"><span class="codicon codicon-person-add" aria-hidden="true"></span><div><h2 id="attribution-title">Assign history to an account</h2><p id="attribution-description" class="muted">Applies where native per-turn account evidence is missing. Dashboard filters do not apply.</p></div><button id="attribution-close" type="button" class="quiet attribution-close" aria-label="Close history assignment"><span class="codicon codicon-close" aria-hidden="true"></span></button></div>
    <form id="attribution-form"><div class="attribution-fields"><label>Provider<select id="attribution-provider" aria-label="Provider"><option>Codex</option><option>Claude</option></select></label><label>Account<select id="attribution-account" aria-label="Account"><option value="">Choose account</option><option value="unknown">Keep unknown · disable inference</option></select></label><label class="attribution-wide">Scope<select id="attribution-conversation" aria-label="Scope"><option value="">Date range · all conversations</option></select></label><label>From<input id="attribution-from" type="date"></label><label>To<input id="attribution-to" type="date"></label></div>
    <p id="attribution-preview" class="attribution-preview muted" aria-live="polite"></p><p id="attribution-status" class="attribution-status" role="status" aria-live="polite"></p><p id="attribution-error" role="alert" hidden></p>
    <div class="attribution-actions"><button id="attribution-cancel" type="button" class="quiet">Close</button><button id="attribution-save" type="submit">Save assignment</button></div></form>
    <section class="attribution-saved" aria-labelledby="attribution-saved-title"><h3 id="attribution-saved-title">Saved assignments</h3><div id="attribution-assignments" aria-label="Saved history assignments"></div></section>
  </div></dialog><script nonce="${r.nonce}" src="${r.script}"></script></body></html>`;
}
