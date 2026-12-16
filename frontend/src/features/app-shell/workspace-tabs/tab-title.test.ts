/**
 * Tab titles and the overview filter (workspace-tabs task 2.4; spec 07-02
 * §頁籤的標題): "chip + space + name", the name fallback chain, the nine page
 * names in both languages, and a case-insensitive filter over the title and
 * the page kind's name that never looks at the URL. The real appShell texts
 * are used, through the app's i18n instance.
 */
import { describe, expect, it } from "vitest";

import { i18n, type AppLanguage } from "@/lib/i18n";

import type { WorkspaceTabDeclaration } from "./declaration";
import { TASK_DETAIL, WORKSPACE, tab } from "./tab-fixtures.test-helper";
import type { WorkspaceTab } from "./tab-model";
import {
  matchesTabFilter,
  resolveTaskName,
  tabKindName,
  tabTitle,
  type Translate,
} from "./tab-title";

function translator(language: AppLanguage): Translate {
  return (key, values) => i18n.t(key, { ns: "appShell", lng: language, ...values });
}

const ANALYSIS: WorkspaceTabDeclaration = {
  kind: "datasetAnalysisDetail",
  title: {
    chip: {
      param: "view",
      values: {},
      fallback: { key: "workspaceTabs.chip.analysis", tone: "neutral" },
    },
    kindNameKey: "workspaceTabs.kindName.datasetAnalysisDetail",
  },
  taskIdParam: "taskId",
  iconNavKey: "datasetAnalysis",
  identity: "viewState",
  reportsUnsaved: false,
};

/** A page-name tab for `key`. */
function pageTab(key: string): WorkspaceTab {
  return tab(key, `/pages/${key}`, {
    declaration: {
      kind: key,
      title: `workspaceTabs.pageName.${key}`,
      iconNavKey: "dashboard",
      identity: "viewState",
      reportsUnsaved: false,
    },
  });
}

const NEWS = "新聞情緒標記";

function title(each: WorkspaceTab, language: AppLanguage = "zh-TW"): string {
  return tabTitle(each, translator(language));
}

describe("resolveTaskName", () => {
  it("is the reported or recorded name, then the task id, whatever the language", () => {
    expect(resolveTaskName(NEWS, "T-1")).toBe("新聞情緒標記");
    expect(resolveTaskName("", "T-1024")).toBe("T-1024");
    expect(resolveTaskName("   ", "T-1024")).toBe("T-1024");
    expect(resolveTaskName(null, "T-1024")).toBe("T-1024");
    expect(resolveTaskName(null, null)).toBeNull();
  });
});

