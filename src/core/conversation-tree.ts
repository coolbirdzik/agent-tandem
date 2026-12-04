import type { Conversation, ConversationIndex, ConversationProvider } from '../providers/conversations';

export interface WorkspaceConversation { conversation: Conversation; project: string }
export interface ConversationGroup { id: string; label: string; conversations: WorkspaceConversation[] }
export type ConversationFilter = 'all' | ConversationProvider;

export function conversationGroups(rows: WorkspaceConversation[], pins: readonly string[], provider: ConversationFilter, now = Date.now()): ConversationGroup[] {
  const pinned = new Set(pins), groups = new Map<string, ConversationGroup>();
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
  for (const row of [...rows].sort((a, b) => b.conversation.updatedAt - a.conversation.updatedAt || a.conversation.key.localeCompare(b.conversation.key))) {
    const c = row.conversation;
    if (c.hiddenFromHistory || (provider !== 'all' && c.provider !== provider)) continue;
    const day = new Date(c.updatedAt); day.setHours(0, 0, 0, 0);
    const id = pinned.has(c.key) ? 'pinned' : Number.isFinite(day.getTime()) ? `day:${day.getTime()}` : 'unknown';
    const label = id === 'pinned' ? 'Pinned' : id === 'unknown' ? 'Unknown date' : day.getTime() === today.getTime() ? 'Today' : day.getTime() === yesterday.getTime() ? 'Yesterday' : day.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    const group = groups.get(id) ?? { id, label, conversations: [] };
    group.conversations.push(row); groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => a.id === 'pinned' ? -1 : b.id === 'pinned' ? 1 : 0);
}

/** A source per root prevents native transcript lookup caches overwriting one another. */
export class WorkspaceConversations {
  private sources = new Map<string, { list(project: string): Promise<ConversationIndex> }>();
  private generation = 0;
  private job?: Promise<void>;
  rows: WorkspaceConversation[] = [];
  errors: string[] = [];
  loading = false;
  private roots: string[] = [];
  constructor(private readonly create: () => { list(project: string): Promise<ConversationIndex> }, private readonly changed: () => void) {}
  setRoots(roots: string[]) {
    const next = [...new Set(roots)].sort();
    if (JSON.stringify(next) === JSON.stringify(this.roots)) return;
    this.roots = next; this.generation++; this.job = undefined; this.loading = false;
    this.rows = []; this.errors = [];
    this.sources.clear();
    this.changed();
  }
  refresh(): Promise<void> {
    if (this.job) return this.job;
    const version = this.generation, roots = [...this.roots];
    this.loading = true; this.changed();
    const job = (async () => {
      const results = await Promise.all(roots.map(async project => {
        // Reuse caches within a root; setRoots isolates obsolete requests from replacement refreshes.
        const source = this.sources.get(project) ?? this.create(); this.sources.set(project, source);
        try { return { project, ...await source.list(project) }; }
        catch (error) { return { project, conversations: [], errors: [error instanceof Error ? error.message : 'Could not read history.'] }; }
      }));
      if (version !== this.generation) return;
      const rows = new Map<string, WorkspaceConversation>();
      this.errors = results.flatMap(result => result.errors.map(error => `${result.project}: ${error}`));
      // Prefer the most specific owning root when workspace folders overlap.
      for (const result of results.sort((a, b) => b.project.length - a.project.length)) for (const conversation of result.conversations) {
        if (!conversation.hiddenFromHistory && !rows.has(conversation.key)) rows.set(conversation.key, { conversation, project: result.project });
      }
      this.rows = [...rows.values()].sort((a, b) => b.conversation.updatedAt - a.conversation.updatedAt);
    })().finally(() => {
      if (version === this.generation) { this.job = undefined; this.loading = false; this.changed(); }
    });
    this.job = job;
    return job;
  }
  find(key: string) { return this.rows.find(row => row.conversation.key === key); }
  dispose() { this.generation++; this.sources.clear(); }
}
