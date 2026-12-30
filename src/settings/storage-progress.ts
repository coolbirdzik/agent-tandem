// Progress of storage deletions.
import type { UsageDashboardState } from '../core/usage-dashboard';
import { createElement as node } from '../ui/foundation/dom';
import { el } from './context';
import { duration, fileSize } from './labels';

const storageProgressPhases = { checking: 'Checking references…', history: 'Updating restore history…', removing: 'Removing files…', refreshing: 'Refreshing storage totals…' } as const;
type StoragePrefix = 'storage-cleanup' | 'storage-history';
type StoragePhase = keyof typeof storageProgressPhases;
type StorageTick = NonNullable<NonNullable<UsageDashboardState['storage']>['progress']>;
const storageSteps: Record<StoragePrefix, StoragePhase[]> = { 'storage-cleanup': ['checking', 'removing', 'refreshing'], 'storage-history': ['checking', 'history', 'removing', 'refreshing'] };
const storageStepLabels: Record<StoragePhase, string> = { checking: 'Check references', history: 'Update history', removing: 'Remove files', refreshing: 'Refresh totals' };
const storageStepHints: Partial<Record<StoragePhase, string>> = {
  checking: 'Reading every saved snapshot so nothing still in use is deleted. With large projects this can take a minute.',
  history: 'Removing the chosen restore points and stopping change tracking where chosen.',
  refreshing: 'Measuring what is left.',
};
/** One deletion as the user sees it. Steps never move backwards: deletion checks references again after editing history. */
interface RemovalSample { at: number; done: number }
interface StorageRun { token: string; reached: number; phase: string; phaseAt: number; samples: RemovalSample[]; progress: StorageTick }
const storageRuns: Partial<Record<StoragePrefix, StorageRun>> = {};
let storageTicker: ReturnType<typeof setInterval> | undefined;
/** Waiting steps show elapsed time each second, so a long reference check does not look stuck. */
function syncStorageTicker() {
  const active = Object.values(storageRuns).some(Boolean);
  if (active && !storageTicker) storageTicker = setInterval(() => {
    // The page can be torn down (or rebuilt) between ticks.
    if (!document.getElementById('storage-history-progress')) { clearInterval(storageTicker); storageTicker = undefined; return; }
    for (const prefix of Object.keys(storageRuns) as StoragePrefix[]) renderStorageCounts(prefix);
  }, 1000);
  else if (!active && storageTicker) { clearInterval(storageTicker); storageTicker = undefined; }
}
function renderStorageCounts(prefix: StoragePrefix) {
  const run = storageRuns[prefix]; if (!run) return;
  const progress = run.progress, bar = el<HTMLProgressElement>(`${prefix}-progress-bar`), now = Date.now();
  const counted = progress.total > 0 && (progress.phase === 'removing' || progress.phase === 'refreshing');
  if (counted) bar.value = progress.done / progress.total * 100; else bar.removeAttribute('value');
  let text: string;
  if (counted) {
    text = `${Math.round(progress.done / progress.total * 100)}% · ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()} files · ${fileSize(progress.bytes)} of ${fileSize(progress.totalBytes)} freed`;
    const first = run.samples[0], latest = run.samples.at(-1);
    if (progress.phase === 'removing' && progress.done < progress.total && first && latest) {
      const elapsed = latest.at - first.at, processed = latest.done - first.done;
      if (now - latest.at >= 8000) text += ` · no new files processed for ${duration(now - latest.at)}`;
      else if (elapsed >= 3000 && processed > 0) text += ` · about ${duration((progress.total - progress.done) * elapsed / processed)} left`;
    }
  } else text = `${progress.total ? `${progress.total.toLocaleString()} files · ${fileSize(progress.totalBytes)} · ` : ''}${duration(now - run.phaseAt)}`;
  const count = el(`${prefix}-progress-count`); if (count.textContent !== text) count.textContent = text;
}
/** Progress inside the deletion preview that started it: a step list, then a counted bar while files are removed. */
export function renderStorageProgress(prefix: StoragePrefix, storage: UsageDashboardState['storage'], active: boolean) {
  const plan = prefix === 'storage-cleanup' ? storage?.plan : storage?.historyPlan;
  const progress = active && plan && storage?.status === 'cleaning' ? storage.progress ?? { phase: 'checking' as const, done: 0, total: 0, bytes: 0, totalBytes: 0 } : undefined;
  el(`${prefix}-progress`).hidden = !progress;
  if (!progress || !plan) { delete storageRuns[prefix]; syncStorageTicker(); return; }
  const steps = storageSteps[prefix], index = Math.max(0, steps.indexOf(progress.phase)), now = Date.now();
  let run = storageRuns[prefix];
  if (!run || run.token !== plan.token) run = storageRuns[prefix] = { token: plan.token, reached: 0, phase: '', phaseAt: now, samples: [], progress };
  const again = index < run.reached;
  run.reached = Math.max(run.reached, index); run.progress = progress;
  const key = `${progress.phase}:${again}`;
  if (run.phase !== key) { run.phase = key; run.phaseAt = now; }
  if (progress.phase === 'removing' && progress.done !== run.samples.at(-1)?.done) {
    if (now - (run.samples.at(-1)?.at ?? now) >= 8000) run.samples = [];
    run.samples.push({ at: now, done: progress.done });
    while (run.samples.length > 1 && run.samples[0]!.at < now - 12000) run.samples.shift();
  }
  const list = el(`${prefix}-progress-steps`);
  if (list.childElementCount !== steps.length) list.replaceChildren(...steps.map(step => { const item = node('li'); item.append(node('span', undefined, 'storage-step-mark'), node('span', storageStepLabels[step])); return item; }));
  [...list.children].forEach((item, i) => { (item as HTMLElement).dataset.state = i < run.reached ? 'done' : i === run.reached ? 'active' : 'pending'; });
  const label = again ? 'Checking references again…' : storageProgressPhases[progress.phase];
  const phase = el(`${prefix}-progress-phase`); if (phase.textContent !== label) phase.textContent = label;
  const hint = progress.phase === 'removing' ? '' : storageStepHints[progress.phase] ?? '';
  const hintNode = el(`${prefix}-progress-hint`); if (hintNode.textContent !== hint) hintNode.textContent = hint; hintNode.hidden = !hint;
  renderStorageCounts(prefix); syncStorageTicker();
}
