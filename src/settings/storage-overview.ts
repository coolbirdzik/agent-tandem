// Storage totals, data policies and the antivirus tip.
import { storageSize, storageUsageLevel } from '../core/storage-usage';
import type { UsageDashboardState } from '../core/usage-dashboard';
import { createElement as node } from '../ui/foundation/dom';
import { el, send } from './context';
import { fileSize, plural, sinceLabel } from './labels';
import { storagePage, waitForPreview } from './storage';

type PolicyTone = 'auto' | 'choice' | 'protected' | 'kept';
interface PolicyRow { key: string; title: string; text: string; bytes?: number; chip: string; tone: PolicyTone; facts: string[]; control?: HTMLLabelElement; actions: HTMLButtonElement[] }
let policySignature = '';
/** One list: what each kind of saved data is, how big it is, who decides when it goes, and its single main action. */
export function renderDataPolicies(value: UsageDashboardState) {
  const categories = value.storage?.categories ?? value.extensionStorage?.categories;
  const size = (...labels: string[]) => categories ? categories.filter(row => labels.includes(row.label)).reduce((sum, row) => sum + row.bytes, 0) : undefined;
  const auto = value.autoClean, tokens = value.tokenHistory, retained = value.data?.retained, unused = value.storage?.cleanable, limit = value.storageLimit;
  // A storage job already running would turn a second click into an error, so its buttons wait for it.
  const storageBusy = value.storage?.status === 'loading' || value.storage?.status === 'cleaning';
  // "Clean now" only removes what nothing uses; say what holds the rest, so a 0 B cleanup does not look broken.
  const tracking = value.storage?.histories?.filter(group => group.kind === 'tracking') ?? [];
  const tracked = tracking.reduce((sum, group) => sum + group.reclaimable, 0);
  const signature = JSON.stringify([categories, auto, tokens, retained, unused, limit, value.extensionStorage?.total ?? value.storage?.total, storageBusy, tracking.length, tracked, !!value.storage?.historyPlan]);
  if (signature === policySignature) return;
  policySignature = signature;
  const button = (label: string, icon: string, id: string, onclick: () => void, disabled = false) => {
    const item = node('button', undefined, 'quiet'); item.id = id; item.type = 'button'; item.disabled = disabled;
    const glyph = node('span', undefined, `codicon codicon-${icon}`); glyph.setAttribute('aria-hidden', 'true');
    item.append(glyph, document.createTextNode(label)); item.onclick = onclick; return item;
  };
  const rows: PolicyRow[] = [];
  const toggle = node('label', undefined, 'policy-toggle'), box = node('input');
  box.type = 'checkbox'; box.id = 'autoclean-toggle'; box.checked = !!auto?.enabled; box.disabled = !auto;
  box.onchange = () => send('setAutoCleanReview', { enabled: box.checked });
  toggle.append(box, document.createTextNode(' Clean automatically'));
  const total = auto?.total;
  rows.push({
    key: 'review', title: 'Review snapshots', bytes: size('Review snapshots & tracking'),
    chip: auto?.error ? 'Cleanup blocked' : auto?.enabled ? 'Cleaned automatically' : 'Automatic cleanup off', tone: auto?.error ? 'protected' : auto?.enabled ? 'auto' : 'choice',
    text: 'Copies of your files that let you review, accept and undo agent changes. Ones nothing needs any more, for example after you accept changes, are removed once they are an hour old. Change tracking keeps a full copy of each tracked project, which only Clean all removes. Pending review is kept unless you also choose to clear it. Captures less than 10 minutes old and their required file copies stay protected even with Clean all; run cleanup again after that time if they are unused.',
    facts: [
      unused ? (unused.bytes ? `${fileSize(unused.bytes)} unused right now` : 'Nothing unused right now') : 'Measuring…',
      ...(tracked ? [`${fileSize(tracked)} kept by change tracking in ${plural(tracking.length, 'project')} · Clean all frees it and stops tracking`] : []),
      total?.runs ? `${fileSize(total.bytes)} cleaned automatically so far${total.lastAt ? ` · last ${sinceLabel(total.lastAt)}` : ''}` : 'Nothing cleaned automatically yet',
      ...(auto?.error ? [`Automatic cleanup could not finish: ${auto.error}`] : []),
    ],
    control: toggle,
    actions: [button(auto?.running ? 'Cleaning…' : 'Clean now', 'sparkle', 'autoclean-now', () => send('autoCleanNow'), !auto || auto.running || storageBusy),
      button('Clean all review data…', 'trash', 'review-clean-all', () => { waitForPreview(); send('previewReviewCleanup', { scope: 'all' }); }, storageBusy || !!value.storage?.historyPlan || !size('Review snapshots & tracking'))],
  });
  const cap = limit?.bytes ?? 0, limitField = node('label', undefined, 'policy-toggle'), limitInput = node('input');
  limitInput.type = 'number'; limitInput.id = 'storage-limit'; limitInput.min = '0'; limitInput.max = '1024'; limitInput.step = '0.5'; limitInput.disabled = !limit;
  limitInput.value = String(Math.round(cap / 1024 ** 3 * 100) / 100); limitInput.setAttribute('aria-label', 'Size limit in GB, 0 turns it off');
  limitInput.onchange = () => { const gigabytes = Number(limitInput.value); if (limitInput.value !== '' && Number.isFinite(gigabytes) && gigabytes >= 0 && gigabytes <= 1024) send('setStorageLimit', { gigabytes }); };
  limitField.append(document.createTextNode('Size limit '), limitInput, document.createTextNode(' GB'));
  const limitTotal = limit?.total, used = value.extensionStorage?.total ?? value.storage?.total;
  rows.push({
    key: 'restore', title: 'Restore points', bytes: size('Message checkpoints & Undo'),
    chip: limit?.error || limit?.blocked ? 'Limit not met' : cap ? `Oldest removed above ${fileSize(cap)}` : 'You decide', tone: limit?.error || limit?.blocked ? 'protected' : cap ? 'auto' : 'choice',
    text: cap
      ? `Above ${fileSize(cap)} of AgentTandem data, cleanup removes the oldest checkpoints as needed to reach about 90% of the limit. The last restore backup is kept. Set the limit to 0 to turn it off.`
      : 'The size limit is off. Automatic cleanup keeps message checkpoints and the last restore backup.',
    facts: [
      ...(cap && used !== undefined ? [`AgentTandem data uses ${fileSize(used)} of ${fileSize(cap)}`] : []),
      ...(limitTotal?.runs ? [`${fileSize(limitTotal.bytes)} removed to stay under the limit${limitTotal.lastAt ? ` · last ${sinceLabel(limitTotal.lastAt)}` : ''}`] : []),
      ...(limit?.blocked ? ['Still above the limit: what is left is pending changes, tracking baselines, Undo, token usage, accounts or attachments, which are never removed to meet it.'] : []),
      ...(limit?.error ? [`Limit cleanup could not finish: ${limit.error}`] : []),
    ],
    control: limitField,
    actions: [button('Review restore history', 'history', 'data-restore', () => storagePage('restore'))],
  });
  const stats = tokens?.stats, packed = !!stats && stats.files > 0 && stats.compressedFiles === stats.files;
  const tokenFacts = stats ? [`${plural(stats.files, 'file')} · ${fileSize(stats.bytes)}${stats.compressedFiles ? ` · ${stats.compressedFiles} compressed` : ''}`] : ['Measuring…'];
  if (stats?.retainedFiles) tokenFacts.push(`${plural(retained?.conversations ?? stats.retainedFiles, 'conversation')} kept after the chat was deleted. This is the only copy of those counts.`);
  if (tokens?.last) tokenFacts.push(tokens.last.files ? `Compressed ${plural(tokens.last.files, 'file')}, saved ${fileSize(tokens.last.saved)}${tokens.last.failed ? ` · ${tokens.last.failed} left as they were` : ''}.` : 'Already compressed.');
  if (tokens?.error) tokenFacts.push(`Compression failed: ${tokens.error}`);
  const tokenActions = [button(tokens?.busy ? 'Compressing…' : packed ? 'Compressed' : 'Compress', 'archive', 'token-compress', () => send('compressTokenHistory'), !stats || !!tokens?.busy || packed)];
  if (retained?.conversations) tokenActions.push(button('Delete kept history…', 'trash', 'token-purge', () => send('purgeRetainedUsage'), !!tokens?.busy));
  rows.push({
    key: 'tokens', title: 'Token usage history', bytes: stats?.bytes, chip: 'Never deleted automatically', tone: 'protected',
    text: 'The saved token counts behind your Dashboard. Compressing keeps every count and only makes the files smaller; a chat that is still active may turn its file back into plain text. Deleting is permanent and always asks first.',
    facts: tokenFacts, actions: tokenActions,
  });
  rows.push({ key: 'attachments', title: 'Chat attachments', bytes: size('Chat attachments'), chip: 'Always kept', tone: 'kept', text: 'Files and images you attached to chats.', facts: [], actions: [] });
  rows.push({
    key: 'other', title: 'Accounts and other data', chip: 'Always kept', tone: 'kept', text: 'Saved sign-ins, preferences and quota history. Needed for account switching and your Dashboard.', facts: [], actions: [],
    bytes: categories ? Math.max(0, size('Usage & account evidence', 'Preferences & other data', 'Recorded demo history')! - (stats?.bytes ?? 0)) : undefined,
  });
  const known = rows.reduce((sum, row) => sum + (row.bytes ?? 0), 0), list = el('data-policies');
  list.replaceChildren();
  for (const row of rows) {
    const item = node('li', undefined, 'data-policy'); item.dataset.policy = row.key;
    const main = node('div', undefined, 'data-policy-main'), head = node('div', undefined, 'data-policy-title'), chip = node('span', row.chip, 'policy-chip');
    chip.dataset.tone = row.tone; head.append(node('strong', row.title), chip); main.append(head, node('p', row.text, 'muted'));
    for (const fact of row.facts) main.append(node('p', fact, 'data-policy-fact'));
    const amount = node('div', undefined, 'data-policy-size'), meter = node('i', undefined, 'data-policy-bar'), fill = node('b');
    fill.style.width = `${row.bytes && known ? Math.max(2, Math.round(row.bytes / known * 100)) : 0}%`; meter.append(fill);
    amount.append(node('strong', row.bytes === undefined ? '—' : fileSize(row.bytes)), meter);
    item.append(main, amount);
    if (row.control || row.actions.length) {
      const footer = node('div', undefined, 'data-policy-footer');
      if (row.control) footer.append(row.control);
      const actions = node('div', undefined, 'data-policy-actions');
      actions.append(...row.actions);
      footer.append(actions);
      item.append(footer);
    }
    list.append(item);
  }
}
let antivirusDismissed: boolean | undefined;
/** Windows only. Open until acknowledged, then collapsed but still reachable. */
function renderAntivirusTip(tip: UsageDashboardState['antivirusTip']) {
  const element = el<HTMLDetailsElement>('antivirus-tip');
  element.hidden = !tip;
  if (!tip) return;
  el('antivirus-tip-path').textContent = tip.path;
  el<HTMLButtonElement>('antivirus-dismiss').hidden = tip.dismissed;
  // Only a change of acknowledgement moves the section, so a manual toggle survives other updates.
  if (antivirusDismissed !== tip.dismissed) { element.open = !tip.dismissed; antivirusDismissed = tip.dismissed; }
}
/** Headline totals shown on every Storage tab: what agent history occupies now and what cleanup has reclaimed. */
export function renderStorageOverview(value: UsageDashboardState) {
  const rows = value.conversationCleanup?.conversations, storage = value.storage?.total;
  const parts = [
    { label: 'Codex chats', color: 'var(--codex)', bytes: rows?.filter(row => row.provider === 'Codex').reduce((sum, row) => sum + row.bytes, 0) },
    { label: 'Claude Code chats', color: 'var(--claude)', bytes: rows?.filter(row => row.provider === 'Claude').reduce((sum, row) => sum + row.bytes, 0) },
    { label: 'AgentTandem data', color: 'var(--model-3)', bytes: storage },
  ], known = parts.filter(part => part.bytes !== undefined), total = known.reduce((sum, part) => sum + part.bytes!, 0);
  el('storage-in-use-total').textContent = known.length ? fileSize(total) : '—';
  const bar = el('storage-in-use-bar'), legend = el('storage-in-use-legend'); bar.replaceChildren(); legend.replaceChildren();
  for (const part of parts) {
    if (part.bytes && total) { const segment = node('span'); segment.style.flexGrow = String(part.bytes); segment.style.background = part.color; segment.title = `${part.label} · ${fileSize(part.bytes)}`; bar.append(segment); }
    const item = node('li'), swatch = node('i'); swatch.style.background = part.color;
    item.append(swatch, node('span', part.label), node('strong', part.bytes === undefined ? 'Reading…' : fileSize(part.bytes))); legend.append(item);
  }
  bar.setAttribute('aria-label', known.map(part => `${part.label} ${fileSize(part.bytes!)}`).join(', ') || 'Storage in use is still loading');
  const freed = value.storageFreed;
  el('storage-freed-total').textContent = fileSize(freed?.bytes ?? 0);
  el('storage-freed-detail').textContent = freed?.runs
    ? [freed.conversations && plural(freed.conversations, 'conversation'), freed.files && plural(freed.files, 'file'), plural(freed.runs, 'cleanup')].filter(Boolean).join(' · ')
    : 'Nothing cleaned up yet. Deleted conversations and restore history add to this total.';
  const last = el('storage-freed-last'); last.hidden = !freed?.lastAt;
  if (freed?.lastAt) last.textContent = `+${fileSize(freed.lastBytes ?? 0)} last cleanup · ${sinceLabel(freed.lastAt)}`;
  renderAntivirusTip(value.antivirusTip);
  const health = el('extension-storage-health'), usage = value.extensionStorage;
  health.hidden = !usage;
  if (usage) {
    const level = storageUsageLevel(usage); health.dataset.level = level;
    const icon = node('span', undefined, `codicon codicon-${level === 'critical' ? 'error' : level === 'warning' ? 'warning' : 'database'}`); icon.setAttribute('aria-hidden', 'true');
    const text = node('div'); text.append(node('strong', usage.total === undefined ? 'Measuring extension data…' : `AgentTandem data · ${storageSize(usage.total)}`),
      node('p', usage.error || (level === 'warning' || level === 'critical' ? `Above your ${storageSize(usage.warningBytes)} alert threshold. Open Extension data to see what uses the space and what is cleaned automatically.` : 'Snapshots, restore history, attachments and usage data stored by this extension.')));
    const manage = node('button', 'Manage extension data', 'quiet'); manage.onclick = () => { storagePage('unused'); send('storage'); };
    health.replaceChildren(icon, text, manage);
  }
}

/** Attach this section's controls. The page calls it once at startup. */
export function bindStorageOverview() {
  for (const [id, action] of [['antivirus-copy-path', 'copyPath'], ['antivirus-copy-command', 'copyCommand'], ['antivirus-open', 'openSecurity'], ['antivirus-dismiss', 'dismiss']] as const) el(id).onclick = () => send('antivirusTip', { action });
}
