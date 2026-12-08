/**
 * What happens when the backend refuses an admin page (user-management design
 * D11; role-settings design D12, D16; ui-design §畫面狀態 無權限): a `403
 * PERMISSION_DENIED`, or a `401` the HTTP boundary could not recover. A
 * `403 CSRF_FAILED` is not a loss of access and never reaches here. The page
 * shows no error and offers no retry; it drops the cached reads it names,
 * stops reading them, and asks the session again, so the guard takes the
 * page to the dashboard (demoted) or to sign-in (disabled or signed out).
 *
 * A page whose person can still be a system administrator after that recheck
 * (role settings: a broken matrix cell or a missing version row refuses even
 * them) passes its own `recheck`; the hook only reports the answer as
 * `stillAllowed`, and the page decides what to draw.
 */
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";

/** Picks, by query key, the cached reads a page drops once access is lost. */
export type QueryKeyPicker = (queryKey: QueryKey) => boolean;

/** Options of {@link useAccessLoss}. */
export interface AccessLossOptions {
  /** The cached reads to drop once access is lost. */
  clears: QueryKeyPicker;
  /**
   * Asks the session again and resolves true when the person is still a
   * system administrator. Without it the session is only refreshed and the
   * guard decides alone.
   */
  recheck?: () => Promise<boolean>;
}

/** Whether the page has lost access, and the way to report it. */
export interface AccessLoss {
  /** Access was lost: read nothing more and show no admin data. */
  lost: boolean;
  /** The recheck answered that the person is still a system administrator. */
  stillAllowed: boolean;
  /** Reports the loss: drops the named caches and rechecks the session, once. */
  report: () => void;
}

/** Tracks a lost access for one admin page. */
export function useAccessLoss({ clears, recheck }: AccessLossOptions): AccessLoss {
  const client = useQueryClient();
  const [lost, setLost] = useState(false);
  const [stillAllowed, setStillAllowed] = useState(false);
  const reported = useRef(false);

  const report = useCallback(() => {
    setLost(true);
    client.removeQueries({ predicate: ({ queryKey }) => clears(queryKey) });
    if (reported.current) return;
    reported.current = true;
    const ask =
      recheck ??
      (() =>
        client.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() }).then(() => false));
    void ask().then((still) => {
      if (still) setStillAllowed(true);
    });
  }, [client, clears, recheck]);

  return { lost, stillAllowed, report };
}
