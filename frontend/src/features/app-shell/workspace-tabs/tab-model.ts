/**
 * The workspace-tab model (workspace-tabs design D1, D2): what one tab and one
 * recently closed entry hold, the whole state, and the display snapshot taken
 * from a route's declaration. A tab keeps the snapshot, not the route,
 * because an inactive tab is not mounted and has no `handle` to read.
 */
import type { NavKey } from "@/components/app-shell/types";

import type {
  ChipRule,
  ChipTone,
  ChipValue,
  IdentityRule,
  WorkspaceTabDeclaration,
} from "./declaration";

/** At most this many tabs (spec 07-02 §數量上限與淘汰). */
export const TAB_CAP = 8;

/** At most this many recently closed entries; the oldest is dropped. */
export const RECENTLY_CLOSED_CAP = 10;

/** A page without a chip: only its page name. */
export interface PageNameTitle {
  /** Translation key of the page name. */
  pageNameKey: string;
}

/** A page with a chip, resolved from the URL. */
export interface ChipTitleSnapshot {
  /** Translation key of the chip. */
  chipKey: string;
  /** Its interpolation values (the dry run's round). */
  chipValues: Record<string, string>;
  /** Which of the four tones it is drawn in. */
  chipTone: ChipTone;
  /** Translation key of the page kind's name, for the overview filter. */
  kindNameKey: string;
}

/** The display and rule settings a tab keeps from its declaration. */
export interface TabDisplay {
  /** The page kind. */
  kind: string;
  /** The page name, or the chip resolved from the URL. */
  title: PageNameTitle | ChipTitleSnapshot;
  /** The sidebar item whose icon the tab shows. */
  iconNavKey: NavKey;
  /** How the tab is deduplicated. */
  identity: IdentityRule;
  /** Whether its page reports unsaved changes. */
  reportsUnsaved: boolean;
}

/**
 * The task name a page reported, or null when none was. A task has one name
 * whatever the interface language (task-detail-overview design D3).
 */
export type TaskName = string | null;

/** One open tab. */
export interface WorkspaceTab {
  /** Stable id within this browser tab. */
  id: string;
  /** Path and query, always a same-site path. */
  url: string;
  /** Display and rule settings from the declaration. */
  display: TabDisplay;
  /** The last task name its page reported. */
  taskName: TaskName;
  /** The task id from the URL, the last step of the name fallback. */
  taskId: string | null;
  /** When it last became active (ms). */
  lastActiveAt: number;
  /** Whether its page reported unsaved changes. */
  unsaved: boolean;
  /** Window scroll position remembered when it was left. */
  scrollY: number;
}

/** One recently closed entry. */
export interface ClosedTab {
  /** Path and query. */
  url: string;
  /** Display and rule settings from the declaration. */
  display: TabDisplay;
  /** The last task name its page reported. */
  taskName: TaskName;
  /** The task id from the URL. */
  taskId: string | null;
}

/** Everything the tab layer holds for one browser tab. */
export interface WorkspaceTabsState {
  /** Open tabs, left to right. */
  tabs: readonly WorkspaceTab[];
  /** The active tab, or null (the empty state, or nothing judged yet). */
  activeId: string | null;
  /** Recently closed entries, most recent first, at most ten. */
  recentlyClosed: readonly ClosedTab[];
  /**
   * Tabs whose page now shows the blocked screen (design D4): closable by the
   * user without confirmation. Runtime only; never stored.
   */
  blockedIds: readonly string[];
  /**
   * Tabs this arrival just opened, whose page has not yet had a final result
   * and which the user has not left since (profile-permission-narrowing design
   * D11; workspace-tab-content design D5): the page may drop such a tab with
   * `removeTab` when it cannot be entered. Runtime only; never stored.
   */
  freshIds: readonly string[];
}

/** Where focus goes after an operation (design D6). */
export type FocusTarget =
  { type: "tab"; tabId: string } | { type: "emptyTitle" } | { type: "none" };

/** The clock and the id source the model functions use, injected so tests control them. */
export interface ModelContext {
  /** Now, in ms. */
  now: number;
  /** A fresh tab id. */
  createId: () => string;
}

/** No tabs, nothing active, nothing closed. */
export const emptyWorkspaceTabs: WorkspaceTabsState = {
  tabs: [],
  activeId: null,
  recentlyClosed: [],
  blockedIds: [],
  freshIds: [],
};

