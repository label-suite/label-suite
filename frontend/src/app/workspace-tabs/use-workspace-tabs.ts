/**
 * The workspace tabs, wired to the router (workspace-tabs design D1, D3, D7):
 * loads the signed-in user's stored tabs, judges every location change with
 * reconcileLocation, restores the active tab's scroll position, and builds
 * what components/app-shell draws. features/app-shell holds the rules; this
 * file only connects them to the router, the store and the translations.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useMatches, useNavigate, useNavigationType } from "react-router";

import type { ShellViewport, ShellWorkspaceTabs } from "@/components/app-shell/types";
import {
  findTab,
  getWorkspaceTabsSnapshot,
  loadWorkspaceTabs,
  pageStays,
  readWorkspaceTabDeclaration,
  reconcileLocation,
  useTabShortcuts,
  useWorkspaceTabsSnapshot,
  type WorkspaceTab,
} from "@/features/app-shell";
import { DASHBOARD_HREF } from "@/lib/route-paths";

import { hadUnsentTaskNew } from "../account-change";
import { modelContext, usePendingFocus, useTabEffects, type TabEffects } from "./tab-effects";
import { useTabActions, type TabActions } from "./use-tab-actions";
import { markEntry, readEntryTab, useTabHistoryGuard } from "./tab-history";
import { useTabView } from "./tab-view";

/** The URL a plain sidebar click is about to reach, until that location is judged. */
let sidebarTarget: string | null = null;

/**
 * Records that a plain click on a sidebar link is about to reach `href`, so
 * the tab layer opens or switches by the identity rule even when `href` is
 * the active tab's path with another query (07-02 §開啟頁籤與去重 第 1 條).
 */
export function noteSidebarLink(href: string): void {
  sidebarTarget = href;
}

/** Whether a plain sidebar click is about to reach `url` and has not been judged yet. */
function isSidebarTarget(url: string): boolean {
  return sidebarTarget === url;
}

/** What {@link useWorkspaceTabs} returns. */
export interface WorkspaceTabsWiring {
  /** What the shell draws. */
  view: ShellWorkspaceTabs;
  /** The page may be drawn: the location has been judged, or `pageStays` keeps the page. */
  showPage: boolean;
}

/** How far {@link useReconcile} has come. */
interface Judgement {
  /** This mount has judged a location. */
  judged: boolean;
  /**
   * The tab the page on screen belongs to since the last judgement; null
   * while the tab layer still has to navigate itself
   * (list-page-stays-mounted system-design §一條規則).
   */
  pageTabId: string | null;
}

/**
 * Judges each location once per owner with reconcileLocation (design D3) and
 * applies the result; the first judgement of this mount applies the open rule.
 * Its answer changes in the same screen update as the tabs do.
 */
function useReconcile(ownerId: string | null, effects: TabEffects): Judgement {
  const location = useLocation();
  const navigationType = useNavigationType();
  const matches = useMatches();
  const url = location.pathname + location.search;
  const [judged, setJudged] = useState(false);
  const [pageTabId, setPageTabId] = useState<string | null>(null);
  const judgedOnce = useRef(false);
  const lastJudged = useRef<string | null>(null);

  useLayoutEffect(() => {
    // Judged once per location and owner; the other values are read fresh here.
    if (ownerId === null) return;
    const judgement = `${ownerId} ${location.key}`;
    if (lastJudged.current === judgement) return;
    lastJudged.current = judgement;
    if (getWorkspaceTabsSnapshot().ownerId !== ownerId) {
      const left = loadWorkspaceTabs(ownerId);
      if (hadUnsentTaskNew(left)) effects.notify("accountChanged");
    }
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
          sidebarLink: isSidebarTarget(url),
          entryTabId: readEntryTab(location),
        },
        modelContext(),
      );
      judgedOnce.current = true;
      effects.expectedUrl.current = null;
      sidebarTarget = null;
      effects.commit(result.state);
      if (result.notice !== null) effects.notify(result.notice);
      effects.go(result.navigateTo);
      const pageTab = result.navigateTo === null ? result.state.activeId : null;
      setPageTabId(pageTab);
      if (pageTab !== null) markEntry(location, pageTab);
    }
    setJudged(true);
  }, [location, ownerId, matches, url, navigationType, effects]);

  return { judged, pageTabId };
}

