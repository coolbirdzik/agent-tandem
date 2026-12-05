import * as vscode from 'vscode';
import type { ConversationProvider } from '../providers/conversations';
import { quotaAccountHoverHtml, quotaHoverCommands, type QuotaAccountHoverState } from '../core/quota-account-hover';

export function quotaAccountHover(provider: ConversationProvider, state: QuotaAccountHoverState): vscode.MarkdownString {
  const kind = vscode.window?.activeColorTheme?.kind;
  const light = kind !== undefined && (kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight);
  const md = new vscode.MarkdownString(quotaAccountHoverHtml(provider, state, 'native', light ? 'light' : 'dark'), true);
  md.supportHtml = true;
  md.isTrusted = { enabledCommands: quotaHoverCommands };
  return md;
}
