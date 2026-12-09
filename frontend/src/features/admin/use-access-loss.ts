/**
 * What happens when the backend refuses an admin page (user-management design
 * D11; role-settings design D12, D16; ui-design §畫面狀態 無權限): the shared
 * {@link useAccessLoss} with the admin default for the recheck. Without its
 * own `recheck` the session is refreshed and the guard decides alone, so the
 * answer is always "not allowed" and the page goes to the dashboard (demoted)
 * or to sign-in (disabled or signed out).
 *
 * A page whose person can still be a system administrator after that recheck
 * (role settings: a broken matrix cell or a missing version row refuses even
 * them) passes its own `recheck`.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import {
  useAccessLoss as useSharedAccessLoss,
  type AccessLoss,
  type AccessLossOptions,
} from "@/lib/use-access-loss";

export type { AccessLoss, QueryKeyPicker } from "@/lib/use-access-loss";

/** Options of the admin {@link useAccessLoss}: `recheck` is optional here. */
export interface AdminAccessLossOptions extends Omit<AccessLossOptions, "recheck"> {
  /**
   * Asks the session again and resolves true when the person is still a
   * system administrator. Without it the session is only refreshed.
   */
  recheck?: () => Promise<boolean>;
}

/** Tracks a lost access for one admin page. */
export function useAccessLoss({ clears, recheck, rearm }: AdminAccessLossOptions): AccessLoss {
  const client = useQueryClient();
  const refreshSession = useCallback(
    () => client.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() }).then(() => false),
    [client],
  );
  return useSharedAccessLoss({ clears, recheck: recheck ?? refreshSession, rearm });
}
