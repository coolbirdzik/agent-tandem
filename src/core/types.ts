export type Manifest = Record<string, string>;
export type ClaudeConversationTarget = 'official' | 'agentTandem';
/**
 * `files` is always the complete path → SHA-256 manifest. Stored review manifests may instead hold only the difference
 * from a complete `base` manifest, and may name content Git can rebuild (`refs`: SHA-256 → Git ref spec, read in `repo`)
 * instead of keeping a blob copy.
 */
export interface Snapshot { id: string; files: Manifest; base?: string; refs?: Record<string, string>; repo?: string }
export interface FileChange { path: string; before?: string; after?: string; kind: 'added' | 'modified' | 'deleted'; binary: boolean }
export interface Step {
  id: string;
  title: string;
  status: 'running' | 'completed' | 'failed' | 'interrupted';
  before: string;
  after?: string;
  changes: FileChange[];
  output: string;
  captureMode: 'exact' | 'grouped';
}
export interface Session {
  version: 1;
  id: string;
  title: string;
  source: 'demo';
  createdAt: string;
  status: 'running' | 'completed' | 'failed' | 'interrupted';
  baseline: string;
  steps: Step[];
}
export interface ProviderStatus {
  provider: import('../providers/cli-registry').CLIProvider;
  available: boolean;
  version?: string;
  executable?: string;
  protocol?: string;
  detail: string;
}
export type SubagentTranscript =
  ({ status: 'ready' } & import('../providers/conversations').SubagentContent) |
  { status: 'error'; message: string };
export interface SubagentSelection {
  project: string;
  parentKey: string;
  agentId: string;
  requestId: string;
}
export interface ViewState {
  sessions: Session[];
  running: boolean;
  providers: ProviderStatus[];
  checkingProviders?: boolean;
  error?: string;
  project?: string;
  projectName?: string;
  conversations?: import('../providers/conversations').Conversation[];
  pinnedConversations?: string[];
  conversation?: import('../providers/conversations').ConversationContent;
  subagents?: {
    parentKey: string;
    entries: import('../providers/conversations').ConversationSubagent[];
  };
  syncing?: boolean;
  syncErrors?: string[];
  syncedAt?: number;
  screen?: 'conversations' | 'changes';
  conversationOpenRevision?: number;
  claudeConversationTarget?: ClaudeConversationTarget;
  cliManager?: import('../providers/cli-registry').CLIManagerState;
  changePreview?: import('./change-preview').ChangePreview;
  chat?: import('../providers/chat').ChatState;
  chatQueue?: import('./chat-queue').ChatQueueState;
  composeProvider?: import('../providers/conversations').ConversationProvider;
  accessModes?: import('../providers/access').AccessModes;
  selectedModels?: import('../providers/models').SelectedModels;
  selectedEfforts?: import('../providers/effort').SelectedEfforts;
  codexFastMode?: boolean;
  modelCatalogs?: Partial<Record<import('../providers/conversations').ConversationProvider, import('../providers/models').ModelCatalog>>;
  accounts?: Partial<Record<import('../providers/conversations').ConversationProvider, import('../providers/account-status').ProviderAccountStatus>>;
  review?: import('./review').ReviewState;
  reviewPreview?: import('./review').ReviewPreview;
  reviewBusy?: boolean;
  revertPreview?: { token: string; request: import('./review').ReviewRequest; hunk?: string; files: import('./review').ReviewFile[] };
  checkpoints?: import('./checkpoints').MessageCheckpoint[];
  checkpointPreview?: import('./checkpoints').CheckpointPreview;
  checkpointUndo?: { id: string; createdAt: number };
  sessionRevert?: {
    conversationKey: string;
    messageId: string;
    checkpointId: string;
    undoId: string;
    revertedCount: number;
    scoped: boolean;
    createdAt: number;
  };
}
