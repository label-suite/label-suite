import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Outlet, useMatches, useSearchParams } from "react-router";

import { AppShell } from "@/components/app-shell/app-shell";
import {
  dismissToast,
  shortcutGroupsFor,
  useShellViewport,
  useShortcutOverviewKey,
  useSidebarCollapsed,
  useNoticePlacement,
  useToast,
} from "@/features/app-shell";
import { useSessionState, useSignOut } from "@/features/auth";
import { avatarOwnerKey, useSavedAvatar } from "@/features/account-profile";
import { DASHBOARD_HREF, PROFILE_HREF } from "@/lib/route-paths";

import { AccountBoundary } from "./account-boundary";
import { useSessionCheckOnArrival } from "./session-check";
import { useSidebarNav } from "./use-sidebar-nav";
import { useTabCacheRelease } from "./workspace-tabs/use-tab-cache-release";
import { useWorkspaceTabs } from "./workspace-tabs/use-workspace-tabs";

/**
 * The signed-in shell's composition layer (sidebar-nav design D1): the only
 * place where features/auth (the session and signing out) and
 * features/app-shell (the navigation rules and state) meet. It hands the
 * result to components/app-shell, which only draws, and draws the page in
 * its Outlet. It sits under RequireAuthRoute, so a session is known here.
 * It also wires the workspace tabs (workspace-tabs task 3.2) and hosts the
 * shell's single notice (design D11).
 */
function AccountShell() {
  const session = useSessionState();
  const { refetch } = session;
  const { signOut, signingOut } = useSignOut();
  const viewport = useShellViewport();
  const { collapsed, toggle } = useSidebarCollapsed(viewport);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const handles = useMatches().map((match) => match.handle);
  const [search] = useSearchParams();
  const toast = useToast();
  const place = useNoticePlacement();
  const notice = toast === null || place === null ? toast : { ...toast, placement: place };

  // While this runs, the previous answer keeps the sidebar as it was (D6).
  const refetchSession = useCallback(() => {
    void refetch({ cancelRefetch: false });
  }, [refetch]);
  useSessionCheckOnArrival(refetchSession);

  const openShortcuts = useCallback(() => {
    setShortcutsOpen(true);
  }, []);
  const closeShortcuts = useCallback(() => {
    setShortcutsOpen(false);
  }, []);
  useShortcutOverviewKey(viewport, openShortcuts);

  const signedInUser = session.data?.kind === "signedIn" ? session.data.user : null;
  const owner = signedInUser?.id;
  const client = useQueryClient();
  const avatar = useSavedAvatar(
    owner,
    viewport === "desktop" && !collapsed ? signedInUser?.avatarUrl : null,
  );
  useEffect(
    () => () => {
      if (owner) client.removeQueries({ queryKey: avatarOwnerKey(owner) });
    },
    [client, owner],
  );
  const tabs = useWorkspaceTabs(signedInUser?.id ?? null, viewport, closeShortcuts);
  useTabCacheRelease();
  const { model, onNavClick } = useSidebarNav(signedInUser?.role ?? "user", handles);

  if (signedInUser === null) {
    // The guard above redirects a signed-out session on this same render.
    return null;
  }

  return (
    <AppShell
      viewport={viewport}
      collapsed={collapsed}
      onToggleCollapsed={toggle}
      navItems={model.items}
      onNavClick={onNavClick}
      brandHref={DASHBOARD_HREF}
      profileHref={PROFILE_HREF}
      avatar={avatar}
      user={{
        name: signedInUser.name,
        email: signedInUser.email,
        roleLabelKey: model.roleLabelKey,
      }}
      shortcutGroups={shortcutGroupsFor(handles, search)}
      shortcutsOpen={shortcutsOpen}
      onShortcutsOpenChange={setShortcutsOpen}
      signingOut={signingOut}
      onSignOut={signOut}
      workspaceTabs={tabs.view}
      notice={notice}
      onNoticeDismiss={dismissToast}
    >
      {/*
       * Not drawn while the tabs and the URL are out of step (design D3). The
       * key gives every tab its own page: two tabs may share one route, and a
       * page's state must not follow the user from one to the other
       * (workspace-tab-content design D1).
       */}
      {tabs.showPage ? <Outlet key={`${signedInUser.id} ${String(tabs.view.activeId)}`} /> : null}
    </AppShell>
  );
}

/** The signed-in shell, page included, which starts anew for another account ({@link AccountBoundary}). */
export function AppShellLayout() {
  return (
    <AccountBoundary>
      <AccountShell />
    </AccountBoundary>
  );
}
