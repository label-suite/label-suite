/**
 * What the user does with the tabs (workspace-tabs design D4, D6): switch,
 * close (with the page's own confirmation for unsaved changes, switching to
 * an inactive tab first), close all and reopen. Every result goes through
 * the shared effects: commit, replace navigation, focus and notice.
 */
import { useCallback, useEffect, useRef } from "react";

import type { ShellTabCloseOptions, ShellViewport } from "@/components/app-shell/types";
import {
  activateTab,
  closeAfterConfirm,
  closeAll,
  closeTab,
  getWorkspaceTabsSnapshot,
  reopenTab,
  requestClose,
  subscribeWorkspaceTabs,
  unsavedConfirmFor,
  type CloseResult,
  type UnsavedConfirm,
  type WorkspaceTabsSnapshot,
} from "@/features/app-shell";

import { modelContext, type ShellFocusTarget, type TabEffects } from "./tab-effects";

/** What {@link useTabActions} reads. */
export interface TabActionsOptions {
  /** The shared effects. */
  effects: TabEffects;
  /** The store snapshot, so a pending close hears of the page's confirmation. */
  snapshot: WorkspaceTabsSnapshot;
  /** The page on screen is the active tab's page. */
  inStep: boolean;
  /** The current path and query; a change drops the close being asked about. */
  url: string;
  /** Which layout; decides where focus goes after a menu action. */
  viewport: ShellViewport;
  /** Closes the overview menu. */
  closeOverview: () => void;
}

/** The handlers the view calls. */
export interface TabActions {
  /** Switches to a tab; `fromOverview` moves focus by design D6. */
  activate: (id: string, fromOverview: boolean) => void;
  /** Closes a tab by the closing rules. */
  close: (id: string, options: ShellTabCloseOptions) => void;
  /** Closes every tab without unsaved changes. */
  closeAllTabs: () => void;
  /** Reopens the most recently closed tab. */
  reopen: () => void;
  /** A page's confirmation is open: the tab keys stay out of its way. */
  busy: () => boolean;
}

/** An inactive unsaved tab the shell switched to, waiting for its page to ask. */
interface PendingClose {
  /** The tab to close. */
  tabId: string;
  /** Its address when the close was asked for: the content the close is about. */
  url: string;
  /** The tab to go back to after confirming. */
  returnToId: string | null;
}

/**
 * Calls a page's confirmation, settling as cancelled if the page goes away
 * before answering, so the close flow is never left waiting: when no
 * confirmation is registered for the tab any more, or when `cancel` is
 * called: the page left the screen, even if a new instance of it then
 * registered again, or it stayed and its address changed, as after Back.
 */
function askWhileRegistered(
  tabId: string,
  confirm: UnsavedConfirm,
  onCancelReady: (cancel: () => void) => void,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const settle = (answer: boolean) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      resolve(answer);
    };
    const unsubscribe = subscribeWorkspaceTabs(() => {
      // Checked a moment later: StrictMode unregisters and registers again in
      // the same commit while the page (and its open dialog) stays mounted.
      queueMicrotask(() => {
        if (unsavedConfirmFor(tabId) === undefined) settle(false);
      });
    });
    onCancelReady(() => {
      settle(false);
    });
    confirm().then(settle, () => {
      settle(false);
    });
  });
}

/** What {@link useCloseFlow} hands back. */
interface CloseFlow {
  /** Commits a finished close, navigates, and moves focus when asked. */
  finish: (result: CloseResult, moveFocus: boolean) => void;
  /** Asks tab `tabId`'s page, then closes it (and goes back when `viaPending`). */
  confirmThenClose: (
    tabId: string,
    returnToId: string | null,
    viaPending: boolean,
  ) => Promise<void>;
  /** The inactive unsaved tab being switched to, or null. */
  pending: { current: PendingClose | null };
  /** A confirmation dialog is open: further closes are ignored. */
  confirming: { current: boolean };
}

/**
 * The close flow of design D4: ask the page's own confirmation (never a
 * second dialog), and for an inactive unsaved tab wait until its page is on
 * screen, then ask it, or close it at once when it shows the blocked screen.
 * A page that registered no confirmation is never closed.
 */
