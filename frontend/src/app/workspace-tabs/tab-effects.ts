/**
 * The side effects of a tab operation, shared by the location reconciliation
 * and the user's actions (workspace-tabs design D3, D6, D7, D11): committing
 * the state, the tab layer's own replace navigation (remembered so the next
 * location change is recognised as ours), the focus target and the notice.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";

import {
  WORKSPACE_TABS_EMPTY_TITLE_ID,
  WORKSPACE_TAB_OVERVIEW_TRIGGER_ID,
  workspaceTabDomId,
} from "@/components/app-shell/workspace-tab-ids";
import {
  TAB_CAP,
  clearFresh,
  commitWorkspaceTabs,
  getWorkspaceTabsSnapshot,
  rememberScroll,
  showToast,
  type FocusTarget,
  type ModelContext,
  type TabNotice,
  type WorkspaceTabsState,
} from "@/features/app-shell";

/** Where focus goes: a model target, or the overview trigger (phone, design D6). */
export type ShellFocusTarget = FocusTarget | { type: "overviewTrigger" };

/** A notice of the tab layer: a tab rule's, close all's, or another account's arrival. */
export type ShellNotice = TabNotice | "closeAllSkipped" | "accountChanged";

/** A fresh model context: now, and random tab ids. */
export function modelContext(): ModelContext {
  return { now: Date.now(), createId: () => crypto.randomUUID() };
}

function elementFor(target: ShellFocusTarget): HTMLElement | null {
  switch (target.type) {
    case "tab":
      return document.getElementById(workspaceTabDomId(target.tabId));
    case "emptyTitle":
      return document.getElementById(WORKSPACE_TABS_EMPTY_TITLE_ID);
    case "overviewTrigger":
      return document.getElementById(WORKSPACE_TAB_OVERVIEW_TRIGGER_ID);
    case "none":
      return null;
  }
}

/** What {@link useTabEffects} needs from the layout. */
export interface TabEffectsOptions {
  /** Closes the overview menu and any shell dialog before a notice shows (UXC-07). */
  closeOverlays: () => void;
  /**
   * The active page's last scroll position, kept while it is on screen. By the
   * time a location change is judged the old page is gone and the browser has
   * clamped window.scrollY, so the tab being left is recorded from this.
   */
  liveScrollY: { current: number };
}

/** The effect helpers. */
export interface TabEffects {
  /** The URL the tab layer itself navigated to last; consumed by the next judgement. */
  expectedUrl: { current: string | null };
  /** Commits `next`; a tab being left keeps its scroll and is no longer just opened. */
  commit: (next: WorkspaceTabsState) => void;
  /** Replace-navigates to `url` as the tab layer. */
  go: (url: string | null) => void;
  /** Moves focus to `target` once it is on screen. */
  focus: (target: ShellFocusTarget) => void;
  /** Shows a tab notice; `count` is close all's skipped count. */
  notify: (notice: ShellNotice, count?: number) => void;
  /** The focus target not yet applied, or null. */
  pendingFocus: ShellFocusTarget | null;
  /** Forgets the pending focus target once applied. */
  clearFocus: () => void;
}

/**
 * Applies the pending focus target in a layout effect (design D6). It runs
 * again whenever `tick` changes, so a target that is not on screen yet (a tab
 * after its navigation, the empty-state title) is focused once it appears.
 */
export function usePendingFocus(effects: TabEffects, tick: string): void {
  const { pendingFocus, clearFocus } = effects;
  useLayoutEffect(() => {
    if (pendingFocus === null) return;
    if (pendingFocus.type === "none") {
      clearFocus();
      return;
    }
    const element = elementFor(pendingFocus);
    if (element === null) return;
    element.focus();
    clearFocus();
  }, [pendingFocus, clearFocus, tick]);
}

/** The effect helpers; usePendingFocus applies the focus target. */
export function useTabEffects({ closeOverlays, liveScrollY }: TabEffectsOptions): TabEffects {
  const navigate = useNavigate();
  const { t } = useTranslation("appShell");
  const expectedUrl = useRef<string | null>(null);
  const [pendingFocus, setPendingFocus] = useState<ShellFocusTarget | null>(null);

  const clearFocus = useCallback(() => {
    setPendingFocus(null);
  }, []);

  const commit = useCallback(
    (next: WorkspaceTabsState) => {
      const { state } = getWorkspaceTabsSnapshot();
      const leaving = state.activeId;
      const left =
        leaving !== null && next.activeId !== leaving
          ? clearFresh(rememberScroll(next, leaving, liveScrollY.current), leaving)
          : next;
      if (left !== state) commitWorkspaceTabs(left);
    },
    [liveScrollY],
  );

  const go = useCallback(
    (url: string | null) => {
      if (url === null) return;
      expectedUrl.current = url;
      void navigate(url, { replace: true });
    },
    [navigate],
  );

  const notify = useCallback(
    (notice: ShellNotice, count = 0) => {
      closeOverlays();
      if (notice === "accountChanged") {
        showToast({ variant: "warning", message: t("accountChanged") });
        return;
      }
      if (notice === "capBlocked") {
        showToast({
          variant: "warning",
          message: t("workspaceTabs.notice.capBlocked", { cap: TAB_CAP }),
        });
      } else if (notice === "switchedToExisting") {
        showToast({ variant: "info", message: t("workspaceTabs.notice.switchedToExisting") });
      } else {
        showToast({
          variant: "info",
          message: t("workspaceTabs.notice.closeAllSkipped", { count }),
        });
      }
    },
    [closeOverlays, t],
  );

  return useMemo(
    () => ({ expectedUrl, commit, go, focus: setPendingFocus, notify, pendingFocus, clearFocus }),
    [commit, go, notify, pendingFocus, clearFocus],
  );
}
