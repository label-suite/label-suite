/**
 * Turns what the profile data hook decided into the tab operations it needs
 * (profile-permission-narrowing design D7, D11). It lives in the page layer
 * because the tab marks belong to features/app-shell and the profile data hook
 * must not import it (frontend-agent-rules F1).
 */
import { useEffect } from "react";
import { useNavigate } from "react-router";

import type { ProfileDataState } from "@/features/account-profile";
import {
  blockedNoticeState,
  consumeFresh,
  getWorkspaceTabsSnapshot,
  removeTab,
  reportBlocked,
} from "@/features/app-shell";
import { DASHBOARD_HREF } from "@/lib/route-paths";

/** Which screen the page draws for the state. */
export type ProfileScreen = "blockedScreen" | "leaving" | "content";

/**
 * Decides the screen and carries out the tab side of it: a newly opened tab
 * whose page cannot be entered is removed and the location is replaced with the
 * dashboard; an already open tab shows the blocked screen and says so; a final
 * result ends the tab's "freshly opened" mark.
 *
 * @param state What the profile data hook decided.
 * @param fresh Whether the active tab was opened by this arrival.
 * @param blocked Whether the active tab was marked as stopped on the blocked screen.
 */
export function useProfileTabMarks(
  state: ProfileDataState,
  fresh: boolean,
  blocked: boolean,
): ProfileScreen {
  const navigate = useNavigate();
  const status = state.status;
  const leaving = status === "denied" && fresh;

  useEffect(() => {
    if (!leaving) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) removeTab(activeId);
    void navigate(DASHBOARD_HREF, { replace: true, state: blockedNoticeState("profileView") });
  }, [leaving, navigate]);

  useEffect(() => {
    if (status === "denied" && !fresh) reportBlocked(true);
    else if (blocked && (status === "ready" || status === "error")) reportBlocked(false);
  }, [status, fresh, blocked]);

  // A final result is a read that answered, or a recheck that finished; a refusal is not one.
  useEffect(() => {
    if (!fresh || (status !== "ready" && status !== "error")) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) consumeFresh(activeId);
  }, [status, fresh]);

  if (leaving) return "leaving";
  return status === "denied" ? "blockedScreen" : "content";
}
