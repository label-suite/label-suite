/**
 * The task detail's URL state (task-detail-overview design D7; ui-design
 * §網址狀態; clarification Q17). The shell owns two parameters:
 *
 * - `tab`: one of the six tabs; a value outside them, or `overview` (the
 *   default), is dropped by replacing the history entry. Switching tabs
 *   pushes an entry, so the browser's Back returns to the previous tab.
 * - `ap_stage`: `official` or `r` plus a positive integer, kept under every
 *   tab; anything else is dropped by replacing. It is read only here.
 *
 * Every other parameter (each tab's filters, sort and page, and keys it does
 * not know) stays as it is and in place, for the tab that will own it. Two
 * exceptions: `section` belongs to the settings tab and is dropped under any
 * other tab, also when switching away (task-settings-edit design D13); and once
 * the roles are known and do not include the project leader,
 * `tab=member-management` is dropped with `mm_page`, `mm_limit` and `mm_sort`,
 * and the page is told once (S03). `task_id` is read, never written.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import type { TaskViewerDataRolesItem } from "@/api/generated/label-suite.schemas";

import { EXCEPTION_POOL_ID } from "@/lib/annotation-address";

import { withSection, type SettingsSection } from "./settings/use-settings-section";

/** The six tabs, in their fixed order (spec 03-03 §六個分頁 第 1 條). */
export const TASK_DETAIL_TABS = [
  "overview",
  "settings",
  "member-management",
  "annotation-progress",
  "annotation-results",
  "work-log",
] as const;

/** One of the six tabs. */
export type TaskDetailTab = (typeof TASK_DETAIL_TABS)[number];

/** The tab only a project leader sees. */
export const MEMBER_MANAGEMENT_TAB = "member-management" satisfies TaskDetailTab;

const TAB = "tab";
const STAGE = "ap_stage";
const TASK_ID = "task_id";
/** The settings tab's own parameter, kept only under that tab. */
const SECTION = "section";
const SETTINGS_TAB = "settings" satisfies TaskDetailTab;
/** Member management's own parameters, dropped with its tab on a reviewer's redirect. */
const MEMBER_LIST_PARAMS = ["mm_page", "mm_limit", "mm_sort"] as const;

/** `official`, or `r` plus a positive integer without a leading zero. */
const STAGE_VALUE = /^(?:official|r[1-9][0-9]*)$/;

function readTab(value: string | null): TaskDetailTab | null {
  return TASK_DETAIL_TABS.find((tab) => tab === value) ?? null;
}

/** True when the roles are known and are not a project leader's. */
function isNoLeader(roles: readonly TaskViewerDataRolesItem[] | null): boolean {
  return roles !== null && !roles.includes("project_leader");
}

/**
 * The query with the shell's two parameters tidied and everything else kept
 * in place; a new object, `search` is not changed.
 *
 * @param search The current query.
 * @param roles The caller's roles, or null while they are not known.
 */
export function tidyTaskDetailSearch(
  search: URLSearchParams,
  roles: readonly TaskViewerDataRolesItem[] | null,
): URLSearchParams {
  const tidy = new URLSearchParams(search);
  const tab = readTab(tidy.get(TAB));
  if (tidy.has(TAB) && (tab === null || tab === "overview")) tidy.delete(TAB);
  if (tab === MEMBER_MANAGEMENT_TAB && isNoLeader(roles)) {
    tidy.delete(TAB);
    for (const name of MEMBER_LIST_PARAMS) tidy.delete(name);
  }
  if (readTab(tidy.get(TAB)) !== SETTINGS_TAB) tidy.delete(SECTION);
  const stage = tidy.get(STAGE);
  if (stage !== null && !STAGE_VALUE.test(stage)) tidy.delete(STAGE);
  return tidy;
}

/** What only a project leader may open. */
export type LeaderPlace = "memberManagement" | "exceptionPool";

/** The anchor of the block where a task lists its exceptions. */
const POOL_HASH = `#${EXCEPTION_POOL_ID}`;

