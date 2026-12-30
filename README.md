<p align="center"><img src="media/icon.png" width="96" height="96" alt="AgentTandem icon"></p>

<h1 align="center">AgentTandem</h1>
<p align="center">Manage AI accounts, track live quota and token usage, chat with Codex and Claude Code, and review saved code changes — all inside VS Code.</p>

Switch between multiple **Codex, Claude Code, Antigravity, Cursor, and Claude Desktop** sign-ins, monitor live quota and reset countdowns right from the status bar, inspect token burn and costs, or chat and review file snapshots without leaving your editor.

| Feature | What you can do |
| --- | --- |
| Account management | Auto-scan and switch **Codex, Claude Code, Antigravity, Cursor, and Claude Desktop** sign-ins with transactional rollback, and follow **Kimi** quota or balance by API key. |
| Live quota & status bar | Watch remaining quota, reset countdowns, burn rate, and AI credits for **Codex, Claude Code, and Antigravity** right in the status bar. |
| Token & cost dashboard | Explore per-account, per-model, and per-conversation token totals, quota cycles, cache usage, and API-equivalent cost estimates. |
| Code and image review | Compare saved snapshots, accept or reject individual blocks, navigate files, and undo the latest revert. |
| Chat and history | Run Codex or Claude Code, resume project conversations, attach files, and queue follow-ups. |
| Checkpoints and storage | Preview code restores, revert/redo turns, see what agent history takes up, delete old Codex, Claude, and Antigravity conversations, and track reclaimed space. |

## Get started

1. Install **AgentTandem** in VS Code and open your project. For chat, install and sign in to the Codex or Claude Code CLI you want to use.
2. Select **AgentTandem** in the Activity Bar. Check **Tracking on** in the status bar before asking an agent to edit. If tracking is off, click it, choose **Resume tracking** and wait until it is ready.
3. Work in your usual agent tool, or select **+** to start a built-in chat. **Dashboard → CLIs** lets you manage installations and choose which CLI this project uses.
4. Save your changes, open **Review** and select a file. **Accept** keeps the code and marks it reviewed; **Reject / Revert** restores the saved baseline. Accept does not create a Git commit.

Tracking captures saved, non-ignored files, including manual edits. It cannot reconstruct changes made before tracking starts. Running agents requires a trusted workspace and an authenticated CLI.

## Review code and images

Review opens with changed files grouped by conversation. Shared and unassigned changes stay visible when their source cannot be established. Select a file to compare immutable before/after snapshots in the bundled Monaco editor, with syntax highlighting, search and inline actions.

- **Accept** and **Revert** act on an individual change block. **Accept all** keeps all changes in the current file. **Revert all** restores the file to its saved baseline after a confirmation that names it. Newer saved edits and unsaved buffers still block a revert.
- **Previous / Next change** and **Previous / Next file** move through the review. Use the file picker to jump directly to another file.
- File and conversation **Revert** actions preview their scope. **Undo** in Workspace Changes recovers the latest file, group or block revert.
- The native **⋯** menu contains **Refresh**, **Native diff**, **Open Workspace Changes**, and **Open Conversation**. Images show saved **Before / After** versions with whole-file actions.
- Image changes opened from **Source Control** (and Git image diff tabs restored after a reload) open in AgentTandem's **Before / After** view instead of VS Code's built-in Git image diff, which in VS Code 1.142 fails on its original side (`Cannot read properties of undefined (reading 'selection')`) and closes. Staged changes compare HEAD → index, unstaged index → working tree, with **Previous / Next file** across the changed images. **AgentTandem: Open Image Changes** (Source Control context menu, image editor title, Command Palette) opens it directly; set `agentTandem.openGitImageDiffs` to `false` to keep the built-in diff. In recent VS Code versions (seen in 1.151), the built-in diff stays open when several changed images share a name or VS Code's display language is not English; right-click the file in **Source Control** and choose **Open Image Changes** there.

![Review panel grouping saved changes by Codex and Claude conversations, with shared and unassigned files](media/screenshots/review.png)

