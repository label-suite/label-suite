import { useEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router";

import {
  clearWorkspaceTabs,
  getWorkspaceTabsSnapshot,
  subscribeWorkspaceTabs,
} from "@/features/app-shell";
import { useCachedSessionState } from "@/features/auth";
import {
  clearTaskNewDraft,
  pruneUnsavedWork,
  purgeTaskNewSavedDrafts,
} from "@/features/task-management";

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
 *
 * The same subscription forgets the task detail's unsaved work of every tab
 * that is gone, the typed revision notes included, whichever page is shown
 * when the session ends (Hard Rule 6).
 *
 * The first account read after a full page load, and every change of account
 * after that, deletes New Task's reload saves of any other account; once
 * nobody is signed in, every save goes (task-new-create design D3; Hard Rule
 * 6). The content in memory is left alone.
 */
export function AppRoot() {
  const mark = useRef(createSessionCheckMark());
  const { pathname } = useLocation();
  const session = useCachedSessionState();

  const accountId =
    session === undefined ? undefined : session.kind === "signedIn" ? session.user.id : null;

  useEffect(() => {
    if (session?.kind === "signedOut") clearWorkspaceTabs();
  }, [session]);

  useEffect(() => {
    if (accountId !== undefined) purgeTaskNewSavedDrafts(accountId);
  }, [accountId]);

  useEffect(
    () =>
      subscribeWorkspaceTabs(() => {
        const { tabs } = getWorkspaceTabsSnapshot().state;
        pruneUnsavedWork(tabs.map((tab) => tab.id));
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
