/**
 * The page guards (ui-design §元件樹 › 守門; spec auth-guard). They only decide
 * whether a page may be shown and where to go otherwise: steps 1 and 2 of the
 * four authorisation steps (sa-11). What a role may see is the backend's call.
 *
 * All of them read the same "current session" query. Until it answers, only
 * the page background is drawn, so no page flashes before a redirect.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";

import { getGetTaskRoleSummaryQueryKey } from "@/api/generated/label-suite";

import { LANDING_PATH, LOGIN_PATH } from "./paths";
import { useSessionState } from "./session-query";
import { acceptTaskInvitation, readTaskInvitation } from "./task-invitation";

/** The page background alone: what the guards and the Google callback show while waiting. */
export function PageBackdrop() {
  return <div className="min-h-screen bg-background" />;
}

/** Shows its child routes to signed-in people; sends everyone else to sign-in. */
export function RequireAuthRoute() {
  const session = useSessionState();
  if (session.data === undefined) {
    return <PageBackdrop />;
  }
  if (session.data.kind === "signedOut") {
    return <Navigate replace to={LOGIN_PATH} />;
  }
  return <Outlet />;
}

/**
 * Accepts the URL's task invitation once someone is signed in (task-members-settings
 * design D10), then reports it done; true at once when the URL carries none.
 * Only the sign-in page, where the mail's link lands, reads the parameter: the
 * other public pages under this guard never accept anything.
 * Whatever the answer, the person goes on, and the task-role summary is read again.
 */
function useTaskInvitationAccepted(signedIn: boolean): boolean {
  const [search] = useSearchParams();
  const { pathname } = useLocation();
  const token = pathname === LOGIN_PATH ? readTaskInvitation(search) : null;
  const queryClient = useQueryClient();
  const [done, setDone] = useState(false);
  // StrictMode runs the effect twice; the invitation is sent once.
  const started = useRef(false);

  useEffect(() => {
    if (!signedIn || token === null || started.current) return;
    started.current = true;
    void acceptTaskInvitation(token).then(async () => {
      await queryClient.invalidateQueries({ queryKey: getGetTaskRoleSummaryQueryKey() });
      setDone(true);
    });
  }, [signedIn, token, queryClient]);

  return token === null || done;
}

/**
 * Shows its child routes to signed-out visitors; sends signed-in people to the
 * landing page. A sign-in page opened from a task invitation mail first
 * accepts the invitation, for an email sign-in and an already signed-in
 * visitor alike, showing only the backdrop meanwhile.
 */
export function PublicOnlyRoute() {
  const session = useSessionState();
  const signedIn = session.data?.kind === "signedIn";
  const invitationSettled = useTaskInvitationAccepted(signedIn);
  if (session.data === undefined) {
    return <PageBackdrop />;
  }
  if (signedIn) {
    return invitationSettled ? <Navigate replace to={LANDING_PATH} /> : <PageBackdrop />;
  }
  return <Outlet />;
}

/** `/`: shows nothing and sends the visitor on by session. */
export function RootRedirect() {
  const session = useSessionState();
  if (session.data === undefined) {
    return <PageBackdrop />;
  }
  return <Navigate replace to={session.data.kind === "signedIn" ? LANDING_PATH : LOGIN_PATH} />;
}

/**
 * Shows its child routes to system administrators only (user-management
 * design D11). Anyone else is sent to the landing page, replacing the entry,
 * with no explanation; the page below never mounts, so it sends no request.
 * It sits inside RequireAuthRoute and the signed-in shell. A demoted admin who
 * arrives on the old cached answer is taken away once the page's refused read
 * has made the session query ask again.
 */
export function RequireSystemAdminRoute() {
  const session = useSessionState();
  if (session.data === undefined) {
    return <PageBackdrop />;
  }
  if (session.data.kind !== "signedIn" || session.data.user.role !== "super_admin") {
    return <Navigate replace to={LANDING_PATH} />;
  }
  return <Outlet />;
}