![Monaco code review with syntax highlighting, Reject all and Accept all for the file, inline Accept and Reject actions and file navigation](media/screenshots/editor-diff.png)

![Saved Before and After image comparison with whole-file review actions](media/screenshots/image-diff.png)

## Manage accounts

Run **AgentTandem: Manage Accounts**, or open **Settings → Accounts**. Filter by app and search saved profiles for **Codex, Claude Code, Claude Desktop, Cursor, Antigravity, Kimi Code and Kimi Platform**.

1. AgentTandem automatically scans your currently signed-in accounts on startup and refresh (skipping duplicates), so your active sign-ins appear without needing manual setup. Select **Add account** whenever you want to sign into another CLI profile, **Save current sign-in**, or **Import JSON**. For Claude Desktop, Cursor, or Antigravity, open the installed app and sign in there; quit Claude Desktop completely (including its tray icon) before saving.
2. Select **Switch account** to update the default CLI or IDE sign-in. Finish active agent turns first; close all windows (and `agy` CLI sessions for Antigravity) before switching desktop apps, then reopen the app afterward.
3. Follow the progress dialog and timestamped log. **Hide** keeps the operation running; **View switch log** reopens the latest result. The switch saves the outgoing sign-in, verifies the selected identity and attempts rollback if verification fails.

**Kimi** accounts use an API key instead of a sign-in. Select **Add account**, choose **Kimi Code** (coding plan: 5-hour, weekly and monthly quota, as reported by your plan) or **Kimi Platform** (official pay-as-you-go API: balance), select **Enter API key**, then pick the site that issued the key. Keys from the global and China sites are not interchangeable. The key is saved as plain text in AgentTandem's private profile storage on this computer and is sent only to the matching official Kimi host. With several keys, **Show in status bar** chooses which one the status bar follows; it does not change the Kimi CLI. Kimi chat and token history are not supported.

After a Codex or Claude Code switch, select **Restart Extension Host** to let the native VS Code extension pick up the new sign-in, or **Later** to defer it.

![Account manager with app filters, search and fictional Codex, Claude Code, Cursor and Antigravity profiles](media/screenshots/accounts.png)

Hover a provider's quota in the VS Code status bar to open the account menu: remaining quota, reset countdowns, saved accounts and **Open Dashboard** are available without clicking the status bar. Select a saved account to switch. **Refresh quota** stays in the menu; clicking the status bar opens a searchable account picker with the same labeled shortcuts. In the dashboard, **View usage** selects an account's statistics without switching its sign-in.

Quota rows use theme colors: green for healthy, amber at 25% remaining or less, red when exhausted. The active account and earned resets have distinct icons.

The hover and status bar use the same current quota snapshot. Repeated limit windows and saved copies of the same account appear once; hover percentages show quota **remaining**, and saved quota is marked **Cached quota**. A profile named after its email does not repeat that email on the next line.

