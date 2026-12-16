/**
 * The two declaration extensions as the tab model reads them (task-detail-overview
 * design D2; spec workspace-tabs 「頁面種類由各頁宣告」): a task id taken from a
 * query parameter, and a chip picked by a "prefix plus positive integer"
 * parameter value that interpolates the number. The real appShell texts are
 * used, through the app's i18n instance.
 */
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import type { WorkspaceTabDeclaration } from "./declaration";
import { openOrSwitch } from "./open-tab";
import { arrival, context, stateOf } from "./tab-fixtures.test-helper";
import { displayFor, taskIdFor } from "./tab-model";
import { tabTitle, type Translate } from "./tab-title";

/** A task detail declared like the real route: `task_id` and `ap_stage` in the query. */
const QUERY_DETAIL: WorkspaceTabDeclaration = {
  kind: "taskDetail",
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
  iconNavKey: "taskManagement",
  identity: "viewState",
  reportsUnsaved: true,
};

const zh: Translate = (key, values) => i18n.t(key, { ns: "appShell", lng: "zh-TW", ...values });

describe("taskIdFor", () => {
  it("reads a declared query parameter from the URL", () => {
    expect(taskIdFor(QUERY_DETAIL, {}, "/task-management/task-detail?task_id=T-1024")).toBe(
      "T-1024",
    );
    expect(taskIdFor(QUERY_DETAIL, { task_id: "T-9" }, "/task-management/task-detail")).toBeNull();
    expect(taskIdFor(QUERY_DETAIL, {}, "/task-management/task-detail?task_id=")).toBeNull();
  });
});

describe("任務編號取自查詢參數", () => {
  it("names the tab by the task id from the query before the page reports a name", () => {
    const url = "/task-management/task-detail?task_id=T-1024";

    const outcome = openOrSwitch(stateOf([], null), arrival(url, QUERY_DETAIL), context());

    const opened = outcome.state.tabs[0];
    expect(opened?.taskId).toBe("T-1024");
    expect(opened === undefined ? null : tabTitle(opened, zh, "zh-TW")).toBe("詳情 T-1024");
  });
});

describe("帶回合數的參數值選出帶數字的小標籤", () => {
  it.each([
    ["r3", "試標 R3"],
    ["official", "正式"],
    ["r0", "詳情"],
    ["rx", "詳情"],
    ["r03", "詳情"],
    ["R3", "詳情"],
  ])("ap_stage=%s picks %s", (stage, chip) => {
    const { title } = displayFor(QUERY_DETAIL, `/task-management/task-detail?ap_stage=${stage}`);

    expect("chipKey" in title ? zh(title.chipKey, title.chipValues) : null).toBe(chip);
  });

  it("snapshots the number under the declared name with the numbered tone", () => {
    expect(displayFor(QUERY_DETAIL, "/x?ap_stage=r12").title).toEqual({
      chipKey: "workspaceTabs.chip.dryRun",
      chipValues: { round: "12" },
      chipTone: "warning",
      kindNameKey: "workspaceTabs.kindName.taskDetail",
    });
  });

  it("lets a listed full value win over the numbered rule", () => {
    const declaration: WorkspaceTabDeclaration = {
      ...QUERY_DETAIL,
      title: {
        chip: {
          param: "ap_stage",
          values: { r1: { key: "workspaceTabs.chip.official", tone: "primary" } },
          numbered: {
            prefix: "r",
            chip: { key: "workspaceTabs.chip.dryRun", tone: "warning" },
            name: "round",
          },
          fallback: { key: "workspaceTabs.chip.detail", tone: "neutral" },
        },
        kindNameKey: "workspaceTabs.kindName.taskDetail",
      },
    };

    expect(displayFor(declaration, "/x?ap_stage=r1").title).toMatchObject({
      chipKey: "workspaceTabs.chip.official",
    });
  });
});
