/**
 * The annotation stage and task role names have one copy, in `common`
 * (spec frontend-i18n 「標記階段與角色名稱只有一份」): the task list, the member
 * management and the annotation list read the same keys.
 */
import { describe, expect, it } from "vitest";

import enCommon from "./locales/en/common.json";
import enTaskDetail from "./locales/en/taskDetail.json";
import enTaskList from "./locales/en/taskList.json";
import zhTWCommon from "./locales/zh-TW/common.json";
import zhTWTaskDetail from "./locales/zh-TW/taskDetail.json";
import zhTWTaskList from "./locales/zh-TW/taskList.json";

describe("標記階段與角色名稱只有一份", () => {
  it("names the two annotation stages in common, in both languages", () => {
    expect(zhTWCommon.runStage).toEqual({ dry_run: "試標", official_run: "正式標記" });
    expect(enCommon.runStage).toEqual({ dry_run: "Dry Run", official_run: "Official Run" });
  });

  it("names the three task roles in common, in both languages", () => {
    expect(zhTWCommon.taskRole).toEqual({
      project_leader: "專案負責人",
      reviewer: "審核員",
      annotator: "標記員",
    });
    expect(enCommon.taskRole).toEqual({
      project_leader: "Project leader",
      reviewer: "Reviewer",
      annotator: "Annotator",
    });
  });

  it.each([
    ["zh-TW", zhTWTaskList, zhTWTaskDetail],
    ["en", enTaskList, enTaskDetail],
  ])("%s taskList and taskDetail keep no second copy", (_language, taskList, taskDetail) => {
    expect(Object.keys(taskList.stages)).not.toContain("dry_run");
    expect(Object.keys(taskList.stages)).not.toContain("official_run");
    expect(Object.keys(taskDetail.members)).not.toContain("roles");
  });
});
