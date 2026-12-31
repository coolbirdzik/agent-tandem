import { describe, it, expect } from 'vitest';
import { claudeSignInEndText, claudeSignInWindow, signInNoticeDue, signInNoticeText } from '../src/core/claude-sign-in-window';

const DAY = 86400000, deadline = Date.UTC(2027, 0, 14, 22, 18, 35);
describe('Claude sign-in window', () => {
  it('counts to the earliest date Claude can end a sign-in, three days before its recorded deadline', () => {
    const at = (days: number) => claudeSignInWindow(deadline, deadline - days * DAY).stage;
    expect(claudeSignInWindow(deadline, 0)).toMatchObject({ earliest: deadline - 3 * DAY, latest: deadline });
    expect([at(7), at(6), at(3.5), at(3), at(0.1), at(0), at(-1)]).toEqual(['ok', 'soon', 'soon', 'ending', 'ending', 'expired', 'expired']);
  });
  it('reminds once per stage, ignoring the seconds a renewal shifts the deadline by, and again for a new sign-in', () => {
    const seen = { deadline, stage: 'soon' as const };
    expect(signInNoticeDue(undefined, { deadline, stage: 'ok' })).toBe(false);
    expect(signInNoticeDue(undefined, seen)).toBe(true);
    expect(signInNoticeDue(seen, { deadline: deadline - 20000, stage: 'soon' })).toBe(false);
    expect(signInNoticeDue(seen, { deadline, stage: 'ending' })).toBe(true);
    expect(signInNoticeDue(seen, { deadline: deadline + 30 * DAY, stage: 'ok' })).toBe(false);
    expect(signInNoticeDue(seen, { deadline: deadline + 30 * DAY, stage: 'soon' })).toBe(true);
  });
  it('tells a sign-in that reached its limit from one Claude rejected early', () => {
    const why = (days: number, ended = true) => claudeSignInEndText('work@test', { ended, signInExpiresAt: deadline }, deadline - days * DAY);
    expect(why(10, false)).toBeUndefined();
    expect(why(10)).toMatch(/rejected the sign-in for work@test, which was due to last until .+Sign in again/);
    // Claude can end it in the last three days, so that is the limit too.
    expect(why(2)).toMatch(/work@test reached its time limit .+Sign in again/);
    expect(why(-5)).toMatch(/reached its time limit/);
    expect(claudeSignInEndText('work@test', { ended: true })).toMatch(/has ended\. Sign in again/);
  });
  it('says what to do at every stage', () => {
    const text = (days: number) => signInNoticeText('work@test', claudeSignInWindow(deadline, deadline - days * DAY));
    expect(text(5)).toMatch(/work@test ends between .+ and .+Sign in again/);
    expect(text(1)).toMatch(/can end any time now, by .+Sign in again/);
    expect(text(-1)).toMatch(/ended on .+Sign in again/);
  });
});
