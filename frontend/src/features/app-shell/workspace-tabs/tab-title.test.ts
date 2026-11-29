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

const NEWS = { zh: "新聞情緒標記", en: "News Sentiment" };

function title(each: WorkspaceTab, language: AppLanguage = "zh-TW"): string {
  return tabTitle(each, translator(language), language);
}

describe("resolveTaskName", () => {
  it("prefers the current language, then the other one, then the task id", () => {
    expect(resolveTaskName(NEWS, "T-1", "zh-TW")).toBe("新聞情緒標記");
    expect(resolveTaskName(NEWS, "T-1", "en")).toBe("News Sentiment");
    expect(resolveTaskName({ zh: "客服意圖分類", en: null }, "T-1", "en")).toBe("客服意圖分類");
    expect(resolveTaskName({ zh: null, en: "Only English" }, "T-1", "zh-TW")).toBe("Only English");
    expect(resolveTaskName({ zh: "", en: null }, "T-1024", "zh-TW")).toBe("T-1024");
    expect(resolveTaskName({ zh: null, en: null }, null, "zh-TW")).toBeNull();
  });
});

describe("tabTitle", () => {
  it("任務名稱查不到時退回: the recorded name, then the task id, never blank", () => {
    const recorded = tab("d", "/tasks/T-1024/detail", {
      declaration: TASK_DETAIL,
      taskName: { zh: "新聞情緒標記", en: null },
      taskId: "T-1024",
    });
    expect(title(recorded)).toBe("詳情 新聞情緒標記");

    const nothing = { ...recorded, taskName: { zh: null, en: null } };
    expect(title(nothing)).toBe("詳情 T-1024");

    const noId = { ...nothing, taskId: null };
    expect(title(noId)).toBe("詳情 任務詳情");
  });

  it("英文介面的小標籤: seven chips, and an English name falling back to Chinese", () => {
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
      "Annotate News Sentiment",
      "Review News Sentiment",
      "Exception Disposition News Sentiment",
      "Detail News Sentiment",
      "Dry Run R1 News Sentiment",
      "Official News Sentiment",
      "Analysis News Sentiment",
    ]);
    const chineseOnly = {
      ...tab("8", "/tasks/T-2/workspace?mode=annotate", { declaration: WORKSPACE }),
      taskName: { zh: "客服意圖分類", en: null },
    };
    expect(title(chineseOnly, "en")).toBe("Annotate 客服意圖分類");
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
    taskName: { zh: "Alpha Corpus", en: "Alpha Corpus" },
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
      .filter((each) => matchesTabFilter(query, each, translator(language), language))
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
      "Detail News Sentiment",
      "Official News Sentiment",
    ]);
  });

  it("總覽選單不比對網址參數", () => {
    const filtered = tab("q", "/p/list?q=qwertyfilter");

    expect(matching("qwertyfilter", [filtered, alpha, dashboard])).toEqual([]);
  });
});
