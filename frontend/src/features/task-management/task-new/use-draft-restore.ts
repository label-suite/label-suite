import { useEffect, useState } from "react";

import { pauseTaskNewAutosave, startTaskNewAutosave } from "./draft-autosave";
import { getDraftPersistence } from "./draft-persistence-browser";
import { restoreTaskNew } from "./draft-restore";
import { isTaskNewDirty } from "./task-new-draft-store";

/** The reload being put back, shared by every mount until it is done. */
let restoring: Promise<void> | null = null;

/**
 * On opening New Task for a signed-in account (design D3): starts the saving,
 * deletes saves no open tab claims, and, when the page is blank (a reload or
 * a new arrival), puts this tab's save back. True until it is done, so the
 * page shows its skeleton instead of a blank first step (UXC-08).
 *
 * @param accountId The signed-in account; nothing is read or saved without one.
 */
export function useDraftRestore(accountId: string | null): boolean {
  const [pending, setPending] = useState(() => accountId !== null && !isTaskNewDirty());

  useEffect(() => {
    if (accountId === null) return;
    let live = true;
    if (restoring === null && !isTaskNewDirty()) {
      pauseTaskNewAutosave(true);
      restoring = restoreTaskNew(accountId).finally(() => {
        restoring = null;
        pauseTaskNewAutosave(false);
      });
    }
    const done = restoring ?? Promise.resolve();
    void done
      .catch(() => undefined)
      .then(() => {
        startTaskNewAutosave(accountId);
        void getDraftPersistence().cleanOrphans(accountId);
        if (live) setPending(false);
      });
    return () => {
      live = false;
    };
  }, [accountId]);

  return pending;
}