function useCloseFlow(
  effects: TabEffects,
  snapshot: WorkspaceTabsSnapshot,
  inStep: boolean,
  url: string,
): CloseFlow {
  const pending = useRef<PendingClose | null>(null);
  const confirming = useRef(false);
  const cancelAsk = useRef<(() => void) | null>(null);

  const finish = useCallback(
    (result: CloseResult, moveFocus: boolean) => {
      effects.commit(result.state);
      effects.go(result.navigateTo);
      if (moveFocus) effects.focus(result.focus);
    },
    [effects],
  );

  const confirmThenClose = useCallback(
    async (tabId: string, returnToId: string | null, viaPending: boolean) => {
      const confirm = unsavedConfirmFor(tabId);
      if (confirm === undefined || confirming.current) return;
      confirming.current = true;
      const ok = await askWhileRegistered(tabId, confirm, (cancel) => {
        cancelAsk.current = cancel;
      });
      cancelAsk.current = null;
      confirming.current = false;
      if (!ok) return;
      const { state } = getWorkspaceTabsSnapshot();
      finish(
        viaPending
          ? closeAfterConfirm(state, tabId, returnToId, modelContext())
          : closeTab(state, tabId, modelContext()),
        true,
      );
    },
    [finish],
  );

  // StrictMode never takes the page off screen, so leaving it always cancels.
  useEffect(() => {
    if (!inStep) cancelAsk.current?.();
  }, [inStep]);

  // The page may stay while its content changes: the user was asked about the
  // content that is gone, so the answer must not close what is there now
  // (workspace-tab-content design D6). Kept before the effect that asks, which
  // runs on the same change when the shell switched to the tab first.
  useEffect(() => {
    cancelAsk.current?.();
  }, [url]);

  useEffect(() => {
    const waiting = pending.current;
    if (waiting === null || !inStep) return;
    if (snapshot.state.activeId !== waiting.tabId || url !== waiting.url) {
      // The user went elsewhere, or to other content of the same tab, before
      // the page could ask: the close is dropped.
      pending.current = null;
      return;
    }
    if (snapshot.state.blockedIds.includes(waiting.tabId)) {
      pending.current = null;
      finish(
        closeAfterConfirm(snapshot.state, waiting.tabId, waiting.returnToId, modelContext()),
        true,
      );
    } else if (unsavedConfirmFor(waiting.tabId) !== undefined) {
      pending.current = null;
      void confirmThenClose(waiting.tabId, waiting.returnToId, true);
    }
  }, [snapshot, inStep, url, finish, confirmThenClose]);

  return { finish, confirmThenClose, pending, confirming };
}

export function useTabActions(options: TabActionsOptions): TabActions {
  const { effects, snapshot, inStep, url, viewport, closeOverview } = options;
  const { finish, confirmThenClose, pending, confirming } = useCloseFlow(
    effects,
    snapshot,
    inStep,
    url,
  );
  const menuFocus = useCallback(
    (target: ShellFocusTarget): ShellFocusTarget =>
      viewport === "desktop" || target.type === "emptyTitle" ? target : { type: "overviewTrigger" },
    [viewport],
  );

  const close = useCallback(
    (id: string, closeOptions: ShellTabCloseOptions) => {
      if (confirming.current || pending.current !== null) return;
      const fromOverview = closeOptions.source === "overview";
      const { state } = getWorkspaceTabsSnapshot();
      const request = requestClose(state, id, modelContext(), {
        closeButtonFocused: closeOptions.closeButtonFocused,
      });
      if (request.type === "closed") {
        // In the menu, the menu itself moves focus to the next row (design D6).
        finish(request, !fromOverview);
        return;
      }
      if (request.type === "ignored") return;
      if (fromOverview) closeOverview();
      if (request.type === "confirm") {
        void confirmThenClose(id, null, false);
        return;
      }
      pending.current = {
        tabId: request.tabId,
        url: request.navigateTo,
        returnToId: request.returnToId,
      };
      effects.commit(request.state);
      effects.go(request.navigateTo);
    },
    [closeOverview, confirmThenClose, effects, finish, pending, confirming],
  );

  const activate = useCallback(
    (id: string, fromOverview: boolean) => {
      const result = activateTab(getWorkspaceTabsSnapshot().state, id, Date.now());
      effects.commit(result.state);
      effects.go(result.navigateTo);
      if (fromOverview) effects.focus(menuFocus({ type: "tab", tabId: id }));
    },
    [effects, menuFocus],
  );

  const closeAllTabs = useCallback(() => {
    const result = closeAll(getWorkspaceTabsSnapshot().state, modelContext());
    closeOverview();
    effects.commit(result.state);
    effects.go(result.navigateTo);
    effects.focus(menuFocus(result.focus));
    if (result.skipped > 0) effects.notify("closeAllSkipped", result.skipped);
  }, [closeOverview, effects, menuFocus]);

  const reopen = useCallback(() => {
    const { state, singleTab } = getWorkspaceTabsSnapshot();
    const result = reopenTab(state, modelContext(), { singleTab });
    if (result.type === "empty") return;
    closeOverview();
    effects.commit(result.state);
    effects.go(result.navigateTo);
    if (result.type === "blocked") {
      effects.notify("capBlocked");
      return;
    }
    effects.focus(menuFocus(result.focus));
  }, [closeOverview, effects, menuFocus]);

  const busy = useCallback(() => confirming.current, [confirming]);

  return { activate, close, closeAllTabs, reopen, busy };
}
