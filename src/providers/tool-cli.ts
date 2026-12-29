import { execFile } from 'node:child_process';
import { access, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { antigravityCLIFolders } from './antigravity-quota';
import { globalCLIFolders } from './cli-locations';
import { cliPathKey, defaultCLI, type CLIRegistry, type ToolCLIProvider } from './cli-registry';
import type { CLIInfo } from './probe';

const execute = promisify(execFile);
const exists = async (file: string) => access(file).then(() => true, () => false);
const windows = process.platform === 'win32';
/** Cursor's `agent` alias is left out: other vendors install a command with the same name. */
const commands: Record<ToolCLIProvider, string> = { Antigravity: 'agy', Cursor: 'cursor-agent', 'Kimi Code': 'kimi' };
const filename = (provider: ToolCLIProvider) => windows ? `${commands[provider]}.exe` : commands[provider];

/** Folders used by each official installer, searched after PATH because editors can start without the shell's PATH. */
async function installFolders(provider: ToolCLIProvider): Promise<string[]> {
  const shared = await globalCLIFolders();
  if (provider === 'Antigravity') return antigravityCLIFolders();
  if (provider === 'Cursor') return windows ? [path.join(process.env.LOCALAPPDATA || '', 'cursor-agent')] : shared;
  return [path.join(process.env.KIMI_INSTALL_DIR || path.join(os.homedir(), '.kimi-code'), 'bin'), ...shared];
}

/** Installed executables in search order. Links are kept as found, so entries survive updates that move their target. */
export async function toolCLIExecutables(provider: ToolCLIProvider): Promise<string[]> {
  const unique = new Map<string, string>();
  for (const folder of [...(process.env.PATH ?? '').split(path.delimiter), ...await installFolders(provider)]) {
    if (!path.isAbsolute(folder)) continue;
    const file = path.join(folder, filename(provider));
    if (!await exists(file)) continue;
    const key = cliPathKey(await realpath(file).catch(() => file));
    if (!unique.has(key)) unique.set(key, file);
  }
  return [...unique.values()];
}

/** These CLIs do not print a product name, so check the command name and require a version number. */
export async function toolCLIInfo(provider: ToolCLIProvider, executable: string, signal?: AbortSignal): Promise<CLIInfo> {
  if (!path.isAbsolute(executable) || (windows && path.extname(executable).toLowerCase() !== '.exe')) throw new Error('Configure an absolute path to a native executable (.exe on Windows).');
  if (!await exists(executable)) throw new Error(`${commands[provider]} executable was not found.`);
  const names = [executable, await realpath(executable).catch(() => executable)].map(file => path.basename(file).replace(/\.exe$/i, '').toLowerCase());
  if (!names.includes(commands[provider])) throw new Error(`This executable is not ${provider}. Choose the ${commands[provider]} command.`);
  const { stdout } = await execute(executable, ['--version'], { timeout: 10_000, windowsHide: true, signal });
  const version = /\d+(?:\.\d+)+(?:[-+][\w.-]+)?/.exec(stdout)?.[0];
  if (!version) throw new Error(`${commands[provider]} did not report a version.`);
  return { executable, version: version.slice(0, 60) };
}

export async function installedToolCLIs(provider: ToolCLIProvider): Promise<CLIInfo[]> {
  const results = await Promise.allSettled((await toolCLIExecutables(provider)).map(file => toolCLIInfo(provider, file)));
  return results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
}

export async function toolCLIInFolder(provider: ToolCLIProvider, folder: string): Promise<string | undefined> {
  for (const directory of [folder, path.join(folder, 'bin')]) {
    const file = path.join(directory, filename(provider));
    if (path.isAbsolute(file) && await exists(file)) return file;
  }
}

/** The CLI used to read a provider's quota: the chosen default, otherwise the first installed one that is not disabled. */
export async function quotaExecutable(registry: CLIRegistry, provider: 'Antigravity' | 'Cursor'): Promise<string | undefined> {
  const chosen = defaultCLI(registry, provider);
  if (chosen) {
    if (!await exists(chosen.executable)) throw new Error(`${chosen.name} was not found. Choose another CLI in Manage CLIs.`);
    return chosen.executable;
  }
  const files = await toolCLIExecutables(provider);
  const usable = files.find(file => registry.entries.find(row => row.provider === provider && cliPathKey(row.executable) === cliPathKey(file))?.enabled !== false);
  if (!usable && files.length) throw new Error(`The ${provider} CLI is disabled. Enable it in Manage CLIs.`);
  return usable;
}
