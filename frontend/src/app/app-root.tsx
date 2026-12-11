import { useEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router";

import {
  clearWorkspaceTabs,
  getWorkspaceTabsSnapshot,
  subscribeWorkspaceTabs,
} from "@/features/app-shell";
import { useCachedSessionState } from "@/features/auth";
import { clearTaskNewDraft } from "@/features/task-management";

import { SessionCheckContext, createSessionCheckMark } from "./session-check";

/**
 * The root layout around every route, the developer pages and `*` included
 * (sidebar-nav design D6). It has no path and draws only its child route. It
 * does not unmount when pages change, so its ref outlives the shell's
 * unmounts and holds the shell's last session check until a full page load.
 *
 * It marks `leftSince` whenever the router is on a pathname other than the
 * one the shell last checked. It compares with that recorded pathname, not
 * with the pathname it saw itself last time: child effects run first, so on
 * the commit where the shell records an arrival, this effect sees the same
 * pathname and leaves the shell's `leftSince = false` alone.
 *
 * It also clears the workspace tabs whenever the session is known to have
 * ended (workspace-tabs design D10): signing out, an expired or revoked
 * session found by a later check, or one already gone on a reload. It only
 * reads the cached answer, so no page gains a session request.
 *
 * And it empties New Task's kept content once no New Task tab is left
 * (task-new-basics design 決策 4): after leaving it through the question,
 * closing it untouched, closing it on the blocked screen, an eviction, Close
 * all, or the session's end emptying the tab list. One subscription here
 * covers every path, and features/task-management never reads the tabs.
 */
export function AppRoot() {
  const mark = useRef(createSessionCheckMark());
  const { pathname } = useLocation();
  const session = useCachedSessionState();

  useEffect(() => {
    if (session?.kind === "signedOut") clearWorkspaceTabs();
  }, [session]);

  useEffect(
    () =>
      subscribeWorkspaceTabs(() => {
        const { tabs } = getWorkspaceTabsSnapshot().state;
        if (!tabs.some((tab) => tab.display.kind === "taskNew")) clearTaskNewDraft();
      }),
    [],
  );

  useEffect(() => {
    if (pathname !== mark.current.checkedPathname) {
      mark.current.leftSince = true;
    }
  }, [pathname]);

  return (
    <SessionCheckContext value={mark}>
      <Outlet />
    </SessionCheckContext>
  );
}
