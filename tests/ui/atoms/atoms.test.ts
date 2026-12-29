// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { icon } from '../../../src/ui/atoms/icon';
import { providerIcon } from '../../../src/ui/atoms/provider-icon';
import { skeleton } from '../../../src/ui/atoms/skeleton';
import { createElement } from '../../../src/ui/foundation/dom';

afterEach(() => { delete document.body.dataset.claudeIcon; });
describe('UI atoms', () => {
  it('assigns element content as text, never as markup', () => {
    const element = createElement('p', '<img src=x>', 'note');
    expect(element.children).toHaveLength(0); expect(element.textContent).toBe('<img src=x>'); expect(element.className).toBe('note');
    expect(createElement('p').hasAttribute('class')).toBe(false);
  });
  it('hides decorative icons and placeholders from assistive technology', () => {
    expect(icon('check').className).toBe('codicon codicon-check');
    expect(icon('chevron-down', 'row-chevron').className).toBe('row-chevron codicon codicon-chevron-down');
    for (const element of [icon('check'), skeleton('meter'), providerIcon('Claude'), providerIcon('Antigravity')]) expect(element.getAttribute('aria-hidden')).toBe('true');
  });
  it('uses the image URL published by the host and a font glyph for Antigravity', () => {
    document.body.dataset.claudeIcon = 'https://test.invalid/claude.svg';
    const image = providerIcon('Claude') as HTMLImageElement;
    expect(image.src).toBe('https://test.invalid/claude.svg'); expect(image.alt).toBe(''); expect(image.dataset.provider).toBe('Claude');
    expect(providerIcon('Antigravity').classList.contains('status-bar-glyph')).toBe(true);
  });
});
