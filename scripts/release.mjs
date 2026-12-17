import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseTagPattern } from './release-notes.mjs';

const execute = promisify(execFile);
const gitAt = cwd => async (...args) => (await execute('git', args, { cwd, windowsHide: true })).stdout.trim();

async function checkWorkspace(cwd) {
  const git = gitAt(cwd);
  if (await git('branch', '--show-current') !== 'main') throw new Error('Switch to main before bumping or releasing.');
  if (await git('status', '--porcelain')) throw new Error('Commit or stash your changes before bumping or releasing.');
  return git;
}

const localDate = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-');

// Moves the [Unreleased] notes into a dated version section and updates the comparison links.
export function cutChangelog(text, version, date) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const heading = /^## \[Unreleased\][ \t]*\r?$/m.exec(text);
  if (!heading) throw new Error('CHANGELOG.md needs a "## [Unreleased]" section.');
  if (text.includes(`## [${version}]`)) throw new Error(`CHANGELOG.md already has a ${version} section.`);
  const after = heading.index + heading[0].replace(/\r$/, '').length;
  const unreleased = text.slice(after).split(/^(?:## \[|\[[^\]\r\n]+\]:)/m)[0];
  if (!/^[ \t]*[-*] /m.test(unreleased)) throw new Error('Add release notes under [Unreleased] in CHANGELOG.md and commit them before bumping.');
  const link = /^\[Unreleased\]: (\S+\/compare\/)(\S+?)\.\.\.HEAD/m;
  if (!link.test(text)) throw new Error('CHANGELOG.md needs an "[Unreleased]: .../compare/PREVIOUS...HEAD" link.');
  return `${text.slice(0, after)}${eol}${eol}## [${version}] - ${date}${text.slice(after)}`
    .replace(link, (_, base, previous) => `[Unreleased]: ${base}v${version}...HEAD${eol}[${version}]: ${base}${previous}...v${version}`);
}

const changelogFile = cwd => path.join(cwd, 'CHANGELOG.md');
const cutFile = async (cwd, version) => cutChangelog(await readFile(changelogFile(cwd), 'utf8'), version, localDate());

// npm "preversion" hook: reject before npm changes any file.
export async function checkBump({ cwd, version }) {
  if (!releaseTagPattern.test(`v${version}`)) throw new Error('Run npm run bump:patch, bump:minor or bump:major.');
  const git = await checkWorkspace(cwd);
  if (await git('tag', '--list', `v${version}`)) throw new Error(`Tag v${version} already exists. If it was never pushed, delete it with git tag -d v${version}.`);
  await cutFile(cwd, version);
}

// npm "version" hook: runs after the package files are bumped and before npm commits and tags.
export async function writeChangelog({ cwd, version }) {
  await writeFile(changelogFile(cwd), await cutFile(cwd, version));
}

export async function pushRelease({ cwd, remote = 'origin' }) {
  const git = await checkWorkspace(cwd);
  if (!(await git('remote')).split(/\r?\n/).includes(remote)) throw new Error(`Unknown git remote "${remote}". Run git remote -v to list remotes.`);
  const manifest = JSON.parse(await readFile(path.join(cwd, 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(path.join(cwd, 'package-lock.json'), 'utf8'));
  const tag = `v${manifest.version}`;
  if (!releaseTagPattern.test(tag)) throw new Error('The package version must use X.Y.Z.');
  if (lock.version !== manifest.version || lock.packages?.['']?.version !== manifest.version) throw new Error('package.json and package-lock.json versions must match.');
  let taggedCommit;
  try { taggedCommit = await git('rev-parse', '--verify', `refs/tags/${tag}^{commit}`); }
  catch { throw new Error(`Missing ${tag}. Run npm run bump:patch, bump:minor or bump:major first.`); }
  if (taggedCommit !== await git('rev-parse', 'HEAD')) throw new Error(`${tag} must point to HEAD. Do not add commits between bump and release.`);
  await git('fetch', '--no-tags', remote, 'main');
  try { await git('merge-base', '--is-ancestor', 'FETCH_HEAD', 'HEAD'); }
  catch { throw new Error(`Local main is behind or diverged from ${remote}/main. Synchronize main before releasing.`); }
  // Push only this version tag, with main, in one transaction. Never force or push unrelated tags.
  await git('push', '--atomic', remote, 'HEAD:refs/heads/main', `refs/tags/${tag}:refs/tags/${tag}`);
  return tag;
}

export async function retagRelease({ cwd, remote = 'origin' }) {
  const git = await checkWorkspace(cwd);
  if (!(await git('remote')).split(/\r?\n/).includes(remote)) throw new Error(`Unknown git remote "${remote}". Run git remote -v to list remotes.`);
  const manifest = JSON.parse(await readFile(path.join(cwd, 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(path.join(cwd, 'package-lock.json'), 'utf8'));
  const tag = `v${manifest.version}`;
  if (!releaseTagPattern.test(tag)) throw new Error('The package version must use X.Y.Z.');
  if (lock.version !== manifest.version || lock.packages?.['']?.version !== manifest.version) throw new Error('package.json and package-lock.json versions must match.');
  if (await git('tag', '--list', tag)) await git('tag', '-d', tag);
  if (await git('ls-remote', '--tags', remote, `refs/tags/${tag}`)) await git('push', remote, `:refs/tags/${tag}`);
  await git('tag', '-a', tag, '-m', `Release ${tag}`);
  return pushRelease({ cwd, remote });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const [command, remote = 'origin'] = process.argv.slice(2), options = { cwd: process.cwd(), version: process.env.npm_new_version };
    if (command === 'check') await checkBump(options);
    else if (command === 'changelog') await writeChangelog(options);
    else if (command === 'push') console.log(`Pushed main and ${await pushRelease({ cwd: process.cwd(), remote })} to ${remote}. GitHub Actions will test, build the VSIX, create the release and publish to VS Code Marketplace.`);
    else if (command === 'retag') console.log(`Moved ${await retagRelease({ cwd: process.cwd(), remote })} to HEAD and pushed to ${remote}.`);
    else throw new Error('Use npm run bump:patch, bump:minor, bump:major, release or release:retag.');
  } catch (error) {
    console.error(error.stderr?.trim() || error.message);
    process.exitCode = 1;
  }
}
