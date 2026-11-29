/**
 * Reading a route's `handle.workspaceTab` (workspace-tabs design D2). Handles
 * are untyped, so only a fully valid declaration counts, and the deepest wins.
 */
import { describe, expect, it } from "vitest";

import {
  readWorkspaceTabDeclaration,
  type ChipRule,
  type WorkspaceTabDeclaration,
} from "./declaration";

const DASHBOARD: WorkspaceTabDeclaration = {
  kind: "dashboard",
  title: "workspaceTabs.pageName.dashboard",
  iconNavKey: "dashboard",
  identity: "viewState",
  reportsUnsaved: false,
};

const MODE_CHIP: ChipRule = {
  param: "mode",
  values: {
    annotate: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
    review: { key: "workspaceTabs.chip.review", tone: "info" },
  },
  fallback: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
};

const WORKSPACE: WorkspaceTabDeclaration = {
  kind: "annotationWorkspace",
  title: {
    chip: MODE_CHIP,
    kindNameKey: "workspaceTabs.kindName.annotationWorkspace",
  },
  taskIdParam: "taskId",
  iconNavKey: "annotation",
  identity: { params: ["mode"] },
  reportsUnsaved: true,
};

const TASK_DETAIL: WorkspaceTabDeclaration = {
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

describe("readWorkspaceTabDeclaration", () => {
  it.each([
    ["a page-name declaration", DASHBOARD],
    ["a chip rule keyed by task and mode", WORKSPACE],
    ["a chip rule with an interpolated round", TASK_DETAIL],
    ["a single-instance page", { ...DASHBOARD, kind: "taskNew", identity: "single" as const }],
  ])("accepts %s as is", (_label, declaration) => {
    expect(readWorkspaceTabDeclaration([{ workspaceTab: declaration }])).toEqual(declaration);
  });

  it("takes the deepest handle that declares a valid workspaceTab", () => {
    expect(
      readWorkspaceTabDeclaration([
        undefined,
        { workspaceTab: DASHBOARD },
        { navKey: "annotation", workspaceTab: WORKSPACE },
        { shortcutGroups: [] },
      ]),
    ).toEqual(WORKSPACE);
  });

  it("drops fields it does not know", () => {
    expect(
      readWorkspaceTabDeclaration([{ workspaceTab: { ...DASHBOARD, colour: "red" } }]),
    ).toEqual(DASHBOARD);
  });

  it.each([
    ["no kind", { ...DASHBOARD, kind: "" }],
    ["an empty page-name key", { ...DASHBOARD, title: "" }],
    ["an unknown icon nav key", { ...DASHBOARD, iconNavKey: "tasks" }],
    ["an unknown identity", { ...DASHBOARD, identity: "url" }],
    ["identity params that are not strings", { ...DASHBOARD, identity: { params: [1] } }],
    ["no reportsUnsaved", { ...DASHBOARD, reportsUnsaved: undefined }],
    ["a non-string taskIdParam", { ...WORKSPACE, taskIdParam: 3 }],
    ["a chip rule without kindNameKey", { ...WORKSPACE, title: { chip: MODE_CHIP } }],
    ["a chip rule without a param", { ...WORKSPACE, title: { chip: { ...MODE_CHIP, param: "" } } }],
  ])("rejects a declaration with %s", (_label, declaration) => {
    expect(readWorkspaceTabDeclaration([{ workspaceTab: declaration }])).toBeNull();
  });

  /** WORKSPACE with its chip rule changed by `change`. */
  function withChip(change: Record<string, unknown>): unknown {
    return {
      ...WORKSPACE,
      title: {
        chip: { ...MODE_CHIP, ...change },
        kindNameKey: "workspaceTabs.kindName.annotationWorkspace",
      },
    };
  }

  it.each([
    ["a missing tone", { key: "workspaceTabs.chip.review" }],
    ["a tone outside the four", { key: "workspaceTabs.chip.review", tone: "danger" }],
    ["a missing key", { tone: "info" }],
  ])("rejects a chip value with %s", (_label, chip) => {
    const values = { ...MODE_CHIP.values, review: chip };
    expect(readWorkspaceTabDeclaration([{ workspaceTab: withChip({ values }) }])).toBeNull();
  });

  it("rejects a chip rule whose fallback has no valid tone", () => {
    const broken = withChip({ fallback: { key: "workspaceTabs.chip.annotate" } });
    expect(readWorkspaceTabDeclaration([{ workspaceTab: broken }])).toBeNull();
  });

  it("rejects interpolations that are not param names", () => {
    const broken = withChip({ interpolate: { round: 1 } });
    expect(readWorkspaceTabDeclaration([{ workspaceTab: broken }])).toBeNull();
  });

  it("is null when no handle declares a workspaceTab", () => {
    expect(readWorkspaceTabDeclaration([null, { navKey: "dashboard" }, "x", {}])).toBeNull();
  });
});
