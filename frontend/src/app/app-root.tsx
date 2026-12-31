import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Outlet, useLocation } from "react-router";

import {
  hasLosableReviews,
  hasUnsavedAnswers,
  hasUnsavedExceptions,
  hasUnsavedLeaderRulings,
  pruneUnsavedAnswers,
  pruneUnsavedExceptions,
  pruneUnsavedLeaderRulings,
  pruneUnsavedReviews,
  subscribeUnsavedAnswers,
  subscribeUnsavedExceptions,
  subscribeUnsavedLeaderRulings,
  subscribeUnsavedReviews,
} from "@/features/annotation";
import {
  clearWorkspaceTabs,
  dismissToast,
  getWorkspaceTabsSnapshot,
  showToast,
  subscribeWorkspaceTabs,
} from "@/features/app-shell";
import { useCachedSessionState, watchSession } from "@/features/auth";
import {
  clearTaskNewDraft,
  pruneUnsavedWork,
  purgeTaskNewSavedDrafts,
} from "@/features/task-management";

import { onAccountChange } from "@/lib/account-change";
import { clearInvalidInvitation } from "@/lib/invalid-invitation";

import { dropPreviousAccount, leavePages } from "./account-change";
import { SessionCheckContext, createSessionCheckMark } from "./session-check";

/**
 * Takes the notices of the person who was signed in away as the sign-in ends,
 * whoever ended it: the next one to sign in must not read them. Only on that
 * step, and not whenever nobody is signed in, so somebody who opens an
 * invitation link before signing in loses nothing.
 *
 * @param accountId The signed-in account, null for nobody, undefined while not known.
 */
function useNoticesOfTheSignIn(accountId: string | null | undefined): void {
  const wasSignedIn = useRef(false);

  useEffect(() => {
    if (accountId === undefined) return;
    if (accountId === null && wasSignedIn.current) {
      clearInvalidInvitation();
      dismissToast();
    }
    wasSignedIn.current = accountId !== null;
  }, [accountId]);
}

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
 * It forgets the annotations nobody saved the same way, and while there are
 * any it has the browser ask before a reload, whichever page is shown
 * (annotation-submission design D5): they are in memory only. So are a
 * reviewer's corrections and the decisions that could not be saved
 * (annotation-review-unit ui-design §頁籤); his saved decisions are not asked about.
 * What a project leader has not confirmed is kept the same way, the exceptions
 * and the rulings on what no arbiter may rule on.
 *
 * The first account read after a full page load, and every change of account
 * after that, deletes New Task's reload saves of any other account; once
 * nobody is signed in, every save goes (task-new-create design D3; Hard Rule
 * 6).
 *
 * When another account is found signed in without a sign-out in between, it
 * drops all of the above at once and says so if something unsent was among it
 * (dataset-classify design D17). It also has every request ask who is signed
 * in once the browser has another session than the one asked about.
 *
 * What the shell still has to tell the person who was signed in, the notice on
 * show and an invitation link that had stopped working, goes with the sign-in
 * ({@link useNoticesOfTheSignIn}).
 */
export function AppRoot() {
  const mark = useRef(createSessionCheckMark());
  const { pathname } = useLocation();
  const session = useCachedSessionState();
  const queryClient = useQueryClient();
  const { t } = useTranslation("appShell");

  const accountId =
    session === undefined ? undefined : session.kind === "signedIn" ? session.user.id : null;

  useEffect(() => watchSession(queryClient), [queryClient]);

  useEffect(
    () =>
      onAccountChange(() => {
        const dropped = dropPreviousAccount();
        clearInvalidInvitation();
        leavePages();
        if (dropped) showToast({ variant: "warning", message: t("accountChanged") });
      }),
    [t],
  );

  useEffect(() => {
    if (session?.kind === "signedOut") clearWorkspaceTabs();
  }, [session]);

  useNoticesOfTheSignIn(accountId);

  useEffect(() => {
    if (accountId !== undefined) purgeTaskNewSavedDrafts(accountId);
  }, [accountId]);

  useEffect(
    () =>
      subscribeWorkspaceTabs(() => {
        const { tabs } = getWorkspaceTabsSnapshot().state;
        const live = tabs.map((tab) => tab.id);
        pruneUnsavedWork(live);
        pruneUnsavedAnswers(live);
        pruneUnsavedReviews(live);
        pruneUnsavedExceptions(live);
        pruneUnsavedLeaderRulings(live);
        if (!tabs.some((tab) => tab.display.kind === "taskNew")) clearTaskNewDraft();
      }),
    [],
  );

  const answersUnsaved = useSyncExternalStore(subscribeUnsavedAnswers, () => hasUnsavedAnswers());
  const reviewsUnsaved = useSyncExternalStore(subscribeUnsavedReviews, () => hasLosableReviews());
  const exceptionsUnsaved = useSyncExternalStore(subscribeUnsavedExceptions, () =>
    hasUnsavedExceptions(),
  );
  const rulingsUnsaved = useSyncExternalStore(subscribeUnsavedLeaderRulings, () =>
    hasUnsavedLeaderRulings(),
  );
  const isAsking = answersUnsaved || reviewsUnsaved || exceptionsUnsaved || rulingsUnsaved;
  useEffect(() => {
    if (!isAsking) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
    };
  }, [isAsking]);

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
