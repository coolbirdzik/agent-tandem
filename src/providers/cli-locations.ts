import { readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { lt, valid } from 'semver';
import { cliPathKey } from './cli-registry';

const subfolders = async (root: string) => (await readdir(root, { withFileTypes: true }).catch(() => [])).filter(entry => entry.isDirectory()).map(entry => path.join(root, entry.name));

/** Read the version from the folder name, because an upgrade can already have deleted the old folder. */
function extensionInstall(file: string) {
  const match = /^(.*[\\/])(openai\.chatgpt|anthropic\.claude-code)-([^\\/]+)(?:[\\/]|$)/.exec(file);
  const version = match && valid(match[3]!.replace(/-(?:linux|darwin|win32|alpine)-(?:x64|arm64|armhf|ia32)$/, ''));
  return match && version ? { root: cliPathKey(match[1]!), id: match[2]!, version } : undefined;
}
/** Whether a CLI belongs to an older version of the extension this editor runs. Newer ones wait for a window reload. */
export function supersededExtensionCLI(executable: string, extensionPath: string): boolean {
  const file = extensionInstall(executable), current = extensionInstall(extensionPath);
  return !!file && !!current && file.root === current.root && file.id === current.id && lt(file.version, current.version);
}

/** Command folders of common installers, searched after PATH because editors can start without the shell's PATH. */
export async function globalCLIFolders(): Promise<string[]> {
  if (process.platform === 'win32') return [];
  const home = os.homedir(), node = await subfolders(path.join(home, '.nvm', 'versions', 'node'));
  return [path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.bun', 'bin'), path.join(home, '.volta', 'bin'), ...node.map(folder => path.join(folder, 'bin'))];
}

/** Candidate paths outside PATH and the editor: global installs first, then the copies bundled with desktop apps. */
export async function installedCLICandidates(name: 'codex' | 'claude'): Promise<string[]> {
  const home = os.homedir(), filename = process.platform === 'win32' ? `${name}.exe` : name;
  const files = (await globalCLIFolders()).map(folder => path.join(folder, filename));
  if (name === 'codex') {
    // The Windows installers and desktop app are covered by installedCLIExecutables.
    if (process.platform === 'win32') return files;
    files.push(path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'packages', 'standalone', 'current', 'bin', filename));
    if (process.platform === 'darwin') for (const root of ['/Applications', path.join(home, 'Applications')]) for (const app of ['ChatGPT.app', 'Codex.app']) {
      const resources = path.join(root, app, 'Contents', 'Resources');
      files.push(path.join(resources, 'codex-cli', 'bin', filename), path.join(resources, filename));
    }
    return files;
  }
  files.push(path.join(home, '.claude', 'local', filename));
  // Claude Desktop downloads Claude Code to its data folder: claude-code/<version>[/<build>]/.
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const packaged = path.join(local, 'Packages', 'Claude_pzs8sxrjxfjjc', 'LocalCache');
  const data = process.platform === 'win32' ? [path.join(roaming, 'Claude'), path.join(packaged, 'Roaming', 'Claude'), path.join(local, 'Claude-3p'), path.join(packaged, 'Local', 'Claude-3p')]
    : ['Claude', 'Claude-3p'].map(folder => path.join(home, process.platform === 'darwin' ? 'Library/Application Support' : '.config', folder));
  const executable = process.platform === 'darwin' ? path.join('claude.app', 'Contents', 'MacOS', filename) : filename;
  for (const root of data) for (const version of await subfolders(path.join(root, 'claude-code'))) {
    files.push(path.join(version, executable), ...(await subfolders(version)).map(build => path.join(build, executable)));
  }
  return files;
}
