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

  it("reads identity params that name their allowed values and default, beside plain names", () => {
    const declared = {
      ...WORKSPACE,
      identity: {
        params: [
          "task_id",
          { name: "role", values: ["annotator", "reviewer"], default: "annotator" },
        ],
      },
    };

    expect(readWorkspaceTabDeclaration([{ workspaceTab: declared }])).toEqual(declared);
  });

  it.each([
    ["no allowed values", { name: "role", values: [], default: "annotator" }],
    ["a default outside its values", { name: "role", values: ["reviewer"], default: "annotator" }],
    ["no default", { name: "role", values: ["annotator"] }],
    ["a value that is not text", { name: "role", values: ["annotator", 1], default: "annotator" }],
    ["a name that is not text", { name: 1, values: ["annotator"], default: "annotator" }],
    ["an empty name", { name: "", values: ["annotator"], default: "annotator" }],
  ])("rejects the whole declaration when an identity param has %s", (_label, param) => {
    const broken = { ...WORKSPACE, identity: { params: ["task_id", param] } };
    expect(readWorkspaceTabDeclaration([{ workspaceTab: broken }])).toBeNull();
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

  /** A task detail whose task id is in the query and whose chip is numbered. */
  const QUERY_DETAIL: WorkspaceTabDeclaration = {
    ...TASK_DETAIL,
    title: {
      chip: {
        param: "ap_stage",
        values: { official: { key: "workspaceTabs.chip.official", tone: "primary" } },
        numbered: {
          prefix: "r",
          chip: { key: "workspaceTabs.chip.dryRun", tone: "warning" },
          name: "round",
        },
        fallback: { key: "workspaceTabs.chip.detail", tone: "neutral" },
      },
      kindNameKey: "workspaceTabs.kindName.taskDetail",
    },
    taskIdParam: { query: "task_id" },
  };

  it("reads a query taskIdParam and a numbered chip rule", () => {
    expect(readWorkspaceTabDeclaration([{ workspaceTab: QUERY_DETAIL }])).toEqual(QUERY_DETAIL);
  });

  it.each([
    ["no prefix", { chip: { key: "workspaceTabs.chip.dryRun", tone: "warning" }, name: "round" }],
    ["an empty prefix", { prefix: "", chip: { key: "k", tone: "warning" }, name: "round" }],
    ["no chip", { prefix: "r", name: "round" }],
    ["a chip without a tone", { prefix: "r", chip: { key: "k" }, name: "round" }],
    ["no name", { prefix: "r", chip: { key: "k", tone: "warning" } }],
    ["a name that is not text", { prefix: "r", chip: { key: "k", tone: "warning" }, name: 1 }],
  ])("rejects the whole declaration when numbered has %s", (_label, numbered) => {
    const broken = {
      ...WORKSPACE,
      title: { chip: { ...MODE_CHIP, numbered }, kindNameKey: "workspaceTabs.kindName.taskDetail" },
    };
    expect(readWorkspaceTabDeclaration([{ workspaceTab: broken }])).toBeNull();
  });

  it.each([
    ["an empty query name", { query: "" }],
    ["a query that is not text", { query: 3 }],
    ["an object without query", { path: "taskId" }],
  ])("rejects a taskIdParam with %s", (_label, taskIdParam) => {
    expect(
      readWorkspaceTabDeclaration([{ workspaceTab: { ...WORKSPACE, taskIdParam } }]),
    ).toBeNull();
  });

  it("is null when no handle declares a workspaceTab", () => {
    expect(readWorkspaceTabDeclaration([null, { navKey: "dashboard" }, "x", {}])).toBeNull();
  });
});
