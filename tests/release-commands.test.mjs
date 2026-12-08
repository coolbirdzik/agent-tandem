import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm, realpath } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cutChangelog, pushRelease } from '../scripts/release.mjs';

const execute = promisify(execFile), roots = [];
const repository = fileURLToPath(new URL('..', import.meta.url));
const releaseScript = `node "${path.join(repository, 'scripts', 'release.mjs').replaceAll('\\', '/')}"`;
const scripts = { preversion: `${releaseScript} check`, version: `${releaseScript} changelog && git add CHANGELOG.md` };
const bumpVersion = ({ cwd, level }) => execute(process.execPath, [process.env.npm_execpath, 'version', level], { cwd, windowsHide: true });
const compare = 'https://example.test/repo/compare/';
const changelog = ['# Changelog', '', '## [Unreleased]', '', '### Fixed', '', '- A fix.', '', '## [0.1.0] - 2026-01-01', '', `[Unreleased]: ${compare}v0.1.0...HEAD`, '[0.1.0]: https://example.test/repo/tree/v0.1.0', ''].join('\n');
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function fixture() {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'agenttandem-release-command-'))); roots.push(root);
  const cwd = path.join(root, 'work'), remote = path.join(root, 'remote.git');
  const run = async (at, ...args) => (await execute('git', args, { cwd: at, windowsHide: true })).stdout.trim();
  await run(root, 'init', '-q', '--bare', remote);
  await run(root, 'init', '-q', '-b', 'main', cwd);
  const git = (...args) => run(cwd, ...args);
  await git('config', 'user.name', 'Release test'); await git('config', 'user.email', 'release@example.test');
  await git('config', 'commit.gpgsign', 'false'); await git('config', 'tag.gpgsign', 'false');
  await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ name: 'release-fixture', version: '0.1.0', private: true, scripts }));
  await writeFile(path.join(cwd, '.npmrc'), await readFile(path.join(repository, '.npmrc'), 'utf8'));
  await writeFile(path.join(cwd, 'package-lock.json'), JSON.stringify({ name: 'release-fixture', version: '0.1.0', lockfileVersion: 3, packages: { '': { name: 'release-fixture', version: '0.1.0' } } }));
  await writeFile(path.join(cwd, 'CHANGELOG.md'), changelog);
  await git('add', '.'); await git('commit', '-q', '-m', 'Initial');
  await git('remote', 'add', 'origin', remote); await git('push', '-q', '-u', 'origin', 'main');
  return { cwd, remote, root, git, remoteGit: (...args) => run(remote, ...args), run };
}

