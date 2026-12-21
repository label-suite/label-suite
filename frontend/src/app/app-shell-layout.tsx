import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Outlet, useLocation, useMatches, useNavigate } from "react-router";

import { AppShell } from "@/components/app-shell/app-shell";
import type { ShellNavClickHandler } from "@/components/app-shell/types";
import {
  NO_TASK_ROLE,
  blockedNoticeState,
  dismissToast,
  buildSidebarNav,
  readRouteDeclaration,
  shortcutGroupsFor,
  useShellViewport,
  useShortcutOverviewKey,
  useSidebarCollapsed,
  useTaskRoleSource,
  useToast,
  type SidebarNavInput,
  type SidebarNavModel,
} from "@/features/app-shell";
import { useSessionState, useSignOut } from "@/features/auth";
import { avatarOwnerKey, useSavedAvatar } from "@/features/account-profile";
import { DASHBOARD_HREF, PROFILE_HREF } from "@/lib/route-paths";

import { useSessionCheckOnArrival } from "./session-check";
import { useTabCacheRelease } from "./workspace-tabs/use-tab-cache-release";
import { noteSidebarLink, useWorkspaceTabs } from "./workspace-tabs/use-workspace-tabs";

/** A plain left click: modified and middle clicks are the browser's (new tab, new window). */
function isPlainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * Turns a plain click on a blocked item into a trip to its landing page with
 * the explanation in router state (design D5); replaces the entry when the
 * page is already the landing page, so history does not pile up. Every plain
 * click also tells the tab layer a sidebar link is being followed, so it
 * opens or switches by the identity rule even on the active tab's path.
 */
function useBlockedClick(clickModel: SidebarNavModel): ShellNavClickHandler {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  return useCallback(
    (item, event) => {
      const block = clickModel.items.find((entry) => entry.key === item.key)?.blocked ?? null;
      if (!isPlainClick(event)) {
        return;
      }
      if (block === null) {
        noteSidebarLink(item.href);
        return;
      }
      event.preventDefault();
      noteSidebarLink(block.landing);
      void navigate(block.landing, {
        state: blockedNoticeState(block.kind),
        replace: pathname === block.landing,
      });
    },
    [clickModel, navigate, pathname],
  );
}

/** The sidebar's model and its click handler, from the task-role source and the route. */
function useSidebarNav(
  systemRole: SidebarNavInput["systemRole"],
  handles: readonly unknown[],
): { model: SidebarNavModel; onNavClick: ShellNavClickHandler } {
  const taskRoleSource = useTaskRoleSource();
  const navInput: SidebarNavInput = {
    systemRole,
    // Until the source has answered, the sidebar reads as holding no task role (dashboard-shell D2).
    taskRoles: taskRoleSource.status === "ready" ? taskRoleSource.answer : NO_TASK_ROLE,
    // ... but draws nothing disabled on that guess (clarification Q7).
    taskRolesStatus: taskRoleSource.status,
    route: readRouteDeclaration(handles),
  };
  // The view still draws every item as a link, so a click is decided as on an
  // item drawn clickable, from the roles shown; a loading or failed source
  // blocks nothing (07-01-S14, Q7).
  const onNavClick = useBlockedClick(
    buildSidebarNav({
      ...navInput,
      taskRolesStatus: "loading",
      clickTimeHeldRoles:
        taskRoleSource.status === "ready" ? taskRoleSource.answer.heldRoles : undefined,
    }),
  );
  return { model: buildSidebarNav(navInput), onNavClick };
}

/**
 * The signed-in shell's composition layer (sidebar-nav design D1): the only
 * place where features/auth (the session and signing out) and
 * features/app-shell (the navigation rules and state) meet. It hands the
 * result to components/app-shell, which only draws, and draws the page in
 * its Outlet. It sits under RequireAuthRoute, so a session is known here.
 * It also wires the workspace tabs (workspace-tabs task 3.2) and hosts the
 * shell's single notice (design D11).
 */
export function AppShellLayout() {
  const session = useSessionState();
  const { refetch } = session;
  const { signOut, signingOut } = useSignOut();
  const viewport = useShellViewport();
  const { collapsed, toggle } = useSidebarCollapsed(viewport);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const handles = useMatches().map((match) => match.handle);
  const notice = useToast();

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
      shortcutGroups={shortcutGroupsFor(handles)}
      shortcutsOpen={shortcutsOpen}
      onShortcutsOpenChange={setShortcutsOpen}
      signingOut={signingOut}
      onSignOut={signOut}
      workspaceTabs={tabs.view}
      notice={notice}
      onNoticeDismiss={dismissToast}
    >
      {/* Not drawn while the tabs and the URL are out of step (design D3). */}
      {tabs.showPage ? <Outlet key={signedInUser.id} /> : null}
    </AppShell>
  );
}
