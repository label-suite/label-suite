import { useId, type MouseEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { BrandBar } from "./brand-bar";
import { CollapseControl } from "./collapse-control";
import { SIDEBAR_PADDING, SIDEBAR_WIDTH } from "./dimensions";
import { ShellMain, ShellOverview } from "./shell-main";
import { ShortcutOverview } from "./shortcut-overview";
import { SidebarNav } from "./sidebar-nav";
import type {
  ShellNavClickHandler,
  ShellNavItem,
  ShellNotice,
  ShellShortcutGroup,
  ShellUser,
  ShellViewport,
  ShellWorkspaceTabs,
} from "./types";
import { UserSummary } from "./user-summary";
import { UtilityRow } from "./utility-row";

/** Props of {@link AppShell}. */
export interface AppShellProps {
  /** From 768px the left sidebar, below it the phone's top bar and bottom navigation. */
  viewport: ShellViewport;
  /** The remembered collapsed state; ignored on a phone, which never collapses. */
  collapsed: boolean;
  /** Collapses or expands the desktop sidebar (empty-space click or the collapse control). */
  onToggleCollapsed: () => void;
  /** The items in display order, already decided by role, with exactly one current. */
  navItems: readonly ShellNavItem[];
  /** Told about every sidebar link click, before the router follows it (used to block). */
  onNavClick?: ShellNavClickHandler;
  /** Where the brand link goes. */
  brandHref: string;
  /** Where the profile link goes. */
  profileHref: string;
  /** The signed-in person as the user area shows them. */
  user: ShellUser;
  /** Saved image bytes for the visible desktop user link. */
  avatar?: Blob;
  /** The shortcut groups usable on the current page. */
  shortcutGroups: readonly ShellShortcutGroup[];
  /** The shortcut overview is open. */
  shortcutsOpen: boolean;
  /** Opens or closes the shortcut overview. */
  onShortcutsOpenChange: (open: boolean) => void;
  /** The sign-out request is in flight; every sign-out button shows it. */
  signingOut: boolean;
  /** Starts signing out. */
  onSignOut: () => void;
  /** The workspace tabs (workspace-tabs task 3.2); without them the page is drawn alone. */
  workspaceTabs?: ShellWorkspaceTabs;
  /** The one notice on show, or null. */
  notice?: ShellNotice | null;
  /** The notice closed. */
  onNoticeDismiss?: () => void;
  /** The page. */
  children: ReactNode;
}

/** Props of {@link SidebarFooter}. */
interface SidebarFooterProps {
  /** The signed-in user's saved avatar when visible. */
  avatar?: Blob;
  /** The desktop sidebar is collapsed. */
  collapsed: boolean;
  /** The sidebar's id, which the collapse control names. */
  sidebarId: string;
  /** Collapses or expands the sidebar. */
  onToggleCollapsed: () => void;
  /** Opens the shortcut overview. */
  onOpenShortcuts: () => void;
  /** The signed-in person. */
  user: ShellUser;
  /** Where the profile link goes. */
  profileHref: string;
  /** The sign-out request is in flight. */
  signingOut: boolean;
  /** Starts signing out. */
  onSignOut: () => void;
}

/** The desktop sidebar's lower part: collapse control, tools and the user area. */
function SidebarFooter(props: SidebarFooterProps) {
  return (
    <>
      <CollapseControl
        collapsed={props.collapsed}
        sidebarId={props.sidebarId}
        onToggle={props.onToggleCollapsed}
      />
      <div className="flex flex-col gap-(--space-md) border-t border-border pt-(--space-lg)">
        <UtilityRow collapsed={props.collapsed} onOpenShortcuts={props.onOpenShortcuts} />
        <UserSummary
          avatar={props.avatar}
          user={props.user}
          profileHref={props.profileHref}
          collapsed={props.collapsed}
          signingOut={props.signingOut}
          onSignOut={props.onSignOut}
        />
      </div>
    </>
  );
}

/**
 * Controls a click on the sidebar's empty space must not collapse it through
 * (prototype sidebar.js:528); a disabled nav item is `role="link"` without an
 * href, and stays a control (sidebar-task-role-disable D5).
 */
const INTERACTIVE =
  'a, button, input, select, textarea, label, [contenteditable="true"], [role="button"], [role="link"]';

function noop(): void {
  // No notice host listener: nothing to do.
}

function isInteractive(target: EventTarget): boolean {
  return target instanceof Element && target.closest(INTERACTIVE) !== null;
}

/**
 * The signed-in shell (design/system App Shell; spec 07-01). It only draws:
 * every item, the current location, the user, the collapsed state and the
 * sign-out progress come through props (sidebar-nav design D1). From 768px it
 * is a sticky left sidebar (brand, items, collapse control, tools, user)
 * beside the page; a click on the sidebar's empty space toggles collapsing,
 * a click on any control does not. Below 768px it is a fixed top brand bar
 * and a fixed bottom navigation, with the page inset so neither covers it.
 */
export function AppShell(props: AppShellProps) {
  const { viewport, collapsed, onToggleCollapsed, navItems, onNavClick, user } = props;
  const desktop = viewport === "desktop";
  const isCollapsed = desktop && collapsed;
  const sidebarId = useId();

  const toggleOnEmptySpace = (event: MouseEvent<HTMLElement>) => {
    if (desktop && !isInteractive(event.target)) {
      onToggleCollapsed();
    }
  };

  return (
    <div className={cn("min-h-screen bg-background text-foreground", desktop && "flex")}>
      <header
        id={sidebarId}
        data-collapsed={isCollapsed}
        onClick={toggleOnEmptySpace}
        className={
          desktop
            ? cn(
                "sticky top-0 z-(--z-sticky) flex h-screen shrink-0 flex-col overflow-y-auto border-r border-border bg-card py-(--space-lg) transition-[width,padding] duration-(--dur-normal) ease-(--ease-standard) motion-reduce:transition-none motion-reduce:duration-0",
                isCollapsed ? SIDEBAR_WIDTH.collapsed : SIDEBAR_WIDTH.expanded,
                isCollapsed ? SIDEBAR_PADDING.collapsed : SIDEBAR_PADDING.expanded,
              )
            : undefined
        }
      >
        <BrandBar
          viewport={viewport}
          collapsed={isCollapsed}
          brandHref={props.brandHref}
          signingOut={props.signingOut}
          onSignOut={props.onSignOut}
          overviewTrigger={
            !desktop && props.workspaceTabs !== undefined ? (
              <ShellOverview viewport={viewport} tabs={props.workspaceTabs} />
            ) : null
          }
        />
        <SidebarNav
          items={navItems}
          viewport={viewport}
          collapsed={isCollapsed}
          onNavClick={onNavClick}
        />
        {desktop ? (
          <SidebarFooter
            avatar={props.avatar}
            collapsed={isCollapsed}
            sidebarId={sidebarId}
            onToggleCollapsed={onToggleCollapsed}
            onOpenShortcuts={() => {
              props.onShortcutsOpenChange(true);
            }}
            user={user}
            profileHref={props.profileHref}
            signingOut={props.signingOut}
            onSignOut={props.onSignOut}
          />
        ) : null}
      </header>
      <ShellMain
        viewport={viewport}
        collapsed={isCollapsed}
        workspaceTabs={props.workspaceTabs}
        notice={props.notice ?? null}
        onNoticeDismiss={props.onNoticeDismiss ?? noop}
      >
        {props.children}
      </ShellMain>
      <ShortcutOverview
        open={props.shortcutsOpen}
        onOpenChange={props.onShortcutsOpenChange}
        groups={props.shortcutGroups}
      />
    </div>
  );
}
