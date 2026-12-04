/**
 * What happens when the backend refuses the page (user-management design D11;
 * ui-design §畫面狀態 無權限): a `403 PERMISSION_DENIED`, or a `401` the HTTP
 * boundary could not recover. The page shows no error and offers no retry; it
 * drops every cached account list and change history, stops reading them, and
 * asks the session query again, so the guard takes the page to the dashboard
 * (demoted) or to sign-in (disabled or signed out).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { getGetCurrentSessionQueryKey, getListUsersQueryKey } from "@/api/generated/label-suite";

/** The suffix every listAccountChanges key starts with, after the user id. */
const ACCOUNT_CHANGES_SUFFIX = "/account-changes";

/** Whether the page has lost access, and the way to report it. */
export interface AccessLoss {
  /** Access was lost: read nothing more and show no account data. */
  lost: boolean;
  /** Reports the loss: clears the account caches and rechecks the session. */
  report: () => void;
}

/** Tracks a lost access for the user management page. */
export function useAccessLoss(): AccessLoss {
  const client = useQueryClient();
  const [lost, setLost] = useState(false);

  const report = useCallback(() => {
    setLost(true);
    client.removeQueries({ queryKey: getListUsersQueryKey() });
    client.removeQueries({
      predicate: ({ queryKey }) => {
        const [root] = queryKey;
        return typeof root === "string" && root.endsWith(ACCOUNT_CHANGES_SUFFIX);
      },
    });
    void client.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
  }, [client]);

  return { lost, report };
}
