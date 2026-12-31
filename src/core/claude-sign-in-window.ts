const DAY = 86400000;
/**
 * Claude fixes when a sign-in ends the moment you sign in; renewing tokens never moves it. It can end up to three days
 * before the recorded deadline, the same range `claude auth status --text` prints as `Sign-in ends: between … and …`.
 */
const EARLY_END = 3 * DAY, NOTICE = 3 * DAY;
export type SignInStage = 'ok' | 'soon' | 'ending' | 'expired';
export interface SignInWindow { stage: SignInStage; earliest: number; latest: number }
export function claudeSignInWindow(deadline: number, now = Date.now()): SignInWindow {
  const earliest = deadline - EARLY_END;
  return { earliest, latest: deadline, stage: now >= deadline ? 'expired' : now >= earliest ? 'ending' : now >= earliest - NOTICE ? 'soon' : 'ok' };
}
export interface SignInNotice { deadline: number; stage: SignInStage }
/** One reminder per stage of a sign-in. Each renewal recomputes the deadline and shifts it by seconds; a new sign-in moves it by days. */
export function signInNoticeDue(previous: SignInNotice | undefined, next: SignInNotice): boolean {
  if (next.stage === 'ok') return false;
  return !previous || Math.abs(previous.deadline - next.deadline) > 60 * 60000 || previous.stage !== next.stage;
}
const day = (at: number) => new Date(at).toLocaleDateString();
export function signInNoticeText(label: string, { stage, earliest, latest }: SignInWindow): string {
  if (stage === 'expired') return `The Claude sign-in for ${label} ended on ${day(latest)}. Sign in again to keep using this account.`;
  return stage === 'ending' ? `The Claude sign-in for ${label} can end any time now, by ${day(latest)}. Sign in again to keep this account; refreshing cannot extend it.`
    : `The Claude sign-in for ${label} ends between ${day(earliest)} and ${day(latest)}. Sign in again before then; refreshing cannot extend it.`;
}
/** Why a saved Claude sign-in no longer works. Nothing while it can still be used. */
export function claudeSignInEndText(label: string, { ended, signInExpiresAt }: { ended?: boolean; signInExpiresAt?: number }, now = Date.now()): string | undefined {
  if (!ended) return;
  if (!signInExpiresAt) return `The Claude sign-in for ${label} has ended. Sign in again to use this account.`;
  return now >= claudeSignInWindow(signInExpiresAt, now).earliest
    ? `The Claude sign-in for ${label} reached its time limit (${day(signInExpiresAt)}), which Claude sets when you sign in. Sign in again to use this account.`
    : `Claude rejected the sign-in for ${label}, which was due to last until ${day(signInExpiresAt)}. It may have been signed out or revoked. Sign in again to use this account.`;
}
