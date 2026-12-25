import type { AccountProvider } from '../core/account-providers';
import type { ConversationProvider } from './conversations';

/** CLIs that Manage CLIs lists. Only Codex and Claude run chats; the app also runs Antigravity and Cursor to read quota. */
export type CLIProvider = Extract<AccountProvider, ConversationProvider | 'Antigravity' | 'Cursor' | 'Kimi Code'>;
export type ToolCLIProvider = Exclude<CLIProvider, ConversationProvider>;
export const TOOL_CLI_PROVIDERS = ['Antigravity', 'Cursor', 'Kimi Code'] as const satisfies readonly ToolCLIProvider[];
export const CLI_PROVIDERS: readonly CLIProvider[] = ['Codex', 'Claude', ...TOOL_CLI_PROVIDERS];
export const isChatCLI = (provider: CLIProvider): provider is ConversationProvider => provider === 'Codex' || provider === 'Claude';
/** Providers whose CLI AgentTandem runs, so a default and an enabled state have an effect. */
export const isRunnableCLI = (provider: CLIProvider) => isChatCLI(provider) || provider === 'Antigravity' || provider === 'Cursor';

export interface CLIEntry { id: string; provider: CLIProvider; name: string; executable: string; version: string; enabled: boolean; error?: string }
/** A tool provider without a `defaults` key has not been discovered on this machine yet. */
export interface CLIRegistry { version: 1; initialized: boolean; revision: string; entries: CLIEntry[]; defaults: Record<ConversationProvider, string> & Partial<Record<ToolCLIProvider, string>> }
export interface CLIActive { id?: string; executable?: string; version?: string; source: 'project' | 'default' | 'path' | 'extension' | 'automatic-path'; error?: string }
export interface CLIManagerState { registry: CLIRegistry; active: Partial<Record<CLIProvider, CLIActive>>; busy: boolean; trusted: boolean; error?: string }
export interface CLIRequest { project?: string; revision: string; provider: CLIProvider; action: 'add' | 'edit' | 'toggle' | 'remove' | 'default' | 'use' | 'scan' | 'refresh'; id?: string; name?: string; executable?: string; enabled?: boolean }
interface ProjectCLIChoice { id: string; label: string; disabled?: boolean; entry?: CLIEntry }
export function projectCLISelection(active?: CLIActive): string {
  if (active?.source === 'path') return 'path';
  return active?.source === 'project' ? active.id ?? 'unavailable' : '';
}
export function projectCLIChoices(rows: readonly CLIEntry[], selected: string): ProjectCLIChoice[] {
  const choices: ProjectCLIChoice[] = [
    { id: '', label: 'Use Default' },
    ...rows.map(entry => ({ id: entry.id, label: entry.name, disabled: !entry.enabled || !!entry.error, entry })),
  ];
  if (!choices.some(choice => choice.id === selected)) {
    choices.push({ id: selected, label: selected === 'path' ? 'Using terminal PATH' : 'Unavailable selection', disabled: true });
  }
  return choices;
}
export const emptyCLIRegistry = (): CLIRegistry => ({ version: 1, initialized: false, revision: 'new', entries: [], defaults: { Codex: '', Claude: '' } });
export function cliRequest(value: unknown): CLIRequest {
  if (!value || typeof value !== 'object') throw new Error('Choose a CLI action.');
  const r = value as CLIRequest;
  if ((r.project !== undefined && typeof r.project !== 'string') || typeof r.revision !== 'string' || !r.revision ||
    !CLI_PROVIDERS.includes(r.provider) || !['add', 'edit', 'toggle', 'remove', 'default', 'use', 'scan', 'refresh'].includes(r.action) ||
    (r.id !== undefined && typeof r.id !== 'string') || (r.name !== undefined && (typeof r.name !== 'string' || r.name.length > 80 || /[\x00-\x1f]/.test(r.name))) ||
    (r.executable !== undefined && (typeof r.executable !== 'string' || r.executable.length > 4096 || /[\x00-\x1f]/.test(r.executable))) || (r.enabled !== undefined && typeof r.enabled !== 'boolean')) throw new Error('Invalid CLI management action.');
  if ((r.action === 'use' && !isChatCLI(r.provider)) || (['default', 'toggle'].includes(r.action) && !isRunnableCLI(r.provider))) throw new Error(`AgentTandem does not run the ${r.provider} CLI.`);
  return { project: r.project, revision: r.revision, provider: r.provider, action: r.action, id: r.id, name: r.name, executable: r.executable, enabled: r.enabled };
}
export const cliPathKey = (file: string) => /^[a-z]:[\\/]|^\\\\/i.test(file) ? file.replace(/\\/g, '/').toLowerCase() : file;
export function allowedCLI(registry: CLIRegistry, provider: CLIProvider, executable: string): CLIEntry {
  const entry = registry.entries.find(entry => entry.provider === provider && cliPathKey(entry.executable) === cliPathKey(executable));
  if (!registry.initialized || !entry) throw new Error(`This ${provider} CLI is not in your managed list. Add or enable it in Manage CLIs.`);
  if (!entry.enabled) throw new Error(`${entry.name} is disabled. Enable it or choose another CLI in Manage CLIs.`);
  if (entry.error) throw new Error(`${entry.name} is unavailable: ${entry.error}. Edit or refresh it in Manage CLIs.`);
  return entry;
}
export function defaultCLI(registry: CLIRegistry, provider: CLIProvider): CLIEntry | undefined {
  const id = registry.defaults[provider]; if (!id) return;
  const entry = registry.entries.find(entry => entry.id === id && entry.provider === provider);
  if (!entry) throw new Error(`The ${provider} CLI selected under Default was removed. Update the Default setting in Manage CLIs.`);
  return allowedCLI(registry, provider, entry.executable);
}
