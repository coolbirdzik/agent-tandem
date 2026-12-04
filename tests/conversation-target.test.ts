import { beforeEach, describe, expect, it, vi } from 'vitest';
const host = vi.hoisted(() => ({ extension: vi.fn(), activate: vi.fn(), openExternal: vi.fn(), warning: vi.fn() }));
vi.mock('vscode', () => ({
  extensions: { getExtension: host.extension },
  env: { uriScheme: 'vscode-insiders', openExternal: host.openExternal },
  Uri: { from: (value: unknown) => value },
  window: { showWarningMessage: host.warning },
}));
import { claudeConversationTarget, openPreferredConversation } from '../src/host/conversation-target';
import type { Conversation } from '../src/providers/conversations';

const conversation: Conversation = { key: 'Claude:session', id: '5f293104-30c4-4b2c-910f-178d19973384', provider: 'Claude', title: 'Chat', cwd: '/project', updatedAt: 1, revision: 'r1' };
beforeEach(() => {
  vi.resetAllMocks();
  host.extension.mockReturnValue({ activate: host.activate });
  host.activate.mockResolvedValue(undefined);
  host.openExternal.mockResolvedValue(true);
});
describe('conversation navigation target', () => {
  it('defaults Claude to official and preserves the explicit built-in preference', () => {
    expect(claudeConversationTarget(undefined)).toBe('official');
    expect(claudeConversationTarget('invalid')).toBe('official');
    expect(claudeConversationTarget('agentTandem')).toBe('agentTandem');
  });
  it('opens the exact Claude session using the current editor scheme without switching the built-in chat', async () => {
    const builtIn = vi.fn();
    await openPreferredConversation(conversation, 'official', builtIn);
    expect(host.extension).toHaveBeenCalledWith('anthropic.claude-code');
    expect(host.activate).toHaveBeenCalledOnce();
    expect(host.openExternal).toHaveBeenCalledWith({ scheme: 'vscode-insiders', authority: 'anthropic.claude-code', path: '/open', query: `session=${conversation.id}` });
    expect(builtIn).not.toHaveBeenCalled();
  });
  it.each(['official', 'agentTandem'] as const)('keeps Codex in Agent Tandem with the %s preference', async target => {
    const builtIn = vi.fn().mockResolvedValue('content');
    expect(await openPreferredConversation({ ...conversation, provider: 'Codex' }, target, builtIn)).toBe('content');
    expect(builtIn).toHaveBeenCalledOnce();
    expect(host.extension).not.toHaveBeenCalled();
    expect(host.openExternal).not.toHaveBeenCalled();
  });
  it('honors the built-in Claude preference without activating the official extension', async () => {
    const builtIn = vi.fn().mockResolvedValue('content');
    expect(await openPreferredConversation(conversation, 'agentTandem', builtIn)).toBe('content');
    expect(host.extension).not.toHaveBeenCalled();
  });
  it('encodes the session ID so it cannot add a prompt query parameter', async () => {
    await openPreferredConversation({ ...conversation, id: 'session&prompt=hello' }, 'official', vi.fn());
    expect(host.openExternal).toHaveBeenCalledWith(expect.objectContaining({ query: 'session=session%26prompt%3Dhello' }));
  });
  it.each(['', '../session', 'session/file', 'session\\file', 'session\0', 'x'.repeat(201)])('offers fallback for an ID the official handler would reject: %j', async id => {
    await openPreferredConversation({ ...conversation, id }, 'official', vi.fn());
    expect(host.openExternal).not.toHaveBeenCalled();
    expect(host.warning).toHaveBeenCalled();
  });
  it.each(['missing', 'activation', 'link'] as const)('offers a built-in fallback when opening fails: %s', async failure => {
    if (failure === 'missing') host.extension.mockReturnValue(undefined);
    if (failure === 'activation') host.activate.mockRejectedValue(new Error('Activation failed'));
    if (failure === 'link') host.openExternal.mockResolvedValue(false);
    host.warning.mockResolvedValue('Open in Agent Tandem');
    const builtIn = vi.fn().mockResolvedValue('content');
    expect(await openPreferredConversation(conversation, 'official', builtIn)).toBe('content');
    expect(host.warning).toHaveBeenCalledWith(expect.stringContaining('Could not open this conversation'), 'Open in Agent Tandem');
    expect(builtIn).toHaveBeenCalledOnce();
  });
  it('keeps the current chat when the fallback is dismissed', async () => {
    host.extension.mockReturnValue(undefined);
    const builtIn = vi.fn();
    await openPreferredConversation(conversation, 'official', builtIn);
    expect(builtIn).not.toHaveBeenCalled();
  });
});
