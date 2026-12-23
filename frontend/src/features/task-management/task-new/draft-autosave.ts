/**
 * Saving New Task for a reload as it changes (design D3): once started for
 * the signed-in account, every change of a page that differs from a blank
 * step one is handed to this tab's saving, which waits 300 ms and writes on
 * `pagehide`. A blank page is not saved; clearing deletes the save. Started
 * once per page load and kept, so changes while the page is away are saved
 * too; a reload being put back is not saved over until it is done.
 *
 * The content in memory belongs to the account it was made under. When
 * another account signs in while that content is still on the page (another
 * tab switched accounts; clarification Q6), nothing more is saved: the content
 * stays on screen for the platform to refuse, but it is never saved for the
 * new account (Hard Rule 6). Saving resumes for the signed-in account once
 * the page is blank again.
 */
import { getCreateAttempt } from "./create/create-attempt-store";
import { getTaskNewSnapshot } from "./draft-later-steps";
import { getDraftPersistence } from "./draft-persistence-browser";
import { isTaskNewDirty, subscribeTaskNewDraft } from "./task-new-draft-store";

/** The account signed in now. */
let signedIn: string | null = null;
/** The account the content in memory belongs to; it changes only while the page is blank. */
let owner: string | null = null;
let started = false;
let paused = false;

function save(): void {
  if (!isTaskNewDirty()) {
    owner = signedIn;
    return;
  }
  // A created task's content is being cleared; it is not written back meanwhile.
  if (getCreateAttempt().phase === "succeeded") return;
  if (paused || owner === null || owner !== signedIn) return;
  getDraftPersistence().scheduleSave(getTaskNewSnapshot(), owner);
}

/**
 * Starts saving for `accountId`, or records that `accountId` is now signed
 * in; the content already in memory keeps its owner until it is cleared.
 */
export function startTaskNewAutosave(accountId: string): void {
  signedIn = accountId;
  if (owner === null || !isTaskNewDirty()) owner = accountId;
  if (started) return;
  started = true;
  subscribeTaskNewDraft(save);
}

/** Holds saving while a reload is being put back. */
export function pauseTaskNewAutosave(pause: boolean): void {
  paused = pause;
}
