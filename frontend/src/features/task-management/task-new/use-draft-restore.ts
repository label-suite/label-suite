import { useLayoutEffect, useState } from "react";

import { clearContentOfOthers, startTaskNewAutosave } from "./draft-autosave";
import { getDraftPersistence } from "./draft-persistence-browser";
import { restoreTaskNew } from "./draft-restore";
import {
  beginRestore,
  endRestoreOfOthers,
  isRestoreUnderWay,
  restoreDone,
} from "./draft-restore-run";
import { clearTaskNewDraft, isTaskNewDirty } from "./task-new-draft-store";

/**
 * On opening New Task for a signed-in account (design D3): starts the saving,
 * deletes saves no open tab claims, and, when the page is blank (a reload or
 * a new arrival), puts this tab's save back. True until it is done, so the
 * page shows its skeleton instead of a blank first step (UXC-08).
 *
 * A restore belongs to its account: when another one signs in before it is
 * done, it is ended and the page starts over for the new account, without what
 * the earlier one had filled in (dataset-classify design D17). A layout effect,
 * so no restore can end between the new account being drawn and this noticing it.
 *
 * @param accountId The signed-in account; nothing is read or saved without one.
 */
export function useDraftRestore(accountId: string | null): boolean {
  const [pending, setPending] = useState(
    () => accountId !== null && (isRestoreUnderWay() || !isTaskNewDirty()),
  );

  useLayoutEffect(() => {
    if (accountId === null) return;
    let live = true;
    endRestoreOfOthers(accountId);
    clearContentOfOthers(accountId);
    // Before the restore, so what it puts back is this account's from the start.
    startTaskNewAutosave(accountId);
    if (!isRestoreUnderWay() && !isTaskNewDirty()) {
      beginRestore(
        accountId,
        (signal) => restoreTaskNew(accountId, getDraftPersistence(), signal),
        clearTaskNewDraft,
      );
    }
    void restoreDone().then(() => {
      if (!live) return;
      void getDraftPersistence().cleanOrphans(accountId);
      setPending(false);
    });
    return () => {
      live = false;
    };
  }, [accountId]);

  return pending;
}