Saved-account quota is checked in the background at most once every ten minutes, even with Settings closed. Opening the status-bar hover checks the same cache when VS Code enables `statusBarItemTooltip`; other builds use the background snapshot. Manual refresh has a one-minute cooldown. Reads are sequential, overlapping refreshes share one job, and failures back off from ten minutes up to two hours with jitter. A longer `Retry-After` is honored when the CLI exposes it, following [OpenAI's error guidance](https://developers.openai.com/api/docs/guides/error-codes) and [Anthropic's rate-limit guidance](https://platform.claude.com/docs/en/api/rate-limits). These cache intervals are AgentTandem defaults, not provider-published polling limits.

Saved profile identity is checked against credential metadata before native sign-in is mirrored. A different account cannot overwrite a saved profile or supply its plan/quota. Expired sign-ins keep their saved identity and require signing in again.

![Native VS Code quota hover with active account, saved-account switch links, Reset usage and Open Dashboard](media/screenshots/account-hover.png)

For the active Codex ChatGPT account, **Reset usage** uses **one earned reset** to restore eligible quota. The available count is shown beside the action. After redemption, AgentTandem reads quota from Codex again and reports the result. The action is disabled when no earned resets are available or an agent turn is active; token history stays intact. The same action is available in the account picker and dashboard account cards. Requires a selected Codex CLI that supports earned resets. See [OpenAI Docs: earned rate-limit resets](https://learn.chatgpt.com/docs/app-server#8-earned-rate-limit-resets-chatgpt).

For the active Claude Code subscription account, **Open limit resets on claude.ai** opens **Settings → Usage** in your browser, where you can use a limit reset if your account has one. Anthropic does not offer redemption from a terminal or IDE, and AgentTandem does not show how many resets you hold. Before confirming, check that the browser is signed in to the same account: a reset cannot be undone. Refresh quota in AgentTandem afterwards. The link is in the quota hover, the account picker and the account's card in **Accounts**. See [Claude Help Center: What is a limit reset?](https://support.claude.com/en/articles/17007452-what-is-a-limit-reset).

Saved credentials stay in local native-auth profile storage, apart from the Cursor quota request described below, and are not sent to the webview or included in switch logs. Removing a saved profile keeps the default native sign-in and conversation history. **Antigravity** displays live quota windows and AI credits for the active account via the official `agy usage --json` CLI (and retains cached quota for inactive saved profiles without polling inactive tokens), with cross-platform OS keyring switching on Windows, macOS, and Linux. **Cursor** displays the weekly or monthly quota of the active account. AgentTandem asks `cursor-agent` first when it runs the Grok Build CLI and is signed in with the same email as the app. Otherwise it reads the same usage data as the Cursor dashboard, sending the active app account's saved sign-in only to `cursor.com`, including during background refreshes; this endpoint is not documented by Cursor and may stop working. Quota is not available this way when Cursor encrypts its saved sign-in, as newer versions do on macOS. Claude Desktop quota stays in the native app.

<details>
<summary>Account switch progress</summary>

![Account switch dialog with timestamped steps for a fictional Codex Work profile](media/screenshots/account-switch.png)

</details>

## Token and usage dashboard

Run **AgentTandem: Open Dashboard**, or use **Open Dashboard** in the sidebar toolbar. The dashboard opens on **Today** for all accounts.

- **Filter bar & navigation** — flat single-row toolbar with primary date chips (**Today**, **Week**, **Month**, **All**), a grouped **More** picker (**Custom**, **5h cycle**, **Weekly cycle**), searchable **Account** and **Model** comboboxes grouped by platform (**Codex**, **Claude Code**, **Gemini**), grouping by day, week or month, and an auto-hiding **Reset** button. A centered floating bottom pill dock (with a compact icon-only toggle) switches between Dashboard, Accounts, Preferences, Storage, and CLIs.
- **Summary** — tokens, API-equivalent cost, quota and **Unknown account** tokens for the current selection, with **Assign** when some history has no account.
- **Tabs** — **Overview** (activity chart and accounts), **Quota** (current quota, burn-down and tokens per 1% quota), **Conversations**, and **Details** (token totals and cost, period and account tables, API activity, history assignment and data notes).

![Dashboard with date chips, the summary strip, tabs, today's activity and account cards](media/screenshots/dashboard.png)

Click an account in **Overview** to filter the whole dashboard to it. Choose **All accounts** in the toolbar account picker to return to all accounts.

![Account detail for a fictional Codex Personal profile with the toolbar account picker and its activity](media/screenshots/account-detail.png)

### Quota cycles

**5h cycle** and **Weekly cycle** show one account's usage between its quota resets, using the chosen account or the active sign-in. A cycle runs for its window length up to the reset; an early reset (a banked or purchased reset) ends it where the next one starts. Use **‹ ›** to step through recorded cycles and **Current cycle** to return. The chart shows each hour of a 5h cycle or each day of a weekly one, and **Unknown account** shows that provider's unattributed tokens in the same window, so you can see what the account total may be missing.

Cycles are known only from quota AgentTandem has read, so cycles from before it first checked an account are not listed.

![5h quota cycle for one Codex account with cycle navigation, summary and hourly activity](media/screenshots/dashboard-cycle.png)

| Source | What it shows |
| --- | --- |
| **API** | Native account quota and, when supported, Codex account token activity: lifetime tokens, peak day, turn duration, streaks and returned daily totals. |
| **Local** | Deduplicated token counts recorded in local **Codex, Claude Code, and Gemini / Antigravity** (`~/.gemini/antigravity/brain`) history across projects, including archived and subagent sessions. |
| **Estimate** | API-equivalent USD cost, tokens per 1% quota and projected reset-cycle capacity. These are estimates, not subscription charges or invoices. |

### Token details

**Details** shows Local input/output/cache totals with the API-equivalent cost of each, the period breakdown by model, usage by account and API token activity (lifetime tokens, peak day, longest turn and streaks). With several periods in the range, click one to see its models or use **Expand all**. Hover a cost for the exact USD amount.

![Details tab with separate API activity, local input/output/cache totals, the cost split and the daily breakdown by model](media/screenshots/token-dashboard.png)

**API activity and Local totals are displayed separately and never added together.** Codex API activity depends on CLI/account support; Claude and Gemini / Antigravity token details come from local history, with Gemini API-equivalent USD pricing synced from Google's official Gemini API pricing table. Model filters apply to Local usage. Missing API metrics remain unavailable, and unknown model prices remain **Unpriced**.

Account attribution preserves native per-response and per-turn evidence across account switches within a conversation. Codex responses without that evidence are **Matched from quota changes** when the quota reset times Codex recorded with them match exactly one account's saved quota readings. Claude responses use the session owner that recent Claude Code versions (for example 2.1.319) record in the transcript, labelled **Inferred from session evidence**. Other responses are matched when exactly one account's quota rose around them; this is an inference from AgentTandem's quota samples, so history from before those samples is not matched. Responses still without an account use the **Active CLI sign-in** AgentTandem read around that time (about once a minute while a window is open); this assumes the same machine's CLI and editor extensions used that sign-in, so a different account used in another terminal or config directory is attributed wrongly. Time just after a switch is left unknown until the extension host restarts, and so is time no window was watching. Before that fallback, a Codex week AgentTandem never read quota for is **Inferred from session evidence** when every thread started in it was created by the same known account (a thread's first response is billed to its creator; later turns may not be). Other history stays **Unknown account**. **Assign history to an account** lets you confirm a conversation/date range or keep it unknown without rewriting native transcripts, and takes priority over a match.

### Quota burn-down

On the **Quota** tab, each quota window (Codex, Claude Code, and Gemini / Antigravity) gets a card plotting **remaining quota** in the current reset cycle against an **even pace** to reset, plus a **projection** from the recent burn rate. The card says whether the window is **On track** (and how much will be left at reset) or **Runs out ≈ time · before reset**, with the last-hour rate. Hover it for the even-pace and per-cycle rates.

![Quota burn-down cards for Codex and Claude Code 5h and 7d windows with remaining, even-pace and projection lines](media/screenshots/quota-burn-down.png)

### Tokens per 1% quota

Each provider has separate **5h** and **Weekly** windows. Every window shows three figures side by side: **Tokens per 1%** (with its source, cycle count and change against earlier cycles), the estimated **Full cycle** and what is **Left in this cycle**. The full cycle is approximately how many tokens a full reset cycle represents: recorded tokens ÷ quota percentage points used × 100. It uses the current cycle's recorded ratio when available, or the weighted average of recorded cycles, with the basis shown below the estimate.

Open **Cycle history** for the current cycle's quota readings, the charts, every recorded cycle and the calculation. The interval shows the quota readings and their recorded tokens, such as **100% → 75% remaining: 804,531 tokens**. Recording that starts partway through a cycle shows that actual interval, such as **84% → 82%**. Older API records without a saved starting reading show **Start unknown**.

![Codex 5h and Weekly figures in columns, with a token-per-percent line chart and a table of every cycle aligned under it](media/screenshots/tokens-per-quota.png)

Use **Chart metric** to switch between:

- **Tokens / 1%** — a line chart of cycle ratios, with the weighted average as a dashed line.
- **Recorded tokens** — bars showing the tokens actually recorded in each cycle.
- **Full quota estimate** — bars extrapolating each observed ratio to a full cycle.

The cycles are part of the chart: the figures for each one sit in a table directly under its column, so there is no separate list. A column shows the cycle start (marked **Current**, **Partial** or **Legacy** where that applies), quota remaining, recorded tokens, quota used in percentage points, tokens / 1%, the full-quota estimate and the change against the previous cycle. The row for the chosen metric is emphasized, and hovering or focusing a cycle highlights its whole column; hover a cell for the reset time and the exact recorded period. The columns stretch to the panel and scroll sideways when there are many. Charts show the latest 12 cycles, and **Show all** reveals up to 30. **Calculation details** explains the formula. The overall average divides total recorded tokens by total quota percentage points across all recorded cycles.

<details>
<summary>Recorded tokens and full-cycle estimate charts</summary>

![Codex recorded-token bars for 5h cycles and estimated full-cycle token bars for Weekly cycles](media/screenshots/quota-cycle-tokens.png)

</details>

API, Local and Device estimates stay separate. A full-cycle estimate is an extrapolation, not a fixed token allowance. Model mix, cache usage, usage on other devices and incomplete local history can change the ratio. Local recorded counts may cover only part of the account's usage.

### Conversations and breakdowns

On the **Conversations** tab, search by title or project and select a row for its tokens, input/cache, output, API cost, quota-window equivalents, per-model split and daily totals. **Assign this conversation** opens history assignment for it.

![Conversation table with an opened conversation showing token totals, model split and daily usage](media/screenshots/conversations.png)

On **Details**, **Daily breakdown by model** groups usage by the selected period with a model-mix bar; expand a period to see each model. **Usage by account** totals Local tokens per account and shows how each row was attributed.

![Daily breakdown by model with model-mix bars and usage by account with attribution](media/screenshots/usage-breakdown.png)

Refreshing reads quota and usage without sending an inference prompt. An open dashboard refreshes every minute and reuses a token-only history cache.

## Chat, history and checkpoints

Select **+**, choose **Codex** or **Claude Code**, then choose a model and access mode. Models come from the selected installed CLI. Reasoning effort appears where supported; Codex also offers a per-project **Fast mode** toggle.

- Stream replies and tool activity, respond to approvals and stop an active turn from the panel.
- Paste images, drag files into the composer or use the paperclip. Preview and remove attachments before sending; attachment-only messages are supported.
- Queue follow-ups while the agent works. Edit, delete, pause or resume the queue; saved queues require Resume after reloading.
- Open **History** to search and resume project conversations from either provider. **Edit and resend** branches an earlier message while preserving the original conversation and current files.
- Claude Code history items and Review’s **Open conversation** button open the saved chat in the official Claude Code extension by default. Choose **Agent Tandem** in **Dashboard → Preferences → Extension tools → Claude conversation target**, or set `agentTandem.claudeConversationTarget` to `agentTandem` in VS Code settings, to use the built-in chat. If the official extension is unavailable or the link cannot open, you can choose **Open in Agent Tandem**. Codex conversation opening is unchanged.
- **Revert / Redo** on a user message with a saved checkpoint restores only the files touched from that turn onward (leaving unrelated manual edits untouched), hides later messages, prefills the reverted prompt into the composer so you can edit and branch on send, and offers one-click **Redo** until a new message is sent. **Restore code** previews a checkpoint saved before a turn started in AgentTandem, and **Undo restore** recovers the code from before the latest restore. External CLI messages and older history may have no checkpoint.

![Built-in chat with model and access controls, context usage and pending file changes](media/screenshots/chat.png)

<details>
<summary>Project history and review shortcuts</summary>

![Project conversation history with Codex and Claude Code sessions](media/screenshots/history.png)

![Code review with its changed-file list and shortcut to the source conversation](media/screenshots/agent-changes.png)

</details>

## Status bar and preferences

Open **Settings → Preferences** to choose which apps appear in the status bar — both Codex and Claude Code, the selected chat agent, a single agent, or a custom selection of **Codex, Claude Code, Antigravity, Cursor, Claude Desktop, Kimi Code, and Kimi Platform** (`agentTandem.statusBarProviders` and `agentTandem.statusBarApps`). Choose compact icons with quota, progress bars, quota rings, minimal columns (one column per window plus the lowest percentage), icons only or full text; select quota windows, reset countdowns, banked resets, account/plan details and left/right placement. Hovering the **Review / Tracking** item in the status bar also provides a one-click **Pause tracking** / **Resume tracking** action. Codex, Claude Code, and Gemini / Antigravity each use their official mark and take their own text color: keep the quota status color, pick a theme color (follows your color theme) or a custom color; low quota still shows its warning colors. With remaining quota shown, each reset countdown sits right after its window behind a clock icon (`5h 75% 🕑2h14m · 7d 40% 🕑3d4h`; minimal shows only the tightest window's reset); the full-text style keeps `5h reset 2h 14m`. Hover retains full details in every style. `↻ 3` means three banked resets.

<details>
<summary>Status bar preferences</summary>

![Status bar preferences with provider, appearance, quota-window and visible-detail controls](media/screenshots/preferences.png)

</details>

## Storage and restore history

Open **Settings → Storage** to see what agent history takes up and how much cleanup has reclaimed.

The **Extension data** tab shows AgentTandem's measured storage size and data categories, how each kind of saved data is cleaned up, and previews of the files available for cleanup. AgentTandem checks its own data folder in the background every five minutes and refreshes after cleanup. Native Codex, Claude Code, and Gemini / Antigravity transcripts are managed in **Conversations**.

At **1 GB** by default, the Storage page shows a warning and a notification offers **Manage storage**, which opens **Extension data**. Notifications appear at most once per day. Change **AgentTandem: Storage Warning MB** (`agentTandem.storageWarningMB`) in VS Code Settings. Set it to `0` to disable size warnings. Monitoring does not delete anything.

Two headline cards stay visible on every Storage tab:

- **In use now** totals Codex chats, Claude Code chats and AgentTandem data, with a bar showing the share of each.
- **Freed so far** keeps a running total of space reclaimed by deleting conversations, restore history and unused files. It also counts the conversations, files and cleanup runs, shows the size and time of the last cleanup, and survives VS Code restarts. Only data a run actually removed is counted.

![Storage overview with In use now and Freed so far cards above the conversation cleanup list](media/screenshots/storage.png)

The **Extension data** tab lists each kind of data AgentTandem keeps with its size, a policy label and its main action:

- **Review snapshots** are **cleaned automatically**. Snapshots and blobs that no tracking baseline, pending change, Undo, active capture or restore point refers to, for example after you accept changes, are removed once they are at least an hour old. A pass runs shortly after VS Code starts, every few hours and after you accept or revert, never during an agent turn or other storage work, and holds the storage lock only briefly. The first run can free a lot of space, so it shows one notification with the amount and a **Turn off auto-clean** button. Switch it off with **Clean automatically** here or `agentTandem.autoCleanReviewData`; **Clean now** runs it once, and **Preview unused files…** lists them first (the preview includes files from ten minutes old, the automatic pass only those over an hour).
- **Restore points** follow a rolling **Size limit** for AgentTandem's data folder, 5 GB by default (`agentTandem.storageLimitGB`, 0 turns it off). Above it, unused review snapshots and then the oldest restore points are removed, oldest first, until the data is back to about 90% of the limit. Pending changes, tracking baselines, the last restore backup, token usage history, accounts and attachments are never removed to meet it. Codex and Claude Code chats are not counted.
- **Token usage history** is never deleted automatically. **Compress** shrinks the saved token counts without changing them (each compressed file is read back and compared before the original is removed), and **Delete kept history…** removes the counts of conversations whose transcripts are gone, after asking. Counts kept only because their chat was deleted are the sole copy.
- **CLI cache & tools** shows how much each saved account uses. Open **Manage CLI data** and choose individual items or **Select caches** for plugin and model catalogs and temporary plugin downloads at least 24 hours old. The CLI can download catalogs again. Deleted skills at least seven days old can be selected separately for permanent removal. **Clear selected…** shows the file count, sizes and accounts before asking for confirmation. Changed groups are skipped and **Freed so far** counts only files actually removed. Installed plugins, active skills, sign-ins and your default CLI folders stay untouched.
- **Chat attachments** and **Accounts and other data** are always kept. Account backups and temporary sign-in copies appear separately under **Accounts and other data** when present.

The **Restore history** tab filters saved restore history by project/type; select entries and **Review deletion** before removing them.

**Clean accepted** previews unreferenced review snapshots left after Accept or other review actions, while keeping tracking baselines, checkpoints and Undo. **Clean all** also removes every message checkpoint and restore backup and stops change tracking across projects. Pending review and its revert Undo remain protected, so some space can remain. Both actions show the exact files and bytes before the final cleanup button. Captures less than 10 minutes old stay protected unless their saved history is explicitly removed. Workspace files, chats and recorded demos are kept.

![Clean accepted and Clean all shortcuts beside Review snapshots & tracking](media/screenshots/review-storage.png)

**Preview cleanup** lists unused snapshots and blobs older than 10 minutes. **Clean up…** lets you choose what to clean — message checkpoints, restore backups and/or unused snapshots — previews exactly those, then deletes them from the same preview. Cleanup rechecks references before deleting; tracking baselines, pending review, active captures, retained checkpoints and Undo remain protected. Workspace files and native Codex/Claude conversation history stay intact. Deleting selected restore history removes the ability to restore those checkpoints.

Storage lists the projects whose saved Review comparisons and revert Undo still hold snapshot data, even when unused snapshots show 0 B. **Clear saved review data…** previews clearing those comparisons, Undo, checkpoints and tracking, including the affected projects and exact snapshot files. Confirming permanently removes those restore abilities while keeping workspace files and chat messages. Active captures block clearing; changed metadata requires a new preview, and newly referenced files stay protected.

**Storage → Conversations** scans native chat transcripts across all projects in the displayed history folders (`CODEX_HOME` / `CLAUDE_CONFIG_DIR` / `~/.gemini/antigravity/brain` when configured). **Last message** shows the latest user/assistant message time, including subagent files for Claude; click its heading to toggle oldest/newest first. Oldest first is the default. A `~` marks file update time used when a message timestamp is unavailable. Choose 7/30/90+ days or **Before date** (exclusive, at local midnight), and/or a **Year** (local calendar year of the last message, listed with counts), then optionally filter by provider, archive status or search. **Delete all matching (N)** applies the filters on the host and permanently deletes every match in one run, including rows beyond **Show more**; it first reads any message dates still loading (`N+` while they load). **Delete selected** immediately deletes only your selection. There is no extra confirmation step; a dialog follows the run and lists what was deleted and what was kept, with reasons. Deletion rechecks files and includes subagent payloads; a conversation with protected or newer-than-cutoff subagent history is kept instead of failing the whole run. Open conversations, queued messages and sessions updated within 10 minutes stay protected. Close other apps/terminals using these histories first. Codex archives are included; Claude Code has no native archive flag.

Native deletion is permanent and prevents resuming those conversations. Their token counts stay in the usage dashboard, as do those of transcripts a CLI removed through its own retention; **Delete kept token history…** in the dashboard's data coverage notes removes them after a confirmation. Restore checkpoints are managed separately. Codex uses its native `thread/delete` API and requires a CLI that supports it. Early Codex rollouts (before `session_meta`, around September 2025) cannot be read by current Codex CLIs and are not in its thread index, so `thread/delete` rejects them as empty; AgentTandem deletes those files directly, only while Codex has no index entry for them, after the same file and protection checks; Claude uses the bundled SDK's `deleteSession`. Codex `.jsonl` and Zstandard `.jsonl.zst` transcripts are supported; compressed history is streamed in memory without unpacking it to disk. Reading Zstandard requires a VS Code extension host with Node 22.15 or newer. Errors and skipped entries remain visible. Linked, corrupt or unsupported transcript stores block deletion. No cleanup runs automatically. Developer validation: `npm run test:conversations:cleanup:live` uses an isolated native home without copying real history or credentials; append `-- --compressed` to test native deletion of compressed history.

<details>
<summary>Cleanup result</summary>

![Cleanup complete dialog after Delete all matching, with In use now reduced and Freed so far increased](media/screenshots/storage-cleanup.png)

</details>

## WSL and remote workspaces

Install AgentTandem in the **WSL/SSH workspace** so it can access that environment's files and signed-in CLIs. After switching from a local development VSIX to the Marketplace extension, uninstall `agent-tandem-local.agent-tandem` in that environment and run **Developer: Reload Window**. Keep one AgentTandem extension enabled: both builds share commands and views. Uninstalling the extension keeps its saved data.

## Keyboard shortcuts

| Action | macOS | Windows and Linux |
| --- | --- | --- |
| Focus the current chat composer | <kbd>⌘</kbd><kbd>K</kbd>, <kbd>⌘</kbd><kbd>⇧</kbd><kbd>T</kbd> | <kbd>Ctrl</kbd>+<kbd>K</kbd>, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> |
| Start a new chat | <kbd>⌘</kbd><kbd>K</kbd>, <kbd>⌘</kbd><kbd>⇧</kbd><kbd>N</kbd> | <kbd>Ctrl</kbd>+<kbd>K</kbd>, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>N</kbd> |
| Open conversation history | <kbd>⌘</kbd><kbd>K</kbd>, <kbd>⌘</kbd><kbd>⇧</kbd><kbd>H</kbd> | <kbd>Ctrl</kbd>+<kbd>K</kbd>, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> |
| Pick a file in the active review | <kbd>⌘</kbd><kbd>K</kbd>, <kbd>⌘</kbd><kbd>⇧</kbd><kbd>J</kbd> | <kbd>Ctrl</kbd>+<kbd>K</kbd>, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>J</kbd> |
| Open Quick Accounts | <kbd>⌘</kbd><kbd>K</kbd>, <kbd>⌘</kbd><kbd>⇧</kbd><kbd>A</kbd> | <kbd>Ctrl</kbd>+<kbd>K</kbd>, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>A</kbd> |
| Send or queue a message / insert a newline | <kbd>↩</kbd> / <kbd>⇧</kbd><kbd>↩</kbd> | <kbd>Enter</kbd> / <kbd>Shift</kbd>+<kbd>Enter</kbd> |
| Accept / reject the current change | <kbd>⌥</kbd><kbd>Y</kbd> / <kbd>⌥</kbd><kbd>N</kbd> | <kbd>Alt</kbd>+<kbd>Y</kbd> / <kbd>Alt</kbd>+<kbd>N</kbd> |
| Previous / next change or chat message | <kbd>⌥</kbd><kbd>↑</kbd> / <kbd>⌥</kbd><kbd>↓</kbd> | <kbd>Alt</kbd>+<kbd>↑</kbd> / <kbd>Alt</kbd>+<kbd>↓</kbd> |
| Previous / next changed file | <kbd>⌥</kbd><kbd>⇞</kbd> / <kbd>⌥</kbd><kbd>⇟</kbd> | <kbd>Alt</kbd>+<kbd>Page Up</kbd> / <kbd>Alt</kbd>+<kbd>Page Down</kbd> |
| Save edits in the Review editor | <kbd>⌘</kbd><kbd>S</kbd> | <kbd>Ctrl</kbd>+<kbd>S</kbd> |

For a two-step shortcut, press the first combination, release it, then press the second. The five two-step bindings can be changed in VS Code’s **Keyboard Shortcuts** editor. AgentTandem’s webview tooltips show the shipped defaults.

*Screenshots capture the current interface with demonstration data. Account names, emails, token counts, quota values and switch logs are fictional.*

See [Contributing](CONTRIBUTING.md), [Development](docs/DEVELOPMENT.md) and [Release notes](CHANGELOG.md).

AgentTandem is an independent companion, not affiliated with OpenAI, Anthropic, Google, Cursor, or Moonshot AI.
