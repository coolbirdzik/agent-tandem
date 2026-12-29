import { PROVIDER_GLYPHS } from '../../core/quota-status';
import type { UsageProvider } from '../../core/usage-dashboard';
import { createElement } from '../foundation/dom';

/** A decorative provider mark. The host publishes image URLs as `data-<provider>-icon` on the body. */
export function providerIcon(provider: UsageProvider): HTMLElement {
  if (provider === 'Antigravity') {
    const glyph = createElement('span', String.fromCodePoint(PROVIDER_GLYPHS.gemini), 'provider-icon status-bar-glyph');
    glyph.dataset.provider = provider; glyph.setAttribute('aria-hidden', 'true');
    return glyph;
  }
  const image = createElement('img', undefined, 'provider-icon');
  image.alt = ''; image.setAttribute('aria-hidden', 'true'); image.dataset.provider = provider;
  image.src = document.body.dataset[`${provider.toLowerCase()}Icon`] ?? '';
  return image;
}
