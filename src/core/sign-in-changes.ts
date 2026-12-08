import type { AccountIdentity } from '../providers/account-status';
import type { ConversationProvider } from '../providers/conversations';

/** Tracks native sign-in changes, independently of quota and token refreshes. */
export class SignInChanges {
  private providers = new Map<ConversationProvider, { key?: string; revision: number; offered?: number }>();
  private state(provider: ConversationProvider) {
    let state = this.providers.get(provider);
    if (!state) { state = { revision: 0 }; this.providers.set(provider, state); }
    return state;
  }
  observe(provider: ConversationProvider, identity?: AccountIdentity): boolean {
    if (!identity) return false;
    const key = JSON.stringify(identity.signedIn
      ? [identity.method, identity.id?.trim() || identity.email?.trim().toLowerCase() || '', identity.organization?.trim() || '']
      : ['signedOut']);
    const state = this.state(provider), changed = state.key !== undefined && state.key !== key;
    state.key = key;
    if (changed) state.revision++;
    return changed;
  }
  /** Managed switches defer their prompt and may replace the grant for the same identity. */
  offerRestart(provider: ConversationProvider, managedSwitch = false): boolean {
    const state = this.state(provider);
    if (!managedSwitch && state.offered === state.revision) return false;
    state.offered = state.revision;
    return true;
  }
}