/**
 * design D7: keeps the active page's scroll position while it is on screen
 * (a passive listener, ignored while the page is hidden, so the browser's
 * clamping of a shorter page is never recorded), and restores a position
 * whenever a page comes on screen: the tab's remembered one when another tab
 * became active, the live one when the same tab comes back (a refused open
 * or an in-tab change redrew it).
 */
function useScrollKeeping(
  showPage: boolean,
  active: WorkspaceTab | undefined,
  liveScrollY: { current: number },
): void {
  const onScreen = useRef(false);
  const shownId = useRef<string | null>(null);

  useEffect(() => {
    const onScroll = () => {
      if (onScreen.current) liveScrollY.current = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, [liveScrollY]);

  useLayoutEffect(() => {
    if (!showPage || active === undefined) {
      onScreen.current = false;
      return;
    }
    if (onScreen.current && shownId.current === active.id) return;
    const y = shownId.current === active.id ? liveScrollY.current : active.scrollY;
    shownId.current = active.id;
    onScreen.current = true;
    liveScrollY.current = y;
    requestAnimationFrame(() => {
      window.scrollTo(0, y);
    });
  }, [showPage, active, liveScrollY]);
}

/**
 * The tab keys' handlers (design D8): switch by position, close the active
 * tab, reopen; all ignored while a page's confirmation is open.
 */
function useShortcutHandlers(actions: TabActions) {
  const { activate, close, reopen: reopenTab, busy } = actions;
  const switchTo = useCallback(
    (position: number) => {
      const tab = getWorkspaceTabsSnapshot().state.tabs[position - 1];
      if (tab !== undefined && !busy()) activate(tab.id, false);
    },
    [activate, busy],
  );
  const closeActive = useCallback(() => {
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null && !busy()) {
      close(activeId, { closeButtonFocused: false, source: "tab" });
    }
  }, [close, busy]);
  const reopen = useCallback(() => {
    if (!busy()) reopenTab();
  }, [reopenTab, busy]);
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
  const liveScrollY = useRef(0);
  const effects = useTabEffects({ closeOverlays, liveScrollY });
  const { judged, pageTabId } = useReconcile(ownerId, effects);
  const matches = useMatches();
  const navigationType = useNavigationType();
  const declaration = readWorkspaceTabDeclaration(matches.map((match) => match.handle));
  const params = matches[matches.length - 1]?.params ?? {};
  useTabHistoryGuard(ownerId, liveScrollY, isSidebarTarget);

  const active = findTab(snapshot.state, snapshot.state.activeId);
  // The page shows once this mount has judged a location and `pageStays`
  // allows it: the URL is the active tab's, or the change will only rewrite
  // the tab the page belongs to, so the page keeps its focus and its text
  // while the tab takes the new URL. A route without a declaration (none
  // should exist; the router test fails on one) draws as is.
  const showPage =
    judged &&
    (declaration === null ||
      pageStays({
        state: snapshot.state,
        arrival: { url, declaration, params },
        pageTabId,
        sidebarLink: isSidebarTarget(url),
        navigationType,
      }));
  const empty = judged && declaration !== null && snapshot.state.activeId === null;
  useScrollKeeping(showPage, active, liveScrollY);
  usePendingFocus(effects, `${url} ${String(snapshot.state.activeId)} ${String(empty)}`);

  const actions = useTabActions({
    effects,
    snapshot,
    inStep: showPage,
    url,
    viewport,
    closeOverview,
  });
  useTabShortcuts(viewport, useShortcutHandlers(actions));
  const view = useTabView({
    snapshot,
    actions,
    overviewOpen,
    onOverviewOpenChange: setOverviewOpen,
    empty,
    onBackToDashboard: () => {
      void navigate(DASHBOARD_HREF);
    },
  });

  return { view, showPage };
}