describe('Maintainer release commands', () => {
  it.each([['patch', '0.1.1'], ['minor', '0.2.0'], ['major', '1.0.0']])('bumps %s, commits matching versions and creates an annotated tag', async (level, version) => {
    const f = await fixture(); await bumpVersion({ cwd: f.cwd, level });
    const notes = await readFile(path.join(f.cwd, 'CHANGELOG.md'), 'utf8');
    expect(notes).toMatch(new RegExp(`## \\[Unreleased\\]\n\n## \\[${version}\\] - \\d{4}-\\d{2}-\\d{2}\n\n### Fixed\n\n- A fix\\.`));
    expect(notes).toContain(`[Unreleased]: ${compare}v${version}...HEAD\n[${version}]: ${compare}v0.1.0...v${version}\n`);
    expect(await f.git('show', '--name-only', '--format=', 'HEAD')).toContain('CHANGELOG.md');
    const manifest = JSON.parse(await readFile(path.join(f.cwd, 'package.json'), 'utf8'));
    const lock = JSON.parse(await readFile(path.join(f.cwd, 'package-lock.json'), 'utf8'));
    expect(manifest.version).toBe(version); expect(lock.version).toBe(version); expect(lock.packages[''].version).toBe(version);
    expect(await f.git('log', '-1', '--format=%s')).toBe(`chore: bump version to ${version}`);
    expect(await f.git('cat-file', '-t', `v${version}`)).toBe('tag');
    expect(await f.git('rev-parse', `v${version}^{commit}`)).toBe(await f.git('rev-parse', 'HEAD'));
    expect(await f.git('status', '--porcelain')).toBe('');
  });
  it('keeps CRLF line endings when cutting the changelog', () => {
    const result = cutChangelog(changelog.replaceAll('\n', '\r\n'), '0.1.1', '2026-02-03');
    expect(result).toContain('## [Unreleased]\r\n\r\n## [0.1.1] - 2026-02-03\r\n\r\n### Fixed');
    expect(result.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
  });
  it('rejects empty release notes and existing tags without changing anything', async () => {
    const f = await fixture();
    await f.git('tag', 'v0.1.1');
    await expect(bumpVersion({ cwd: f.cwd, level: 'patch' })).rejects.toThrow('already exists');
    await f.git('tag', '-d', 'v0.1.1');
    await writeFile(path.join(f.cwd, 'CHANGELOG.md'), changelog.replace('- A fix.', ''));
    await f.git('commit', '-q', '-am', 'Empty notes');
    const head = await f.git('rev-parse', 'HEAD');
    await expect(bumpVersion({ cwd: f.cwd, level: 'patch' })).rejects.toThrow('Add release notes');
    expect(await f.git('rev-parse', 'HEAD')).toBe(head);
    expect(await f.git('status', '--porcelain')).toBe('');
    expect(await f.git('tag', '--list')).toBe('');
  });
  it('pushes main and the current tag together, skips other tags and supports retries', async () => {
    const f = await fixture(); await f.git('tag', '-a', 'v9.0.0', '-m', 'Unrelated');
    await bumpVersion({ cwd: f.cwd, level: 'patch' });
    expect(await pushRelease({ cwd: f.cwd })).toBe('v0.1.1');
    expect(await f.remoteGit('rev-parse', 'main')).toBe(await f.git('rev-parse', 'HEAD'));
    expect(await f.remoteGit('rev-parse', 'v0.1.1^{commit}')).toBe(await f.git('rev-parse', 'HEAD'));
    expect(await f.remoteGit('tag', '--list')).toBe('v0.1.1');
    expect(await pushRelease({ cwd: f.cwd })).toBe('v0.1.1');
  });
  it('pushes to the selected remote only and rejects unknown remotes', async () => {
    const f = await fixture(), upstream = path.join(f.root, 'upstream.git'), original = await f.remoteGit('rev-parse', 'main');
    await f.run(f.root, 'init', '--bare', '-q', upstream);
    await f.git('remote', 'add', 'upstream', upstream); await f.git('push', '-q', 'upstream', 'main');
    await bumpVersion({ cwd: f.cwd, level: 'patch' });
    await expect(pushRelease({ cwd: f.cwd, remote: 'missing' })).rejects.toThrow('Unknown git remote');
    expect(await pushRelease({ cwd: f.cwd, remote: 'upstream' })).toBe('v0.1.1');
    expect(await f.run(upstream, 'rev-parse', 'main')).toBe(await f.git('rev-parse', 'HEAD'));
    expect(await f.run(upstream, 'tag', '--list')).toBe('v0.1.1');
    expect(await f.remoteGit('rev-parse', 'main')).toBe(original);
    expect(await f.remoteGit('tag', '--list')).toBe('');
  });
  it('rejects dirty workspaces and feature branches before bump or push', async () => {
    const f = await fixture(); await writeFile(path.join(f.cwd, 'untracked.txt'), 'Pending change');
    await expect(bumpVersion({ cwd: f.cwd, level: 'patch' })).rejects.toThrow('Commit or stash');
    await expect(pushRelease({ cwd: f.cwd })).rejects.toThrow('Commit or stash');
    await rm(path.join(f.cwd, 'untracked.txt')); await f.git('checkout', '-q', '-b', 'feature');
    await expect(bumpVersion({ cwd: f.cwd, level: 'patch' })).rejects.toThrow('Switch to main');
    await expect(pushRelease({ cwd: f.cwd })).rejects.toThrow('Switch to main');
  });
  it('keeps remote main unchanged when an existing remote tag conflicts', async () => {
    const f = await fixture(), original = await f.remoteGit('rev-parse', 'main');
    await f.remoteGit('tag', 'v0.1.1', 'main');
    await bumpVersion({ cwd: f.cwd, level: 'patch' });
    await expect(pushRelease({ cwd: f.cwd })).rejects.toThrow();
    expect(await f.remoteGit('rev-parse', 'main')).toBe(original);
    expect(await f.remoteGit('rev-parse', 'v0.1.1^{commit}')).toBe(original);
  });
  it('rejects a missing tag and commits added after bump', async () => {
    const f = await fixture(); await expect(pushRelease({ cwd: f.cwd })).rejects.toThrow('Missing v0.1.0');
    await bumpVersion({ cwd: f.cwd, level: 'patch' }); await f.git('commit', '--allow-empty', '-q', '-m', 'Later');
    await expect(pushRelease({ cwd: f.cwd })).rejects.toThrow('must point to HEAD');
    expect(await f.remoteGit('tag', '--list')).toBe('');
  });
  it('rejects a diverged main without publishing its tag', async () => {
    const f = await fixture(), other = path.join(f.root, 'other');
    await f.run(f.root, 'clone', '-q', '-b', 'main', f.remote, other);
    await f.run(other, 'config', 'user.name', 'Other'); await f.run(other, 'config', 'user.email', 'other@example.test');
    await f.run(other, 'config', 'commit.gpgsign', 'false');
    await f.run(other, 'commit', '--allow-empty', '-q', '-m', 'Remote advanced'); await f.run(other, 'push', '-q', 'origin', 'main');
    await bumpVersion({ cwd: f.cwd, level: 'patch' });
    await expect(pushRelease({ cwd: f.cwd })).rejects.toThrow('behind or diverged');
    expect(await f.remoteGit('tag', '--list')).toBe('');
  });
});