/** Options of {@link useTaskDetailParams}. */
export interface TaskDetailParamsOptions {
  /** The caller's roles from the task read, or null while they are not known. */
  roles: readonly TaskViewerDataRolesItem[] | null;
  /** Called once when a caller without the project leader role is sent back to the overview. */
  onReviewerRedirect: (from: LeaderPlace) => void;
}

/** What the page reads from and writes to the URL. */
export interface TaskDetailParams {
  /** The URL's `task_id`, or null when it names none. */
  taskId: string | null;
  /** The tab to show, after tidying. */
  tab: TaskDetailTab;
  /** A valid `ap_stage`, or null. */
  stage: string | null;
  /**
   * Switches to `tab`, the settings tab also to `section`, by pushing one
   * history entry; the overview drops `tab`.
   */
  selectTab: (tab: TaskDetailTab, section?: SettingsSection) => void;
  /** The address {@link selectTab} goes to with the same arguments, for a link's `href`. */
  tabHref: (tab: TaskDetailTab, section?: SettingsSection) => string;
}

/**
 * The query `search` with `tab` selected; the overview drops the parameter,
 * and every tab but settings drops `section`. Settings keeps the section in
 * the query unless it is given one.
 */
function withTab(search: string, tab: TaskDetailTab, section?: SettingsSection): URLSearchParams {
  const next = new URLSearchParams(search);
  if (tab === "overview") next.delete(TAB);
  else next.set(TAB, tab);
  if (tab !== SETTINGS_TAB) next.delete(SECTION);
  else if (section !== undefined) return withSection(next, section);
  return next;
}

/** What of a project leader's somebody else asked for; null for nothing. */
function refusedPlace(isPool: boolean, isMembers: boolean): LeaderPlace | null {
  if (isPool) return "exceptionPool";
  return isMembers ? "memberManagement" : null;
}

/** Reads and tidies the task detail's URL, and switches tabs. */
export function useTaskDetailParams({
  roles,
  onReviewerRedirect,
}: TaskDetailParamsOptions): TaskDetailParams {
  const [search, setSearch] = useSearchParams();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  // The block is not there for anybody else, so its address leads to the overview.
  const isPoolRefused = hash === POOL_HASH && isNoLeader(roles);
  const tidy = useMemo(() => {
    const kept = tidyTaskDetailSearch(search, roles);
    if (isPoolRefused) kept.delete(TAB);
    return kept;
  }, [search, roles, isPoolRefused]);
  const tidyText = tidy.toString();
  const isMembersRefused = search.get(TAB) === MEMBER_MANAGEMENT_TAB && !tidy.has(TAB);
  const refused = refusedPlace(isPoolRefused, isMembersRefused);
  const notifiedFor = useRef<string | null>(null);

  useEffect(() => {
    if (tidyText === search.toString() && !isPoolRefused) {
      // The page stays on screen: arriving at the same address again is told again.
      notifiedFor.current = null;
      return;
    }
    if (refused !== null && notifiedFor.current !== search.toString()) {
      notifiedFor.current = search.toString();
      onReviewerRedirect(refused);
    }
    // Tidying is no move: the place on the page the address names stays.
    void navigate({ search: tidyText, hash: isPoolRefused ? "" : hash }, { replace: true });
  }, [tidyText, search, hash, isPoolRefused, refused, navigate, onReviewerRedirect]);

  const selectTab = useCallback(
    (tab: TaskDetailTab, section?: SettingsSection) => {
      setSearch(withTab(tidyText, tab, section));
    },
    [tidyText, setSearch],
  );
  const tabHref = useCallback(
    (tab: TaskDetailTab, section?: SettingsSection) => {
      const query = withTab(tidyText, tab, section).toString();
      return query === "" ? pathname : `${pathname}?${query}`;
    },
    [tidyText, pathname],
  );

  const taskId = search.get(TASK_ID);
  return {
    taskId: taskId === null || taskId === "" ? null : taskId,
    tab: readTab(tidy.get(TAB)) ?? "overview",
    stage: tidy.get(STAGE),
    selectTab,
    tabHref,
  };
}
