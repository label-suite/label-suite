/**
 * Test helper for the tab model's unit tests: declarations made up in the
 * test (no production route), and builders for tabs and states. Only the
 * tests beside it import this file; it never reaches the bundle.
 */
import type { WorkspaceTabDeclaration } from "./declaration";
import {
  displayFor,
  type ClosedTab,
  type ModelContext,
  type WorkspaceTab,
  type WorkspaceTabsState,
} from "./tab-model";
import type { Arrival } from "./open-tab";

/** A page with no chip, one tab per view state. */
export const PLAIN: WorkspaceTabDeclaration = {
  kind: "plain",
  title: "devTabFixtures:pageName.plain",
  iconNavKey: "taskManagement",
  identity: "viewState",
  reportsUnsaved: false,
};

/** A workspace: one tab per task and mode, reports unsaved changes. */
export const WORKSPACE: WorkspaceTabDeclaration = {
  kind: "annotationWorkspace",
  title: {
    chip: {
      param: "mode",
      values: {
        annotate: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
        review: { key: "workspaceTabs.chip.review", tone: "info" },
        exception: { key: "workspaceTabs.chip.exceptionDisposition", tone: "neutral" },
      },
      fallback: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
    },
    kindNameKey: "workspaceTabs.kindName.annotationWorkspace",
  },
  taskIdParam: "taskId",
  iconNavKey: "annotation",
  identity: { params: ["mode"] },
  reportsUnsaved: true,
};

/**
 * A workspace whose task and mode are both in the query, as the annotation
 * workspace has them; `sample_id` is its content, not its identity.
 */
export const ITEM_WORKSPACE: WorkspaceTabDeclaration = {
  kind: "itemWorkspace",
  title: {
    chip: {
      param: "role",
      values: {
        annotator: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
        reviewer: { key: "workspaceTabs.chip.review", tone: "info" },
      },
      fallback: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
    },
    kindNameKey: "workspaceTabs.kindName.annotationWorkspace",
  },
  taskIdParam: { query: "task_id" },
  iconNavKey: "annotation",
  identity: {
    params: ["task_id", { name: "role", values: ["annotator", "reviewer"], default: "annotator" }],
  },
  reportsUnsaved: true,
};

/** The URL of item `sample` of `task` in ITEM_WORKSPACE. */
export function itemUrl(sample: string, task = "T-1", role = "annotator"): string {
  return `/item?task_id=${task}&role=${role}&sample_id=${sample}`;
}

/** A task detail: the stage picks the chip, the dry run's round is interpolated. */
export const TASK_DETAIL: WorkspaceTabDeclaration = {
  kind: "taskDetail",
  title: {
    chip: {
      param: "stage",
      values: {
        dry_run: { key: "workspaceTabs.chip.dryRun", tone: "warning" },
        official: { key: "workspaceTabs.chip.official", tone: "primary" },
      },
      fallback: { key: "workspaceTabs.chip.detail", tone: "neutral" },
      interpolate: { round: "round" },
    },
    kindNameKey: "workspaceTabs.kindName.taskDetail",
  },
  taskIdParam: "taskId",
  iconNavKey: "taskManagement",
  identity: "viewState",
  reportsUnsaved: false,
};

/** New task: only ever one, reports unsaved changes. */
export const TASK_NEW: WorkspaceTabDeclaration = {
  kind: "taskNew",
  title: "workspaceTabs.pageName.taskNew",
  iconNavKey: "taskManagement",
  identity: "single",
  reportsUnsaved: true,
};

/** Where the user arrives: a URL with its route's declaration and params. */
export function arrival(
  url: string,
  declaration: WorkspaceTabDeclaration = PLAIN,
  params: Readonly<Record<string, string | undefined>> = {},
): Arrival {
  return { url, declaration, params };
}

/** One tab at `url`; `lastActiveAt` defaults to 0, so tests set the order they need. */
export function tab(
  id: string,
  url: string,
  overrides: Partial<WorkspaceTab> & { declaration?: WorkspaceTabDeclaration } = {},
): WorkspaceTab {
  const { declaration = PLAIN, ...rest } = overrides;
  return {
    id,
    url,
    display: displayFor(declaration, url),
    taskName: null,
    taskId: null,
    lastActiveAt: 0,
    unsaved: false,
    scrollY: 0,
    ...rest,
  };
}

/** Plain tabs `/p/<id>`, each last active in list order (the first is the oldest). */
export function plainTabs(...tabIds: string[]): WorkspaceTab[] {
  return tabIds.map((id, index) => tab(id, `/p/${id}`, { lastActiveAt: index + 1 }));
}

/** A state of `tabs` with `activeId` active. */
export function stateOf(
  tabs: WorkspaceTab[],
  activeId: string | null,
  recentlyClosed: ClosedTab[] = [],
  blockedIds: string[] = [],
  freshIds: string[] = [],
): WorkspaceTabsState {
  return { tabs, activeId, recentlyClosed, blockedIds, freshIds };
}

/** The tab ids in order. */
export function ids(state: WorkspaceTabsState): string[] {
  return state.tabs.map((each) => each.id);
}

/** The URLs of the recently closed list, most recent first. */
export function closedUrls(state: WorkspaceTabsState): string[] {
  return state.recentlyClosed.map((each) => each.url);
}

/** A model context at time `now` whose new tab ids are `new-1`, `new-2`, ... */
export function context(now = 1000): ModelContext {
  let next = 0;
  return {
    now,
    createId: () => {
      next += 1;
      return `new-${String(next)}`;
    },
  };
}