/** The query parameters of a same-site URL. */
export function queryOf(url: string): URLSearchParams {
  const index = url.indexOf("?");
  return new URLSearchParams(index === -1 ? "" : url.slice(index + 1));
}

/** Digits of a positive integer without a leading zero. */
const POSITIVE_INTEGER = /^[1-9][0-9]*$/;

/**
 * The chip `rule` picks for `value` and the interpolation it adds: a listed
 * full value first, then the numbered rule, then the fallback.
 */
function pickChip(
  rule: ChipRule,
  value: string | null,
): { chip: ChipValue; values: Record<string, string> } {
  if (value === null) return { chip: rule.fallback, values: {} };
  const listed = rule.values[value];
  if (listed !== undefined) return { chip: listed, values: {} };
  const { numbered } = rule;
  if (numbered !== undefined && value.startsWith(numbered.prefix)) {
    const number = value.slice(numbered.prefix.length);
    if (POSITIVE_INTEGER.test(number)) {
      return { chip: numbered.chip, values: { [numbered.name]: number } };
    }
  }
  return { chip: rule.fallback, values: {} };
}

/** The display snapshot of `declaration` at `url`; the chip is picked from the query. */
export function displayFor(declaration: WorkspaceTabDeclaration, url: string): TabDisplay {
  const { title } = declaration;
  const base = {
    kind: declaration.kind,
    iconNavKey: declaration.iconNavKey,
    identity: declaration.identity,
    reportsUnsaved: declaration.reportsUnsaved,
  };
  if (typeof title === "string") return { ...base, title: { pageNameKey: title } };
  const query = queryOf(url);
  const picked = pickChip(title.chip, query.get(title.chip.param));
  const chip = picked.chip;
  const chipValues = {
    ...Object.fromEntries(
      Object.entries(title.chip.interpolate ?? {}).map(([name, param]) => [
        name,
        query.get(param) ?? "",
      ]),
    ),
    ...picked.values,
  };
  return {
    ...base,
    title: { chipKey: chip.key, chipValues, chipTone: chip.tone, kindNameKey: title.kindNameKey },
  };
}

/**
 * The task id named by the declaration's `taskIdParam`, or null: a string
 * names a route parameter in `params`, `{ query }` a query parameter of `url`.
 */
export function taskIdFor(
  declaration: WorkspaceTabDeclaration,
  params: Readonly<Record<string, string | undefined>>,
  url: string,
): string | null {
  const source = declaration.taskIdParam;
  if (source === undefined) return null;
  const value = typeof source === "string" ? params[source] : queryOf(url).get(source.query);
  return value === undefined || value === null || value === "" ? null : value;
}

/** The tab with `id`, or undefined. */
export function findTab(state: WorkspaceTabsState, id: string | null): WorkspaceTab | undefined {
  return id === null ? undefined : state.tabs.find((each) => each.id === id);
}

/** `state` with `id` active and stamped as last active now. */
export function withActive(state: WorkspaceTabsState, id: string, now: number): WorkspaceTabsState {
  return {
    ...state,
    activeId: id,
    tabs: state.tabs.map((each) => (each.id === id ? { ...each, lastActiveAt: now } : each)),
  };
}

/** The recently closed entry of `tab`. */
export function toClosed(tab: WorkspaceTab): ClosedTab {
  return { url: tab.url, display: tab.display, taskName: tab.taskName, taskId: tab.taskId };
}

/** `entries` pushed onto the recently closed list in order (the last pushed is most recent). */
export function pushClosed(
  state: WorkspaceTabsState,
  entries: readonly ClosedTab[],
): WorkspaceTabsState {
  const recentlyClosed = [...[...entries].reverse(), ...state.recentlyClosed].slice(
    0,
    RECENTLY_CLOSED_CAP,
  );
  return { ...state, recentlyClosed };
}

/** `state` with tab `id` marked as freshly opened. */
export function withFresh(state: WorkspaceTabsState, id: string): WorkspaceTabsState {
  if (state.freshIds.includes(id)) return state;
  return { ...state, freshIds: [...state.freshIds, id] };
}

/** `state` without the tabs in `ids` (and their blocked and fresh marks). */
export function withoutTabs(state: WorkspaceTabsState, ids: readonly string[]): WorkspaceTabsState {
  return {
    ...state,
    tabs: state.tabs.filter((each) => !ids.includes(each.id)),
    blockedIds: state.blockedIds.filter((id) => !ids.includes(id)),
    freshIds: state.freshIds.filter((id) => !ids.includes(id)),
  };
}
