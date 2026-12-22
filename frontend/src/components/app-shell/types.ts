/**
 * What the signed-in shell's view layer is given (sidebar-nav design D1).
 * components/app-shell only draws: the items, the current location, the role
 * label, the user, the collapsed state and the sign-out progress all arrive
 * through props, decided by features/app-shell and assembled in src/app/.
 * Every `labelKey` and `titleKey` is a key of the `appShell` namespace, so the
 * view re-renders its own text when the language changes.
 */
import type { MouseEvent } from "react";

import type { ToastNotice } from "@/components/ui/toast";

/** The six top-level destinations; picks the icon of each item. */
export type NavKey =
  "dashboard" | "taskManagement" | "annotation" | "datasetAnalysis" | "systemAdmin" | "profile";

/** The two entries of the System Administration submenu. */
export type AdminSubKey = "userManagement" | "roleSettings";

/** Which layout to draw: from 768px the left sidebar, below it the two phone bars. */
export type ShellViewport = "desktop" | "mobile";

/** One entry of the System Administration submenu. */
export interface ShellSubNavItem {
  /** Which entry. */
  key: AdminSubKey;
  /** appShell key of the visible name. */
  labelKey: string;
  /** Where the link goes. */
  href: string;
  /** This entry is the page's current location. */
  current: boolean;
}

/** One top-level sidebar item. */
export interface ShellNavItem {
  /** Which destination; also picks the icon. */
  key: NavKey;
  /** appShell key of the visible name (the third item's name depends on task roles). */
  labelKey: string;
  /** Where a plain click goes, and what a new tab opens; never carries task data. */
  href: string;
  /** This item is the page's current location; exactly one item is, site-wide. */
  current: boolean;
  /** The submenu entries; only System Administration has them. */
  children?: readonly ShellSubNavItem[];
  /** A click on it is being checked before navigating; drawn as `aria-busy`. */
  busy?: boolean;
  /**
   * Set when the item is drawn disabled: shown in place but not a link, with
   * a hint on how to get in (07-01 §導覽項目與可見性 7–11); null or absent otherwise.
   */
  disabled?: ShellNavDisabled | null;
}

/** Why an item is drawn disabled. */
export interface ShellNavDisabled {
  /** appShell key of the hint sentence. */
  hintKey: string;
}

/** Called on every click of a sidebar link, before the router follows it. */
export type ShellNavClickHandler = (
  item: ShellNavItem | ShellSubNavItem,
  event: MouseEvent<HTMLAnchorElement>,
) => void;

/** One row of the shortcut overview. */
export interface ShellShortcut {
  /** The keys, shown as key caps in this order (e.g. `?`, `Esc`). */
  keys: readonly string[];
  /** appShell key of the action's name. */
  labelKey: string;
}

/** One group of the shortcut overview; only groups usable on the current page are passed. */
export interface ShellShortcutGroup {
  /** Stable id, e.g. `global`. */
  id: string;
  /** appShell key of the group's title. */
  titleKey: string;
  /** The group's rows. */
  shortcuts: readonly ShellShortcut[];
}

/** The signed-in person as the user summary shows them; nothing else about them. */
export interface ShellUser {
  /** Display name; may be empty, then the email is shown instead. */
  name: string;
  /** Email, shown only when the name is empty. */
  email: string;
  /** appShell key of the role label, resolved from task roles (e.g. `role.generalUser`). */
  roleLabelKey: string;
}

/** The four chip tones a page may declare; each maps to one token pair (workspace-tabs D2). */
export type ShellChipTone = "neutral" | "warning" | "primary" | "info";

/** One workspace tab as the view draws it; every text is already resolved. */
export interface ShellWorkspaceTab {
  /** Stable id; also builds the tab element's DOM id. */
  id: string;
  /** The plain-text title, "chip name" or the page name: hover title, row text, close name. */
  title: string;
  /** The kind chip, or null for a page without one. */
  chip: { text: string; tone: ShellChipTone } | null;
  /** The name after the chip (the page name when there is no chip); truncated on the tab. */
  name: string;
  /** The sidebar item whose icon the tab shows. */
  iconNavKey: NavKey;
}

/** How a close was asked for. */
export interface ShellTabCloseOptions {
  /** Focus was on that tab's own close button (a keyboard close). */
  closeButtonFocused: boolean;
  /** The tab strip, or a row of the overview menu. */
  source: "tab" | "overview";
}

/** The workspace tabs the shell draws, and what the user can do with them. */
export interface ShellWorkspaceTabs {
  /** Open tabs, left to right. */
  tabs: readonly ShellWorkspaceTab[];
  /** The active tab, or null when none is open. */
  activeId: string | null;
  /** The recently closed list is not empty. */
  canReopen: boolean;
  /** Switch to a tab. */
  onActivate: (id: string) => void;
  /** Close a tab (the closing rules decide whether a confirmation comes first). */
  onClose: (id: string, options: ShellTabCloseOptions) => void;
  /** Reopen the most recently closed tab. */
  onReopen: () => void;
  /** Close every tab without unsaved changes. */
  onCloseAll: () => void;
  /** The overview menu is open. */
  overviewOpen: boolean;
  /** Open or close the overview menu. */
  onOverviewOpenChange: (open: boolean) => void;
  /** Whether the overview filter keeps tab `id` for `query` (decided by features/app-shell). */
  matchesFilter: (query: string, id: string) => boolean;
  /** No tab is open: the content area shows the empty state instead of the page. */
  empty: boolean;
  /** The empty state's way back. */
  onBackToDashboard: () => void;
}

/** The one notice the shell shows (UXC-07: one per page, a new key replaces the old). */
export type ShellNotice = ToastNotice & {
  /** A new key per notice. */
  key: number;
};
