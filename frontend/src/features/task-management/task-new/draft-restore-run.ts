/**
 * The restore under way (design D3): one at a time, for one account, shared by
 * every mount of New Task that asks for it. Clearing the page ends it, and so
 * does another account; whatever it reads afterwards is dropped, which its
 * signal tells the restoring side after every wait. Kept apart from the stores
 * so clearing them can end it.
 */

interface RestoreRun {
  accountId: string;
  controller: AbortController;
  /** Empties the page of what was already put back. */
  clear: () => void;
  /** Settles once the restore is done or has noticed that it was ended. */
  done: Promise<void>;
}

let run: RestoreRun | null = null;

/** True while a save is being put back; nothing is saved over it meanwhile. */
export function isRestoreUnderWay(): boolean {
  return run !== null;
}

/** The end of the restore under way; settled when there is none. */
export function restoreDone(): Promise<void> {
  return run?.done ?? Promise.resolve();
}

/**
 * Starts `restore` for `accountId`, ending the one before it. `clear` empties
 * the page when another account takes over before it is done.
 */
export function beginRestore(
  accountId: string,
  restore: (signal: AbortSignal) => Promise<void>,
  clear: () => void,
): void {
  endRestore();
  const controller = new AbortController();
  const done = restore(controller.signal)
    .catch(() => undefined)
    .finally(() => {
      if (run?.controller === controller) run = null;
    });
  run = { accountId, controller, clear, done };
}

/** Ends the restore under way; it changes nothing from here on. */
export function endRestore(): void {
  run?.controller.abort();
  run = null;
}

/**
 * Ends the restore under way unless it is for `currentAccountId` (null when
 * nobody is signed in), and empties the page of what it already put back: the
 * page showed none of it yet, so nothing typed is lost.
 */
export function endRestoreOfOthers(currentAccountId: string | null): void {
  if (run === null || run.accountId === currentAccountId) return;
  const { clear } = run;
  endRestore();
  clear();
}