describe("tabTitle", () => {
  it("任務名稱查不到時退回: reported, recorded, task id, then the kind name", () => {
    const recorded = tab("d", "/tasks/T-1024/detail", {
      declaration: TASK_DETAIL,
      taskName: "新聞情緒標記",
      taskId: "T-1024",
    });
    expect(title(recorded)).toBe("詳情 新聞情緒標記");

    const nothing = { ...recorded, taskName: null };
    expect(title(nothing)).toBe("詳情 T-1024");

    const noId = { ...nothing, taskId: null };
    expect(title(noId)).toBe("詳情 任務詳情");
  });

  it("任務名稱不隨介面語言改變", () => {
    const news = tab("d", "/tasks/T-1/detail", {
      declaration: TASK_DETAIL,
      taskName: NEWS,
      taskId: "T-1",
    });

    expect(title(news)).toBe("詳情 新聞情緒標記");
    expect(title(news, "en")).toBe("Detail 新聞情緒標記");
  });

  it("英文介面的小標籤: seven chips with the task's one name", () => {
    const chips = [
      tab("1", "/tasks/T-1/workspace?mode=annotate", { declaration: WORKSPACE }),
      tab("2", "/tasks/T-1/workspace?mode=review", { declaration: WORKSPACE }),
      tab("3", "/tasks/T-1/workspace?mode=exception", { declaration: WORKSPACE }),
      tab("4", "/tasks/T-1/detail", { declaration: TASK_DETAIL }),
      tab("5", "/tasks/T-1/detail?stage=dry_run&round=1", { declaration: TASK_DETAIL }),
      tab("6", "/tasks/T-1/detail?stage=official", { declaration: TASK_DETAIL }),
      tab("7", "/tasks/T-1/analysis", { declaration: ANALYSIS }),
    ].map((each) => ({ ...each, taskName: NEWS, taskId: "T-1" }));

    expect(chips.map((each) => title(each, "en"))).toEqual([
      "Annotate 新聞情緒標記",
      "Review 新聞情緒標記",
      "Exception Disposition 新聞情緒標記",
      "Detail 新聞情緒標記",
      "Dry Run R1 新聞情緒標記",
      "Official 新聞情緒標記",
      "Analysis 新聞情緒標記",
    ]);
  });

  it("shows the chips in Traditional Chinese", () => {
    const dryRun = {
      ...tab("5", "/tasks/T-1/detail?stage=dry_run&round=1", { declaration: TASK_DETAIL }),
      taskName: NEWS,
    };
    expect(title(dryRun)).toBe("試標 R1 新聞情緒標記");
  });

  const PAGES = [
    ["dashboard", "儀表板", "Dashboard"],
    ["profile", "個人設定", "Profile"],
    ["taskList", "任務列表", "Task List"],
    ["taskNew", "新增任務", "New Task"],
    ["annotationList", "標記清單", "Annotation List"],
    ["datasetAnalysisList", "資料集分析列表", "Dataset Analysis List"],
    ["userManagement", "使用者管理", "User Management"],
    ["roleSettings", "角色設定", "Role Settings"],
    ["dataImport", "資料匯入與版本", "Data Import & Versions"],
  ] as const;

  it.each(PAGES)(
    "英文介面的頁面名稱 / 資料匯入與版本沒有小標籤: %s is only its page name",
    (key, zhTW, en) => {
      expect(title(pageTab(key))).toBe(zhTW);
      expect(title(pageTab(key), "en")).toBe(en);
    },
  );
});

describe("tabKindName", () => {
  it("is the kind name for a chip page and the page name otherwise", () => {
    expect(
      tabKindName(tab("d", "/tasks/T-1/detail", { declaration: TASK_DETAIL }), translator("en")),
    ).toBe("Task Detail");
    expect(tabKindName(pageTab("dashboard"), translator("zh-TW"))).toBe("儀表板");
  });
});

describe("matchesTabFilter", () => {
  const alpha = {
    ...tab("a", "/tasks/T-9/detail", { declaration: TASK_DETAIL }),
    taskName: "Alpha Corpus",
  };
  const annotate = {
    ...tab("b", "/tasks/T-1/workspace?mode=annotate", { declaration: WORKSPACE }),
    taskName: NEWS,
  };
  const dashboard = pageTab("dashboard");

  function matching(
    query: string,
    tabs: WorkspaceTab[],
    language: AppLanguage = "zh-TW",
  ): string[] {
    return tabs
      .filter((each) => matchesTabFilter(query, each, translator(language)))
      .map((each) => title(each, language));
  }

  it("總覽選單的篩選: case-insensitive over the plain-text title", () => {
    expect(matching("alpha", [alpha, annotate, dashboard])).toEqual(["詳情 Alpha Corpus"]);
    expect(matching("zzz", [alpha, annotate, dashboard])).toEqual([]);
    expect(matching("  ", [alpha, annotate, dashboard])).toHaveLength(3);
  });

  it("總覽選單以頁面種類名稱篩選", () => {
    const detail = {
      ...tab("c", "/tasks/T-1/detail", { declaration: TASK_DETAIL }),
      taskName: NEWS,
    };
    const official = {
      ...tab("d", "/tasks/T-1/detail?stage=official", { declaration: TASK_DETAIL }),
      taskName: NEWS,
    };

    expect(matching("task detail", [detail, official, annotate], "en")).toEqual([
      "Detail 新聞情緒標記",
      "Official 新聞情緒標記",
    ]);
  });

  it("總覽選單不比對網址參數", () => {
    const filtered = tab("q", "/p/list?q=qwertyfilter");

    expect(matching("qwertyfilter", [filtered, alpha, dashboard])).toEqual([]);
  });
});
