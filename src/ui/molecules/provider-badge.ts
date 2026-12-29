import type { ConversationProvider } from '../../providers/conversations';
import { providerIcon } from '../atoms/provider-icon';
import { createElement } from '../foundation/dom';

export function providerBadge(provider: ConversationProvider) {
  const badge = createElement('span', undefined, 'provider-badge'); badge.dataset.provider = provider;
  badge.append(providerIcon(provider));
  badge.append(createElement('span', provider === 'Claude' ? 'Claude Code' : 'Codex')); return badge;
}
