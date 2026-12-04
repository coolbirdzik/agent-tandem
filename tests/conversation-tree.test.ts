import { describe, expect, it, vi } from 'vitest';
import { conversationGroups, WorkspaceConversations } from '../src/core/conversation-tree';
import type { Conversation, ConversationIndex } from '../src/providers/conversations';
const conversation = (key: string, overrides: Partial<Conversation> = {}): Conversation => ({ key, id: key, title: key, provider: 'Codex', cwd: '/workspace', updatedAt: 10, revision: '1', ...overrides });
const row = (key: string, overrides: Partial<Conversation> = {}) => ({ project: '/workspace', conversation: conversation(key, overrides) });
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};

describe('workspace conversation index', () => {
  it('isolates source caches by root, deduplicates nested roots, and reuses per-root readers', async () => {
    const readers: { list: ReturnType<typeof vi.fn> }[] = [];
    const index = new WorkspaceConversations(() => {
      const reader = { list: vi.fn(async (project: string) => ({ conversations: [conversation('shared', { cwd: '/workspace/nested' }), conversation(project)], errors: [] })) };
      readers.push(reader); return reader;
    }, () => {});
    index.setRoots(['/workspace', '/workspace/nested']); await index.refresh();
    expect(readers).toHaveLength(2);
    expect(readers.map(reader => reader.list.mock.calls[0]![0])).toEqual(['/workspace', '/workspace/nested']);
    expect(index.rows).toHaveLength(3);
    expect(index.find('shared')?.project).toBe('/workspace/nested');
    await index.refresh();
    expect(readers).toHaveLength(2);
    expect(readers.every(reader => reader.list.mock.calls.length === 2)).toBe(true);
  });
  it('keeps successful roots when another fails and excludes hidden history', async () => {
    const index = new WorkspaceConversations(() => ({ list: async project => {
      if (project === '/broken') throw new Error('Unavailable');
      return { conversations: [conversation('visible'), conversation('agent', { hiddenFromHistory: true })], errors: ['Claude unavailable'] };
    } }), () => {});
    index.setRoots(['/broken', '/workspace']); await index.refresh();
    expect(index.rows.map(row => row.conversation.key)).toEqual(['visible']);
    expect(index.errors).toEqual(['/broken: Unavailable', '/workspace: Claude unavailable']);
  });
  it('coalesces refreshes and discards results from removed roots', async () => {
    const old = deferred<ConversationIndex>();
    const index = new WorkspaceConversations(() => ({ list: async project => project === '/old' ? old.promise : { conversations: [conversation('new')], errors: [] } }), () => {});
    index.setRoots(['/old']); const pending = index.refresh();
    expect(index.refresh()).toBe(pending);
    index.setRoots(['/new']); expect(index.rows).toEqual([]);
    await index.refresh(); old.resolve({ conversations: [conversation('old')], errors: [] }); await pending;
    expect(index.rows.map(row => row.conversation.key)).toEqual(['new']);
    expect(index.loading).toBe(false);
  });
  it('clears removed roots immediately and handles an empty workspace', async () => {
    const index = new WorkspaceConversations(() => ({ list: async () => ({ conversations: [conversation('one')], errors: [] }) }), () => {});
    index.setRoots(['/workspace']); await index.refresh();
    index.setRoots([]); expect(index.find('one')).toBeUndefined();
    await index.refresh(); expect(index.rows).toEqual([]); expect(index.loading).toBe(false);
  });
  it('does not publish after disposal', async () => {
    const pending = deferred<ConversationIndex>(), changed = vi.fn();
    const index = new WorkspaceConversations(() => ({ list: () => pending.promise }), changed);
    index.setRoots(['/workspace']); const job = index.refresh(); index.dispose(); changed.mockClear();
    pending.resolve({ conversations: [conversation('old')], errors: [] }); await job;
    expect(changed).not.toHaveBeenCalled(); expect(index.rows).toEqual([]);
  });
});

describe('native conversation grouping', () => {
  const now = new Date(2026, 11, 5, 12).getTime();
  it('groups by local calendar day and sorts newest first with pins above days', () => {
    const today = row('today', { updatedAt: now });
    const yesterday = row('yesterday', { updatedAt: new Date(2026, 11, 4, 23).getTime() });
    const pinned = row('pinned', { updatedAt: 1 });
    const groups = conversationGroups([pinned, yesterday, today], ['pinned'], 'all', now);
    expect(groups.map(group => group.label)).toEqual(['Pinned', 'Today', 'Yesterday']);
    expect(groups.flatMap(group => group.conversations.map(row => row.conversation.key))).toEqual(['pinned', 'today', 'yesterday']);
  });
  it('applies provider filters to pinned and dated rows without duplication', () => {
    const rows = [row('codex'), row('claude', { provider: 'Claude' }), row('hidden', { hiddenFromHistory: true })];
    expect(conversationGroups(rows, ['codex', 'claude', 'hidden'], 'Claude', now).flatMap(group => group.conversations.map(row => row.conversation.key))).toEqual(['claude']);
    expect(conversationGroups(rows, [], 'all', now).flatMap(group => group.conversations)).toHaveLength(2);
  });
  it('keeps stable day IDs across midnight and labels invalid timestamps', () => {
    const yesterday = row('one', { updatedAt: now });
    const before = conversationGroups([yesterday], [], 'all', now)[0]!;
    const after = conversationGroups([yesterday], [], 'all', new Date(2026, 11, 6, 12).getTime())[0]!;
    expect(before.id).toBe(after.id); expect(after.label).toBe('Yesterday');
    expect(conversationGroups([row('unknown', { updatedAt: NaN })], [], 'all', now)[0]!.label).toBe('Unknown date');
  });
});
