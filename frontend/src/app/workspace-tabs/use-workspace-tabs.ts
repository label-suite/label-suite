/**
 * The workspace tabs, wired to the router (workspace-tabs design D1, D3, D7):
 * loads the signed-in user's stored tabs, judges every location change with
 * reconcileLocation, restores the active tab's scroll position, and builds
 * what components/app-shell draws. features/app-shell holds the rules; this
 * file only connects them to the router, the store and the translations.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useMatches, useNavigate, useNavigationType } from "react-router-dom";

import type { ShellViewport, ShellWorkspaceTabs } from "@/components/app-shell/types";
import {
  findTab,
  getWorkspaceTabsSnapshot,
  loadWorkspaceTabs,
  readWorkspaceTabDeclaration,
  reconcileLocation,
  useTabShortcuts,
  useWorkspaceTabs as useWorkspaceTabsSnapshot,
  type WorkspaceTab,
} from "@/features/app-shell";
import { DASHBOARD_HREF } from "@/lib/route-paths";

import { modelContext, usePendingFocus, useTabEffects, type TabEffects } from "./tab-effects";
import { useTabActions, type TabActions } from "./use-tab-actions";
import { useTabView } from "./tab-view";

/** What {@link useWorkspaceTabs} returns. */
export interface WorkspaceTabsWiring {
  /** What the shell draws. */
  view: ShellWorkspaceTabs;
  /** The page may be drawn: the location has been judged and is the active tab's. */
  showPage: boolean;
}

/**
 * Judges each location once per owner with reconcileLocation (design D3) and
 * applies the result; the first judgement of this mount applies the open rule.
 * Returns whether this mount has judged any location yet.
 */
function useReconcile(ownerId: string | null, effects: TabEffects): boolean {
  const location = useLocation();
  const navigationType = useNavigationType();
  const matches = useMatches();
  const url = location.pathname + location.search;
  const [judged, setJudged] = useState(false);
  const judgedOnce = useRef(false);
  const lastJudged = useRef<string | null>(null);

  useLayoutEffect(() => {
    // Judged once per location and owner; the other values are read fresh here.
    if (ownerId === null) return;
    const judgement = `${ownerId} ${location.key}`;
    if (lastJudged.current === judgement) return;
    lastJudged.current = judgement;
    if (getWorkspaceTabsSnapshot().ownerId !== ownerId) loadWorkspaceTabs(ownerId);
    const declaration = readWorkspaceTabDeclaration(matches.map((match) => match.handle));
    if (declaration !== null) {
      const { state, singleTab } = getWorkspaceTabsSnapshot();
      const params = matches[matches.length - 1]?.params ?? {};
      const result = reconcileLocation(
        {
          state,
          arrival: { url, declaration, params },
          navigationType,
          firstInMount: !judgedOnce.current,
          expectedUrl: effects.expectedUrl.current,
          singleTab,
        },
        modelContext(),
      );
      judgedOnce.current = true;
      effects.expectedUrl.current = null;
      effects.commit(result.state);
      if (result.notice !== null) effects.notify(result.notice);
      effects.go(result.navigateTo);
    }
    setJudged(true);
  }, [location.key, ownerId, matches, url, navigationType, effects]);

  return judged;
}

/** design D7: once the active tab's page is on screen, scroll to where it was left. */
function useScrollRestore(showPage: boolean, active: WorkspaceTab | undefined): void {
  const restoredFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!showPage || active === undefined || restoredFor.current === active.id) return;
    restoredFor.current = active.id;
    const y = active.scrollY;
    requestAnimationFrame(() => {
      window.scrollTo(0, y);
    });
  }, [showPage, active]);
}

/** The tab keys' handlers (design D8): switch by position, close the active tab, reopen. */
function useShortcutHandlers(actions: TabActions) {
  const { activate, close, reopen } = actions;
  const switchTo = useCallback(
    (position: number) => {
      const tab = getWorkspaceTabsSnapshot().state.tabs[position - 1];
      if (tab !== undefined) activate(tab.id, false);
    },
    [activate],
  );
  const closeActive = useCallback(() => {
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) close(activeId, { closeButtonFocused: false, source: "tab" });
  }, [close]);
  return { switchTo, closeActive, reopen };
}

/** The workspace tabs of signed-in user `ownerId`; nothing is judged while it is null. */
export function useWorkspaceTabs(
  ownerId: string | null,
  viewport: ShellViewport,
  closeDialogs: () => void,
): WorkspaceTabsWiring {
  const snapshot = useWorkspaceTabsSnapshot();
  const location = useLocation();
  const navigate = useNavigate();
  const url = location.pathname + location.search;
  const [overviewOpen, setOverviewOpen] = useState(false);
  const closeOverview = useCallback(() => {
    setOverviewOpen(false);
  }, []);
  const closeOverlays = useCallback(() => {
    setOverviewOpen(false);
    closeDialogs();
  }, [closeDialogs]);
  const effects = useTabEffects({ closeOverlays });
  const judged = useReconcile(ownerId, effects);
  const declared = readWorkspaceTabDeclaration(useMatches().map((match) => match.handle)) !== null;

  const active = findTab(snapshot.state, snapshot.state.activeId);
  // The page shows once this mount has judged a location and the URL is the
  // active tab's (a same-URL navigation keeps it mounted). A route without a
  // declaration (none should exist; the router test fails on one) draws as is.
  const showPage = judged && (!declared || (active !== undefined && active.url === url));
  const empty = judged && declared && snapshot.state.activeId === null;
  useScrollRestore(showPage, active);
  usePendingFocus(effects, `${url} ${String(snapshot.state.activeId)} ${String(empty)}`);

  const actions = useTabActions({ effects, snapshot, inStep: showPage, viewport, closeOverview });
  useTabShortcuts(viewport, useShortcutHandlers(actions));
  const view = useTabView({
    snapshot,
    actions,
    overviewOpen,
    onOverviewOpenChange: setOverviewOpen,
    empty,
    onBackToDashboard: () => {
      navigate(DASHBOARD_HREF);
    },
  });

  return { view, showPage };
}
