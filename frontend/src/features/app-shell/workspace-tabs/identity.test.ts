/**
 * The identity key and the display snapshot (workspace-tabs design D2):
 * view-state identity is the path plus the sorted, non-empty query; "single"
 * is one per kind; named params are the path plus those query values.
 */
import { describe, expect, it } from "vitest";

import { identityKey, pathOf } from "./identity";
import { displayFor, taskIdFor } from "./tab-model";
import { PLAIN, TASK_DETAIL, TASK_NEW, WORKSPACE } from "./tab-fixtures.test-helper";

function key(declarationUrl: string, declaration = PLAIN): string {
  return identityKey(displayFor(declaration, declarationUrl), declarationUrl);
}

describe("identityKey", () => {
  it("treats the view state as the path plus the sorted, non-empty query", () => {
    expect(key("/p/a?view=members&q=alpha&page=3")).toBe(key("/p/a?page=3&q=alpha&view=members"));
    expect(key("/p/a?view=members&q=")).toBe(key("/p/a?view=members"));
    expect(key("/p/a?view=members")).not.toBe(key("/p/a?view=overview"));
    expect(key("/p/a")).not.toBe(key("/p/b"));
  });

  it("keeps one new-task tab whatever the URL carries", () => {
    expect(key("/task-new?from=list", TASK_NEW)).toBe(key("/task-new?from=dashboard", TASK_NEW));
  });

  it("tells a workspace apart by task and mode only", () => {
    const annotate = key("/tasks/T-1/workspace?mode=annotate&item=1", WORKSPACE);
    expect(key("/tasks/T-1/workspace?mode=annotate&item=2", WORKSPACE)).toBe(annotate);
    expect(key("/tasks/T-1/workspace?mode=review", WORKSPACE)).not.toBe(annotate);
    expect(key("/tasks/T-1/workspace?mode=exception", WORKSPACE)).not.toBe(annotate);
    expect(key("/tasks/T-2/workspace?mode=annotate", WORKSPACE)).not.toBe(annotate);
  });

  it("tells task-detail stages apart", () => {
    const dryRun = key("/tasks/T-1/detail?stage=dry_run&round=1", TASK_DETAIL);
    expect(key("/tasks/T-1/detail?stage=official", TASK_DETAIL)).not.toBe(dryRun);
  });

  it("never mixes up two kinds", () => {
    expect(key("/x", PLAIN)).not.toBe(key("/x", TASK_NEW));
  });
});

describe("pathOf", () => {
  it("is the path without the query", () => {
    expect(pathOf("/p/a?view=members")).toBe("/p/a");
    expect(pathOf("/p/a")).toBe("/p/a");
  });
});

describe("displayFor", () => {
  it("snapshots a page name for a page without a chip", () => {
    expect(displayFor(PLAIN, "/p/a")).toEqual({
      kind: "plain",
      title: { pageNameKey: "devTabFixtures:pageName.plain" },
      iconNavKey: "taskManagement",
      identity: "viewState",
      reportsUnsaved: false,
    });
  });

  it("picks the chip from the URL, with its tone and interpolation", () => {
    expect(displayFor(TASK_DETAIL, "/tasks/T-1/detail?stage=dry_run&round=1").title).toEqual({
      chipKey: "workspaceTabs.chip.dryRun",
      chipValues: { round: "1" },
      chipTone: "warning",
      kindNameKey: "workspaceTabs.kindName.taskDetail",
    });
    expect(displayFor(TASK_DETAIL, "/tasks/T-1/detail").title).toEqual({
      chipKey: "workspaceTabs.chip.detail",
      chipValues: { round: "" },
      chipTone: "neutral",
      kindNameKey: "workspaceTabs.kindName.taskDetail",
    });
    expect(displayFor(WORKSPACE, "/tasks/T-1/workspace?mode=nonsense").title).toMatchObject({
      chipKey: "workspaceTabs.chip.annotate",
    });
  });
});

describe("taskIdFor", () => {
  it("reads the declared route parameter", () => {
    expect(taskIdFor(WORKSPACE, { taskId: "T-1024" }, "/tasks/T-1024/workspace")).toBe("T-1024");
    expect(taskIdFor(WORKSPACE, {}, "/tasks/x/workspace?taskId=T-1")).toBeNull();
    expect(taskIdFor(PLAIN, { taskId: "T-1024" }, "/p/a")).toBeNull();
  });
});
