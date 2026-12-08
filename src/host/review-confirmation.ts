import type { ReviewRequest } from '../core/review';

/** Recheck the selection after the user has spent time in the modal. */
export async function confirmNativeRevert(request: ReviewRequest, files: string[],
  confirm: (files: string[]) => Promise<boolean>, current: () => boolean,
  decide: (request: ReviewRequest) => Promise<void>): Promise<void> {
  if (!await confirm(files)) return;
  if (!current()) throw new Error('The project or review changed. Preview the current changes before reverting.');
  await decide(request);
}
