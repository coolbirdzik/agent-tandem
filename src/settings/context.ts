// Shared access to VS Code, the page and dashboard state.
import type { AccountProvider } from '../core/account-providers';
import type { UsageDashboardState } from '../core/usage-dashboard';
import { hoverHints } from '../ui/foundation/hover-hints';
import { autoHideScrollbars } from '../ui/foundation/scrollbars';
import { DatePickers } from '../ui/molecules/date-picker';
import { Dropdowns } from '../ui/molecules/dropdown';

interface SettingsWebviewState { sidebarCollapsed?: boolean }
declare function acquireVsCodeApi(): { postMessage(value: unknown): void; getState(): SettingsWebviewState | undefined; setState(value: SettingsWebviewState): void };
autoHideScrollbars();
/** Rich hover content, provided by the section that owns the hovered control. */
export const hoverContent: { render?: (target: Element) => Node | undefined } = {};
hoverHints(document, target => hoverContent.render?.(target));
export const api = acquireVsCodeApi();
export const send = (type: string, value?: unknown) => api.postMessage({ type, value });
export const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const dropdowns = new Dropdowns(document.body);
export const datePickers = new DatePickers(document.body);
/** Values that several dashboard modules update. Everything else stays private to the module that owns it. */
export interface SharedState {
  state?: UsageDashboardState;
  currentStoragePage: string;
  periodLimit: number;
  modelSlots: Map<string, number>;
  accountPlatform: AccountProvider | '';
  accountConnectionPending: boolean;
  nativeDeletePending: boolean;
}
export const shared: SharedState = { currentStoragePage: 'conversations', periodLimit: 60, modelSlots: new Map<string, number>(), accountPlatform: '', accountConnectionPending: false, nativeDeletePending: false };
