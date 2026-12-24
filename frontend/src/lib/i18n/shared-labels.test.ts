/**
 * The annotation stage and task role names have one copy, in `common`
 * (spec frontend-i18n 「標記階段與角色名稱只有一份」): the task list, the member
 * management and the annotation list read the same keys.
 */
import { describe, expect, it } from "vitest";

import enAnnotationList from "./locales/en/annotationList.json";
import enAnnotationWorkspace from "./locales/en/annotationWorkspace.json";
import enCommon from "./locales/en/common.json";
import enTaskDetail from "./locales/en/taskDetail.json";
import enTaskList from "./locales/en/taskList.json";
import zhTWAnnotationList from "./locales/zh-TW/annotationList.json";
import zhTWAnnotationWorkspace from "./locales/zh-TW/annotationWorkspace.json";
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

describe("標記清單與標記工作區相同的字只有一份 (annotation-workspace-open ui-design §字面)", () => {
  it("is in common, letter by letter as the list had it", () => {
    expect(zhTWCommon.annotation).toMatchObject({
      loading: "載入中",
      retry: "重試",
      breadcrumb: {
        label: "頁面路徑",
        annotator: "標記作業",
        reviewer: "審核作業",
        current: "{{task}}（{{stage}}）",
      },
      notFound: {
        title: "找不到這個任務",
        description: "任務代碼 <identifier/> 不存在，請確認網址或回到儀表板重新選擇任務。",
        back: "回儀表板",
      },
      status: { submitted: "已送出", saved: "已儲存" },
    });
    expect(enCommon.annotation).toMatchObject({
      loading: "Loading",
      retry: "Retry",
      breadcrumb: {
        label: "Breadcrumb",
        annotator: "Annotate",
        reviewer: "Review",
        current: "{{task}} ({{stage}})",
      },
      notFound: {
        title: "Task not found",
        description:
          "Task <identifier/> does not exist. Please check the URL or return to the dashboard to pick another task.",
        back: "Back to dashboard",
      },
      status: { submitted: "Submitted", saved: "Saved" },
    });
  });

  it.each([
    ["zh-TW", zhTWAnnotationList, zhTWAnnotationWorkspace],
    ["en", enAnnotationList, enAnnotationWorkspace],
  ])("%s keeps no second copy on either page", (_language, list, workspace) => {
    for (const page of [list, workspace]) {
      expect(Object.keys(page)).not.toContain("breadcrumb");
      expect(Object.keys(page)).not.toContain("notFound");
      expect(Object.keys(page)).not.toContain("loading");
      expect(Object.keys(page.loadError)).not.toContain("retry");
    }
    expect(Object.keys(list.table.statuses)).toEqual(["pending"]);
  });

  it("each page has its own word for an item that was not touched", () => {
    expect(zhTWAnnotationList.table.statuses.pending).toBe("待處理");
    expect(zhTWAnnotationWorkspace.samples.pending).toBe("待標記");
  });
});
