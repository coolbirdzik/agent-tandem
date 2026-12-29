// Shared access to VS Code, the page and the panel's state.
import type { Selection } from '../core/change-preview';
import type { ReviewRequest } from '../core/review';
import type { SubagentSelection, ViewState } from '../core/types';
import type { AccessSelection } from '../providers/access';
import type { ChatRequest, PromptAnswer } from '../providers/chat';
import type { CLIRequest } from '../providers/cli-registry';
import type { ConversationProvider } from '../providers/conversations';
import type { EffortSelection } from '../providers/effort';
import type { FastModeSelection } from '../providers/fast-mode';
import type { ModelSelection } from '../providers/models';
import { createElement as create } from '../ui/foundation/dom';
import { hoverHints } from '../ui/foundation/hover-hints';
import { autoHideScrollbars } from '../ui/foundation/scrollbars';
import { Dropdowns } from '../ui/molecules/dropdown';
import type { QueueAction } from '../ui/organisms/chat-queue';

declare function acquireVsCodeApi(): { postMessage(message: unknown): void; getState?(): { reviewCollapsed?: boolean; collapsedReviewGroups?: string[] }; setState?(value: unknown): void };
autoHideScrollbars();
hoverHints();
export const api = acquireVsCodeApi();
export const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const sidebarNavigation = document.querySelector<HTMLButtonElement>('#sidebar-navigation');
export const newChatButton = document.querySelector<HTMLButtonElement>('#new-chat');
export const historyButton = document.querySelector<HTMLButtonElement>('#history-open');
export const dropdowns = new Dropdowns(document.body);
export const subagentBack = document.querySelector<HTMLButtonElement>('#subagent-back');
export const send = (type: string, selection?: Selection | string | ChatRequest | PromptAnswer | ReviewRequest | AccessSelection | ModelSelection | EffortSelection | FastModeSelection | CLIRequest | QueueAction | SubagentSelection | { project: string; provider: ConversationProvider } | { project: string; id: string; token?: string } | { token: string }) => api.postMessage({ type, selection });
export function button(text: string, action: () => void, disabled = false) {
  const node = create('button', text, 'secondary'); node.onclick = action; node.disabled = disabled; return node;
}
export type PanelView = NonNullable<ViewState['screen']> | 'history';
/** Values that several panel modules update. Everything else stays private to the module that owns it. */
export interface SharedState {
  lastState?: ViewState;
  historyVisible: boolean;
  activeSubagent?: { selection: SubagentSelection; label: string };
  chatFocus?: 'composer' | 'history';
  pendingConversation?: string;
}
export const shared: SharedState = { historyVisible: false };
/** The entry point sets `render`, so sections can redraw the panel without importing it. */
export const page: { render(state: ViewState): void } = { render: () => undefined };
