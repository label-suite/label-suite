/**
 * The tab fixtures' routes and declarations (workspace-tabs design D9;
 * ui-design §元件樹 「夾具頁」 and its fixture table). The router adds them
 * under the signed-in shell only when `import.meta.env.DEV` is true, and
 * calls registerDevTabFixtureText in the same branch, so the fixture tabs'
 * titles render even when their page is not mounted. Nothing here runs at
 * import time: a production build drops this module, its strings and the
 * lazy page chunk with the dead branch.
 */
import type { RouteObject } from "react-router";

import { registerNamespace } from "@/lib/i18n";
import en from "@/lib/i18n/locales/en/devTabFixtures.json";
import zhTW from "@/lib/i18n/locales/zh-TW/devTabFixtures.json";

import { ITEM_LIST_HREF } from "./fixture-items";
import type { FixtureKind } from "./fixture-kind";

/** Registers the devTabFixtures namespace (called from the router's development branch). */
export function registerDevTabFixtureText(): void {
  registerNamespace("devTabFixtures", { "zh-TW": zhTW, en });
}

const STAGE_CHIP = {
  param: "stage",
  values: {
    dry_run: { key: "workspaceTabs.chip.dryRun", tone: "warning" },
    official: { key: "workspaceTabs.chip.official", tone: "primary" },
  },
  fallback: { key: "workspaceTabs.chip.detail", tone: "neutral" },
  interpolate: { round: "round" },
} as const;

const MODE_CHIP = {
  param: "mode",
  values: {
    annotate: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
    review: { key: "workspaceTabs.chip.review", tone: "info" },
    exception: { key: "workspaceTabs.chip.exceptionDisposition", tone: "neutral" },
  },
  fallback: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
} as const;

const ROLE_CHIP = {
  param: "role",
  values: {
    annotator: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
    reviewer: { key: "workspaceTabs.chip.review", tone: "info" },
  },
  fallback: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
} as const;

const ANALYSIS_CHIP = {
  param: "view",
  values: {},
  fallback: { key: "workspaceTabs.chip.analysis", tone: "neutral" },
} as const;

/** One page-name fixture: its kebab-case key, appShell page name and sidebar item. */
const PAGE_FIXTURES = [
  { key: "profile", name: "profile", navKey: "profile" },
  { key: "task-list", name: "taskList", navKey: "taskManagement" },
  { key: "task-new", name: "taskNew", navKey: "taskManagement" },
  { key: "annotation-list", name: "annotationList", navKey: "annotation" },
  { key: "dataset-analysis-list", name: "datasetAnalysisList", navKey: "datasetAnalysis" },
  { key: "user-management", name: "userManagement", navKey: "systemAdmin" },
  { key: "role-settings", name: "roleSettings", navKey: "systemAdmin" },
  { key: "data-import", name: "dataImport", navKey: "datasetAnalysis" },
] as const;

const PLAIN_SLOTS = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;

/** A lazily loaded fixture page of `kind`. */
function fixture(path: string, kind: FixtureKind, handle: Record<string, unknown>): RouteObject {
  return {
    path,
    handle,
    lazy: async () => {
      const { DevTabFixturePage } = await import("./dev-tab-fixture-page");
      return { element: <DevTabFixturePage kind={kind} /> };
    },
  };
}

/** A declaration without a chip, one tab per view state. */
function plainTab(kind: string, title: string, iconNavKey: string, reportsUnsaved = false) {
  return { kind, title, iconNavKey, identity: "viewState", reportsUnsaved };
}

function pageFixtureRoutes(): RouteObject[] {
  return PAGE_FIXTURES.map(({ key, name, navKey }) => {
    const admin =
      navKey === "systemAdmin" ? { adminSubKey: name, roleIndicator: "systemAdmin" } : {};
    return fixture(`/dev/tabs/pages/${key}`, "page", {
      navKey,
      ...admin,
      workspaceTab: plainTab(`devPage-${key}`, `workspaceTabs.pageName.${name}`, navKey),
    });
  });
}

/** The item list and the item workspace, whose task and mode are both in the query. */
function itemFixtureRoutes(): RouteObject[] {
  return [
    fixture(ITEM_LIST_HREF, "itemList", {
      navKey: "annotation",
      workspaceTab: plainTab("devItemList", "devTabFixtures:pageName.itemList", "annotation"),
    }),
    fixture("/dev/tabs/item-workspace", "itemWorkspace", {
      navKey: "annotation",
      workspaceTab: {
        kind: "devItemWorkspace",
        title: { chip: ROLE_CHIP, kindNameKey: "workspaceTabs.kindName.annotationWorkspace" },
        taskIdParam: { query: "task_id" },
        iconNavKey: "annotation",
        identity: {
          params: [
            "task_id",
            { name: "role", values: ["annotator", "reviewer"], default: "annotator" },
          ],
        },
        reportsUnsaved: true,
      },
    }),
  ];
}

/** Every fixture route, each declaring its sidebar item and workspace tab. */
export function devTabFixtureRoutes(): RouteObject[] {
  return [
    fixture("/dev/tabs", "catalog", {
      navKey: "dashboard",
      workspaceTab: plainTab("devCatalog", "devTabFixtures:pageName.catalog", "dashboard"),
    }),
    ...PLAIN_SLOTS.map((slot) =>
      fixture(`/dev/tabs/plain/${slot}`, "plain", {
        navKey: "taskManagement",
        workspaceTab: plainTab(
          "devPlain",
          `devTabFixtures:pageName.plain${slot.toUpperCase()}`,
          "taskManagement",
        ),
      }),
    ),
    fixture("/dev/tabs/tasks/:taskId/detail", "detail", {
      navKey: "taskManagement",
      workspaceTab: {
        kind: "taskDetail",
        title: { chip: STAGE_CHIP, kindNameKey: "workspaceTabs.kindName.taskDetail" },
        taskIdParam: "taskId",
        iconNavKey: "taskManagement",
        identity: "viewState",
        reportsUnsaved: false,
      },
    }),
    fixture("/dev/tabs/tasks/:taskId/workspace", "workspace", {
      navKey: "annotation",
      workspaceTab: {
        kind: "annotationWorkspace",
        title: { chip: MODE_CHIP, kindNameKey: "workspaceTabs.kindName.annotationWorkspace" },
        taskIdParam: "taskId",
        iconNavKey: "annotation",
        identity: {
          params: [
            {
              name: "mode",
              values: ["annotate", "review", "exception"],
              default: "annotate",
            },
          ],
        },
        reportsUnsaved: true,
      },
    }),
    fixture("/dev/tabs/task-new", "taskNew", {
      navKey: "taskManagement",
      workspaceTab: {
        ...plainTab("devTaskNew", "devTabFixtures:pageName.taskNew", "taskManagement", true),
        identity: "single",
      },
    }),
    fixture("/dev/tabs/tasks/:taskId/analysis", "analysis", {
      navKey: "datasetAnalysis",
      workspaceTab: {
        kind: "datasetAnalysisDetail",
        title: { chip: ANALYSIS_CHIP, kindNameKey: "workspaceTabs.kindName.datasetAnalysisDetail" },
        taskIdParam: "taskId",
        iconNavKey: "datasetAnalysis",
        identity: "viewState",
        reportsUnsaved: false,
      },
    }),
    fixture("/dev/tabs/analysis-list", "analysisList", {
      navKey: "datasetAnalysis",
      workspaceTab: plainTab(
        "devAnalysisList",
        "devTabFixtures:pageName.analysisList",
        "datasetAnalysis",
      ),
    }),
    ...itemFixtureRoutes(),
    ...pageFixtureRoutes(),
  ];
}
