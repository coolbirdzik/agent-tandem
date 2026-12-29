import type { UsageProvider } from '../../core/usage-dashboard';
import { providerIcon } from '../atoms/provider-icon';
import { createElement } from '../foundation/dom';

export function conversationRowContent(provider: UsageProvider, name: string, project?: string, badge?: HTMLElement) {
  const icon = providerIcon(provider);
  icon.className = provider === 'Antigravity' ? 'native-provider-icon status-bar-glyph' : 'native-provider-icon';
  const copy = createElement('span', undefined, 'storage-history-copy');
  const heading = createElement('span', undefined, 'native-row-heading');
  const title = createElement('strong', name);
  title.title = name;
  heading.append(title);
  if (badge) heading.append(badge);
  const projectLabel = project?.replace(/\\/g, '/').split('/').filter(Boolean).slice(-2).join('/');
  const providerLabel = provider === 'Claude' ? 'Claude Code' : provider;
  const meta = createElement('small', projectLabel ? `${providerLabel} · ${projectLabel}` : providerLabel);
  if (project) meta.title = project;
  copy.append(heading, meta);
  return [icon, copy];
}
