import * as vscode from 'vscode';
import type { Conversation } from '../providers/conversations';
import type { ClaudeConversationTarget } from '../core/types';

export function claudeConversationTarget(value: unknown): ClaudeConversationTarget {
  return value === 'agentTandem' ? value : 'official';
}

/** Only explicit navigation uses the provider URI; background restores stay in AgentTandem. */
export async function openPreferredConversation<T>(conversation: Conversation, target: ClaudeConversationTarget, openInTandem: () => Promise<T>): Promise<T | undefined> {
  if (conversation.provider !== 'Claude' || target === 'agentTandem') return openInTandem();
  try {
    if (!conversation.id || conversation.id.length > 200 || /[/\\\0]|\.\./.test(conversation.id)) throw new Error('This session ID is not supported by the Claude Code extension.');
    const extension = vscode.extensions.getExtension('anthropic.claude-code');
    if (!extension) throw new Error('The official Claude Code extension is not installed or enabled.');
    await extension.activate();
    // Observed Claude Code URI handler: /open with a session query parameter.
    // Use the current editor's scheme so this also works in VS Code Insiders.
    const uri = vscode.Uri.from({ scheme: vscode.env.uriScheme, authority: 'anthropic.claude-code', path: '/open', query: `session=${encodeURIComponent(conversation.id)}` });
    if (!await vscode.env.openExternal(uri)) throw new Error('The editor could not open the Claude Code conversation link.');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const choice = await vscode.window.showWarningMessage(`Could not open this conversation in Claude Code. ${detail}`, 'Open in Agent Tandem');
    if (choice === 'Open in Agent Tandem') return openInTandem();
  }
}
