/**
 * Saving New Task for a reload as it changes (design D3): once started for
 * the signed-in account, every change of a page that differs from a blank
 * step one is handed to this tab's saving, which waits 300 ms and writes on
 * `pagehide`. A blank page is not saved; clearing deletes the save. Started
 * once per page load and kept, so changes while the page is away are saved
 * too; a reload being put back is not saved over until it is done.
 */
import { getTaskNewSnapshot } from "./draft-later-steps";
import { getDraftPersistence } from "./draft-persistence-browser";
import { isTaskNewDirty, subscribeTaskNewDraft } from "./task-new-draft-store";

let account: string | null = null;
let started = false;
let paused = false;

/** Starts saving for `accountId`, or switches the account an earlier start saves for. */
export function startTaskNewAutosave(accountId: string): void {
  account = accountId;
  if (started) return;
  started = true;
  subscribeTaskNewDraft(() => {
    if (paused || account === null || !isTaskNewDirty()) return;
    getDraftPersistence().scheduleSave(getTaskNewSnapshot(), account);
  });
}

/** Holds saving while a reload is being put back. */
export function pauseTaskNewAutosave(pause: boolean): void {
  paused = pause;
}
