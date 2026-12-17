import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import type { Stats } from 'node:fs';
import { promisify } from 'node:util';
import { chmod, mkdir, readFile, writeFile, rename, unlink, rmdir, readdir, lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import ignore from 'ignore';
import { diffLineParts, diffPatch } from './diff-async';
import { HistoryStore, assertPath, decodeText } from './history';
import type { FileChange, Manifest, Snapshot } from './types';
import { streamFile } from './blob';
import { reviewHunksAsync, textSnapshots, encodeSnapshot, type ReviewHunk } from './review-hunks';
import { withStorageLock } from './storage-lock';
import { captureConversations, editOverlapsCapture, type ReviewCapture, type ReviewConversation, type ConversationEdit } from './review-conversations';
import { reviewGroup } from './review-groups';
import { imageMime, imageSnapshots, type ImageComparison } from './media-preview';
import { reviewGitHead, reviewCommittedPaths, reviewCommittedFile, reviewUncommittedPaths, reviewGitEquivalentFiles, reviewIgnoredPaths, reviewListedPaths, reviewIndexEntries } from './review-git';
import { gitRefOf, gitRefOfFile } from './git-refs';

const execute = promisify(execFile);
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
/** What a file looked like when it was last hashed. `seen` is the wall-clock time just before that stat. */
interface StatEntry { size: number; mtimeMs: number; ctimeMs: number; ino: number; seen: number; id: string }
/** A file modified within this window of being hashed can change without moving its timestamps (Git's "racy clean" rule). */
const racyMs = 2000;
const externalNotice = 'Changes are already applied.';
const legacyExternalNotice = 'Already applied · Conversation groups use native edit history or manual links. Other saved edits remain unassigned.';
const sameManifest =(left: Manifest, right: Manifest) => {
  const names = Object.keys(left);
  return names.length === Object.keys(right).length && names.every(name => left[name] === right[name]);
};
const lostNotice = (paths: string[]) => paths.length ? `${paths.length} changed ${paths.length === 1 ? 'file is' : 'files are'} not shown for review because Git no longer has ${paths.length === 1 ? 'its' : 'their'} earlier content (${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ', …' : ''}). Their current content is the new starting point.` : undefined;
class ReviewTargetError extends Error {
  constructor(message: string, readonly nonFile = false) { super(message); }
}
export interface ReviewFile extends FileChange { additions?: number; deletions?: number; captures?: ReviewCapture[] }
export interface ReviewState { revision: string; files: ReviewFile[]; busy: boolean; notice?: string; externalTracking?: boolean; undo?: { id: string; createdAt: number; files: string[] } }
export interface ReviewRequest { project: string; revision: string; file?: string; group?: string }
export interface ReviewHunkRequest extends ReviewRequest { file: string; hunk: string }
interface PendingReview {
  version: 1; project: string; revision: string; files: ReviewFile[];
  gitHead?: string | null;
  active?: { requestId: string; before: string; from?: number; conversation?: ReviewConversation }; external?: string; externalCapturedAt?: number; externalDecidedAt?: Record<string, number>; externalPreference?: boolean; notice?: string;
  revertUndo?: { id: string; createdAt: number; files: RevertFile[]; phase?: 'reverting' | 'undoing' };
}
interface RevertFile { original: ReviewFile; after?: string; remaining?: ReviewFile }
export interface ReviewPreview { path: string; patch?: string; notice?: string; before: string; after: string }
export interface ReviewWebviewFile extends ReviewFile {
  beforeText?: string; afterText?: string; hunks: ReviewHunk[];
  beforeSize: number; afterSize: number; notice?: string;
  images?: ImageComparison;
  editable?: boolean;
}
const reviewTextLimit = 4 * 1024 * 1024;
// Monaco normalizes line endings in a text model.
const editableText = (text: string) => !/\r(?!\n)/.test(text) && (!text.includes('\r\n') || !/(?<!\r)\n/.test(text));
export interface CheckpointPlan { target: string; current: string; revision: string; files: ReviewFile[]; paths?: string[] }

/** Workspace changes are already applied. Review owns snapshots and decisions only. */
export class ReviewStore {
  readonly history: HistoryStore;
  /** Per workspace root: unchanged files skip reading and hashing. Memory only; a reload rebuilds it with one full read. */
  private statCache = new Map<string, Map<string, StatEntry>>();
  /** A background scan that found nothing is not written to disk; its start time is kept here for the next capture interval. */
  private idleScans = new Map<string, { external: string; at: number }>();
  /** Projects whose baseline was already checked this session for copies Git can rebuild. */
  private gitBacked = new Set<string>();
  /** The tracking state last reported to `onTrackingState`, per project. */
  private reportedStates = new Map<string, string | undefined>();
  /** Paths changed during recently finished agent turns, keyed by `requestId` for checkpoint scoping. */
  private turnTouched = new Map<string, string[]>();
  /**
   * `onTrackingState` hears each new workspace state tracking saves (the baseline after a capture, accept or revert),
   * and `undefined` when tracking stops. The change tracking timeline uses it for per-message restore.
   */
  constructor(readonly directory: string, private canReadGit = () => true, private onTrackingState?: (project: string, snapshot: string | undefined) => Promise<void>) {
    this.history = new HistoryStore(path.join(directory, 'history'), undefined, path.dirname(directory));
  }
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    return withStorageLock(path.dirname(this.directory), operation);
  }
  private filename(project: string) { const resolved = path.resolve(project); return path.join(this.directory, `${hash(process.platform === 'win32' ? resolved.toLowerCase() : resolved)}.json`); }
  private async load(project: string, reconcileCommits = false): Promise<PendingReview> {
    let value: PendingReview;
    try { value = JSON.parse(await readFile(this.filename(project), 'utf8')); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      value = { version: 1, project, revision: randomUUID(), files: [] };
    }
    if (value.version !== 1 || value.project !== project || typeof value.revision !== 'string' || !Array.isArray(value.files)) throw new Error('Invalid pending change review.');
    if (typeof value.notice === 'string' && value.notice.startsWith(legacyExternalNotice)) {
      value.notice = externalNotice + value.notice.slice(legacyExternalNotice.length);
    }
    if (value.gitHead !== undefined && value.gitHead !== null && (typeof value.gitHead !== 'string' || !/^[a-f0-9]{40,64}$/.test(value.gitHead))) throw new Error('Invalid review Git commit.');
    if (value.external !== undefined && !/^[a-f0-9-]{36}$/i.test(value.external)) throw new Error('Invalid external review baseline.');
    if (value.externalPreference !== undefined && typeof value.externalPreference !== 'boolean') throw new Error('Invalid external tracking preference.');
    if (value.externalCapturedAt !== undefined && !Number.isFinite(value.externalCapturedAt)) throw new Error('Invalid external capture timestamp.');
    if (value.externalDecidedAt !== undefined) {
      if (!value.externalDecidedAt || typeof value.externalDecidedAt !== 'object' || Array.isArray(value.externalDecidedAt)) throw new Error('Invalid review decision timestamps.');
      for (const [name, at] of Object.entries(value.externalDecidedAt)) { assertPath(name); if (!Number.isFinite(at)) throw new Error('Invalid review decision timestamp.'); }
    }
    const protectedFiles = [...value.files];
    if (value.revertUndo !== undefined) {
      const undo = value.revertUndo;
      if (!undo || typeof undo.id !== 'string' || !Number.isFinite(undo.createdAt) || !Array.isArray(undo.files) || (undo.phase !== undefined && !['reverting', 'undoing'].includes(undo.phase))) throw new Error('Invalid revert Undo.');
      const paths = new Set<string>();
      for (const entry of undo.files) {
        if (!entry?.original || (entry.after !== undefined && !/^[a-f0-9]{64}$/.test(entry.after)) || paths.has(entry.original.path) || (entry.remaining && (entry.remaining.path !== entry.original.path || entry.remaining.after !== entry.after))) throw new Error('Invalid revert Undo file.');
        paths.add(entry.original.path); protectedFiles.push(entry.original);
        if (entry.remaining) protectedFiles.push(entry.remaining);
      }
    }
    for (const file of protectedFiles) {
      assertPath(file.path);
      if (!['added', 'modified', 'deleted'].includes(file.kind) || typeof file.binary !== 'boolean' || file.before === file.after) throw new Error('Invalid pending file change.');
      for (const id of [file.before, file.after]) if (id !== undefined && !/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid review snapshot.');
      if (file.captures !== undefined) {
        if (!Array.isArray(file.captures)) throw new Error('Invalid review provenance.');
        for (const capture of file.captures) {
          if (!Number.isFinite(capture.from) || !Number.isFinite(capture.to) || capture.from > capture.to) throw new Error('Invalid review capture interval.');
          for (const id of [capture.before, capture.after]) if (id !== undefined && !/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid capture snapshot.');
          if (capture.conversations !== undefined && (!Array.isArray(capture.conversations) || capture.conversations.some(item => !item || typeof item.key !== 'string' || typeof item.title !== 'string' || !['Codex', 'Claude'].includes(item.provider)))) throw new Error('Invalid review conversation.');
          if (capture.assignment !== undefined && (capture.assignment !== 'manual' || capture.conversations?.length !== 1)) throw new Error('Invalid manual conversation link.');
        }
      }
    }
    const idle = this.idleScans.get(this.filename(project));
    if (idle && idle.external === value.external && idle.at > (value.externalCapturedAt ?? 0)) value.externalCapturedAt = idle.at;
    if (value.revertUndo?.phase) await this.recoverRevert(value);
    if (reconcileCommits && !value.active && await this.acceptCommitted(value)) await this.save(value);
    return value;
  }
  private async save(value: PendingReview) {
    await mkdir(this.directory, { recursive: true });
    const temporary = `${this.filename(value.project)}.${randomUUID()}.tmp`;
    try { await writeFile(temporary, JSON.stringify(value), { flag: 'wx' }); await rename(temporary, this.filename(value.project)); }
    finally { await unlink(temporary).catch(() => undefined); }
    const key = this.filename(value.project), reported = this.reportedStates.get(key);
    if (!this.onTrackingState || value.active || (this.reportedStates.has(key) && reported === value.external) || (!value.external && !reported)) return;
    this.reportedStates.set(key, value.external);
    // The timeline is a convenience on top of review; failing to extend it must not fail the review itself.
    await this.onTrackingState(value.project, value.external).catch(() => this.reportedStates.delete(key));
  }
  private view(value: PendingReview): ReviewState { return { revision: value.revision, files: value.files, busy: !!value.active, notice: value.notice, ...(value.external ? { externalTracking: true } : {}), ...(value.revertUndo ? { undo: { id: value.revertUndo.id, createdAt: value.revertUndo.createdAt, files: value.revertUndo.files.map(entry => entry.original.path) } } : {}) }; }
  read(project: string) { return this.serial(async () => this.view(await this.load(project, true))); }

  private async acceptCommitted(value: PendingReview): Promise<boolean> {
    if (!this.canReadGit()) return false;
    const head = await reviewGitHead(value.project);
    if (head === undefined || value.gitHead === head) return false;
    if (head === null) { value.gitHead = null; return true; }
    const initializing = value.gitHead === undefined;
    const names = initializing ? value.files.map(file => file.path) : await reviewCommittedPaths(value.project, value.gitHead!, head);
    const dirty = names.length ? await reviewUncommittedPaths(value.project, head) : new Set<string>();
    const committed: Record<string, string | undefined> = Object.create(null), current: Record<string, string | undefined> = Object.create(null);
    for (const name of names) {
      assertPath(name);
      const temporary = path.join(this.directory, `${randomUUID()}.git-review`);
      const normalizedFile = `${temporary}.normalized`;
      await mkdir(this.directory, { recursive: true });
      try {
        const kind = await reviewCommittedFile(value.project, head, name, temporary);
        if (kind === 'unsupported') continue;
        const id = kind === 'file' ? await this.history.putFileBlob(temporary) : undefined;
        const pending = value.files.find(file => file.path === name);
        if (initializing && id !== pending?.after && (kind !== 'file' || dirty.has(name))) continue;
        committed[name] = id;
        if (pending || (kind === 'file' && !dirty.has(name))) {
          try { current[name] = await this.history.putFileBlob(await this.safePath(value.project, name)); }
          catch (error) {
            const replaced = kind === 'deleted' && ((error instanceof ReviewTargetError && error.nonFile) || (error as NodeJS.ErrnoException).code === 'ENOTDIR');
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !replaced) throw error;
            current[name] = undefined;
          }
          // Git can commit LF bytes without rewriting an LF worktree even when
          // checkout filters would produce CRLF. Keep its clean working bytes.
          if (kind === 'file' && !dirty.has(name)) committed[name] = current[name];
          else if (id && current[name]) {
            const [left, right] = await Promise.all([this.history.inspectBlob(id), this.history.inspectBlob(current[name]!)]);
            // Legacy Japanese text is readable but not re-encodable; keep it pending as before.
            if (left.text !== undefined && right.text !== undefined && !left.binary && !right.binary && !left.legacy && !right.legacy) {
              const crlf = right.text.includes('\r\n') && !right.text.replace(/\r\n/g, '').includes('\n');
              const normalized = crlf ? left.text.replace(/\r?\n/g, '\r\n') : !right.text.includes('\r\n') ? left.text.replace(/\r\n/g, '\n') : left.text;
              if (normalized !== left.text) {
                const bytes = encodeSnapshot(normalized, await this.history.readBlob(id));
                await writeFile(normalizedFile, bytes, { flag: 'wx' });
                if (await reviewGitEquivalentFiles(value.project, name, temporary, normalizedFile)) committed[name] = await this.history.putBlob(bytes);
              }
            }
          }
        }
      } finally { await unlink(temporary).catch(() => undefined); await unlink(normalizedFile).catch(() => undefined); }
    }
    // A second commit during the scan is reconciled on the next refresh.
    if (await reviewGitHead(value.project) !== head) return false;
    if (Object.keys(committed).length) {
      const before: Snapshot = { id: randomUUID(), files: Object.create(null) }, after: Snapshot = { id: randomUUID(), files: Object.create(null) };
      const to = Date.now(), from = Math.min(to, ...value.files.filter(file => Object.hasOwn(current, file.path)).flatMap(file => file.captures?.map(capture => capture.from) ?? []));
      for (const [name, id] of Object.entries(current)) {
        if (committed[name]) before.files[name] = committed[name]!;
        if (id) after.files[name] = id;
      }
      const previous = new Map(value.files.filter(file => Object.hasOwn(committed, file.path)).map(file => [file.path, file]));
      value.files = value.files.filter(file => !Object.hasOwn(committed, file.path));
      await this.mergeChanges(value, before, after, { from, to });
      for (const file of value.files) {
        const prior = previous.get(file.path);
        if (!prior) continue;
        // Historical captures still identify the authors of the remaining edits.
        // Only bytes changed since the last capture need new, unassigned evidence.
        const captures = prior.captures ?? [{ before: prior.before, after: prior.after, from: 0, to: 0 }];
        file.captures = [...captures, ...(prior.after === file.after ? [] : [{ before: prior.after, after: file.after,
          from: Math.min(to, Math.max(from, ...captures.map(capture => capture.to))), to }])];
      }
      // Already reconciled working bytes must not be captured a second time.
      // Other committed paths start at HEAD so their next edits remain reviewable.
      await this.saveExternalBaseline(value, { ...committed, ...current });
      if (value.revertUndo) {
        value.revertUndo.files = value.revertUndo.files.filter(entry => !Object.hasOwn(committed, entry.original.path));
        if (!value.revertUndo.files.length) value.revertUndo = undefined;
      }
      value.revision = randomUUID();
      value.notice = 'Committed changes were accepted automatically. Uncommitted changes remain available for review.';
    }
    value.gitHead = head;
    return true;
  }

  private async safePath(project: string, name: string, resolvedRoot?: string) {
    assertPath(name);
    const root = resolvedRoot ?? await realpath(project), target = path.resolve(root, ...name.split('/'));
    const relative = path.relative(root, target);
    if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) throw new Error(`File escapes project: ${name}`);
    let current = root;
    for (const segment of name.split('/')) {
      current = path.join(current, segment);
      let info;
      try { info = await lstat(current); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
      if (info.isSymbolicLink() || (info.isFile() && info.nlink > 1)) throw new ReviewTargetError(`Linked file cannot be reviewed: ${name}`);
      if (current === target && !info.isFile()) throw new ReviewTargetError(`Review target is not a file: ${name}`, true);
    }
    return target;
  }
  private async pruneEmptyParents(root: string, file: string) {
    let dir = path.dirname(file);
    while (dir !== root) {
      const relative = path.relative(root, dir);
      if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) break;
      try { await rmdir(dir); } catch { break; }
      dir = path.dirname(dir);
    }
  }
  private async fingerprint(project: string, name: string): Promise<string | undefined> {
    const full = await this.safePath(project, name);
    try { return (await streamFile(full)).hash; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  }
  /**
   * `dirty` (paths a watcher saw change) limits the work to those paths and what lies below them; everything else is
   * carried over from `previous`. Only a `previous` that is a stored snapshot qualifies. Anything unexpected, such as
   * a non-repository, an old Git or a changed ignore rule, falls back to the full capture.
   * An unchanged result reuses `previous` instead of writing another identical manifest.
   */
  private async capture(project: string, known: string[] = [], previous?: Pick<Snapshot, 'files'> & Partial<Snapshot>, signal?: AbortSignal, tolerateFileErrors = false, dropIgnored = false, dirty?: string[]): Promise<Snapshot & { notice?: string; ignored: string[] }> {
    signal?.throwIfAborted();
    const root = await realpath(project);
    const skipped = new Map<string, string>();
    const canSkip = (error: unknown) => {
      if (error instanceof ReviewTargetError) return error.nonFile || tolerateFileErrors;
      if (!tolerateFileErrors) return false;
      const failure = error as NodeJS.ErrnoException;
      // A workspace read failure must not hide a failure to write snapshot storage.
      const changedPrefix = 'File changed while preparing review: ';
      const changed = error instanceof Error && error.message.startsWith(changedPrefix);
      const file = failure.path ?? (changed ? error.message.slice(changedPrefix.length) : undefined);
      if (!file || (!changed && !['EACCES', 'EPERM', 'EBUSY', 'EISDIR', 'ENOTDIR'].includes(failure.code ?? ''))) return false;
      const within = (directory: string) => {
        const relative = path.relative(directory, path.resolve(root, file));
        return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
      };
      return within(root) && !within(path.resolve(this.history.directory));
    };
    const skip = (name: string, error: unknown) => skipped.set(name, error instanceof Error ? error.message : String(error));
    const caseKey = (name: string) => process.platform === 'win32' ? name.toLowerCase() : name;
    let names: string[] = [], ignored: string[] = [], incremental = false, seeds = known, repository = true;
    /** Index blob IDs from the full listing, so finding Git-backed content needs no second Git run. */
    let listedIndex: Map<string, string> | undefined;
    const touched = new Set<string>();
    // Beyond a couple of hundred paths, several Git runs cost more than one full listing.
    if (dirty?.length && dirty.length <= 200 && previous?.id) {
      try {
        const roots = new Set(dirty.map(caseKey));
        for (const name of dirty) {
          assertPath(name);
          // Rule files change what every other path means; only a full capture can apply them.
          if (/(^|\/)\.git(ignore|attributes)$/i.test(name)) throw new Error('Rules changed.');
        }
        const covered = (name: string) => {
          const key = caseKey(name);
          if (roots.has(key)) return true;
          for (let at = key.indexOf('/'); at !== -1; at = key.indexOf('/', at + 1)) if (roots.has(key.slice(0, at))) return true;
          return false;
        };
        const listed = await reviewListedPaths(project, dirty);
        const rechecked = Object.keys(previous.files).filter(covered);
        if (dropIgnored) {
          const present = new Set(listed.names.map(caseKey)), unlisted = rechecked.filter(name => !present.has(caseKey(name)));
          const matches = await reviewIgnoredPaths(project, unlisted);
          ignored = unlisted.filter(name => matches.has(name));
        }
        for (const name of rechecked) touched.add(name);
        names = listed.names; listedIndex = listed.index; seeds = rechecked; incremental = true;
      } catch { touched.clear(); ignored = []; names = []; listedIndex = undefined; seeds = known; incremental = false; }
    }
    if (!incremental) try {
      // Untranslated messages keep the "not a git repository" check working under a localized Git.
      const { stdout } = await execute('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--stage', '-z'], { cwd: project, windowsHide: true, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } });
      // Index entries carry "<mode> <object> <stage>\t"; untracked paths are listed bare.
      names = []; listedIndex = new Map();
      for (const entry of stdout.split('\0')) {
        if (!entry) continue;
        const match = /^(\d{6}) ([a-f0-9]{40}|[a-f0-9]{64}) (\d)\t(.+)$/s.exec(entry);
        names.push(match ? match[4]! : entry);
        if (match?.[3] === '0' && /^100(?:644|755)$/.test(match[1]!)) listedIndex.set(match[4]!, match[2]!);
      }
      if (dropIgnored) {
        // Known paths that a new .gitignore rule now covers (for example build
        // output captured before the rule existed) are no longer review sources.
        const listed = new Set(names.map(caseKey)), unlisted = known.filter(name => !listed.has(caseKey(name)));
        const matches = await reviewIgnoredPaths(project, unlisted);
        ignored = unlisted.filter(name => matches.has(name));
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !(error as { stderr?: string }).stderr?.includes('not a git repository')) throw error;
      names = []; repository = false;
      const scan = async (folder: string, prefix: string, rules: ReturnType<typeof ignore>) => {
        const local = ignore().add(rules);
        try { local.add((await readFile(path.join(folder, '.gitignore'), 'utf8')).split(/\r?\n/).map(line => {
          if (!prefix || line.startsWith('#') || !line) return line;
          const negative = line.startsWith('!'), pattern = negative ? line.slice(1) : line;
          const scoped = pattern.replace(/\/$/, '').includes('/') || pattern.startsWith('/') ? `${prefix}${pattern.replace(/^\//, '')}` : `${prefix}**/${pattern}`;
          return `${negative ? '!' : ''}${scoped}`;
        })); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
        for (const entry of await readdir(folder, { withFileTypes: true })) {
          signal?.throwIfAborted();
          const name = `${prefix}${entry.name}`;
          if (local.ignores(name + (entry.isDirectory() ? '/' : ''))) continue;
          if (entry.isDirectory()) {
            try { await scan(path.join(folder, entry.name), `${name}/`, local); }
            catch (error) { if (!canSkip(error)) throw error; skip(name, error); }
          }
          else names.push(name);
        }
      };
      await scan(project, '', ignore().add(['.git/', 'node_modules/', '.test-runtime/', '.vscode-test/']));
    }
    const keys = new Set<string>(ignored.map(caseKey));
    names = [...seeds, ...names].filter(name => {
      const key = caseKey(name);
      if (keys.has(key)) return false; keys.add(key); return true;
    }).sort();
    const files: Manifest = Object.create(null);
    // Untouched paths keep their saved bytes without being looked at again.
    if (incremental) for (const [name, id] of Object.entries(previous!.files)) if (!touched.has(name)) files[name] = id;
    const earlier = this.statCache.get(root), cache = incremental ? earlier ?? new Map<string, StatEntry>() : new Map<string, StatEntry>();
    // Workspace size is not a chat limit. Reuse immutable blobs for unchanged
    // files and identical contents; avoid publishing thousands of duplicate blobs.
    const blobs = new Map<string, Promise<string>>();
    // Content identical to the Git index entry is rebuilt from the repository instead of copied. Only a full listing
    // carries index entries; a save's incremental scan copies its few changed files rather than list the whole index.
    const found: Record<string, string> = Object.create(null);
    let index: Promise<Map<string, string> | undefined> | undefined;
    const indexed = async (name: string) => (await (index ??= Promise.resolve(repository && this.canReadGit() ? listedIndex : undefined)))?.get(name);
    let next = 0;
    let failed = false;
    const workers = await Promise.allSettled(Array.from({ length: Math.min(8, names.length) }, async () => {
      try { while (next < names.length && !failed) {
        signal?.throwIfAborted();
        const name = names[next++]!;
        try {
          const full = await this.safePath(project, name, root);
          let info: Stats;
          const seen = Date.now();
          try { info = await lstat(full); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
          const remember = (id: string) => { files[name] = id; cache.set(name, { size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, ino: info.ino, seen, id }); };
          const unchanged = earlier?.get(name);
          // Same identity and timestamps, and old enough that a rewrite could not have kept them: no need to read it.
          if (unchanged && previous?.files[name] === unchanged.id && unchanged.size === info.size && unchanged.mtimeMs === info.mtimeMs
            && unchanged.ctimeMs === info.ctimeMs && unchanged.ino === info.ino && info.mtimeMs + racyMs < unchanged.seen) {
            files[name] = unchanged.id; cache.set(name, unchanged); continue;
          }
          if (info.size > 512 * 1024) {
            if (previous?.files[name]) {
              const current = await streamFile(full, { signal });
              if (current.hash === previous.files[name]) { remember(current.hash); continue; }
              if (previous.refs && Object.hasOwn(previous.refs, current.hash)) { remember(current.hash); continue; }
            }
            const oid = await indexed(name);
            if (oid) {
              const checked = await gitRefOfFile(full, oid, signal);
              if (checked.ref) { found[checked.hash] = checked.ref; remember(checked.hash); continue; }
            }
            remember(await this.history.putFileBlob(full, signal));
            continue;
          }
          const content = await readFile(full);
          if (content.length !== info.size) throw new Error(`File changed while preparing review: ${name}`);
          const id = hash(content);
          if (previous?.files[name] === id || (previous?.refs && Object.hasOwn(previous.refs, id))) remember(id);
          else {
            const oid = await indexed(name), ref = oid ? gitRefOf(content, oid) : undefined;
            if (ref) { found[id] = ref; remember(id); continue; }
            let blob = blobs.get(id);
            if (!blob) { blob = this.history.putBlob(content); blobs.set(id, blob); }
            remember(await blob);
          }
        } catch (error) {
          signal?.throwIfAborted();
          if ((error as NodeJS.ErrnoException).code === 'ENOENT'
            && (error as NodeJS.ErrnoException).path === path.resolve(root, ...name.split('/'))) continue;
          if (!canSkip(error)) throw error;
          skip(name, error);
          // Preserve the last captured bytes while a path is unreadable or has
          // become a directory/link; omitting it would invent a deletion.
          if (previous?.files[name]) files[name] = previous.files[name]!;
        }
      } } catch (error) { failed = true; throw error; }
    }));
    for (const worker of workers) if (worker.status === 'rejected') throw worker.reason;
    signal?.throwIfAborted();
    for (const name of touched) if (!Object.hasOwn(files, name)) cache.delete(name);
    this.statCache.set(root, cache);
    // Nothing changed: the stored manifest already describes these bytes, so write nothing.
    const repo = index && await index ? root : undefined;
    const snapshot: Snapshot = previous?.id && sameManifest(previous.files, files) ? { ...previous, id: previous.id, files: previous.files }
      : await this.history.saveSnapshot(files, previous, found, repo ?? previous?.repo);
    const issues = [...skipped].sort(([a], [b]) => a.localeCompare(b));
    const notice = issues.length ? `Skipped ${issues.length} review ${issues.length === 1 ? 'path' : 'paths'}: ${issues.slice(0, 5).map(([name, reason]) => `${name} (${reason})`).join('; ')}${issues.length > 5 ? '; …' : ''}. Other files are still captured; skipped paths are checked again on the next capture.` : undefined;
    return { ...snapshot, notice, ignored };
  }
  /** Ignored paths leave both the comparison baseline and pending review. */
  private dropIgnored(value: PendingReview, before: Snapshot, ignored: string[]): [Snapshot, string | undefined] {
    if (!ignored.length) return [before, undefined];
    const names = new Set(ignored), files = { ...before.files }, count = value.files.length;
    for (const name of names) delete files[name];
    value.files = value.files.filter(file => !names.has(file.path));
    const removed = count - value.files.length;
    if (removed) value.revision = randomUUID();
    return [{ ...before, files }, removed ? `${removed} pending ${removed === 1 ? 'file is' : 'files are'} now ignored by .gitignore and left review.` : undefined];
  }
  begin(project: string, requestId: string, signal?: AbortSignal, conversation?: ReviewConversation) { return this.serial(async () => {
    const value = await this.load(project, true);
    if (value.active) throw new Error('A change review is still capturing an agent turn.');
    if (value.external) await this.scanExternalValue(value);
    const previous = value.external ? await this.history.snapshot(value.external) : undefined;
    const before = await this.capture(project, value.files.map(file => file.path), previous, signal, !!value.external, true);
    const [, ignored] = this.dropIgnored(value, before, before.ignored);
    for (const file of value.files) if (before.files[file.path] !== file.after) throw new Error(`Pending ${file.path} changed outside the agent. Accept its review before starting another turn; your edits were kept.`);
    value.active = { requestId, before: before.id, from: Date.now(), conversation }; value.notice = [ignored, before.notice].filter(Boolean).join(' ') || undefined;
    await this.save(value); return this.view(value);
  }); }
  checkpointBefore(project: string, requestId: string) { return this.serial(async () => {
    const value = await this.load(project);
    if (value.active?.requestId !== requestId) throw new Error('The message checkpoint is no longer available.');
    return value.active.before;
  }); }
  consumeTurnTouched(requestId: string): string[] | undefined {
    const paths = this.turnTouched.get(requestId);
    if (paths) this.turnTouched.delete(requestId);
    return paths;
  }
  finish(project: string, requestId?: string, recovered = false) { return this.serial(() => this.finishTurn(project, requestId, recovered)); }
  private async finishTurn(project: string, requestId?: string, recovered = false) {
    const value = await this.load(project);
    if (!value.active || (requestId && value.active.requestId !== requestId)) return this.view(value);
    const activeRequestId = value.active.requestId;
    const saved = await this.history.snapshot(value.active.before), started = Date.now();
    const after = await this.capture(project, [...Object.keys(saved.files), ...value.files.map(file => file.path)], saved, undefined, !!value.external, true);
    const to = Date.now(), [before, ignored] = this.dropIgnored(value, saved, after.ignored);
    const touchedNames = [...new Set([...Object.keys(before.files), ...Object.keys(after.files)])].filter(name => before.files[name] !== after.files[name]).sort();
    this.turnTouched.set(activeRequestId, touchedNames);
    while (this.turnTouched.size > 32) this.turnTouched.delete(this.turnTouched.keys().next().value!);
    const lost: string[] = [];
    await this.mergeChanges(value, before, after, { from: value.active.from ?? to, to, conversations: value.active.conversation ? [value.active.conversation] : undefined }, lost);
    // Writes after this capture read a file belong to the next capture interval.
    if (value.external) { value.external = after.id; value.externalCapturedAt = started; }
    value.files.sort((a, b) => a.path.localeCompare(b.path)); value.active = undefined; value.revision = randomUUID();
    value.notice = [recovered ? 'Recovered changes from an interrupted agent turn.' : undefined, ignored, after.notice, lostNotice(lost)].filter(Boolean).join(' ') || undefined;
    await this.acceptCommitted(value);
    await this.save(value); return this.view(value);
  }
  /** Reconcile a completed checkpoint revert/redo without adding the restore diff as new pending review changes. */
  private async reconcileRestoredTurn(project: string, requestId: string, scopePaths?: string[]) {
    const value = await this.load(project);
    if (!value.active || value.active.requestId !== requestId) return this.view(value);
    const saved = await this.history.snapshot(value.active.before), started = Date.now();
    const after = await this.capture(project, [...Object.keys(saved.files), ...value.files.map(file => file.path)], saved, undefined, !!value.external, true);
    const [, ignored] = this.dropIgnored(value, saved, after.ignored);
    const scope = scopePaths ? new Set(scopePaths) : undefined;
    const nextFiles: ReviewFile[] = [];
    for (const file of value.files) {
      if (scope && !scope.has(file.path)) { nextFiles.push(file); continue; }
      const current = after.files[file.path];
      if (current === file.before) continue;
      if (current === file.after) { nextFiles.push(file); continue; }
      // File changed to a different state than its original pending baseline; keep it reconciled.
      const [left, right] = await Promise.all([
        file.before ? this.history.inspectBlob(file.before) : { size: 0, binary: false, text: '' },
        current ? this.history.inspectBlob(current) : { size: 0, binary: false, text: '' },
      ]);
      const binary = left.binary || right.binary;
      let additions: number | undefined, deletions: number | undefined;
      if (!binary && left.size + right.size <= 512 * 1024) {
        const parts = await diffLineParts(left.text!, right.text!, 2000);
        if (parts) {
          additions = parts.filter(part => part.added).reduce((n, part) => n + part.count, 0);
          deletions = parts.filter(part => part.removed).reduce((n, part) => n + part.count, 0);
        }
      }
      nextFiles.push({ ...file, after: current, kind: !file.before ? 'added' : !current ? 'deleted' : 'modified', binary, additions, deletions });
    }
    value.files = nextFiles.sort((a, b) => a.path.localeCompare(b.path));
    if (value.external) { value.external = after.id; value.externalCapturedAt = started; }
    value.active = undefined; value.revision = randomUUID();
    value.notice = [ignored, after.notice].filter(Boolean).join(' ') || undefined;
    await this.acceptCommitted(value);
    await this.save(value); return this.view(value);
  }
  /** `lost` collects paths left out because Git no longer has the content they would be compared with. */
  private async mergeChanges(value: PendingReview, before: Snapshot, after: Snapshot, capture?: Omit<ReviewCapture, 'before' | 'after'>, lost: string[] = []) {
    let changed = false;
    const names = new Set([...Object.keys(before.files), ...Object.keys(after.files)]);
    // Pending review must not depend on Git keeping the content it was compared with. One Git read covers every path.
    const changedNames = [...names].filter(name => before.files[name] !== after.files[name]);
    const gone = await this.history.materialize(changedNames.flatMap(name => [before.files[name], after.files[name], value.files.find(file => file.path === name)?.before]));
    for (const name of names) {
      const prior = before.files[name], next = after.files[name];
      if (prior === next) continue;
      changed = true;
      const change: FileChange = { path: name, before: prior, after: next, kind: !prior ? 'added' : !next ? 'deleted' : 'modified', binary: false };
      const old = value.files.find(file => file.path === change.path);
      // Successive agent turns share the original pending baseline.
      const original = old ? old.before : change.before;
      value.files = value.files.filter(file => file.path !== change.path);
      if (original === change.after) continue;
      // The caller moves the baseline to the current bytes, so this edit is simply not offered for review.
      if ([original, prior, next].some(id => id && gone.has(id))) { lost.push(name); continue; }
      const file: ReviewFile = { ...change, before: original, kind: !original ? 'added' : !change.after ? 'deleted' : 'modified' };
      const decidedAt = value.externalDecidedAt && Object.hasOwn(value.externalDecidedAt, name) ? value.externalDecidedAt[name]! : 0;
      const from = capture && !capture.conversations?.length ? Math.min(capture.to, Math.max(capture.from, decidedAt)) : capture?.from;
      file.captures = [...(old?.captures ?? (old ? [{ before: old.before, after: old.after, from: 0, to: 0 }] : [])), ...(capture ? [{ ...capture, from: from!, before: prior, after: next }] : [])];
      const [left, right] = await Promise.all([original ? this.history.inspectBlob(original) : { size: 0, binary: false, text: '' }, change.after ? this.history.inspectBlob(change.after) : { size: 0, binary: false, text: '' }]);
      file.binary = left.binary || right.binary;
      if (!file.binary) {
        if (left.size + right.size <= 512 * 1024) {
          // A pathological pair that takes too long simply shows no +/- counts.
          const parts = await diffLineParts(left.text!, right.text!, 2000);
          if (parts) {
            file.additions = parts.filter(part => part.added).reduce((n, part) => n + part.count, 0);
            file.deletions = parts.filter(part => part.removed).reduce((n, part) => n + part.count, 0);
          }
        }
      }
      value.files.push(file);
    }
    value.files.sort((a, b) => a.path.localeCompare(b.path));
    return changed;
  }
  private async saveExternalBaseline(value: PendingReview, changes: Record<string, string | undefined>) {
    if (!value.external) return;
    const saved = await this.history.snapshot(value.external);
    const files: Manifest = { ...saved.files };
    for (const [name, id] of Object.entries(changes)) {
      if (id) files[name] = id; else delete files[name];
      value.externalDecidedAt ??= Object.create(null); value.externalDecidedAt![name] = Date.now();
    }
    value.external = (await this.history.saveSnapshot(files, saved)).id;
  }
  initializeExternalTracking(project: string, enabledByDefault = true) { return this.serial(async () => {
    const value = await this.load(project, true);
    if (!enabledByDefault || value.externalPreference !== undefined || value.external || value.active) return this.view(value);
    return this.setExternalValue(value, true);
  }); }
  setExternalTracking(project: string, enabled: boolean) { return this.serial(async () => this.setExternalValue(await this.load(project, true), enabled)); }
  private async setExternalValue(value: PendingReview, enabled: boolean) {
    const project = value.project;
    if (value.active) throw new Error('Wait for the active agent turn to finish.');
    if (enabled && !value.external) {
      const previous = { files: Object.fromEntries(value.files.filter(file => file.after).map(file => [file.path, file.after!])) };
      const started = Date.now(), before = await this.capture(project, value.files.map(file => file.path), previous, undefined, true, true);
      const [, ignored] = this.dropIgnored(value, before, before.ignored);
      for (const file of value.files) if (before.files[file.path] !== file.after) throw new Error(`Pending ${file.path} changed outside review. Resolve its pending review first; your edits were kept.`);
      value.external = before.id;
      value.externalCapturedAt = started;
      value.notice = 'Saved workspace changes are tracked. Conversation groups use native edit history or manual links; other edits remain unassigned. Existing changes are the starting baseline.';
      for (const extra of [ignored, before.notice]) if (extra) value.notice += ` ${extra}`;
    } else if (!enabled && value.external) {
      await this.scanExternalValue(value);
      value.external = undefined;
      value.notice = value.files.length ? 'Captured external changes. Tracking stopped; pending changes remain available for review.' : undefined;
    }
    value.externalPreference = enabled;
    await this.save(value); return this.view(value);
  }
  /** `dirty` lists paths a watcher saw change since the last scan; without it the whole workspace is read. */
  scanExternal(project: string, dirty?: string[]) { return this.serial(async () => {
    const value = await this.load(project, true);
    if (!value.external) return this.view(value);
    if (value.active) throw new Error('Wait for the active agent turn to finish.');
    if (!await this.scanExternalValue(value, dirty)) await this.save(value);
    return this.view(value);
  }); }
  /** Returns true when the scan found nothing new: no review, snapshot or notice changed, so there is nothing to write. */
  private async scanExternalValue(value: PendingReview, dirty?: string[]): Promise<boolean> {
    const migrated = await this.gitBackBaseline(value);
    const saved = await this.history.snapshot(value.external!), started = Date.now();
    const after = await this.capture(value.project, [...Object.keys(saved.files), ...value.files.map(file => file.path)], saved, undefined, true, true, dirty);
    const to = Date.now(), [before, ignored] = this.dropIgnored(value, saved, after.ignored);
    if (after.id === saved.id && !ignored && !after.notice && (value.notice === undefined || value.notice === externalNotice)) {
      this.idleScans.set(this.filename(value.project), { external: saved.id, at: Math.max(started, value.externalCapturedAt ?? 0) });
      return !migrated;
    }
    const lost: string[] = [];
    if (await this.mergeChanges(value, before, after, { from: value.externalCapturedAt ?? to, to }, lost)) value.revision = randomUUID();
    value.external = after.id;
    // A write landing while this capture runs can be read by the next one only.
    // Its native tool timestamp is never earlier than this capture's start.
    value.externalCapturedAt = started;
    value.externalDecidedAt = undefined;
    value.notice = externalNotice;
    for (const extra of [ignored, after.notice, lostNotice(lost)]) if (extra) value.notice += ` ${extra}`;
    return false;
  }
  /**
   * Baselines saved before Git-backed snapshots copied every file. Once per project and session, replace the copies Git
   * can rebuild exactly with references; automatic cleanup then removes the copies nothing else uses. Manifests written
   * since then carry a repository or a base, so they are never converted again. Returns true when it changed.
   */
  private async gitBackBaseline(value: PendingReview): Promise<boolean> {
    const id = value.external, key = this.filename(value.project);
    if (!id || this.gitBacked.has(key) || !this.canReadGit()) return false;
    this.gitBacked.add(key);
    const saved = await this.history.snapshot(id);
    // A base or a repository marks a manifest written with Git-backed content in mind.
    if (saved.base || saved.repo) return false;
    const index = await reviewIndexEntries(value.project);
    if (!index?.size) return false;
    const found: Record<string, string> = Object.create(null);
    for (const [name, blob] of Object.entries(saved.files)) {
      const oid = index.get(name);
      if (!oid || Object.hasOwn(found, blob)) continue;
      // A copy that cannot be read stays as it is; cleanup reports missing data separately.
      const ref = await this.history.gitRefForBlob(blob, oid).catch(() => undefined);
      if (ref) found[blob] = ref;
    }
    const next = await this.history.saveSnapshot(saved.files, undefined, found, await realpath(value.project));
    value.external = next.id;
    return true;
  }
  bindConversation(project: string, previous: string, conversation: ReviewConversation) { return this.serial(async () => {
    const value = await this.load(project);
    if (value.active?.conversation?.key === previous) value.active.conversation = conversation;
    for (const file of value.files) for (const capture of file.captures ?? []) capture.conversations = capture.conversations?.map(item => item.key === previous && !item.id ? conversation : item);
    await this.save(value); return this.view(value);
  }); }
  attributeConversations(project: string, edits: ConversationEdit[]) { return this.serial(async () => {
    const value = await this.load(project);
    if (value.active) return this.view(value);
    let changed = false;
    for (const file of value.files) for (const capture of file.captures ?? []) {
      if (capture.conversations?.length || !edits.some(edit => (process.platform === 'win32' ? edit.path.toLowerCase() === file.path.toLowerCase() : edit.path === file.path) && editOverlapsCapture(edit, capture))) continue;
      const blobs = await Promise.all([capture.before, capture.after].map(id => id ? this.history.inspectBlob(id) : undefined));
      if (blobs.some(blob => blob && (blob.binary || blob.size > 4 * 1024 * 1024 || blob.text === undefined))) continue;
      const sources = captureConversations(capture, file.path, blobs[0]?.text, blobs[1]?.text, edits);
      if (sources) { capture.conversations = sources; changed = true; }
    }
    if (changed) { value.revision = randomUUID(); await this.save(value); }
    return this.view(value);
  }); }
  /** Preview the saved workspace or a scoped subset of paths (`options.paths`), including files now ignored or deleted. */
  prepareCheckpoint(project: string, target: string, options?: { paths?: string[] }) { return this.serial(async (): Promise<CheckpointPlan> => {
    const value = await this.load(project, true);
    if (value.active) throw new Error('Wait for the agent and change capture to finish.');
    // With tracking on, fold saved edits into review first so the preview compares with the real current state.
    if (value.external && !await this.scanExternalValue(value)) await this.save(value);
    const saved = await this.history.snapshot(target);
    const scoped = options?.paths ? [...new Set(options.paths)].sort() : undefined;
    for (const name of scoped ?? []) assertPath(name);
    const current = await this.capture(project, [...Object.keys(saved.files), ...value.files.map(file => file.path), ...(scoped ?? [])], saved);
    const files: ReviewFile[] = [], names = scoped ?? [...new Set([...Object.keys(current.files), ...Object.keys(saved.files)])].sort();
    await this.history.materialize(names.flatMap(name => current.files[name] === saved.files[name] ? [] : [current.files[name], saved.files[name]]));
    for (const name of names) {
      const before = current.files[name], after = saved.files[name];
      if (before === after) continue;
      const blobs = await Promise.all([before, after].filter((id): id is string => !!id).map(id => this.history.inspectBlob(id)));
      files.push({ path: name, before, after, kind: !before ? 'added' : !after ? 'deleted' : 'modified', binary: blobs.some(blob => blob.binary) });
    }
    return { target, current: current.id, revision: value.revision, files, ...(scoped ? { paths: scoped } : {}) };
  }); }
  restoreCheckpoint(project: string, plan: CheckpointPlan, backup?: (snapshot: string) => Promise<void>, options?: { skipReviewPending?: boolean }) { return this.serial(async () => {
    const value = await this.load(project, true);
    if (value.active) throw new Error('Wait for the agent and change capture to finish.');
    if (value.external && !await this.scanExternalValue(value)) await this.save(value);
    if (value.revision !== plan.revision) throw new Error('Files or review changed after this preview. Preview the checkpoint again.');
    // The preview's own snapshot is unreferenced until restore starts, so automatic cleanup may have removed an old one.
    const [before, target] = await Promise.all([this.history.snapshot(plan.current), this.history.snapshot(plan.target)])
      .catch(error => { throw (error as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('This checkpoint preview expired. Preview the checkpoint again.') : error; });
    const scoped = plan.paths ? [...new Set(plan.paths)].sort() : undefined;
    for (const name of scoped ?? []) assertPath(name);
    if (scoped) {
      for (const name of scoped) {
        if (await this.fingerprint(project, name) !== before.files[name]) throw new Error(`Cannot restore ${name}: it changed after the preview. Preview the checkpoint again; your edits were kept.`);
      }
    } else {
      const fresh = await this.capture(project, [...Object.keys(before.files), ...Object.keys(target.files)], before);
      const names = new Set([...Object.keys(before.files), ...Object.keys(fresh.files)]);
      for (const name of names) if (before.files[name] !== fresh.files[name]) throw new Error(`Cannot restore ${name}: it changed after the preview. Preview the checkpoint again; your edits were kept.`);
    }
    // Derive write targets from immutable manifests, never from caller-supplied paths.
    const candidateNames = scoped ?? [...new Set([...Object.keys(before.files), ...Object.keys(target.files)])].sort();
    const changes = candidateNames.filter(name => before.files[name] !== target.files[name]);
    await this.history.materialize(changes.map(name => target.files[name]));
    for (const name of changes) {
      await this.safePath(project, name);
      if (target.files[name]) await this.history.inspectBlob(target.files[name]!);
    }
    if (!changes.length) return this.view(value);
    await backup?.(before.id);
    const requestId = `restore:${randomUUID()}`;
    const resolvedRoot = await realpath(project);
    // Journal before writing. Reload can recover an interrupted restore just like an agent turn.
    value.active = { requestId, before: before.id }; await this.save(value);
    let failure: unknown;
    try {
      for (const name of changes) {
        if (await this.fingerprint(project, name) !== before.files[name]) throw new Error(`Cannot restore ${name}: it changed during restore. Your edits were kept.`);
        const full = await this.safePath(project, name, resolvedRoot), saved = target.files[name];
        if (!saved) { await unlink(full); await this.pruneEmptyParents(resolvedRoot, full); }
        else {
          await mkdir(path.dirname(full), { recursive: true });
          const temporary = `${full}.${randomUUID()}.agent-tandem-restore`;
          try {
            await this.history.copyBlob(saved, temporary);
            if (await this.fingerprint(project, name) !== before.files[name]) throw new Error(`Cannot restore ${name}: it changed during restore. Your edits were kept.`);
            await this.safePath(project, name, resolvedRoot); await rename(temporary, full);
          } finally { await unlink(temporary).catch(() => undefined); }
        }
      }
    } catch (error) { failure = error; }
    const result = !failure && options?.skipReviewPending
      ? await this.reconcileRestoredTurn(project, requestId, scoped)
      : await this.finishTurn(project, requestId);
    if (failure) throw failure;
    return result;
  }); }
  private selected(value: PendingReview, request: ReviewRequest) {
    if (value.active) throw new Error('Wait for the agent and change capture to finish.');
    if (request.revision !== value.revision) throw new Error('The pending changes updated. Review them again.');
    const files = value.files.filter(file => (!request.file || file.path === request.file) && (!request.group || reviewGroup(file) === request.group));
    if (!files.length) throw new Error('This change has already been reviewed.');
    return files;
  }
  /** Explicit links cover scripts and binary output without claiming native byte evidence. */
  setConversationLink(request: ReviewRequest, conversation?: ReviewConversation) { return this.serial(async () => {
    if (conversation && (!['Codex', 'Claude'].includes(conversation.provider) || typeof conversation.id !== 'string' || !conversation.id || conversation.key !== `${conversation.provider}:${conversation.id}` || typeof conversation.title !== 'string')) throw new Error('Choose a saved conversation.');
    const value = await this.load(request.project), files = this.selected(value, request);
    let changed = false;
    for (const file of files) {
      if (!file.captures?.length) file.captures = [{ before: file.before, after: file.after, from: 0, to: 0 }];
      for (const capture of file.captures) {
        if (conversation ? capture.conversations?.length : capture.assignment !== 'manual') continue;
        if (conversation) {
          const { key, id, provider, title } = conversation;
          capture.conversations = [{ key, id, provider, title }]; capture.assignment = 'manual';
        } else { delete capture.conversations; delete capture.assignment; }
        changed = true;
      }
    }
    if (!changed) throw new Error(conversation ? 'These changes already have conversation links.' : 'These changes have no manual links to remove.');
    value.revision = randomUUID();
    value.notice = conversation ? 'Conversation link saved manually. Workspace files and review snapshots were kept.' : 'Manual conversation links removed. Automatic matching remains available.';
    await this.save(value); return this.view(value);
  }); }
  accept(request: ReviewRequest) { return this.serial(async () => {
    const value = await this.load(request.project, true), selected = this.selected(value, request);
    if (value.external) for (const file of selected) if (await this.fingerprint(request.project, file.path) !== file.after) throw new Error(`Cannot accept ${file.path}: it changed since capture. Refresh the review.`);
    await this.saveExternalBaseline(value, Object.fromEntries(selected.map(file => [file.path, file.after])));
    value.files = value.files.filter(file => !selected.includes(file)); value.revision = randomUUID(); value.notice = undefined;
    await this.save(value); return this.view(value);
  }); }
  private setPending(value: PendingReview, name: string, pending?: ReviewFile) {
    value.files = value.files.filter(file => file.path !== name);
    if (pending) value.files.push(structuredClone(pending));
    value.files.sort((a, b) => a.path.localeCompare(b.path));
  }
  /** Reconcile an interrupted decision from actual bytes, without writing workspace files. */
  private async recoverRevert(value: PendingReview) {
    const undo = value.revertUndo!;
    const remaining: RevertFile[] = [];
    for (const entry of undo.files) {
      const name = entry.original.path, current = await this.fingerprint(value.project, name);
      if (undo.phase === 'reverting') {
        if (current === entry.after) {
          this.setPending(value, name, entry.remaining);
          await this.saveExternalBaseline(value, { [name]: entry.after }); remaining.push(entry);
        }
      } else if (current === entry.original.after) {
        this.setPending(value, name, entry.original);
        await this.saveExternalBaseline(value, { [name]: entry.original.after });
      } else remaining.push(entry);
    }
    value.revertUndo = remaining.length ? { id: undo.id, createdAt: undo.createdAt, files: remaining } : undefined;
    value.revision = randomUUID(); await this.save(value);
  }
  private async writeDecision(project: string, name: string, expected: string | undefined, target: string | undefined, beforeEdit?: (target: string) => void) {
    const current = await this.fingerprint(project, name);
    if (current !== expected) throw new Error(`Cannot update ${name}: it changed during review. Your edits were kept.`);
    if (current === target) return;
    const resolvedRoot = await realpath(project);
    const full = await this.safePath(project, name, resolvedRoot);
    if (target === undefined) { await unlink(full); await this.pruneEmptyParents(resolvedRoot, full); return; }
    await mkdir(path.dirname(full), { recursive: true });
    const temporary = `${full}.${randomUUID()}.agent-tandem-revert`;
    try {
      await this.history.copyBlob(target, temporary);
      if (beforeEdit) await chmod(temporary, (await lstat(full)).mode & 0o777);
      if (await this.fingerprint(project, name) !== expected) throw new Error(`Cannot update ${name}: it changed during review. Your edits were kept.`);
      await this.safePath(project, name);
      beforeEdit?.(full);
      await rename(temporary, full);
    } finally { await unlink(temporary).catch(() => undefined); }
  }
  private async applyRevert(value: PendingReview, files: RevertFile[]) {
    // Preflight the complete scope, and pin both sides before the first workspace write.
    for (const entry of files) {
      const current = await this.fingerprint(value.project, entry.original.path);
      if (current !== entry.original.after && current !== entry.after) throw new Error(`Cannot revert ${entry.original.path}: it changed after the agent. Your edits were kept.`);
      for (const id of [entry.original.after, entry.after]) if (id) await this.history.inspectBlob(id);
    }
    value.revertUndo = { id: randomUUID(), createdAt: Date.now(), files: structuredClone(files), phase: 'reverting' };
    await this.save(value);
    try {
      for (const entry of files) {
        const current = await this.fingerprint(value.project, entry.original.path);
        // A retry can finish publishing a revert whose bytes were written before a crash.
        if (current !== entry.after) await this.writeDecision(value.project, entry.original.path, entry.original.after, entry.after);
        this.setPending(value, entry.original.path, entry.remaining);
        await this.saveExternalBaseline(value, { [entry.original.path]: entry.after });
        value.revision = randomUUID(); await this.save(value);
      }
    } finally { await this.recoverRevert(value); }
    value.notice = 'Reverted saved changes. Undo is available until the affected files change.';
    await this.save(value); return this.view(value);
  }
  undoRevert(project: string, id: string) { return this.serial(async () => {
    const value = await this.load(project, true), undo = value.revertUndo;
    if (value.active) throw new Error('Wait for the agent and change capture to finish.');
    if (!undo || undo.id !== id) throw new Error('This Revert is no longer available to Undo.');
    // Other conversations can keep changing; only this Revert's files must still match.
    for (const entry of undo.files) {
      const pending = value.files.find(file => file.path === entry.original.path);
      if (await this.fingerprint(project, entry.original.path) !== entry.after || !!pending !== !!entry.remaining || (pending && (pending.before !== entry.remaining?.before || pending.after !== entry.remaining?.after))) throw new Error(`Cannot undo ${entry.original.path}: it changed or was reviewed after Revert. Your edits were kept.`);
      if (entry.original.after) await this.history.inspectBlob(entry.original.after);
    }
    undo.phase = 'undoing'; await this.save(value);
    try {
      for (const entry of undo.files) {
        await this.writeDecision(project, entry.original.path, entry.after, entry.original.after);
        this.setPending(value, entry.original.path, entry.original);
        await this.saveExternalBaseline(value, { [entry.original.path]: entry.original.after });
        value.revision = randomUUID(); await this.save(value);
      }
    } finally { await this.recoverRevert(value); }
    value.notice = 'Restored the reverted changes to pending review.';
    await this.save(value); return this.view(value);
  }); }
  private async textData(file: ReviewFile) {
    const sizes = await Promise.all([file.before, file.after].map(id => id ? this.history.inspectBlob(id) : { size: 0 }));
    if (sizes.reduce((sum, item) => sum + item.size, 0) > reviewTextLimit) throw new Error('Large changes need file-level review.');
    const [left, right] = await Promise.all([
      file.before ? this.history.readBlob(file.before) : Buffer.alloc(0),
      file.after ? this.history.readBlob(file.after) : Buffer.alloc(0),
    ]);
    return { left, right, ...textSnapshots(left, right) };
  }
  private async hunkData(file: ReviewFile) {
    const data = await this.textData(file), { before, after } = data;
    let hunks = await reviewHunksAsync(before, after);
    // Creating/deleting even an empty file is one complete change.
    if (!hunks.length && (!file.before || !file.after)) hunks = [{ id: hash(`${file.before}:${file.after}`), oldLine: 0, newLine: 0, oldLines: 0, newLines: 0, oldStart: 0, oldEnd: before.length, newStart: 0, newEnd: after.length }];
    return { ...data, hunks };
  }
  hunks(request: ReviewRequest) { return this.serial(async (): Promise<ReviewHunk[]> => {
    const value = await this.load(request.project), file = this.selected(value, request)[0]!;
    if (!request.file) throw new Error('Choose a file change.');
    return (await this.hunkData(file)).hunks;
  }); }
  edit(request: ReviewRequest, text: string, beforeWrite: (target: string) => void) { return this.serial(async () => {
    if (!request.file) throw new Error('Choose a file change.');
    const value = await this.load(request.project, true), file = this.selected(value, request)[0]!;
    if (!file.after || imageMime(file.path)) throw new Error('This file cannot be edited in Review.');
    if (text.length > reviewTextLimit) throw new Error('The edited file is too large for Review.');
    const data = await this.textData(file);
    if (data.bytes || !editableText(data.afterText)) throw new Error('Open the workspace file to edit its original text format.');
    const bytes = encodeSnapshot(text, data.right);
    if (decodeText(bytes) !== text) throw new Error('The edited text cannot be saved in this file’s encoding.');
    if (data.left.length + bytes.length > reviewTextLimit) throw new Error('The edited file is too large for Review.');
    const updated = hash(bytes);
    const current = await this.fingerprint(request.project, file.path);
    if (current !== file.after && current !== updated) throw new Error(`Cannot save ${file.path}: it changed on disk since capture. Your review draft was kept.`);
    const full = await this.safePath(request.project, file.path);
    beforeWrite(full);
    if (updated === file.after) return this.view(value);

    await this.history.putBlob(bytes);
    const parts = updated !== file.before && data.left.length + bytes.length <= 512 * 1024
      ? await diffLineParts(data.before, text, 2000) : undefined;
    this.setPending(value, file.path, updated === file.before ? undefined : {
      ...file, after: updated, binary: false,
      additions: parts?.filter(part => part.added).reduce((n, part) => n + part.count, 0),
      deletions: parts?.filter(part => part.removed).reduce((n, part) => n + part.count, 0),
    });
    await this.saveExternalBaseline(value, { [file.path]: updated });
    if (value.revertUndo) {
      value.revertUndo.files = value.revertUndo.files.filter(entry => entry.original.path !== file.path);
      if (!value.revertUndo.files.length) value.revertUndo = undefined;
    }
    await this.writeDecision(request.project, file.path, current, updated, beforeWrite);
    value.revision = randomUUID(); value.notice = undefined;
    await this.save(value);
    return this.view(value);
  }); }
  decideHunk(request: ReviewHunkRequest, revert: boolean) { return this.serial(async () => {
    if (typeof request.file !== 'string' || !request.file || typeof request.hunk !== 'string') throw new Error('Choose a change to review.');
    const value = await this.load(request.project, true), file = this.selected(value, request)[0]!;
    const data = await this.hunkData(file), hunk = data.hunks.find(item => item.id === request.hunk);
    if (!hunk) throw new Error('This change is stale. Review the updated preview.');
    const text = revert
      ? data.after.slice(0, hunk.newStart) + data.before.slice(hunk.oldStart, hunk.oldEnd) + data.after.slice(hunk.newEnd)
      : data.before.slice(0, hunk.oldStart) + data.after.slice(hunk.newStart, hunk.newEnd) + data.before.slice(hunk.oldEnd);
    const encoding = revert && file.after ? data.right : data.left;
    const result = revert && !file.before ? undefined : encodeSnapshot(text, encoding, data.bytes);
    const resultHash = result ? hash(result) : undefined;
    const current = await this.fingerprint(request.project, file.path);
    // A retry can publish a partial revert whose bytes were saved before a crash.
    if (current !== file.after && !(revert && current === resultHash)) throw new Error(`Cannot review ${file.path}: it changed after the agent. Your edits were kept.`);
    if (revert) {
      const updated = result ? await this.history.putBlob(result) : undefined;
      let remaining: ReviewFile | undefined;
      if (file.before && file.after && file.before !== updated) {
        const pending = await reviewHunksAsync(data.before, text);
        remaining = { ...structuredClone(file), after: updated, additions: pending.reduce((n, h) => n + h.newLines, 0), deletions: pending.reduce((n, h) => n + h.oldLines, 0) };
      }
      return this.applyRevert(value, [{ original: file, after: updated, remaining }]);
    }
    await this.saveExternalBaseline(value, { [file.path]: file.after });
    // Added/deleted files are one change. Existing empty files retain their identity.
    if (!file.before || !file.after) value.files = value.files.filter(item => item !== file);
    else {
      const updated = result ? await this.history.putBlob(result) : undefined;
      const before = updated, after = file.after;
      if (before === after) value.files = value.files.filter(item => item !== file);
      else {
        file.before = before; file.after = after;
        const pending = await reviewHunksAsync(text, data.after);
        file.additions = pending.reduce((n, h) => n + h.newLines, 0); file.deletions = pending.reduce((n, h) => n + h.oldLines, 0);
      }
    }
    value.revision = randomUUID(); value.notice = undefined; await this.save(value); return this.view(value);
  }); }
  revert(request: ReviewRequest) { return this.serial(async () => {
    const value = await this.load(request.project, true), selected = this.selected(value, request);
    return this.applyRevert(value, selected.map(file => ({ original: file, after: file.before })));
  }); }
  editorFiles(request: ReviewRequest) { return this.serial(async () => {
    const value = await this.load(request.project);
    if (request.revision !== value.revision) throw new Error('The pending changes updated. Review them again.');
    const files = value.files.filter(file => (!request.file || file.path === request.file) && (!request.group || reviewGroup(file) === request.group));
    if (!files.length) throw new Error('Choose a pending file change.');
    return files.map(file => ({ ...file }));
  }); }
  /** Bounded, immutable text or images for the shared Webview review editor. */
  webviewFile(request: ReviewRequest) { return this.serial(async (): Promise<ReviewWebviewFile> => {
    if (!request.file) throw new Error('Choose a file change.');
    const value = await this.load(request.project), file = this.selected(value, request)[0]!;
    const [left, right] = await Promise.all([file.before, file.after].map(id => id ? this.history.inspectBlob(id) : { size: 0, binary: false }));
    const result: ReviewWebviewFile = { ...file, beforeSize: left!.size, afterSize: right!.size, hunks: [] };
    const images = await imageSnapshots(this.history, file.path, file.before, file.after);
    if (images) return { ...result, images, notice: 'Image snapshots · review the whole file.' };
    // Inspect live: changes saved before legacy Japanese support still say binary.
    const binary = { ...result, notice: 'Binary file. Review the whole file or open its saved snapshots in the native editor.' };
    if (left!.binary || right!.binary) return binary;
    if (left!.size + right!.size > reviewTextLimit) return { ...result, notice: 'Large file. Review the whole file or open its full saved snapshots in the native editor.' };
    try {
      const data = await this.hunkData(file);
      return { ...result, binary: false, beforeText: data.beforeText, afterText: data.afterText, hunks: data.hunks, editable: !!file.after && !data.bytes && editableText(data.afterText) };
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Binary changes')) return binary;
      if (error instanceof Error && error.message.includes('computing changes took too long')) return { ...result, notice: error.message };
      throw error;
    }
  }); }
  preview(request: ReviewRequest) { return this.serial(async (): Promise<ReviewPreview> => {
    const value = await this.load(request.project);
    if (request.revision !== value.revision) throw new Error('The pending changes updated. Review them again.');
    const file = value.files.find(entry => entry.path === request.file);
    if (!file) throw new Error('Choose a pending file change.');
    const [left, right] = await Promise.all([file.before ? this.history.inspectBlob(file.before) : { size: 0, binary: false, text: '' }, file.after ? this.history.inspectBlob(file.after) : { size: 0, binary: false, text: '' }]);
    const before = left.text, after = right.text;
    if (before === undefined || after === undefined || left.size + right.size > 512 * 1024) return { path: file.path, before: `${left.size} bytes`, after: `${right.size} bytes`, notice: file.binary ? 'Binary file · saved snapshots' : 'Large file · saved snapshots' };
    return { path: file.path, before, after, patch: await diffPatch(file.path, before, after) };
  }); }
}
