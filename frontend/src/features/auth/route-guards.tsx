/**
 * The page guards (ui-design §元件樹 › 守門; spec auth-guard). They only decide
 * whether a page may be shown and where to go otherwise: steps 1 and 2 of the
 * four authorisation steps (sa-11). What a role may see is the backend's call.
 *
 * All of them read the same "current session" query. Until it answers, only
 * the page background is drawn, so no page flashes before a redirect.
 *
 * A guard stays on screen from one of its pages to the next, and `<Navigate>`
 * sends the visitor on only as it mounts. Its key is the history entry's, so an
 * entry reached before the last redirect was drawn is sent on too, instead of
 * leaving an empty page (public-route-redirect design D1).
 */
import { useLayoutEffect, useRef } from "react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";

import { LANDING_PATH, LOGIN_PATH } from "./paths";
import { useSessionState } from "./session-query";
import { readTaskInvitation, takeOpenedTaskInvitation } from "./task-invitation";

/** The page background alone: what the guards and the Google callback show while waiting. */
export function PageBackdrop() {
  return <div className="min-h-screen bg-background" />;
}

/** Shows its child routes to signed-in people; sends everyone else to sign-in. */
export function RequireAuthRoute() {
  const session = useSessionState();
  const { key } = useLocation();
  if (session.data === undefined) {
    return <PageBackdrop />;
  }
  if (session.data.kind === "signedOut") {
    return <Navigate key={key} replace to={LOGIN_PATH} />;
  }
  return <Outlet />;
}

/**
 * Keeps the task invitation of the address for whoever signs in
 * (invitation-expiry system-design §連結怎麼撐過登入). Only the sign-in page,
 * where the mail's link lands, reads the parameter: the other public pages
 * under this guard keep nothing. Going back to the address takes nothing again. A layout effect, so the code is kept before a
 * signed-in visitor is sent on.
 */
function useTaskInvitationKept(): void {
  const [search] = useSearchParams();
  const { pathname } = useLocation();
  const token = pathname === LOGIN_PATH ? readTaskInvitation(search) : null;

  // StrictMode runs the effect again after a signed-in visitor was sent on, when the
  // browser is on another entry already.
  const taken = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (token === null || taken.current === token) return;
    taken.current = token;
    takeOpenedTaskInvitation(token);
  }, [token]);
}

/**
 * Shows its child routes to signed-out visitors; sends signed-in people to the
 * landing page. A task invitation's link is kept first and handled after the
 * sign-in, on the way to the landing page.
 */
export function PublicOnlyRoute() {
  const session = useSessionState();
  const { key } = useLocation();
  useTaskInvitationKept();
  if (session.data === undefined) {
    return <PageBackdrop />;
  }
  if (session.data.kind === "signedIn") {
    return <Navigate key={key} replace to={LANDING_PATH} />;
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
  const { key } = useLocation();
  if (session.data === undefined) {
    return <PageBackdrop />;
  }
  if (session.data.kind !== "signedIn" || session.data.user.role !== "super_admin") {
    return <Navigate key={key} replace to={LANDING_PATH} />;
  }
  return <Outlet />;
}
