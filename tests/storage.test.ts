import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, writeFile, utimes, rm, lstat, symlink, readdir, link, unlink } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { StorageManager, storageView, VIEW_PLAN_FILES, type StorageProgress } from '../src/core/storage';
import { ReviewStore } from '../src/core/review';
import { HistoryStore } from '../src/core/history';
import { CheckpointStore } from '../src/core/checkpoints';
import { withStorageLock } from '../src/core/storage-lock';

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, unlink: vi.fn(fs.unlink), readFile: vi.fn(fs.readFile) };
});

const folders: string[] = [];
afterEach(async () => { for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true }); });
async function fixture() {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'agent-tandem-storage-')); folders.push(folder);
  const root = path.join(folder, 'data'), project = path.join(folder, 'project'); await mkdir(project); await writeFile(path.join(project, 'source.ts'), 'user baseline\n');
  const reviews = new ReviewStore(path.join(root, 'reviews')), checkpoints = new CheckpointStore(path.join(root, 'checkpoints')), manager = new StorageManager(root);
  const orphan = async (history = reviews.history, text = 'unused') => {
    const id = randomUUID(), blob = await history.putBlob(Buffer.from(text)), file = path.join(history.directory, 'snapshots', `${id}.json`);
    await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, JSON.stringify({ id, files: { 'unused.ts': blob } }));
    return { id, blob, file };
  };
  const age = async () => {
    const walk = async (directory: string) => { for (const entry of await readdir(directory, { withFileTypes: true })) { const full = path.join(directory, entry.name); if (entry.isDirectory()) await walk(full); else await utimes(full, new Date(0), new Date(0)); } };
    await walk(root);
  };
  return { folder, root, project, reviews, checkpoints, manager, orphan, age };
}
describe('Snapshot storage management', () => {
  it('sends the webview only the largest files of a big plan, with the full count', () => {
    const files = Array.from({ length: VIEW_PLAN_FILES + 50 }, (_, i) => ({ relative: `reviews/history/blobs/${i}`, bytes: i, modified: 0, changed: 0, inode: i }));
    const historyPlan = { token: 't', createdAt: 0, files, bytes: 1, histories: [], records: [] }, state = { status: 'ready' as const, root: 'r', historyPlan };
    const view = storageView(state);
    expect(view.historyPlan!.fileCount).toBe(files.length); expect(view.historyPlan!.files).toHaveLength(VIEW_PLAN_FILES);
    expect(view.historyPlan!.files[0]!.bytes).toBe(files.length - 1); expect(historyPlan.files).toHaveLength(files.length);
    expect(storageView({ ...state, historyPlan: { ...historyPlan, files: files.slice(0, 3) } }).historyPlan!.fileCount).toBeUndefined();
    expect(storageView(state).historyPlan).toBe(view.historyPlan);
  });
  it('previews and clears retained comparisons and revert Undo without changing workspace files', async () => {
    const f = await fixture();
    await f.reviews.begin(f.project, 'pending');
    await writeFile(path.join(f.project, 'source.ts'), 'changed content\n');
    const pending = await f.reviews.finish(f.project, 'pending');
    const reverted = await f.reviews.revert({ project: f.project, revision: pending.revision });
    const before = await readFile(path.join(f.project, 'source.ts'));
    const inspected = await f.manager.inspect();
    expect(inspected.retainedReviews).toEqual([expect.objectContaining({ project: f.project, undo: 1, bytes: expect.any(Number) })]);
    await f.age();
    const plan = await f.manager.previewReviewCleanup('discard');
    expect(plan.discardedReviews).toEqual([{ project: f.project, files: 0, undo: 1 }]);
    expect((await f.reviews.read(f.project)).undo?.id).toBe(reverted.undo!.id);
    expect(plan.bytes).toBeGreaterThan(0);
    expect(await f.manager.deleteHistory(plan)).toMatchObject({ failures: [], skipped: 0, bytes: plan.bytes });
    const review = await f.reviews.read(f.project);
    expect(review.files).toEqual([]); expect(review.undo).toBeUndefined();
    expect(review.revision).not.toBe(reverted.revision);
    expect(await readFile(path.join(f.project, 'source.ts'))).toEqual(before);
    expect((await f.manager.inspect()).retainedReviews).toEqual([]);
  });
  it('explains recent captures kept by Clean all and removes them once the publication grace expires', async () => {
    const f = await fixture(), old = await f.orphan(); await f.age();
    const recent = await f.orphan(f.reviews.history, 'recent unpublished capture');
    const preview = await f.manager.previewReviewCleanup('all');
    expect(preview.recentSnapshots?.count).toBe(1);
    expect(preview.recentSnapshots!.eligibleAt).toBeGreaterThan(Date.now());
    expect(preview.files.some(file => file.relative.endsWith(`${old.id}.json`))).toBe(true);
    expect(preview.files.some(file => file.relative.endsWith(`${recent.id}.json`) || file.relative.endsWith(recent.blob))).toBe(false);
    expect(await f.manager.deleteHistory(preview)).toMatchObject({ removed: 2, skipped: 0, failures: [] });
    expect(await f.reviews.history.readBlob(recent.blob)).toBeTruthy();
    await f.age();
    const retry = await f.manager.previewReviewCleanup('all');
    expect(retry.recentSnapshots).toBeUndefined();
    expect(await f.manager.deleteHistory(retry)).toMatchObject({ removed: 2, skipped: 0, failures: [] });
    expect((await f.manager.inspect()).cleanable).toEqual({ files: 0, bytes: 0 });
  });
  it('rejects changed review metadata and active captures after a discard preview', async () => {
    const f = await fixture(); await f.reviews.begin(f.project, 'pending');
    await writeFile(path.join(f.project, 'source.ts'), 'pending edits\n');
    const pending = await f.reviews.finish(f.project, 'pending');
    const plan = await f.manager.previewReviewCleanup('discard');
    expect(plan.discardedReviews).toEqual([{ project: f.project, files: 1, undo: 0 }]);
    await f.reviews.begin(f.project, 'new capture');
    await expect(f.manager.deleteHistory(plan)).rejects.toThrow('Saved history changed');
    await expect(f.manager.previewReviewCleanup('discard')).rejects.toThrow('Wait for');
    expect((await f.reviews.read(f.project)).files).toEqual(pending.files);
    expect(await f.reviews.history.readBlob(pending.files[0]!.before!)).toBeTruthy();
  });
  it('clears saved comparisons only after approval and keeps new shared checkpoint references', async () => {
    const f = await fixture(); await f.reviews.begin(f.project, 'pending');
    await writeFile(path.join(f.project, 'source.ts'), 'pending edits\n');
    const pending = await f.reviews.finish(f.project, 'pending');
    const snapshot = await f.reviews.history.capture(f.project);
    const plan = await f.manager.previewReviewCleanup('discard');
    expect((await f.reviews.read(f.project)).files).toEqual(pending.files);
    await f.checkpoints.record(f.project, 'Codex:new', ['message'], snapshot.id);
    expect((await f.manager.deleteHistory(plan)).failures).toEqual([]);
    expect((await f.reviews.read(f.project)).files).toEqual([]);
    expect(await f.reviews.history.readBlob(pending.files[0]!.after!)).toBeTruthy();
    expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('pending edits\n');
  });
  it('cleans accepted review leftovers while keeping tracking, restore points, recent captures and demos', async () => {
    const f = await fixture(); await f.reviews.initializeExternalTracking(f.project);
    await f.reviews.begin(f.project, 'accepted');
    await writeFile(path.join(f.project, 'source.ts'), 'accepted edits\n');
    const pending = await f.reviews.finish(f.project, 'accepted');
    const oldBlob = pending.files[0]!.before!;
    await f.reviews.accept({ project: f.project, revision: pending.revision });
    const restore = await f.orphan(f.reviews.history, 'restore kept');
    const checkpoint = await f.checkpoints.record(f.project, 'Codex:kept', ['message'], restore.id);
    await f.checkpoints.saveUndo(f.project, restore.id);
    const demo = await f.orphan(new HistoryStore(f.root), 'demo kept'); await f.age();
    const recent = await f.orphan(f.reviews.history, 'capture in flight');
    const plan = await f.manager.previewReviewCleanup('accepted');
    expect(plan).toMatchObject({ reviewScope: 'accepted', records: [], histories: [] });
    expect(plan.files.every(file => file.relative.startsWith('reviews/history/'))).toBe(true);
    expect(plan.files.some(file => file.relative.endsWith(oldBlob))).toBe(true);
    expect(plan.files.some(file => file.relative.endsWith(`${recent.id}.json`))).toBe(false);
    expect(await f.manager.deleteHistory(plan)).toMatchObject({ removed: plan.files.length, bytes: plan.bytes, skipped: 0, failures: [] });
    expect((await f.reviews.read(f.project)).externalTracking).toBe(true);
    expect((await f.reviews.read(f.project)).files).toEqual([]);
    expect(await f.checkpoints.get(f.project, checkpoint)).toBeTruthy(); expect(await f.checkpoints.undo(f.project)).toBeTruthy();
    expect(await f.reviews.history.snapshot(recent.id)).toBeTruthy(); expect(await readFile(demo.file, 'utf8')).toContain(demo.id);
    await expect(f.reviews.history.readBlob(oldBlob)).rejects.toThrow();
  });
  it('cleans all review history and stops tracking without touching pending changes or demo leftovers', async () => {
    const f = await fixture(); await writeFile(path.join(f.project, 'large.bin'), Buffer.alloc(5000, 42));
    await f.reviews.initializeExternalTracking(f.project); await f.reviews.begin(f.project, 'pending');
    const before = await f.reviews.checkpointBefore(f.project, 'pending');
    const checkpoint = await f.checkpoints.record(f.project, 'Codex:pending', ['message'], before); await f.checkpoints.saveUndo(f.project, before);
    await writeFile(path.join(f.project, 'source.ts'), 'pending edits\n'); const pending = await f.reviews.finish(f.project, 'pending');
    const demo = await f.orphan(new HistoryStore(f.root), 'old demo'); await f.age();
    const plan = await f.manager.previewReviewCleanup('all');
    expect(new Set(plan.histories.map(group => group.kind))).toEqual(new Set(['tracking', 'checkpoints', 'undo']));
    expect(plan.files.every(file => file.relative.startsWith('reviews/history/'))).toBe(true);
    expect(plan.bytes).toBeGreaterThan(5000);
    expect(await f.manager.deleteHistory(plan)).toMatchObject({ removed: plan.files.length, bytes: plan.bytes, checkpointsRemoved: 2, trackingStopped: 1, failures: [] });
    expect((await f.reviews.initializeExternalTracking(f.project)).externalTracking).toBeUndefined();
    expect((await f.reviews.read(f.project)).files).toEqual(pending.files);
    await expect(f.checkpoints.get(f.project, checkpoint)).rejects.toThrow('no longer available'); expect(await f.checkpoints.undo(f.project)).toBeUndefined();
    expect(await readFile(demo.file, 'utf8')).toContain(demo.id);
    expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('pending edits\n');
    const reverted = await f.reviews.revert({ project: f.project, revision: pending.revision });
    expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('user baseline\n');
    await f.age(); await f.manager.deleteHistory(await f.manager.previewReviewCleanup('all'));
    await f.reviews.undoRevert(f.project, reverted.undo!.id);
    expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('pending edits\n');
    expect((await f.manager.inspect()).cleanupBlocked).toBeUndefined();
  });
  it('keeps a review snapshot referenced after the accepted-cleanup preview and rejects invalid scopes', async () => {
    const f = await fixture(), saved = await f.orphan(); await f.age();
    const plan = await f.manager.previewReviewCleanup('accepted'); expect(plan.files).toHaveLength(2);
    await f.checkpoints.record(f.project, 'Codex:new', ['message'], saved.id);
    expect(await f.manager.deleteHistory(plan)).toMatchObject({ removed: 0, skipped: 2, failures: [] });
    expect(await f.reviews.history.snapshot(saved.id)).toBeTruthy();
    await expect(f.manager.previewReviewCleanup('../reviews')).rejects.toThrow('Choose accepted');
  });
  it('measures background usage without parsing metadata, planning cleanup or touching files', async () => {
    const f = await fixture(); await mkdir(path.join(f.root, 'reviews'), { recursive: true });
    const content = 'broken metadata kept intact'; await writeFile(path.join(f.root, 'reviews', 'not-a-snapshot.json'), content);
    const measured = await f.manager.usage();
    expect(measured.total).toBe(Buffer.byteLength(content)); expect(measured.files).toBe(1);
    expect(measured.categories[0]?.label).toBe('Review snapshots & tracking');
    expect(await readFile(path.join(f.root, 'reviews', 'not-a-snapshot.json'), 'utf8')).toBe(content);
    expect(measured).not.toHaveProperty('cleanable');
  });
  it('ignores native account runtime links while inspecting and cleaning snapshot storage', async () => {
    const f = await fixture(), unused = await f.orphan(); await f.age();
    const profile = path.join(f.root, 'accounts/profiles', randomUUID()), runtime = path.join(profile, 'tmp/arg0/codex-arg0YTLLOf');
    await mkdir(runtime, { recursive: true });
    const auth = '{"tokens":{"access_token":"fixture"}}', cache = 'native temporary data';
    await writeFile(path.join(profile, 'auth.json'), auth); await writeFile(path.join(runtime, 'cache'), cache);
    const outside = path.join(f.folder, 'native-tools'); await mkdir(outside);
    await writeFile(path.join(outside, 'codex'), 'native executable');
    await link(path.join(outside, 'codex'), path.join(runtime, 'apply_patch'));
    await symlink(outside, path.join(runtime, 'linked-tools'), process.platform === 'win32' ? 'junction' : 'dir');
    const summary = await f.manager.inspect();
    expect(summary.status).toBe('ready'); expect(summary.cleanupBlocked).toBeUndefined();
    expect(summary.total).toBe((await lstat(unused.file)).size + Buffer.byteLength('unused') + Buffer.byteLength(auth) + Buffer.byteLength(cache));
    const plan = await f.manager.preview();
    expect(plan.files).toHaveLength(2); expect(plan.files.every(file => file.relative.startsWith('reviews/history/'))).toBe(true);
    const ticks: StorageProgress[] = [];
    expect(await f.manager.cleanup(plan, progress => ticks.push(progress))).toMatchObject({ removed: 2, skipped: 0, failures: [] });
    expect(ticks.map(tick => [tick.phase, tick.done, tick.total])).toEqual([['checking', 0, 2], ['removing', 0, 2], ['removing', 1, 2], ['removing', 2, 2]]);
    expect(ticks.at(-1)).toMatchObject({ bytes: plan.bytes, totalBytes: plan.bytes });
    const saved = await f.orphan(f.reviews.history, 'restore history');
    await f.checkpoints.record(f.project, 'Codex:runtime-links', ['message'], saved.id);
    const history = (await f.manager.inspect()).histories![0]!;
    const deletion = await f.manager.previewHistoryDeletion([history.id]);
    const phases: string[] = [];
    expect(await f.manager.deleteHistory(deletion, progress => phases.push(progress.phase))).toMatchObject({ checkpointsRemoved: 1, removed: 2, skipped: 0, failures: [] });
    expect([...new Set(phases)]).toEqual(['checking', 'history', 'removing']);
    expect(await readFile(path.join(outside, 'codex'), 'utf8')).toBe('native executable');
    expect(await readFile(path.join(runtime, 'apply_patch'), 'utf8')).toBe('native executable');
    expect((await lstat(path.join(runtime, 'linked-tools'))).isSymbolicLink()).toBe(true);
    expect(await readFile(path.join(profile, 'auth.json'), 'utf8')).toBe(auth);
    expect(await readFile(path.join(runtime, 'cache'), 'utf8')).toBe(cache);
  });
  it.each(['auth', 'snapshot', 'invalid-profile'])('still blocks a linked %s file outside a native profile temporary directory', async kind => {
    const f = await fixture(); await f.orphan(); await f.age();
    const outside = path.join(f.folder, 'linked-target'); await writeFile(outside, 'keep');
    const relative = kind === 'auth' ? `accounts/profiles/${randomUUID()}/auth.json`
      : kind === 'snapshot' ? `reviews/history/blobs/${'a'.repeat(64)}` : 'accounts/profiles/not-a-profile/tmp/apply_patch';
    const target = path.join(f.root, relative); await mkdir(path.dirname(target), { recursive: true }); await link(outside, target);
    await expect(f.manager.inspect()).rejects.toThrow('Linked storage');
    await expect(f.manager.preview()).rejects.toThrow('Linked storage');
    expect(await readFile(outside, 'utf8')).toBe('keep');
  });
  it('groups history by project and conversation, deletes selected checkpoints and keeps shared and unselected snapshots', async () => {
    const f = await fixture(); await f.reviews.begin(f.project, 'setup'); await f.reviews.finish(f.project, 'setup');
    const shared = await f.orphan(f.reviews.history, 'shared'), exclusive = await f.orphan(f.reviews.history, 'exclusive'), unselected = await f.orphan(f.reviews.history, 'unselected');
    const first = await f.checkpoints.record(f.project, 'Codex:first', ['first'], shared.id);
    const second = await f.checkpoints.record(f.project, 'Codex:first', ['first', 'second'], exclusive.id);
    const kept = await f.checkpoints.record(f.project, 'Claude:keep', ['keep'], shared.id);
    await f.checkpoints.saveUndo(f.project, shared.id); await f.age();
    const histories = (await f.manager.inspect()).histories!;
    expect(histories).toHaveLength(3); expect(histories.every(group => group.project === f.project)).toBe(true);
    const selected = histories.find(group => group.label === 'Codex:first')!; expect(selected.count).toBe(2);
    expect(histories[0]).toBe(selected); expect(histories.filter(group => group !== selected).map(group => group.reclaimable)).toEqual([0, 0]);
    const plan = await f.manager.previewHistoryDeletion([selected.id]);
    expect(selected.reclaimable).toBe(plan.bytes); expect(selected.bytes).toBeGreaterThan(plan.bytes);
    expect(plan.files.map(file => file.relative).sort()).toEqual([`reviews/history/snapshots/${exclusive.id}.json`, `reviews/history/blobs/${exclusive.blob}`].sort());
    expect(plan.bytes).toBeGreaterThan(0);
    const result = await f.manager.deleteHistory(plan);
    expect(result).toMatchObject({ checkpointsRemoved: 2, removed: 2, bytes: plan.bytes, skipped: 0, failures: [] });
    await expect(f.checkpoints.get(f.project, first)).rejects.toThrow('no longer available'); await expect(f.checkpoints.get(f.project, second)).rejects.toThrow('no longer available');
    expect(await f.checkpoints.get(f.project, kept)).toBeTruthy(); expect(await f.checkpoints.undo(f.project)).toBeTruthy();
    expect(await f.reviews.history.snapshot(shared.id)).toBeTruthy(); expect(await f.reviews.history.snapshot(unselected.id)).toBeTruthy();
    expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('user baseline\n');
  });
  it('cleans unused snapshots after ten minutes and cleans up only the chosen kinds from one preview', async () => {
    const f = await fixture(); await f.reviews.begin(f.project, 'setup'); await f.reviews.finish(f.project, 'setup');
    const saved = await f.orphan(f.reviews.history, 'saved'), old = await f.orphan(f.reviews.history, 'old'), fresh = await f.orphan(f.reviews.history, 'fresh');
    await f.checkpoints.record(f.project, 'Codex:one', ['one'], saved.id); await f.checkpoints.saveUndo(f.project, saved.id);
    const elevenMinutesAgo = new Date(Date.now() - 11 * 60 * 1000), blob = (id: string) => path.join(f.reviews.history.directory, 'blobs', id);
    for (const file of [old.file, blob(old.blob)]) await utimes(file, elevenMinutesAgo, elevenMinutesAgo);
    const oldPaths = [`reviews/history/snapshots/${old.id}.json`, `reviews/history/blobs/${old.blob}`];
    expect((await f.manager.preview()).files.map(file => file.relative).sort()).toEqual([...oldPaths].sort());
    const histories = (await f.manager.inspect()).histories!; expect(histories).toHaveLength(2);
    const kept = await f.manager.previewKindCleanup(['undo']);
    expect(kept.histories.map(group => group.kind)).toEqual(['undo']); expect(kept.files).toEqual([]);
    const unused = await f.manager.previewKindCleanup(['unused']);
    expect(unused.histories).toEqual([]); expect(unused.files.map(file => file.relative).sort()).toEqual([...oldPaths].sort());
    const all = await f.manager.previewKindCleanup(['unused', 'undo', 'checkpoints']);
    expect(all.kinds).toEqual(['checkpoints', 'undo', 'unused']);
    expect(all.files.map(file => file.relative).sort()).toEqual([...oldPaths, `reviews/history/snapshots/${saved.id}.json`, `reviews/history/blobs/${saved.blob}`].sort());
    expect(await f.manager.deleteHistory(all)).toMatchObject({ checkpointsRemoved: 2, removed: 4, skipped: 0, failures: [] });
    expect(await f.checkpoints.undo(f.project)).toBeUndefined(); expect(await f.reviews.history.snapshot(fresh.id)).toBeTruthy();
    const after = await f.manager.inspect(); expect(after.histories).toEqual([]); expect(after.cleanupBlocked).toBeUndefined();
    await expect(f.manager.previewKindCleanup(['checkpoints', 'undo'])).rejects.toThrow('Nothing to clean up');
    await expect(f.manager.previewKindCleanup([])).rejects.toThrow('Choose what to clean up');
    await expect(f.manager.previewKindCleanup(['everything'])).rejects.toThrow('Choose what to clean up');
    await expect(f.manager.previewHistoryDeletion([])).rejects.toThrow('Select saved history');
  });
  it('lets users release change tracking baselines, stopping tracking but keeping pending review', async () => {
    const f = await fixture(); await f.reviews.initializeExternalTracking(f.project);
    await writeFile(path.join(f.project, 'source.ts'), 'external edits\n'); await writeFile(path.join(f.project, 'large.bin'), 'tracked only'); const pending = await f.reviews.scanExternal(f.project);
    await f.age();
    const summary = await f.manager.inspect(), tracking = summary.histories!.find(group => group.kind === 'tracking')!;
    expect(tracking).toMatchObject({ project: f.project, label: 'Change tracking baseline', count: 0 }); expect(tracking.reclaimable).toBeGreaterThan(0);
    // A scan stores only its difference from the first baseline, which stays as its base; nothing is left over.
    expect((await f.manager.preview()).files).toEqual([]);
    await expect(f.manager.previewKindCleanup(['unused'])).rejects.toThrow('Nothing to clean up');
    const plan = await f.manager.previewHistoryDeletion([tracking.id]);
    expect(plan.histories.map(group => group.kind)).toEqual(['tracking']); expect(plan.records).toEqual([expect.objectContaining({ ids: [] })]);
    expect(plan.bytes).toBeGreaterThanOrEqual(tracking.reclaimable);
    const result = await f.manager.deleteHistory(plan);
    expect(result).toMatchObject({ checkpointsRemoved: 0, trackingStopped: 1, skipped: 0, failures: [] }); expect(result.removed).toBe(plan.files.length);
    const review = await f.reviews.read(f.project);
    expect(review.externalTracking).toBeUndefined(); expect(review.notice).toContain('Storage cleanup');
    expect(review.files.map(file => file.path).sort()).toEqual(['large.bin', 'source.ts']);
    expect((await f.reviews.initializeExternalTracking(f.project)).externalTracking).toBeUndefined();
    const after = await f.manager.inspect(); expect(after.cleanupBlocked).toBeUndefined(); expect(after.histories).toEqual([]);
    await f.reviews.revert({ project: f.project, revision: pending.revision });
    expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('user baseline\n');
    expect((await f.reviews.setExternalTracking(f.project, true)).externalTracking).toBe(true);
    expect((await f.manager.previewKindCleanup(['tracking'])).kinds).toEqual(['tracking']);
  });
  it('shows a tracking baseline and its timeline restore points as one history that frees their shared space', async () => {
    const f = await fixture(); await writeFile(path.join(f.project, 'large.bin'), Buffer.alloc(50_000, 7));
    await f.reviews.initializeExternalTracking(f.project);
    const reviewFile = (await readdir(path.join(f.root, 'reviews'))).find(name => name.endsWith('.json'))!;
    const external = async () => JSON.parse(await readFile(path.join(f.root, 'reviews', reviewFile), 'utf8')).external as string;
    const first = await external(); await f.checkpoints.track(f.project, first);
    await writeFile(path.join(f.project, 'source.ts'), 'external edits\n'); await f.reviews.scanExternal(f.project);
    const second = await external(); expect(second).not.toBe(first); await f.checkpoints.track(f.project, second);
    await f.age();
    const histories = (await f.manager.inspect()).histories!;
    // Both share the full first snapshot: as separate rows neither could free it.
    expect(histories).toEqual([expect.objectContaining({ kind: 'tracking', label: 'Change tracking', count: 2 })]);
    expect(histories[0]!.reclaimable).toBeGreaterThan(50_000);
    const plan = await f.manager.previewHistoryDeletion([histories[0]!.id]);
    expect(plan.bytes).toBeGreaterThanOrEqual(histories[0]!.reclaimable);
    // One scan for both the summary and the preview gives what the two separate calls give.
    const combined = await f.manager.inspectAndPreview({ review: 'all' }), separate = await f.manager.previewReviewCleanup('all');
    expect(combined.histories).toEqual(histories); expect(combined.historyPlan.bytes).toBe(separate.bytes);
    expect(combined.historyPlan.files.map(file => file.relative).sort()).toEqual(separate.files.map(file => file.relative).sort());
    expect((await f.manager.inspectAndPreview({ history: [histories[0]!.id] })).historyPlan.bytes).toBe(plan.bytes);
    await expect(f.manager.inspectAndPreview({ kinds: [] })).rejects.toThrow('Choose what to clean up');
    expect(await f.manager.deleteHistory(plan)).toMatchObject({ checkpointsRemoved: 2, trackingStopped: 1, skipped: 0, failures: [], bytes: plan.bytes });
    expect(await f.checkpoints.timeline(f.project)).toEqual([]);
    for (const id of [first, second]) await expect(lstat(path.join(f.reviews.history.directory, 'snapshots', `${id}.json`))).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await f.manager.inspect()).histories).toEqual([]);
  });
  it('allows deleting restore backups explicitly and keeps pending Review revert working', async () => {
    const f = await fixture(); await f.reviews.begin(f.project, 'turn'); const before = await f.reviews.checkpointBefore(f.project, 'turn');
    await writeFile(path.join(f.project, 'source.ts'), 'agent changes\n'); const review = await f.reviews.finish(f.project, 'turn');
    await f.checkpoints.record(f.project, 'Codex:turn', ['message'], before); await f.checkpoints.saveUndo(f.project, before);
    const histories = (await f.manager.inspect()).histories!;
    // The pending Review keeps the "before" blob, so neither history frees it on its own.
    expect(histories.every(group => group.bytes > 0 && group.reclaimable === 0)).toBe(true);
    const result = await f.manager.deleteHistory(await f.manager.previewHistoryDeletion(histories.map(group => group.id)));
    expect(result.checkpointsRemoved).toBe(2); expect(await f.checkpoints.undo(f.project)).toBeUndefined();
    await f.reviews.revert({ project: f.project, revision: review.revision });
    expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('user baseline\n');
    expect((await f.manager.inspect()).cleanupBlocked).toBeUndefined();
  });
  it('keeps blobs shared with an old orphan outside the explicit deletion selection', async () => {
    const f = await fixture(), first = await f.orphan(f.reviews.history, 'same'), other = await f.orphan(f.reviews.history, 'same');
    await f.checkpoints.record(f.project, 'Codex:first', ['first'], first.id); await f.age();
    const group = (await f.manager.inspect()).histories![0]!;
    const plan = await f.manager.previewHistoryDeletion([group.id]);
    expect(plan.files.map(file => file.relative)).toEqual([`reviews/history/snapshots/${first.id}.json`]);
    await f.manager.deleteHistory(plan); expect(await f.reviews.history.snapshot(other.id)).toBeTruthy(); expect(await f.reviews.history.readBlob(other.blob)).toBeTruthy();
  });
  it('rejects stale history previews and active captures before removing records', async () => {
    const f = await fixture(), saved = await f.orphan(); const id = await f.checkpoints.record(f.project, 'Codex:first', ['first'], saved.id);
    const selected = (await f.manager.inspect()).histories![0]!;
    const plan = await f.manager.previewHistoryDeletion([selected.id]);
    await f.checkpoints.record(f.project, 'Claude:new', ['new'], saved.id);
    await expect(f.manager.deleteHistory(plan)).rejects.toThrow('Saved history changed'); expect(await f.checkpoints.get(f.project, id)).toBeTruthy();
    const refreshed = await f.manager.previewHistoryDeletion([selected.id]);
    await f.reviews.begin(f.project, 'active');
    await expect(f.manager.previewHistoryDeletion([selected.id])).rejects.toThrow('Wait for the agent');
    await expect(f.manager.deleteHistory(refreshed)).rejects.toThrow('Wait for the agent'); expect(await f.checkpoints.get(f.project, id)).toBeTruthy();
  });
  it('revalidates newly protected blobs and changed manifests after history preview', async () => {
    const f = await fixture(), savedPoint = await f.orphan(f.reviews.history, 'newly protected');
    await f.checkpoints.record(f.project, 'Codex:first', ['first'], savedPoint.id);
    const group = (await f.manager.inspect()).histories![0]!;
    const plan = await f.manager.previewHistoryDeletion([group.id]);
    await writeFile(path.join(f.project, 'source.ts'), 'newly protected'); await f.reviews.initializeExternalTracking(f.project);
    const result = await f.manager.deleteHistory(plan);
    expect(result.checkpointsRemoved).toBe(1); expect(result.skipped).toBeGreaterThan(0); expect((await f.manager.inspect()).cleanupBlocked).toBeUndefined();
    const saved = await f.orphan(f.reviews.history, 'changed manifest'); await f.checkpoints.record(f.project, 'Codex:other', ['other'], saved.id);
    const other = (await f.manager.inspect()).histories![0]!;
    const changed = await f.manager.previewHistoryDeletion([other.id]);
    await writeFile(saved.file, JSON.stringify({ id: saved.id, files: { 'renamed.ts': saved.blob } }));
    const kept = await f.manager.deleteHistory(changed);
    expect(kept).toMatchObject({ checkpointsRemoved: 1, removed: 0, skipped: 2, failures: [] });
    expect(await f.reviews.history.readBlob(saved.blob)).toBeTruthy(); expect((await f.manager.inspect()).cleanupBlocked).toBeUndefined();
  });
  it('cleans old unreferenced snapshots while preserving tracking, pending revert, checkpoints, Undo and demo history', async () => {
    const f = await fixture(); await f.reviews.begin(f.project, 'chat'); const checkpoint = await f.reviews.checkpointBefore(f.project, 'chat'); await f.reviews.finish(f.project, 'chat');
    await f.checkpoints.record(f.project, 'Codex:conversation', ['message'], checkpoint); await f.checkpoints.saveUndo(f.project, checkpoint);
    await f.reviews.initializeExternalTracking(f.project); await writeFile(path.join(f.project, 'source.ts'), 'external edits\n'); const pending = await f.reviews.scanExternal(f.project);
    const demo = new HistoryStore(f.root), saved = await demo.capture(f.project);
    await demo.saveSession({ id: randomUUID(), baseline: saved.id, version: 1, source: 'demo', title: 'Demo', createdAt: new Date().toISOString(), status: 'completed', steps: [] });
    await mkdir(path.join(f.root, 'usage')); await writeFile(path.join(f.root, 'usage/ledger.jsonl'), 'usage evidence');
    await mkdir(path.join(f.root, 'attachments')); await writeFile(path.join(f.root, 'attachments/user.png'), 'attachment');
    const unused = await f.orphan(); await f.age();
    const plan = await f.manager.preview(); expect(plan.files.length).toBeGreaterThanOrEqual(2); expect(plan.files.some(file => file.relative.endsWith(`${unused.id}.json`))).toBe(true);
    expect((await f.manager.inspect()).categories?.map(row => row.label)).toContain('Chat attachments');
    expect(await f.manager.cleanup(plan)).toMatchObject({ removed: plan.files.length, skipped: 0, failures: [] });
    await expect(lstat(unused.file)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(path.join(f.root, 'usage/ledger.jsonl'), 'utf8')).toBe('usage evidence');
    await f.reviews.revert({ project: f.project, revision: pending.revision }); expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('user baseline\n');
    expect((await f.reviews.scanExternal(f.project)).files).toEqual([]);
    await f.reviews.setExternalTracking(f.project, false);
    await writeFile(path.join(f.project, 'source.ts'), 'manual later\n');
    const restored = await f.reviews.restoreCheckpoint(f.project, await f.reviews.prepareCheckpoint(f.project, checkpoint), snapshot => f.checkpoints.saveUndo(f.project, snapshot).then(() => undefined));
    expect(restored.busy).toBe(false); expect(await demo.snapshot(saved.id)).toBeTruthy();
  });
  it('plans cleanup with a snapshot of a very large project instead of blocking at 16 MB', async () => {
    const f = await fixture(), blob = await f.reviews.history.putBlob(Buffer.from('shared')), id = randomUUID();
    const files: Record<string, string> = {};
    for (let index = 0; index < 220_000; index++) files[`src/vendor/package-${index % 500}/module-${index}.php`] = blob;
    const large = path.join(f.reviews.history.directory, 'snapshots', `${id}.json`);
    await mkdir(path.dirname(large), { recursive: true }); await writeFile(large, JSON.stringify({ id, files }));
    expect((await lstat(large)).size).toBeGreaterThan(16 * 1024 * 1024);
    const unused = await f.orphan(); await f.age();
    const plan = await f.manager.preview();
    expect(plan.files.map(file => file.relative)).toEqual(expect.arrayContaining([`reviews/history/snapshots/${unused.id}.json`, `reviews/history/snapshots/${id}.json`]));
    expect(await f.manager.cleanup(plan)).toMatchObject({ skipped: 0, failures: [] });
    await expect(lstat(large)).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30_000);
  it('keeps cleaning when a tracking baseline lost its base snapshot, and still lets users delete that baseline', async () => {
    const f = await fixture(); await f.reviews.initializeExternalTracking(f.project);
    const reviewFile = (await readdir(path.join(f.root, 'reviews'))).find(name => name.endsWith('.json'))!;
    const baseline = JSON.parse(await readFile(path.join(f.root, 'reviews', reviewFile), 'utf8')).external as string;
    const manifest = path.join(f.reviews.history.directory, 'snapshots', `${baseline}.json`), missing = randomUUID();
    await writeFile(manifest, JSON.stringify({ ...JSON.parse(await readFile(manifest, 'utf8')), base: missing }));
    await f.checkpoints.record(f.project, 'tracking:timeline', ['tracked edit'], baseline);
    const unused = await f.orphan(); await f.age();
    const plan = await f.manager.preview(), planned = plan.files.map(file => file.relative);
    expect(planned).toContain(`reviews/history/snapshots/${unused.id}.json`);
    expect(planned).not.toContain(`reviews/history/snapshots/${baseline}.json`);
    expect(await f.manager.cleanup(plan)).toMatchObject({ skipped: 0, failures: [] });
    await expect(lstat(unused.file)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await f.manager.autoCleanReview()).toMatchObject({ failures: [] });
    expect((await lstat(manifest)).isFile()).toBe(true);
    const histories = (await f.manager.inspect()).histories!;
    const chosen = histories.filter(history => history.kind === 'tracking' || history.kind === 'checkpoints');
    expect(chosen).toEqual([expect.objectContaining({ kind: 'tracking', count: 1 })]);
    expect(await f.manager.deleteHistory(await f.manager.previewHistoryDeletion(chosen.map(history => history.id)))).toMatchObject({ failures: [], trackingStopped: 1, checkpointsRemoved: 1 });
    await expect(lstat(manifest)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(missing).not.toBe(baseline);
  });
  it('protects active capture and recent snapshots, including shared blobs from old unused manifests', async () => {
    const f = await fixture(); await f.reviews.begin(f.project, 'active'); const active = await f.reviews.checkpointBefore(f.project, 'active');
    const shared = (await f.reviews.history.snapshot(active)).files['source.ts']!;
    const id = randomUUID(); await mkdir(path.join(f.reviews.history.directory, 'snapshots'), { recursive: true });
    const oldManifest = path.join(f.reviews.history.directory, 'snapshots', `${id}.json`);
    await writeFile(oldManifest, JSON.stringify({ id, files: { 'old.ts': shared } })); await f.age();
    const recent = await f.orphan(f.reviews.history, 'recent');
    const plan = await f.manager.preview(); expect(plan.files.map(file => file.relative)).toEqual([`reviews/history/snapshots/${id}.json`]);
    await f.manager.cleanup(plan); expect(await f.reviews.history.readBlob(shared)).toBeTruthy(); expect(await f.reviews.history.snapshot(recent.id)).toBeTruthy();
    await f.reviews.finish(f.project, 'active');
  });
  it('revalidates preview targets and keeps newly referenced or modified files', async () => {
    const f = await fixture(), first = await f.orphan(), second = await f.orphan(f.reviews.history, 'second'); await f.age();
    const plan = await f.manager.preview();
    await f.checkpoints.record(f.project, 'Codex:message', ['save'], first.id);
    await writeFile(second.file, JSON.stringify({ id: second.id, files: { 'same.ts': second.blob } }));
    const result = await f.manager.cleanup(plan); expect(result).toMatchObject({ removed: 0, skipped: 4 });
    expect(await f.reviews.history.snapshot(first.id)).toBeTruthy(); expect(await f.reviews.history.snapshot(second.id)).toBeTruthy();
  });
  it('blocks cleanup with corrupt or missing protected metadata', async () => {
    const f = await fixture(); await f.orphan(); await f.age(); await mkdir(path.join(f.root, 'checkpoints'), { recursive: true });
    const record = path.join(f.root, 'checkpoints', `${'a'.repeat(64)}.json`); await writeFile(record, '{broken');
    expect((await f.manager.inspect()).cleanupBlocked).toContain('unreadable metadata'); await expect(f.manager.preview()).rejects.toThrow('unreadable metadata');
    await writeFile(record, JSON.stringify([{ id: randomUUID(), snapshot: randomUUID() }])); await expect(f.manager.preview()).rejects.toThrow('referenced snapshot is missing');
  });
  it('cleans unrelated garbage with missing protected payloads, keeping review, Undo and shared history intact', async () => {
    const f = await fixture(); await f.reviews.initializeExternalTracking(f.project);
    await f.reviews.begin(f.project, 'pending');
    await writeFile(path.join(f.project, 'source.ts'), 'pending edits\n');
    const pending = await f.reviews.finish(f.project, 'pending');
    const kept = pending.files[0]!.after!, lost = pending.files[0]!.before!;
    await unlink(path.join(f.reviews.history.directory, 'blobs', lost));
    const point = await f.orphan(f.reviews.history, 'checkpoint content');
    await writeFile(point.file, JSON.stringify({ id: point.id, files: { 'lost.ts': lost, 'shared.ts': kept, 'saved.ts': point.blob } }));
    await f.checkpoints.record(f.project, 'Codex:damaged', ['message'], point.id);
    await f.checkpoints.saveUndo(f.project, point.id);
    const unused = await f.orphan(); await f.age();
    const summary = await f.manager.inspectAndPreview({ kinds: ['unused'] });
    expect(summary.cleanupBlocked).toBeUndefined(); expect(summary.missingBlobs).toBe(1);
    expect(summary.histories!.filter(history => history.kind !== 'tracking').every(history => history.missingFiles === 1)).toBe(true);
    expect(summary.historyPlan.files.map(file => file.relative).sort()).toEqual([
      `reviews/history/snapshots/${unused.id}.json`, `reviews/history/blobs/${unused.blob}`,
    ].sort());
    expect(await f.manager.deleteHistory(summary.historyPlan)).toMatchObject({ removed: 2, skipped: 0, failures: [] });
    expect((await f.reviews.read(f.project)).files).toEqual(pending.files);
    expect((await f.manager.autoCleanReview()).failures).toEqual([]);
    expect(await f.reviews.history.readBlob(kept)).toEqual(Buffer.from('pending edits\n'));
    const plan = await f.manager.previewKindCleanup(['checkpoints', 'undo', 'tracking']);
    expect(await f.manager.deleteHistory(plan)).toMatchObject({ checkpointsRemoved: 2, trackingStopped: 1, failures: [] });
    await expect(lstat(point.file)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(lstat(path.join(f.reviews.history.directory, 'blobs', point.blob))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await f.reviews.history.readBlob(kept)).toBeTruthy();
    expect((await f.manager.inspect()).missingBlobs).toBe(1);
    const discard = await f.manager.inspectAndPreview({ review: 'discard' });
    expect(await f.manager.deleteHistory(discard.historyPlan)).toMatchObject({ failures: [] });
    expect((await f.manager.inspect()).missingBlobs).toBe(0);
    expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('pending edits\n');
  });
  it('does not parse old garbage and reads kept metadata once per preview, without caching across scans', async () => {
    const f = await fixture(), old = await f.orphan(); await f.age();
    const kept = await f.orphan(f.reviews.history, 'recent capture');
    vi.mocked(readFile).mockClear();
    const summary = await f.manager.inspectAndPreview({ unused: true });
    const reads = (file: string) => vi.mocked(readFile).mock.calls.filter(args => String(args[0]) === file).length;
    expect(reads(old.file)).toBe(0); expect(reads(kept.file)).toBe(1);
    expect(summary.plan.files.some(file => file.relative.endsWith(`${old.id}.json`))).toBe(true);
    await writeFile(kept.file, '{broken');
    await expect(f.manager.preview()).rejects.toThrow('unreadable metadata');
    expect(await readFile(old.file, 'utf8')).toContain(old.id);
  });
  it('rejects linked storage folders and serializes cleanup with other snapshot operations', async () => {
    const f = await fixture(); await f.orphan(); await f.age(); const plan = await f.manager.preview();
    let release!: () => void, entered!: () => void;
    const entry = new Promise<void>(resolve => { entered = resolve; });
    const first = withStorageLock(f.root, async () => { entered(); await new Promise<void>(resolve => { release = resolve; }); });
    await entry; let cleaned = false;
    const second = f.manager.cleanup(plan).then(() => { cleaned = true; });
    await new Promise(resolve => setTimeout(resolve, 70)); expect(cleaned).toBe(false); release(); await first; await second;
    const outside = path.join(f.folder, 'outside'); await mkdir(outside); await writeFile(path.join(outside, 'keep.txt'), 'keep');
    await symlink(outside, path.join(f.root, 'linked'), 'junction');
    await expect(f.manager.preview()).rejects.toThrow('Linked storage'); expect(await readFile(path.join(outside, 'keep.txt'), 'utf8')).toBe('keep');
  });
});

describe('Automatic review cleanup', () => {
  const exists = (file: string) => lstat(file).then(() => true, () => false);
  it('removes only old review snapshots nothing refers to, and keeps everything else', async () => {
    const f = await fixture();
    await f.reviews.begin(f.project, 'pending');
    await writeFile(path.join(f.project, 'source.ts'), 'pending change\n');
    const pending = await f.reviews.finish(f.project, 'pending');
    const old = await f.orphan(f.reviews.history, 'old unused review data'), demo = await f.orphan(new HistoryStore(f.root), 'demo history');
    const kept: Record<string, string> = { 'usage/history-cache/a.json': '{"tokens":1}', 'usage/quota-pace.json': '[]', 'accounts/profile.json': '{}', 'attachments/note.txt': 'attached' };
    for (const [name, text] of Object.entries(kept)) { await mkdir(path.dirname(path.join(f.root, name)), { recursive: true }); await writeFile(path.join(f.root, name), text); }
    const leftover = path.join(f.reviews.directory, `${randomUUID()}.git-review`); await writeFile(leftover, 'half-written');
    await f.age();
    const recent = await f.orphan(f.reviews.history, 'recent unused review data'), recentLeftover = path.join(f.reviews.directory, `${randomUUID()}.git-review`); await writeFile(recentLeftover, 'in use');
    const result = await f.manager.autoCleanReview();
    // The old snapshot and its blob, the half-written file, and the two manifests the finished turn left behind.
    expect(result).toMatchObject({ failures: [], skipped: 0, remaining: 0 }); expect(result.removed).toBe(5);
    expect(await exists(old.file)).toBe(false); expect(await exists(path.join(f.reviews.history.directory, 'blobs', old.blob))).toBe(false); expect(await exists(leftover)).toBe(false);
    expect(await exists(recent.file)).toBe(true); expect(await exists(recentLeftover)).toBe(true);
    expect(await exists(demo.file)).toBe(true); expect(await exists(path.join(f.root, 'blobs', demo.blob))).toBe(true);
    for (const name of Object.keys(kept)) expect(await readFile(path.join(f.root, name), 'utf8')).toBe(kept[name]);
    const review = await f.reviews.read(f.project); expect(review.files).toEqual(pending.files);
    expect((await f.reviews.preview({ project: f.project, revision: review.revision, file: 'source.ts' })).before).toBe('user baseline\n');
    expect(await f.manager.autoCleanReview()).toMatchObject({ removed: 0, remaining: 0 });
  });
  it('never touches tracking baselines, active captures, Undo or restore points, even when old', async () => {
    const f = await fixture(), history = f.reviews.history;
    // A pending change that was reverted: its Undo keeps the reverted bytes.
    await f.reviews.begin(f.project, 'first'); await writeFile(path.join(f.project, 'source.ts'), 'agent edit\n');
    const pending = await f.reviews.finish(f.project, 'first'), reverted = await f.reviews.revert({ project: f.project, revision: pending.revision });
    // A restore point refers to a whole-workspace snapshot of its own.
    const checkpoint = await history.capture(f.project); await f.checkpoints.record(f.project, 'Codex:one', ['message'], checkpoint.id);
    await f.reviews.setExternalTracking(f.project, true);
    await writeFile(path.join(f.project, 'source.ts'), 'edited outside\n'); await f.reviews.scanExternal(f.project);
    await f.reviews.begin(f.project, 'active turn');
    const referenced = async () => {
      const state = JSON.parse(await readFile((await readdir(f.reviews.directory)).filter(name => name.endsWith('.json')).map(name => path.join(f.reviews.directory, name))[0]!, 'utf8'));
      const snapshots = new Set<string>([state.external, state.active.before, checkpoint.id]), blobs = new Set<string>(state.revertUndo.files.map((entry: { after: string }) => entry.after));
      for (const id of [...snapshots]) for (const blob of Object.values((await history.snapshot(id)).files)) blobs.add(blob);
      return { snapshots: [...snapshots], blobs: [...blobs] };
    };
    const refs = await referenced();
    await f.age();
    await f.manager.autoCleanReview();
    for (const id of refs.snapshots) expect(await exists(path.join(history.directory, 'snapshots', `${id}.json`))).toBe(true);
    for (const blob of refs.blobs) expect(await exists(path.join(history.directory, 'blobs', blob))).toBe(true);
    const finished = await f.reviews.finish(f.project, 'active turn');
    expect(finished.files.map(file => file.path)).toEqual(['source.ts']);
    expect((await f.reviews.preview({ project: f.project, revision: finished.revision, file: 'source.ts' })).before).toBe('user baseline\n');
    expect(reverted.undo?.id).toBeTruthy();
  });
  it('asks for a new checkpoint preview when cleanup removed the old preview snapshot', async () => {
    const f = await fixture(), target = await f.reviews.history.capture(f.project);
    await f.checkpoints.record(f.project, 'Codex:preview', ['message'], target.id);
    await writeFile(path.join(f.project, 'source.ts'), 'later edit\n');
    const plan = await f.reviews.prepareCheckpoint(f.project, target.id);
    await f.age(); await f.manager.autoCleanReview();
    await expect(f.reviews.restoreCheckpoint(f.project, plan)).rejects.toThrow('Preview the checkpoint again');
    expect(await readFile(path.join(f.project, 'source.ts'), 'utf8')).toBe('later edit\n');
    expect(await exists(path.join(f.reviews.history.directory, 'snapshots', `${target.id}.json`))).toBe(true);
  });
  it('keeps data under the size limit by removing the oldest restore points first', async () => {
    const f = await fixture(), history = f.reviews.history;
    await writeFile(path.join(f.project, 'shared.ts'), 'shared '.repeat(4000));
    const points: { id: string; blob: string }[] = [];
    for (let index = 0; index < 4; index++) {
      await writeFile(path.join(f.project, 'source.ts'), `version ${index} `.repeat(3000));
      const snapshot = await history.capture(f.project);
      await f.checkpoints.record(f.project, 'Codex:chat', Array.from({ length: index + 1 }, (_, n) => `message ${n}`), snapshot.id);
      points.push({ id: snapshot.id, blob: snapshot.files['source.ts']! });
    }
    const backup = await history.capture(f.project); await f.checkpoints.saveUndo(f.project, backup.id);
    const unique = (await lstat(path.join(history.directory, 'blobs', points[0]!.blob))).size, total = (await f.manager.usage()).total;
    // Room for everything except about one and a half restore points: the two oldest go, nothing newer.
    const result = await f.manager.enforceLimit(total - Math.round(unique * 1.5), { target: 1 });
    expect(result).toMatchObject({ failures: [], checkpointsRemoved: 2, limitReached: true, remaining: false, total });
    const manifest = (id: string) => path.join(history.directory, 'snapshots', `${id}.json`), blob = (hash: string) => path.join(history.directory, 'blobs', hash);
    for (const point of points.slice(0, 2)) { expect(await exists(manifest(point.id))).toBe(false); expect(await exists(blob(point.blob))).toBe(false); }
    for (const point of points.slice(2)) { expect(await exists(manifest(point.id))).toBe(true); expect(await exists(blob(point.blob))).toBe(true); }
    expect(await exists(manifest(backup.id))).toBe(true);
    expect(await exists(blob((await history.snapshot(points[3]!.id)).files['shared.ts']!))).toBe(true);
    expect((await f.checkpoints.undo(f.project))?.id).toBeTruthy();
    await expect(f.reviews.prepareCheckpoint(f.project, points[3]!.id)).resolves.toBeTruthy();
    expect((await f.manager.usage()).total).toBeLessThanOrEqual(total - Math.round(unique * 1.5));
  });
  it('stops at protected data and does nothing under the limit or with the limit off', async () => {
    const f = await fixture();
    await f.reviews.begin(f.project, 'pending'); await writeFile(path.join(f.project, 'source.ts'), 'pending change\n'); const pending = await f.reviews.finish(f.project, 'pending');
    await f.reviews.setExternalTracking(f.project, true);
    const backup = await f.reviews.history.capture(f.project); await f.checkpoints.saveUndo(f.project, backup.id);
    await mkdir(path.join(f.root, 'attachments'), { recursive: true }); await writeFile(path.join(f.root, 'attachments', 'note.txt'), 'attached');
    const before = (await f.manager.usage()).total;
    expect(await f.manager.enforceLimit(0)).toMatchObject({ removed: 0, limitReached: true });
    expect(await f.manager.enforceLimit(before)).toMatchObject({ removed: 0, limitReached: true, total: before });
    const blocked = await f.manager.enforceLimit(1);
    expect(blocked).toMatchObject({ checkpointsRemoved: 0, trackingStopped: 0, limitReached: false, remaining: false });
    expect((await f.reviews.read(f.project)).files).toEqual(pending.files);
    expect((await f.checkpoints.undo(f.project))?.id).toBeTruthy();
    expect(await readFile(path.join(f.root, 'attachments', 'note.txt'), 'utf8')).toBe('attached');
    expect(await exists(path.join(f.reviews.history.directory, 'snapshots', `${backup.id}.json`))).toBe(true);
  });
  it('removes unlocked files before retrying temporarily locked files in a large cleanup', async () => {
    const f = await fixture();
    const dir = path.join(f.reviews.history.directory, 'blobs');
    await mkdir(dir, { recursive: true });
    const files = Array.from({ length: 18 }, (_, index) => path.join(dir, index.toString(16).padStart(64, '0')));
    await Promise.all(files.map(file => writeFile(file, 'blob')));
    await f.age();
    const plan = await f.manager.preview(), locked = new Set(files.slice(0, 16)), stuck = files[0]!, changed = files.at(-1)!;
    const original = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const attempts = new Map<string, number>();
    let unlockedRemoved = false, retriedEarly = false;
    vi.mocked(unlink).mockImplementation(async target => {
      const file = String(target);
      if (locked.has(file)) {
        const count = (attempts.get(file) ?? 0) + 1;
        attempts.set(file, count);
        if (count > 1 && !unlockedRemoved) retriedEarly = true;
        if (count === 1 || file === stuck) throw Object.assign(new Error('file is in use'), { code: 'EBUSY' });
      }
      await original.unlink(target);
      if (file === files[16]) unlockedRemoved = true;
    });
    try {
      const result = await f.manager.cleanup(plan, progress => {
        if (progress.phase === 'removing' && progress.done === 0) writeFileSync(changed, 'new contents after reference check');
      });
      expect(result).toMatchObject({ removed: 16, skipped: 1, bytes: 64 });
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0]).toContain('file is in use');
      expect(retriedEarly).toBe(false);
      expect(attempts.get(stuck)).toBe(3);
      expect(await readFile(changed, 'utf8')).toBe('new contents after reference check');
      expect((await readdir(dir)).sort()).toEqual([path.basename(stuck), path.basename(changed)]);
    } finally { vi.mocked(unlink).mockRestore(); }
  });
  it('works in passes of a bounded size and never ages below the safety margin', async () => {
    const f = await fixture(); for (const text of ['one', 'two']) await f.orphan(f.reviews.history, text); await f.age();
    const fresh = await f.orphan(f.reviews.history, 'fresh');
    const first = await f.manager.autoCleanReview({ maxFiles: 3, minAgeMs: 0 });
    expect(first).toMatchObject({ removed: 3, remaining: 1 });
    expect(await f.manager.autoCleanReview({ maxFiles: 3 })).toMatchObject({ removed: 1, remaining: 0 });
    expect(await exists(fresh.file)).toBe(true);
    expect(await f.manager.autoCleanReview({ minAgeMs: 0 })).toMatchObject({ removed: 0, remaining: 0 });
  });
});
