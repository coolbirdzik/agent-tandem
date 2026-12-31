# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/).

Historical release dates and boundaries are reconstructed from package version commits. Comparison links use release tags where available and version bump commits otherwise.

## [Unreleased]

## [0.1.75] - 2027-01-01

### Added

- **Accounts** on macOS shows where Claude Code stores the default sign-in and each saved account. Check for an alternate Keychain entry, remove it with confirmation, or restore a matching saved sign-in when the default one has ended.

### Fixed

- Switching **Claude Code** accounts on macOS uses the same Keychain entry as Claude Code, so an older entry cannot replace a fresh sign-in. If Claude rejects the selected sign-in during verification, AgentTandem restores the previous account.

## [0.1.74] - 2026-12-31

### Added

- AgentTandem reminds you before a saved **Claude Code** sign-in ends, with a **Sign in** button. Claude sets the end date when you sign in, and neither using nor refreshing the account extends it.

### Fixed

- **Claude Code** account cards show both dates between which a sign-in can end. They used to show only the later one, although Claude can end a sign-in up to three days earlier.
- Switching to a **Claude Code** account whose sign-in has ended now says why: it reached its time limit, or Claude rejected it early. The error has a **Sign in** button, also in **Quick Accounts**, and your current sign-in is no longer replaced and restored along the way.
- The chat panel, dashboard and review editor now follow VS Code's **Reduce Motion** setting (`workbench.reduceMotion`), not only the system preference.
- In high contrast light themes, the **Codex** icon is no longer white on a light background, native controls no longer use dark colors, and the review editor uses the light theme.
- Images opened from **Source Control** open in AgentTandem's **Before / After** view again in recent VS Code versions, which no longer tell extensions which files an image diff compares. AgentTandem now finds the image by the tab's title, so the built-in diff stays open when several changed images share a name or VS Code's display language is not English.

## [0.1.73] - 2026-12-29

### Added

- **Storage → Extension data → Manage CLI data** shows cache, plugin and skill sizes for each saved account. Select catalogs and old temporary downloads to clear, review the total and confirm. Deleted skills require a separate selection. Installed plugins, synced skills and sign-ins stay in place.

## [0.1.72] - 2026-12-29

### Changed

- Redesigned the **Dashboard** with less text and more consistent rows. Explanations, exact token counts, exact costs and time zones moved to tooltips, and costs are rounded to cents (`<$0.01` for smaller amounts).
- **Overview** lists accounts as aligned rows; click anywhere on a row to filter the dashboard to that account. A single day, such as **Today**, shows labelled bars per model instead of one stacked column.
- **Quota** shows each window on one line with its reset time and what is left. Burn-down cards share one legend and show the verdict and last-hour rate, with the other rates in a tooltip. **Tokens per 1% quota** keeps the rate, full cycle and tokens left in view; open **Cycle history** for the charts, table and calculation.
- **Details** starts with your Local token totals, each with its API-equivalent cost. When a range has several days, weeks or months, their models start collapsed; use **Expand all** or click a period to see them.
- The button that collapses the dashboard's bottom navigation now uses horizontal fold and unfold icons, and its tooltip says **Hide tab labels** or **Show tab labels**.

## [0.1.71] - 2026-12-25

### Added

- **Open limit resets on claude.ai** in the Claude Code quota hover, the account picker and the active account's card in **Accounts** opens the page where you can use a Claude limit reset. Claude does not allow using resets from an IDE, so you confirm in the browser and then refresh quota in AgentTandem.
- Daily and monthly quota windows now have their own badges next to the 5-hour and weekly ones, in the status bar, chat panel, dashboard and account picker. The monthly badge covers the **Kimi Code** monthly quota, monthly **Codex** limits and the **Claude Code** extra usage limit, which is now labeled as monthly.
- **Codex** accounts billed by credits or spend, such as some Business and Enterprise seats, now show their monthly spend limit and when it resets.
- **Cursor** accounts now show their weekly or monthly quota, reset time and capped extra usage in the status bar and **Accounts**. AgentTandem reads it from `cursor-agent` when that runs Grok Build with the same account, and otherwise from the Cursor dashboard with the app's saved sign-in, which is sent only to `cursor.com`. The dashboard cannot be used when Cursor encrypts its saved sign-in, as newer versions do on macOS. Choose which `cursor-agent` to use in **Dashboard → CLIs**.
- **Dashboard → CLIs** now also lists the **Antigravity** (`agy`), **Cursor** (`cursor-agent`) and **Kimi Code** (`kimi`) CLIs, with their versions and locations. Installed ones are found the first time you open the page. For Antigravity you can also choose which `agy` reads your quota, and quota now works with the official installer's folder on Windows.
- **Scan** in **Dashboard → CLIs** now finds **Codex** in the ChatGPT desktop app, **Claude Code** in Claude Desktop, and global installs that are missing from the editor's PATH. Each entry shows whether it comes from a global installation, an editor extension or a desktop app.

### Changed

- Quota window badges, such as 5-hour and weekly, now use bolder lettering at the same size, so they are easier to read.
- **Codex** and **Claude Code** CLIs found by **Scan** are now enabled right away. CLIs you disabled stay disabled, and one that fails its version check shows **Unavailable**.
- When the Codex or Claude Code extension upgrades, its entry in **Dashboard → CLIs** now moves to the new version, keeping your default and project choices, and older versions leave the list.
- **Check providers** in **Dashboard → CLIs** is now **Check** and tests only the provider whose tab is open.
- **Scan** looks for bundled CLIs only in the extension folder of the editor you are using, not in those of other editors. Entries you already have stay listed.
- **Dashboard → CLIs** now removes entries whose executable no longer exists, such as versions left behind by an editor extension update, when you open or refresh the page, **Scan** or **Check versions**. A missing CLI that is your default or selected in an open project stays listed so you can choose a replacement.

## [0.1.70] - 2026-12-22

### Added

- **Accounts** now supports Kimi by API key. Choose **Kimi Code** to see the 5-hour, weekly and monthly quota your coding plan reports, or **Kimi Platform** for the balance of a pay-as-you-go key from the official platform. Choose whether the key comes from the global (`kimi.ai`) or China (`kimi.com`) site; it is saved only after that site accepts it.
- Save several Kimi keys and pick the one to follow with **Show in status bar**. **Kimi Code** and **Kimi Platform** are also available in the custom status bar apps (`agentTandem.statusBarApps`), marked with the Kimi logo.

## [0.1.69] - 2026-12-20

### Changed

- Redesigned the **Getting Started** guide: each step now has a short description and an illustration that follows your VS Code theme, with a link to the full documentation.

### Fixed

- Fixed cases where a **Claude Code** account could be signed out because AgentTandem stopped Claude Code while it was renewing the sign-in. Closing the account picker, switching accounts or a slow connection no longer cuts a renewal short, and a saved copy is not renewed while it may share the active account's sign-in.
- Signing in again to the active Claude Code account and then switching to a different one no longer replaces the new sign-in with the older one.
- **Refresh** and **Refresh all** in **Accounts** stay clickable during background refreshes and run after the account being read, instead of waiting for the whole list. The Dashboard **Refresh** button also stays clickable while usage history reloads.
- Account cards show why a refresh failed even when cached quota is available, and tell a sign-in that Claude ended, which needs a new sign-in, apart from a temporary failure.

## [0.1.68] - 2026-12-17

### Changed

