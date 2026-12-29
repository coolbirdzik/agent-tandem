// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { conversationRowContent } from '../../../src/ui/molecules/conversation-row';
import { emptyState } from '../../../src/ui/molecules/empty-state';
import { usageTable } from '../../../src/ui/molecules/usage-table';

describe('UI molecules', () => {
  it('offers an action in an empty state only when one is available', () => {
    const browse = vi.fn(), state = emptyState('No messages', 'Start a chat.', 'comment', browse);
    state.querySelector('button')!.click();
    expect(browse).toHaveBeenCalledTimes(1);
    expect(emptyState('No messages', 'Start a chat.', 'comment').querySelector('button')).toBeNull();
  });
  it('labels table columns, keeps exact values in tooltips and explains empty results', () => {
    const root = document.createElement('div');
    usageTable(root, ['Model', 'Total'], [['example', 12345]]);
    expect([...root.querySelectorAll('th')].map(cell => cell.scope)).toEqual(['col', 'col']);
    const total = root.querySelector<HTMLElement>('td.total-cell')!;
    expect(total.title.replace(/\D/g, '')).toBe('12345'); expect(total.classList.contains('numeric')).toBe(true);
    usageTable(root, ['Model', 'Total'], []);
    expect(root.querySelector('table')).toBeNull(); expect(root.querySelector('.empty')?.textContent).toContain('No recorded usage');
  });
  it('shortens project paths while keeping the full path available', () => {
    const [, copy] = conversationRowContent('Claude', 'Fix login', 'C:\\Code\\team\\website');
    expect(copy!.querySelector('small')!.textContent).toBe('Claude Code · team/website');
    expect(copy!.querySelector('small')!.title).toBe('C:\\Code\\team\\website');
  });
});