- Updated the extension display name to include **Codex, Claude Code & Antigravity** (`AgentTandem — AI Accounts, Live Quota, Chat & Code Review (Codex, Claude Code & Antigravity)`).

## [0.1.67] - 2026-12-17

### Added

- OpenCode-style one-click **Revert** and **Redo** on user messages with saved checkpoints: reverting a message restores only the files touched from that turn onward (leaving unrelated manual edits untouched), hides later messages in the chat, prefills the reverted prompt into the composer to branch on send, and provides one-click **Redo** until a new message is sent.
- Local token usage counting, **API equivalent USD pricing** (synced from Google's official `ai.google.dev/gemini-api/docs/pricing` table with thinking-effort suffix normalization and Claude/Codex model fallback), **Quota burn-down**, **Tokens per 1% quota Estimate**, and **Storage → Conversation history** cleanup for **Gemini / Antigravity** (`~/.gemini/antigravity/brain/<conversation>`), integrated into all Dashboard tabs (**Overview**, **Quota**, **Conversations**, **Details**), automatic account attribution, and disk cache.
- Upgraded the Dashboard account filter (`#filter-scope`) and model filter (`#filter-model`) pickers to searchable comboboxes grouped by platform (**Codex**, **Claude Code**, **Gemini**).

### Changed

- Snapshot storage transparently compresses compressible blobs on disk with gzip (with SHA-256 verification and full backward compatibility) and reuses Git-index references during incremental captures to reduce disk usage.
- Checkpoint restores and file reverts prune newly created empty parent directories and reconcile pending review cleanly without creating synthetic pending diffs during OpenCode-style message reverts.
- Updated the **Claude** and **Gemini / Antigravity** status bar, hover, and conversation icons (`media/claude.svg`, `media/gemini.svg`, `agent-tandem-claude`, and `agent-tandem-gemini`) to use the official Claude starburst and 4-point Gemini star marks.
- Replaced the Dashboard's 192px left navigation sidebar with a centered floating bottom pill dock (with frosted glass styling, compact icon-only toggle, and automatic compact mode on narrow viewports) to give full horizontal width to charts, tables, and account cards.
- Simplified the Dashboard date filter bar into a flat, single-row hybrid toolbar with 4 primary range chips (**Today**, **Week**, **Month**, **All**), a compact grouped **More** picker for secondary/cycle ranges, and an auto-hiding Reset button, and styled the sticky sub-navigation bar (`.settings-subnav`) to morph into a frosted floating top pill when scrolled.

## [0.1.66] - 2026-12-17

### Added

- **Accounts** automatically scans currently signed-in native accounts (**Codex**, **Claude Code**, **Claude Desktop**, **Cursor**, and **Antigravity**) during refresh without requiring manual add, skipping accounts that are already saved. Removing an account keeps it skipped during background refreshes until you run **Refresh all**.
- Hovering the **Review / Tracking** item in the status bar now includes a one-click **Pause tracking** (or **Resume tracking**) action.

### Fixed

- Fixed **Antigravity** system credential scanning on macOS (and other platforms using `go-keyring-base64:` encoding) failing with `Invalid Antigravity system credential.`, and extracted `id_token_email` offline for stable profile identity.

## [0.1.65] - 2026-12-17

### Added

- **Antigravity** accounts display live quota windows and AI credits for the active sign-in using the official `agy usage --json` CLI, and retain cached quota for saved inactive accounts without polling inactive tokens.
- Customize which apps appear in the bottom status bar (**Codex**, **Claude Code**, **Antigravity**, **Cursor**, **Claude Desktop**) in **Preferences → Status bar** (`agentTandem.statusBarProviders: "custom"` and `agentTandem.statusBarApps`), with per-app quota, hover tooltips, and quick account switching.
- Cross-platform OS keyring support (Windows Credential Manager, macOS Keychain, and Linux `secret-tool`) for saving and switching Antigravity 2.0 sign-ins, including pure keyring setups without `state.vscdb`.
- Release tags publish AgentTandem to Open VSX alongside the VS Code Marketplace. Configure the `OVSX_PAT` GitHub Actions secret to enable Open VSX publishing.

### Changed

- **Antigravity** account switching now checks that all Antigravity windows and `agy` CLI sessions are closed before updating sign-in state, extracts email offline from OIDC tokens to keep profile identities stable across token rotations, and leaves device/machine IDs untouched.

## [0.1.64] - 2026-12-14

### Added

- **Accounts** manages **Claude Desktop** sign-ins. Sign in in the app, quit it (including its tray icon), then **Save current sign-in**; **Switch account** swaps only the app's sign-in and keeps your MCP servers, settings and device ID. Quit Claude Desktop before switching and reopen it afterward. Quota stays in the app.

## [0.1.63] - 2026-12-12

### Added

- After you switch a Codex or Claude Code account, the switch dialog in the Dashboard and the quick accounts popup show a **Reload** button. It restarts the extension host so the editor extension picks up the new sign-in, without waiting for the notification.

## [0.1.62] - 2026-12-12

### Added

- Each account in **Accounts** has a **Refresh** button. For a saved Codex or Claude Code account that isn't active, it renews the saved sign-in right away and refreshes its quota. For the active account, it reads the native CLI again. **Refresh all** does the same for every account, without waiting for the ten-minute refresh interval. If a sign-in can't be renewed, the card says so and tells you to sign in again.
- Claude Code account cards show the date the sign-in stays valid until. Claude sets this date when you sign in, and renewing tokens does not extend it. The date turns amber three days before it passes and red once it has passed, so you can **Sign in** again before the account stops working.

## [0.1.61] - 2026-12-11

### Changed

- The Dashboard filters are more compact. One account picker on the pinned tab bar replaces the Provider and Account dropdowns, so you can change it without scrolling back up. Choose all accounts, all accounts of one provider, one account or unknown history. **View usage** on an account card selects the same scope in the picker. Date ranges use shorter labels (**5h** and **7d** for quota cycles), and Model, grouping and reset share the date row.

### Fixed

- Storage cleanup continues when saved snapshots have missing content, reports incomplete history, and keeps all remaining referenced files. Incomplete restore history can still be selected for deletion.
- Cleanup previews open faster in large stores by skipping unused snapshot contents and reusing metadata within each scan.
- **Clean all review data** explains when recent snapshots remain protected for 10 minutes and shows when to retry cleanup for them.

## [0.1.60] - 2026-12-10

### Fixed

- The **Progress** status bar style shows the filled **5h** and **7d** badges again instead of spelling out "5-hour" and "weekly".

## [0.1.59] - 2026-12-08

### Added

- Open **Native Conversations** from the Conversations header to browse saved chats across open workspace folders. Filter by provider, use VS Code’s Find/Filter, or move the view to another sidebar tab or the bottom panel. Conversation rows sit beneath their section headings and show compact provider icons. Workspace pins appear above the date groups and follow the active filters. Use the pin button in a conversation history row or **Unpin conversation** in the native view.
- Claude Code history and Review’s **Open conversation** open the official Claude Code extension by default. To use the built-in chat, choose **Agent Tandem** under Dashboard Preferences → **Extension tools → Claude conversation target**, or set `agentTandem.claudeConversationTarget` to `agentTandem`.

### Changed

- Use **Open native review** in the Review header to open a sidebar view with workspace-specific **View as Tree / View as List** preferences. Click a file to view its diff or use **Open file** to jump to the workspace file. Groups show provider icons, with **Shared** and **Unassigned** for other changes. **Review Latest Changes**, bulk actions, and **Undo** are available in the menu, and native reverts ask for confirmation.
- Review uses consistent icons for multi-file diffs and bulk reverts. **Review latest** sits beside Refresh, narrow panels keep the file picker visible, and image comparisons offer an **Actual size** toggle. Review menus use shorter labels.
- Native Review and Conversations use dedicated icons and show their full Agent Tandem titles when moved into standalone tabs. Only pending Review changes contribute to the badges.
- Dashboard navigation uses a collapsible sidebar for Dashboard, Accounts, CLIs, Preferences, and Storage. Collapsed entries show their names on hover, and **Open Chat** is in the dashboard editor’s **⋯** menu.
- **Manage CLIs** opens the dedicated Dashboard **CLIs** page. Switch between Codex and Claude Code to see provider-specific diagnostics, with **Scan**, **Check versions**, and **Add** beside the tabs.
- **Preferences** groups each section in one card with dividers between settings. **All extension settings** is beside the **VS Code settings** description.
- Dashboard tabs share consistent card spacing and section headings. Summary cards sit below the **Overview** tab, **Details** gives API token metrics and estimated costs their own cards, and reporting coverage sits with **View local breakdown**. Filters wrap, Refresh stays in the header, and charts leave room for value labels.
- Dashboard **Conversations** lets you search by conversation or project and click anywhere on a row to open usage details. The dialog shows the title, project, and dates and offers **Assign this conversation**.
- Click anywhere on a period row in the dashboard’s model breakdown to expand or collapse it. The quota estimate column no longer has a vertical divider.
- **Add account** opens a dialog that closes after success and shows errors in place for retry. Account cards group email and plan above provider details and mark active accounts with an **Active** chip. Dashboard **Overview** puts **View usage** and **Assign history** together.
- Account views and quota hovers use **5-hour** and **weekly** text labels. Quota hovers pair the account email and plan with the provider logo, show usage in two columns with wider bars, and display reset countdowns like `· in 56m`. The Preferences preview matches the live hover.
- Storage renames **App data** to **Extension data** and adds **Refresh** for the selected tab. **Restore history** and **Extension data** share a **Cleanup** dialog, and **Clean up unused files** opens it with **Unused snapshots** selected. Storage status appears while loading or cleaning up, and the **AgentTandem data** card shows the folder path and its actions together.
- **Storage → Conversations** loads more rows as you scroll and shows Archived and Protected chips beside titles. Filters share a card with **Delete all matching**. The selection area shows matching and protected counts beside **Select visible**, and the bottom bar shows the selected count, size, and actions.
- Dashboard, Accounts, Preferences, chat, and Review share compact controls and theme colors. Buttons, search fields, pickers, and checkboxes use consistent sizing and focus styling. Pinned tab bars share spacing and show a shadow while content scrolls.

### Removed

- Removed quota progress and reset controls from Dashboard **Overview** account cards, and banked reset counts, expiry details, and controls from **Quota** account cards.
- Removed the status banners at the top of the Review sidebars and diff editor, including tracking, saving, and already-applied messages.
- Removed **Quick Accounts** from the Accounts page header. Open it with its keyboard shortcut or from the Command Palette.

### Fixed

- In **Storage → Conversations**, Shift-click selects or clears a range while skipping protected chats. Choosing a **Last message** age switches to **Old chats** or keeps **Archived** selected while browsing archived chats.
- Storage tabs use consistent content widths and input styling. **Technical breakdown** shows a single expansion chevron, and the **Restore points** size limit matches other dashboard inputs.
- The dashboard keeps the activity chart and provider totals aligned as results change. Quota cycle bars distinguish remaining quota from the recorded drop, quota summaries reflow as space changes, and account cards display `0% / hour` when no measured rate is available.
- Codex and Claude Code sign-in changes from terminals, other windows, or Agent Tandem offer **Restart Extension Host** without duplicate prompts on refresh.

## [0.1.58] - 2026-12-02

### Fixed

- Refreshing saved Claude Code accounts uses the active CLI sign-in for its matching account, preventing duplicate token refreshes and protecting saved sign-ins from account switches. If a saved sign-in belongs to a different account, select **Sign in** on that entry to repair it.

## [0.1.57] - 2026-11-26

### Fixed

- Saved account data is protected against corruption if a power loss or crash interrupts an update. If the account registry is unreadable, the error shows the path to `accounts.json`.

## [0.1.55] - 2026-11-25

### Fixed

- Switch saved accounts or open **Quick Accounts** directly from the Codex and Claude Code quota hovers. The Codex hover offers **Use 1 reset** when an earned reset is available.

## [0.1.54] - 2026-11-23

### Added

- The dashboard’s model breakdown estimates quota used by model and period from the account’s observed tokens per 1% of quota. Hover over an estimate to see both quota windows when data is available.

## [0.1.53] - 2026-11-21

### Fixed

- Conversation cleanup reaches confirmation sooner and deletes batches of Codex chats faster. The Dashboard stays responsive and keeps token counts for deleted chats.

## [0.1.52] - 2026-11-21

### Fixed

- Large storage cleanups continue deleting other files while temporarily locked files wait for a retry. The Dashboard stays responsive and the time estimate follows recent progress.

## [0.1.51] - 2026-11-20

### Added

- Read saved Codex and Claude Code transcripts from **Subagents** and select **Back** to return to the parent chat.
- Use keyboard shortcuts to focus chat, start a conversation, search history, pick a changed file, or open Quick Accounts. Hints show platform-specific keycaps.
- Edit changed text in Review and select **Save edits** to write it to the workspace. Saved edits remain available for Accept or Reject.

### Changed

- The sidebar shows the current chat or section and offers **Back** where available. **New chat**, **Conversation history**, and **Review changes** are in the title bar, with **Open in tab** and **Getting started** in its **⋯** menu.
- Conversation history groups chats by their last active day and expands matching days during search. Chat groups messages by local day, shows timestamps on hover, and groups consecutive tool calls and results under **Tools**.
- Turn on Codex **Fast mode** in the model picker and turn it off with the lightning chip. Select the current reasoning level to open its keyboard-accessible slider.
- Click file rows in chat or Review to open diffs. Review shows a pending file count, offers **Undo** in Workspace Changes, and reveals files in Explorer when `agentTandem.revealReviewFileInExplorer` is enabled.
- Review reverts, checkpoint restores, agent approvals, and saved-history cleanup use VS Code-themed dialogs.
- **Manage CLIs** shows versions, installation origins, and diagnostics, with a two-step **Add** wizard and in-place editing. Set defaults and project overrides there or use **Choose Codex CLI** and **Choose Claude Code CLI** for project selection.
- Dashboard and Review share the chat dropdown style, date fields use a themed calendar, and Preferences groups settings into **Status bar**, **Dashboard**, and **Extension tools**.
- The Review status bar hover puts pending files first. Quota hovers and their Preferences previews show reset countdowns and earned-reset expiry when available.
- **Clean all review data…** in **Storage → App data** previews removal of review snapshots, restore points, and tracking data. It stops change tracking for affected projects and can also clear pending review. Storage deletions show progress, estimated time left, and space freed.

### Removed

- Removed the standalone Diagnostics page and CLI picker. **Change tracking…** is available from Review’s **⋯** menu. Storage details moved from quota hovers to **Storage**.

### Fixed

- Storage cleanup handles large projects and missing tracking snapshots, retries briefly locked files, and waits for other storage operations. Previews open faster, and removing a project’s change tracking and its restore history together frees their shared space.
- Accepting or rejecting a Review block keeps the diff anchored while the file has pending changes. **Open conversation** opens the chat directly.
- The last chat message scrolls clear of the message navigator. Conversation history omits Codex subagents and Guardian reviews, and Quick Accounts shows each email once per entry.
- Fixed a missing Agent Tandem view icon and an outdated VSIX packager warning.

## [0.1.50] - 2026-11-18

### Fixed

- **API equivalent** costs now include more OpenAI and Claude models, including GPT-6.2 Sol, GPT-6.2 Astra, GPT-6.1 Terra, Claude Fable 5.2, and Claude Mythos 5.2. Estimates apply applicable long-context rates and recalculate existing history on the next usage read.

## [0.1.49] - 2026-11-17

### Added

- **Restore code** works for messages sent from the Codex and Claude Code CLIs and extensions while change tracking is on. The restore preview lists all files that would change when returning the workspace to its last tracked state before the message. **Undo restore** brings back the state from before the restore.

### Changed

- Checkpoint restores capture recent saved edits before showing the preview and keep change tracking active after the restore.
- In Git repositories, change tracking reuses unchanged files from Git to speed up capture and reduce disk use. Existing baselines migrate on the next scan. If a needed Git object is missing, Review skips the affected file and shows a notice.

## [0.1.48] - 2026-11-08

### Fixed

- Codex usage matches accounts using recorded quota reset times, including after an account switch. When quota evidence is unavailable, older usage can be inferred from weeks where every recorded thread has the same known creator. Native account evidence and manual assignments take priority.
- Claude usage uses the session owner recorded by recent Claude Code versions. Responses copied across accounts fall back to quota matches or the active CLI sign-in.

## [0.1.47] - 2026-11-08

### Fixed

- Device **Tokens per 1% quota** estimates exclude usage attributed to other accounts. Previously saved device estimates are excluded from calculations until new usage is recorded.
- Quota cycles start on the correct boundary when a reset occurs between readings. Previously saved cycles longer than their quota window are excluded from estimates.

## [0.1.46] - 2026-11-06

### Changed

- Updated the documentation screenshots for accounts, usage dashboards, chat, Review, and Storage.

## [0.1.45] - 2026-11-06

### Added

- **Storage → App data** shows usage and cleanup policies by data type. Use **Clean now** or **Preview unused files…** to manage review snapshots, **Compress** to shrink saved token history, or **Delete kept history…** to remove token counts from deleted chats.
- AgentTandem automatically cleans up unused review snapshots and enforces a rolling 5 GB data limit. When the limit is exceeded, unused snapshots are removed first, followed by the oldest message restore points. Pending changes, tracking baselines, the last undo backup, token history, accounts, and attachments are protected. Set `agentTandem.storageLimitGB` to `0` to disable the limit, or use `agentTandem.autoCleanReviewData` to control automatic snapshot cleanup.
- On Windows, Storage explains how to exclude the AgentTandem data folder from antivirus scanning to speed up snapshot writes, with options to copy the folder path or Defender command and open Windows Security.

### Changed

- **Tokens per 1% quota** aligns each cycle’s figures with its chart column and shows up to 30 cycles with **Show all**.
- Background change tracking normally scans only files reported by VS Code. Refresh, opening Changes, and agent turns still scan the entire workspace.
- Review computes diffs in the background to keep VS Code responsive when comparing large changes.

### Fixed

- API **Tokens per 1% quota** ignores zero starting totals and excludes extreme outlier cycles from estimates.

## [0.1.44] - 2026-11-05

### Added

- Usage from external Claude Code and Codex chats falls back to the **Active CLI sign-in** when account evidence is unavailable. Quota matches and manual assignments take priority.

### Changed

- VS Code windows share recent quota and sign-in results. Switching accounts, signing in, or changing CLIs still triggers an immediate refresh.
- **Assign history** opens a dialog from the current dashboard tab where you can make and remove assignments.
- Local and Device **Tokens per 1%** estimates identify conversation quota equivalents as **this device only** and explain how usage on other devices can affect the estimate.

### Fixed

- Delayed readings from another VS Code window no longer create false quota spikes, cycle boundaries, or account matches when later readings confirm the dip was stale.

## [0.1.43] - 2026-11-05

### Changed

- Use **Open Dashboard** from the sidebar toolbar, command palette, quota hover, or account picker. The editor tab is named **AgentTandem Dashboard**.
- The account picker now sits beside **Overview**, **Quota**, **Conversations**, and **Details** on the pinned tab row.

### Fixed

- Switching dashboard tabs reveals the start of the selected section. Keyboard navigation keeps the selected tab visible in narrow panels.

## [0.1.42] - 2026-11-05

### Added

- Earned Codex resets show their titles, expiry dates, and time remaining in the quota hover and through **Banked resets** on account cards.
- Use **AgentTandem: Diagnostics** from the native overflow menu or command palette.

### Changed

- Sidebar and editor-tab actions use VS Code’s native **⋯** menu. **Settings** opens the dashboard and its settings tabs, and the account picker offers a single **Open settings** entry.
- Dashboard, Accounts, and Storage tabs stay pinned, and the settings tab bar and date chips scroll horizontally in narrow panels. The dashboard’s account picker replaces the **All accounts** back bar.
- Quota labels use filled **5h** and **7d** badges, and the account picker groups each quota percentage with its reset countdown.
- Popovers, dropdowns, and dashboard date controls follow the VS Code theme. Popovers use an opaque background in high-contrast and reduced-transparency modes.

### Fixed

- The quota hover opens without waiting for an account refresh. The status bar warns at 25% remaining and shows an error when quota is exhausted, matching the hover.
- Dashboard tabs stay clear of the account picker while scrolling. Switching between Codex and Claude accounts keeps the selected quota-cycle range.
- Banked reset details reopen on hover or focus after dismissal with Escape.

## [0.1.41] - 2026-11-03

### Added

- Dashboard: filter usage by **5h cycle** or **Weekly cycle** of one account, between its quota resets. Step through recorded cycles, see hourly or daily activity, quota used in the cycle and the provider's unattributed tokens in the same window.

### Changed

- Dashboard: replace the long page with date chips, a summary of tokens, API-equivalent cost, quota and unknown-account tokens, and **Overview**, **Quota**, **Conversations** and **Details** tabs. **View usage** on an account card now filters the whole dashboard; the separate **By account** / **All accounts** view selector is gone.

## [0.1.40] - 2026-11-03

### Fixed

- Usage: report truncated or incomplete compressed Codex history as unreadable instead of counting a partial file.

## [0.1.39] - 2026-11-03

### Added

- Usage: attribute Codex and Claude responses without account evidence to the one account whose quota rose around them. Matches are saved under **Matched from quota changes** and never replace native evidence or a user assignment. Responses that match no account or several stay **Unknown account**.

- Usage: keep token counts after a transcript is deleted, whether by conversation cleanup or a CLI's own retention. The conversation stays in the dashboard marked **Transcript deleted, tokens kept**, and only **Delete kept token history…** removes the counts, after a confirmation.

- Storage: confirm the conversation count and active filters before permanent deletion, including any subagent history deleted with its parent. Pause on deletion errors with **Skip**, **Skip All** for the same provider and error, or **Cancel**. Cancellation stops remaining deletions and reports the work already completed.

### Changed

- Agent sidebar tab: remove the 900px maximum width so the chat fills the available width.

### Fixed

- Usage: count compressed Codex history. Rollouts Codex stored as `.jsonl.zst` were skipped, so their tokens and conversations were missing from the dashboard and could not be assigned. Compressed files are decoded as a stream and cached; files that cannot be decoded are reported as unreadable.

- Claude: find the CLI bundled with the Claude Code editor extension when no `claude` is on PATH, instead of failing with "claude was not found". A PATH CLI still takes precedence, and the bundled CLI appears in Manage CLIs.
- Match quota burn-down chart legends to the visible chart lines.

## [0.1.38] - 2026-10-31

### Added

- Usage: correct historical account switches for selected response IDs. Corrections appear as **User confirmed**, take priority over broad conversation or date assignments, and can be removed in the dashboard.

## [0.1.37] - 2026-10-31

### Added

- Accounts refresh automatically after a Codex or Claude Code terminal sign-in. Renewed credentials are verified and saved until you choose **Switch account**, and a manual refresh shows progress.

## [0.1.36] - 2026-10-30

### Changed

- Accounts: check saved-account quota in the background at most every ten minutes, with a one-minute manual refresh cooldown and backoff on failures that honors a longer `Retry-After`.

## [0.1.35] - 2026-10-27

### Changed

- Dashboard: show local usage alongside API activity and the latest API reporting date. Improve quota cycle boundaries and estimates when recording starts partway through a cycle.

## [0.1.34] - 2026-10-27

### Added

- Accounts: use the macOS Keychain when reading and switching Claude Code sign-ins.

## [0.1.33] - 2026-10-27

### Added

- Review: display Shift_JIS and EUC-JP Japanese text and support individual change decisions when both sides use a compatible encoding, preserving the original bytes. Keep incompatible encodings under whole-file review.

### Fixed

- Handle localized Git output reliably when capturing review files.

## [0.1.32] - 2026-10-26

### Fixed

- Recover saved account labels when provider metadata contains placeholder labels.

## [0.1.31] - 2026-10-25

### Changed

- Show quota reset times and summaries in account hovers and preserve the selected dashboard account when switching sign-ins.

## [0.1.30] - 2026-10-22

### Added

- Storage: add **Clean accepted**, **Clean history (keep pending)** and **Clear saved review data…** with exact cleanup previews. Show space retained by saved comparisons and revert Undo. Clearing saved review data also removes checkpoints and restore backups and stops tracking; workspace files, chats and recorded demos are kept.

## [0.1.29] - 2026-10-22

### Fixed

- Improve organization name matching and legacy Claude profile recovery so saved accounts remain recognizable.

## [0.1.28] - 2026-10-22

### Changed

- Improve the status-bar account picker with clearer account and quota details, separate dashboard and account-manager shortcuts, and an action to use an available earned Codex reset.

## [0.1.27] - 2026-10-22

### Added

- Dashboard: show estimated full-cycle token capacity and tokens left for 5h and Weekly quota windows, with the observed quota interval and calculation basis.

## [0.1.26] - 2026-10-22

### Added

- Dashboard: switch cycle charts between Tokens / 1%, Recorded tokens and Full quota estimate, inspect cycle details, and compare against the weighted average while keeping API, Local and Device estimates separate.

## [0.1.25] - 2026-10-21

### Added

- Codex: automatically select a valid CLI from PATH, then fall back to the current VS Code host's Codex extension. Improve bundled CLI discovery across platforms in **Manage CLIs**, while retaining explicit project selections.

### Changed

- Polish webview controls, scrollbars and hover hints, and preserve interface state across refreshes.

### Fixed

- Package the versioned VSIX correctly on Windows.

## [0.1.24] - 2026-10-19

### Fixed

- Review: stop tracking untracked files newly covered by Git ignore rules, removing stale generated files from pending review while retaining tracked files.

## [0.1.23] - 2026-10-18

### Added

- Review: select the file being reviewed in VS Code's Explorer as you move between changed files, in both the Monaco review and native diffs. Review files open from snapshots, so Explorer's own auto-reveal never followed them. Keyboard focus returns to the editor; deleted files are skipped. Turn off with `agentTandem.revealReviewFileInExplorer`.

## [0.1.22] - 2026-10-17

### Added

- Offer a window reload after a Codex or Claude Code account switch so native extensions can pick up the new sign-in.

## [0.1.21] - 2026-10-17

### Added

- Storage: highlight space at the top of every Storage tab. **In use now** totals Codex chats, Claude Code chats and AgentTandem data with a share bar; **Freed so far** keeps a lifetime total of space reclaimed by conversation, restore history and unused-file cleanup, with counts and the last cleanup, saved across restarts.
- Storage: filter conversations by the local calendar year of their last message. The Year list shows each year with its chat count and combines with the age, date, provider, status and search filters, so Delete all matching can clear a whole year at once.
- Storage: add a sortable Last message column, default to oldest first, and filter by a chosen cutoff date. Delete matching removes every eligible filtered conversation, including unloaded rows; Delete selected removes the selection immediately. Keep file checks and active-session protection, and reject cascading subagent history newer than the cutoff.
- Support Shift-click range selection and deselection in conversation cleanup and restore history. Follow the displayed filtered order, skip protected conversations and retain the selection anchor across list updates.
- Storage: add optional native Codex and Claude Code conversation cleanup across projects, with age/provider/archive/search filters, explicit selection, a file and size preview, and deletion progress/errors. Protect open, queued and recently updated sessions; recheck previewed files and include subagent payloads. Use native provider deletion to keep their indexes consistent.

### Changed

- Open Git image changes in AgentTandem's Before / After view. Clicking an image in Source Control, or a Git image diff tab restored after reload, no longer reaches VS Code's built-in binary image diff, which fails with "Cannot read properties of undefined (reading 'selection')" and closes. Staged changes compare HEAD → index, unstaged index → working tree (untracked as added), with file navigation across changed images. Also available as **AgentTandem: Open Image Changes**; turn off with `agentTandem.openGitImageDiffs`.
- Review: add **Reject all** beside **Accept all** in the file toolbar. It restores the displayed file to its saved baseline after a confirmation naming the file, binds to the shown file and revision like Accept all, and can be undone. Accept/Reject buttons in the review editor are now rounded pills, set apart from the square navigation controls.
- Storage: Delete all matching now deletes everything the filters match in one run instead of only the rows whose dates had loaded. The host reads pending message dates first, then deletes; conversations that are protected or have newer subagent history are kept and reported instead of failing the run. A dialog shows progress and the result, with deleted and kept conversations and their reasons.
- Storage: show the conversation list without waiting to decode compressed Codex history. Message dates for `.jsonl.zst` rollouts are read in the background (rows use the newer file time, marked ~, until then), saved across VS Code restarts, and stopped before any deletion. Decoding parses only candidate message lines.
- Simplify Storage into Conversations, Restore history and Unused files views. Open native chat cleanup with an automatic scan, quick age/archive presets, a searchable list and a nearby selection summary. Replace the crowded deletion area with a focused review step, preserve list focus/scroll during unrelated updates and keep navigation usable in narrow editor panes.

### Fixed

- Fix Codex conversation cleanup failing with "rollout … is empty" for early (pre-`session_meta`) rollouts. Current Codex CLIs cannot read or index them, so AgentTandem now deletes those files directly when Codex has no index entry for them; indexed threads still use `thread/delete`.
- Fix conversation deletion failing with "Wait for the active agent or conversation sync to finish" while no agent was running. The 5-second history sync now pauses during deletion and an in-flight sync is awaited instead of rejecting the run.
- Fix native conversation cleanup failing on Codex `.jsonl.zst` history. Read a bounded Zstandard prefix without unpacking files into the history folder, include compressed payload paths and on-disk sizes in previews, recognize early flat session metadata, and leave empty rollout placeholders untouched. Retain stale-preview and subagent protections during native deletion.

## [0.1.20] - 2026-10-16

### Fixed

- Retry temporary Windows file deletion failures when releasing storage locks.

## [0.1.19] - 2026-10-16

### Changed

- Dashboard: View usage now opens a dedicated account page with an "All accounts" button to return to the account overview. Tokens per 1% quota gives each provider a full-width row with its 5h and Weekly windows side by side, so a single account no longer fills only half the width.

## [0.1.18] - 2026-10-16

### Added

- Storage: let users free change tracking baselines, which can hold most of the stored data for large projects. They appear per project in Restore history and as an opt-in "Change tracking baselines" choice in Clean up…; deleting one stops tracking for that project (pending review stays) and also sweeps the old unused baselines left by earlier scans.

### Changed

- Storage: sort restore history by the space each conversation actually frees (snapshot data shared with other history or Review no longer inflates its size), show the referenced total beside it, and add Quick select presets for the biggest space savers and history not saved in 7+ or 30+ days.

## [0.1.17] - 2026-10-15

### Added

- Configure status-bar progress, ring, minimal, text and icon styles, countdowns and provider colors. Select message checkpoints, restore backups and unused snapshots for cleanup with preview and progress.

## [0.1.16] - 2026-10-15

### Changed

- Replace generic status-bar symbols with dedicated Codex blossom and Claude starburst icons in every display mode; match the Preferences preview and retain quota colors and accessible labels.

### Fixed

- Keep Storage inspection and snapshot cleanup working when Codex profile temporary folders contain linked tool launchers; skip those links without following or deleting them, while retaining link guards for credentials and snapshot data.

## [0.1.15] - 2026-10-15

### Changed

- Update the README and account-management and dashboard screenshots.

## [0.1.14] - 2026-10-15

### Added

- Project remaining quota to the reset time, show consumption pace and estimated exhaustion, and break down dashboard usage by period and model.

## [0.1.13] - 2026-10-15

### Added

- Cache account quota across sessions and improve native Codex and Claude applied-edit capture for conversation grouping.

### Changed

- Recognize Git-committed changes during review so committed content is treated as accepted.

## [0.1.12] - 2026-10-14

### Fixed

- Correct the quota status tooltip for the usage dashboard shortcut.

## [0.1.11] - 2026-10-14

### Added

- Search and switch saved accounts from a quick picker showing quota and reset status. Configure quota status-bar providers, fields, windows, placement and style, and assign historical usage to accounts.

## [0.1.10] - 2026-10-14

### Added

- Show banked resets with countdowns and reset details.

## [0.1.9] - 2026-10-14

### Fixed

- Resolve webview resources correctly in remote and WSL workspaces; document WSL setup.

## [0.1.8] - 2026-10-13

### Added

- Manage and switch native account profiles, inspect Cursor and Antigravity desktop accounts, and estimate quota consumption pace.

## [0.1.7] - 2026-10-13

### Changed

- Clarify usage instructions in the README.

## [0.1.6] - 2026-10-13

### Changed

- Maintenance release with updated external change-tracking regression coverage.

## [0.1.5] - 2026-10-13

### Added

- Automatically publish tagged releases to VS Code Marketplace after validation.

## [0.1.4] - 2026-10-13

### Added

- Review saved Before / After image snapshots for added, modified and deleted images, with whole-file decisions and navigation.

### Changed

- Persist account-matched API quota baselines and keep API token estimates separate from Local estimates.

## [0.1.3] - 2026-10-13

### Added

- Add direct Previous/Next file navigation and Alt+PageUp/PageDown shortcuts in both review modes, plus a changed-file picker. Native review also provides editor-title controls and a clickable File x/y status-bar counter.

### Changed

- Default local and Marketplace review to a bundled Monaco Webview with full-file syntax highlighting, inline red/green diffs, search and colored Accept, Reject, Next change and Next file buttons above each edit. Keep native diff available as an option. Preserve snapshot decisions, Undo, group scope and protection for stale previews, newer edits and unsaved buffers.
- Document Tracking on as the first setup step and explain review editor selection in the README and walkthrough.

## [0.1.2] - 2026-10-12

### Changed

- Rename the extension and repository branding from AgentDock to AgentTandem.

## [0.1.1] - 2026-10-12

### Added

- Add version bump commands and atomic release pushes, with GitHub Releases generated from git history.

### Changed

- Refresh the extension icon, feature screenshots and contributor guide; use native editor diffs in the documentation.

### Fixed

- Correct Windows CI paths.

## [0.1.0] - 2026-10-12

### Added

- Open AgentTandem as a Review companion for native Codex/Claude chat. Add collapsible conversation groups, passive pending badges and a status-bar shortcut to the latest conversation diff. Preview file/group Revert before confirmation; persist Undo for the latest file/group/hunk Revert with scope guards, interrupted-decision recovery and cleanup protection.
- Add Settings → Storage with the runtime data path, category sizes, folder reveal and exact cleanup previews. Remove only unused snapshots/blobs older than 24 hours, revalidate references before deletion, and coordinate snapshot writers/cleanup across windows. Preserve tracking baselines, pending file/hunk Revert, message checkpoints, Undo and demo history; keep native conversation history and usage/account records intact. Report changed targets, failures and blocked cleanup.
- Add persistent external change tracking for Codex/Claude used outside AgentTandem. Capture disk edits from a workspace baseline, auto-refresh pending review, flush on stop, and rebase file/hunk decisions to prevent recapturing own reverts. Label external changes without guessing their writer.
- Read Codex server token activity through account/usage/read and display account-bound lifetime metrics and daily/weekly/monthly buckets separately from Local counts. Label API, Local and Estimate sources; preserve missing metrics, expose unavailable API reasons, and never add API and Local totals together. Use native workspace identity when reported.
- Separate usage and API equivalent cost by account with an account filter and breakdown. Persist native account evidence per response/turn across resume, forks and reload; keep unattributed historical/external usage under Unknown account. Match tokens per quota percentage point only to the exact current provider/account/organization.
- Add dashboard shimmer skeletons for initial loading, retain existing values while refreshing, and respect reduced motion and high contrast. Color quota status by the lowest remaining window and tint the agent activity strip for working, waiting, saving and stopping.
- Support clipboard image paste, file drag/drop and a multi-file picker in chat, with previews, removal and attachment-only messages. Preserve attachments through queues, retries, native history refresh and edit/resend. Send native Codex image/audio/file inputs and Claude image/PDF content blocks; stage other files outside the project for the agent to read.
- Add filtered API-equivalent USD totals and provider/model/day/week/month costs using verified standard model rates. Price deduplicated responses before aggregation, separate cache reads/writes and output, retain Claude one-hour cache writes and mark unknown models Unpriced.
- Estimate local tokens per percentage point of each provider's current 5-hour and weekly quota. Match recent timestamped usage to native reset windows, project total/remaining capacity and explain unavailable or stale data; keep estimates independent of history filters.
- Give each pending block a themed action card above it: a Block i/n chip, its added/removed line counts and Accept, Reject and Next change buttons with keyboard hints. Fall back to an Accept | Reject | Next change code lens row wherever the proposed inset API is unavailable, so released VS Code builds and installed VSIX packages keep per-block review; never render both styles at once. Enable `diffEditor.codeLens` when opening a review, add `Alt+Y`/`Alt+N`/`Alt+Down`/`Alt+Up` keybindings, keep every action bound to its own immutable hunk and revision, and drop stale actions without writing files. Add `agentTandem.blockActionsStyle` (`auto`, `lens`, `off`).
- Trial an in-editor File i/n button using the proposed editorInsets API while retaining native diffs and floating arrows. The button scrolls with the code and opens a changed-file picker. Add a setting to hide it; document the proposed API lifecycle warning when VS Code disposes an editor.
- Add floating Previous/Next change buttons inside native single-file and multi-file diff editors, with native hunk navigation and wrapping. Scope menus to AgentTandem comparisons and enable the proposed content menus for the local VSIX install; preserve and back up existing runtime arguments. Verify rendered menus and actual mouse clicks in an isolated VS Code renderer.
- Open changed-file links directly in the native VS Code diff editor and View changes/Cumulative in the multi-file changes editor. Preserve immutable snapshots through Accept/reload, added/deleted empty sides and complete large-file content; keep review decisions in AgentTandem.
- Discover versioned Windows Codex desktop binaries and app-server daemon releases, including custom CODEX_HOME and current junctions. Rescan refreshes versions and repaired errors while preserving names, enabled flags and selections.
- Keep Restore visible beside Edit on every user message. Disable unavailable checkpoints with an explicit explanation, show checkpoint preparation state, and enable the action as soon as the saved snapshot arrives.
- Give user messages a quiet theme-derived surface and compact, visible edit/restore actions. Add persistent before-send checkpoints for Codex and Claude, native-history message matching, branch inheritance, affected-file previews, stale/dirty/link/blob guards, interrupted-restore journalling and Undo restore. Restoring code preserves chat history and reconciles pending review.
- Share one themed dropdown component across model, reasoning, access, CLI management, agent questions and diff selection; preserve native value/form validation with custom listbox navigation, descriptions, selected checks and viewport-aware placement.
- Show latest context tokens/capacity/cache reads for both CLIs. Estimate Claude cache expiry only from reported TTLs, retain the original measurement across sync/reopen and invalidate on model changes. Codex cache TTL remains explicitly unavailable.
- Add reasoning effort from Codex/Claude model capability metadata, persist it per project/provider/model, validate stale levels and forward the setting on start/resume/fork. Auto inherits native CLI configuration; unsupported models remain Auto.
- Manage Codex and Claude CLI installations: persisted names/paths/versions, add/edit, enable/disable, remove registry entries, explicit scan and version checks, machine defaults and project selection.
- Native access mode picker in the composer: Codex Agent/Read only/Full access and Claude Ask/Auto edits/Plan/Auto/Don't ask/Full access. Full access reaches the actual CLI sandbox/permission settings without an extra approval dialog.
- Native Codex turn-boundary forks and Claude message-boundary forks, fresh context for first-message edits, host validation/stale-history guards, persisted edit drafts, and live provider context-isolation coverage.
- Added real Windows descendant-process isolation coverage and live Codex/Claude Stop, partial review, resume and Revert checks in VS Code.
- Visible working strip for Codex/Claude with animated provider ring/dots, real tool activity, preparing/finishing/waiting states and Stop.
- Applied changes pending review above the composer: file list, line counts, immutable diff, Accept/Revert per file or all.
- Persistent project review across chat turns, history refresh and VS Code restart; cumulative original baseline until accepted.
- Real workspace snapshots for both providers, partial-turn/reload recovery and guarded revert preserving later/unsaved edits.
- Real Codex/Claude edit/add/delete review tests in a disposable VS Code Extension Host.
- Editable chat composer: Enter to send, Shift+Enter for newline, per-session drafts and failed-message retry.
- New/resumed Codex app-server and Claude SDK conversations, streamed replies, tool output, Stop and permission prompts.
- Conversation-first layout, compact history/search and VS Code Codicons.
- Automatic current workspace root; multi-root follows the active editor without a project picker.
- Safe Markdown replies, code blocks and collapsed tool activity.
- Single sidebar panel for conversations, tool activity, inline changes and diagnostics.
- Distinct Claude Code/Codex icons, provider labels and session filter.
- Project conversation browser for existing local Codex and Claude Code sessions.
- Automatic transcript sync, provider isolation, project boundaries and selection persistence.
- Bundled official Claude Agent SDK session history reader; no inference required to read history.
- Native step tree and preview panel.
- Immutable content-addressed snapshots for serialized local operations.
- Per-step and cumulative diffs, multi-file changes editor and single-file fallback.
- Session persistence and interrupted-run recovery.
- Codex app-server handshake/model catalog check and Claude CLI availability check.
- Integration tests in the real VS Code Extension Development Host.

### Changed

- Queue snapshot operations per storage folder within each window before acquiring the shared lock. Allow up to two minutes for another window's capture/cleanup, and require detached callbacks to reacquire released locks.
- Persist a token-only native history cache across reloads, reparse only changed files and reapply account evidence on every aggregation. Skip unrelated settings updates during chat/review activity, preserve dashboard history tables on quota updates and reuse numeric formatters.
- Show the actual pending file list on Changes, grouped by native conversation. Persist AgentTandem turn identity and bind draft sessions; verify timestamped successful Claude Edit/Write/MultiEdit and Codex apply_patch history against captured content before linking external edits. Keep unknown and shared edits explicit. Scope chat review, group decisions and native diff navigation to their conversation, and protect intermediate evidence blobs during cleanup. Avoid creating workspace settings files merely by opening a review diff.
- Automatically track trusted local workspaces, remember an explicit pause per workspace, and expose colored Tracking on/off with pending counts beside quota in the bottom status bar. Keep AgentTandem chat available while tracking. Show a native four-step getting started walkthrough once, with manual access from commands and menus.
- Open native reviews in inline mode, with old/new lines in one pane, and present a compact Accept | Reject action row for each pending block, styled like conflict-resolution links. Use the workspace's native diff layout setting for single and multi-file views.
- Place a separate Accept/Revert pair immediately above each pending diff block using editor insets. Bind each pair to its immutable hunk and revision so clicks act on that block independently of the cursor; mount controls near the viewport and clear them before navigation. Preserve EOL/UTF-16 encoding, accepted content across later turns and other pending blocks. Reject stale previews and later saved/unsaved edits; retain file-level review for binary/large files.
- Keep the complete change set when opening a single review/step file. Continue Previous/Next into the adjacent file at a hunk boundary, including added/deleted files, wrap the set, serialize rapid clicks and persist navigation across reload. Show the current/total file count in diff titles and the editor status bar; update it during native multi-file navigation.
- Resolve Windows npm Codex binaries in both the current vendor/bin and legacy vendor/codex layouts, including nested platform packages and changing NVM junctions. Preserve terminal PATH selection and report genuinely missing binaries.
- Isolate all native live-test provider histories with per-run CODEX_HOME/CLAUDE_CONFIG_DIR, seed login/config only and refuse shared-history legacy reopens. Exclude known old AgentTandem test run directories from parent-project conversation lists for both providers, preserving normal nested chats and literal pasted test prompts.
- Compact the composer to a small model trigger, access selector and Send button. Open model/reasoning/provider controls in an anchored popover; support Escape, outside click, tab-out, resize, active-run locks and context changes.
- Align the composer as labeled Model, Reasoning and Access controls with adaptive columns, full-width model selection in narrow sidebars, and consistent locking/focus during active turns.
- Soften the flat interface with quiet theme-derived surfaces, fewer separators, rounded controls, a visible chat input and clearer spacing across conversations, review and CLI management. Preserve keyboard focus and reduced-motion/high-contrast support.
- Simplify CLI helper text, add provider logos, shorten long path displays with full-path tooltips, and adapt model/access controls and CLI selections to narrow/wide panels.
- Enforce the enabled CLI registry for model discovery, provider probes and chat; preserve project selection by entry ID across path edits/restart, and block unavailable selections. Remove keeps executables on disk; subsequent scans add new installations disabled.
- Verify management, disabled model/chat blocking, recovery, selection persistence and removal with real native CLIs in VS Code; add registry/webview regression coverage and a flat responsive manager.
- Flatten the chat/composer/tool surfaces, remove bubble borders and menu shadows, and keep compact model/access controls, theme colors and keyboard focus.
- Bind model catalogs and inference to the same CLI executable/version; validate stale catalog sources. Verify terminal discovery, the current Codex catalog/model switching, Claude model switching, resume and persistence in a real Extension Host.
- Remember access per project/provider across resume and restart, validate modes at the host, lock changes during active runs, and preserve provider rules and project-scoped change review.
- Edit and resend earlier user messages from history: edit in the composer, Cancel/Escape restores the prior draft, and Send branches from the preceding context while preserving the original conversation and current files.
- Permission prompts now offer Always allow using Codex's proposed command rules or Claude's project-local permission updates, plus scoped per-run approval where supported.
- Remember choices show their scope, honor provider restrictions, validate host replies, and keep Allow once/Decline separate from persisted approvals.
- Replaced the placeholder Codex terminal icon with the original SVG from OpenAI's Codex extension, with light/dark/high-contrast theme support across history, messages and working feedback.
- Removed the 100 MiB review file limit: large snapshots, integrity checks and Revert stream bytes with bounded memory; unchanged large files reuse their snapshots.
- Regression coverage for a real 105 MiB src/core file, persistence, Accept/Revert and edits made during restore.
- Working feedback stays visible across history/changes; effects pause for user input, clear after completion/Stop/error and respect reduced motion.
- Large workspace regression covers over 20,000 real files, Git/non-Git capture, review and revert; baseline capture can be stopped.
- Editor tabs and native diffs open only through explicit actions.
- Named AgentTandem — Claude Code & Codex Chat, Code Review & Usage.
- Added/deleted file previews, binary metadata, partial failure capture and Stop.

### Fixed

- Hide automatic open-page metadata in Codex response-only history so Edit and resend matches native user-message indexes instead of reporting a false provider-history change. Preserve human examples and stale-history checks; verify first/middle edits and refresh/reopen.
- Handle Windows taskkill/exit-event races when an owned descendant exits during cleanup; still reject cleanup if the root remains alive.
- Match terminal CLI PATH order including npm launchers instead of silently selecting another installed Codex binary. Add project-scoped CLI selection in Diagnostics and show CLI path/version provenance.
- Hide pure injected plugin/environment context from legacy Codex response-only history instead of attributing it to You or using it as the title. Preserve explicit human messages, quoted examples, assistant replies and tool output without rewriting transcripts.
- Align edit/resend fork boundaries with the filtered legacy history while preserving literal context blocks when native history matches explicit human prompts.
- Fixed all chat Stop controls, including stalled initialization/turn-start, pending approvals and hung Claude streams. Show Stopping/Saving changes, terminate the owned CLI process tree before review capture, preserve partial changes and resume the same conversation.
- Fixed Enter/send failing in projects over 20,000 files: removed workspace file-count/total-size limits, bounded capture concurrency and reuse of unchanged/identical blobs.
- Resolve unavailable ChatGPT Codex models from the app-server catalog without changing CLI configuration.

[Unreleased]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.75...HEAD
[0.1.75]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.74...v0.1.75
[0.1.74]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.73...v0.1.74
[0.1.73]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.72...v0.1.73
[0.1.72]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.71...v0.1.72
[0.1.71]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.70...v0.1.71
[0.1.70]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.69...v0.1.70
[0.1.69]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.68...v0.1.69
[0.1.68]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.67...v0.1.68
[0.1.67]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.66...v0.1.67
[0.1.66]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.65...v0.1.66
[0.1.65]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.64...v0.1.65
[0.1.64]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.63...v0.1.64
[0.1.63]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.62...v0.1.63
[0.1.62]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.61...v0.1.62
[0.1.61]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.60...v0.1.61
[0.1.60]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.59...v0.1.60
[0.1.59]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.58...v0.1.59
[0.1.58]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.57...v0.1.58
[0.1.57]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.56...v0.1.57
[0.1.55]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.54...v0.1.55
[0.1.54]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.53...v0.1.54
[0.1.53]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.52...v0.1.53
[0.1.52]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.51...v0.1.52
[0.1.51]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.50...v0.1.51
[0.1.50]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.49...v0.1.50
[0.1.49]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.48...v0.1.49
[0.1.48]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.47...v0.1.48
[0.1.47]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.46...v0.1.47
[0.1.46]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.45...v0.1.46
[0.1.45]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.44...v0.1.45
[0.1.44]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.43...v0.1.44
[0.1.43]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.42...v0.1.43
[0.1.42]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.41...v0.1.42
[0.1.41]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.40...v0.1.41
[0.1.40]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.39...v0.1.40
[0.1.39]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.38...v0.1.39
[0.1.38]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.37...v0.1.38
[0.1.37]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.36...v0.1.37
[0.1.36]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.35...v0.1.36
[0.1.35]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.34...v0.1.35
[0.1.34]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.33...v0.1.34
[0.1.33]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.32...v0.1.33
[0.1.32]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.31...v0.1.32
[0.1.31]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.30...v0.1.31
[0.1.30]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.29...v0.1.30
[0.1.29]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.28...v0.1.29
[0.1.28]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.27...v0.1.28
[0.1.27]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.26...v0.1.27
[0.1.26]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.25...v0.1.26
[0.1.25]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.24...v0.1.25
[0.1.24]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.23...v0.1.24
[0.1.23]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.22...v0.1.23
[0.1.22]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.21...v0.1.22
[0.1.21]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.20...v0.1.21
[0.1.20]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.19...v0.1.20
[0.1.19]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.18...v0.1.19
[0.1.18]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.17...v0.1.18
[0.1.17]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.16...v0.1.17
[0.1.16]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.15...v0.1.16
[0.1.15]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.14...v0.1.15
[0.1.14]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.13...v0.1.14
[0.1.13]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.12...v0.1.13
[0.1.12]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.11...v0.1.12
[0.1.11]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.10...v0.1.11
[0.1.10]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.9...v0.1.10
[0.1.9]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.8...v0.1.9
[0.1.8]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.7...v0.1.8
[0.1.7]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.6...v0.1.7
[0.1.6]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/coolbirdzik/agent-tandem/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/coolbirdzik/agent-tandem/compare/49618bd224ad8ef287c7560241f151b04711de3b...v0.1.1
[0.1.0]: https://github.com/coolbirdzik/agent-tandem/tree/49618bd224ad8ef287c7560241f151b04711de3b
