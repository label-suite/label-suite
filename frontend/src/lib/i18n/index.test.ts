import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import enAppShell from "./locales/en/appShell.json";

type I18nModule = typeof import("./index");

let mod: I18nModule;

beforeEach(async () => {
  // A fresh module per test, so each test starts from an uninitialised instance.
  vi.resetModules();
  window.localStorage.clear();
  document.documentElement.lang = "";
  mod = await import("./index");
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("initI18n", () => {
  it("shows Traditional Chinese to a first-time visitor whose browser is English", () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");

    mod.initI18n();

    expect(mod.getCurrentLanguage()).toBe("zh-TW");
    expect(document.documentElement.lang).toBe("zh-TW");
  });

  it("uses the remembered language", () => {
    window.localStorage.setItem("labelsuite.lang", "en");

    mod.initI18n();

    expect(mod.getCurrentLanguage()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });

  it.each(["ja", "", "EN-us"])("falls back to zh-TW when the remembered value is %j", (stored) => {
    window.localStorage.setItem("labelsuite.lang", stored);

    expect(() => mod.initI18n()).not.toThrow();
    expect(mod.getCurrentLanguage()).toBe("zh-TW");
  });

  it("falls back to zh-TW when storage cannot be read", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });

    expect(() => mod.initI18n()).not.toThrow();
    expect(mod.getCurrentLanguage()).toBe("zh-TW");
  });

  it("loads common, auth and appShell, and no development page namespace", () => {
    const i18n = mod.initI18n();

    expect(i18n.t("documentTitle", { ns: "common", page: "X" })).toBe("Label Suite — X");
    // appShell is loaded at start-up, so its text ships in the production bundle.
    expect(i18n.t("role.generalUser", { ns: "appShell" })).toBe("一般使用者");
    for (const language of ["zh-TW", "en"]) {
      expect(i18n.hasResourceBundle(language, "common")).toBe(true);
      expect(i18n.hasResourceBundle(language, "auth")).toBe(true);
      expect(i18n.hasResourceBundle(language, "appShell")).toBe(true);
      expect(i18n.hasResourceBundle(language, "systemHealth")).toBe(false);
      expect(i18n.hasResourceBundle(language, "devGallery")).toBe(false);
    }
    expect(i18n.exists("probe", { ns: "systemHealth" })).toBe(false);
  });

  it("loads the profile namespace at start-up, in both languages (profile-settings 8.3)", async () => {
    const i18n = mod.initI18n();

    expect(i18n.hasResourceBundle("zh-TW", "profile")).toBe(true);
    expect(i18n.hasResourceBundle("en", "profile")).toBe(true);
    expect(i18n.t("title", { ns: "profile" })).toBe("個人設定");
    await mod.changeInterfaceLanguage("en");
    expect(i18n.t("title", { ns: "profile" })).toBe("Profile Settings");
    await mod.changeInterfaceLanguage("zh-TW");
  });

  it("loads the admin namespace at start-up, in both languages (user-management 7.1)", async () => {
    const i18n = mod.initI18n();

    expect(i18n.hasResourceBundle("zh-TW", "admin")).toBe(true);
    expect(i18n.hasResourceBundle("en", "admin")).toBe(true);
    expect(i18n.t("title", { ns: "admin" })).toBe("使用者管理");
    await mod.changeInterfaceLanguage("en");
    expect(i18n.t("title", { ns: "admin" })).toBe("User Management");
    await mod.changeInterfaceLanguage("zh-TW");
  });
});

describe("任務列表的語言檔啟動時就在 (task-list 5.4)", () => {
  it("has the page title, the draft status and No List Yet at start-up, in both languages", () => {
    const instance = mod.initI18n();

    expect(instance.t("title", { ns: "taskList", lng: "zh-TW" })).toBe("任務列表");
    expect(instance.t("title", { ns: "taskList", lng: "en" })).toBe("Task List");
    expect(instance.t("statuses.draft", { ns: "taskList", lng: "zh-TW" })).toBe("草稿");
    expect(instance.t("statuses.draft", { ns: "taskList", lng: "en" })).toBe("Draft");
    expect(instance.t("stages.none", { ns: "taskList", lng: "zh-TW" })).toBe("未建立清單");
    expect(instance.t("stages.none", { ns: "taskList", lng: "en" })).toBe("No List Yet");
  });

  it("has the annotation list's two empty states and the quick entry at start-up, in both languages", () => {
    const instance = mod.initI18n();
    const read = (key: string, lng: string) => instance.t(key, { ns: "annotationList", lng });

    expect(read("empty.none", "zh-TW")).toBe("目前尚無資料。");
    expect(read("empty.none", "en")).toBe("No data yet.");
    expect(read("empty.filtered", "zh-TW")).toBe("找不到符合條件的資料。");
    expect(read("empty.filtered", "en")).toBe("No matching data.");
    expect(read("quick.continue", "zh-TW")).toBe("快速繼續");
    expect(read("quick.continue", "en")).toBe("Quick Resume");
  });

  it("has the profile and admin namespaces loaded in both languages too", () => {
    const instance = mod.initI18n();

    for (const namespace of ["profile", "admin", "taskList"]) {
      expect(instance.hasResourceBundle("zh-TW", namespace)).toBe(true);
      expect(instance.hasResourceBundle("en", namespace)).toBe(true);
    }
  });
});

describe("新增任務的語言檔啟動時就在 (task-new-basics 4.1)", () => {
  it("has the subtitle, the leave title and the category prompt at start-up, in both languages", () => {
    const instance = mod.initI18n();

    expect(instance.t("subtitle", { ns: "taskNew", lng: "zh-TW" })).toBe(
      "依序完成五個步驟以建立標記任務",
    );
    expect(instance.t("subtitle", { ns: "taskNew", lng: "en" })).toBe(
      "Complete five steps to create an annotation task",
    );
    expect(instance.t("leave.title", { ns: "taskNew", lng: "zh-TW" })).toBe("離開此頁面？");
    expect(instance.t("leave.title", { ns: "taskNew", lng: "en" })).toBe("Leave this page?");
    expect(instance.t("selection.chooseCategory", { ns: "taskNew", lng: "zh-TW" })).toBe(
      "請先選擇大分類",
    );
    expect(instance.t("selection.chooseCategory", { ns: "taskNew", lng: "en" })).toBe(
      "Please select a category first",
    );
    expect(instance.t("blocked.taskCreate", { ns: "appShell", lng: "zh-TW" })).toBe(
      "無權限建立任務",
    );
    expect(instance.t("blocked.taskCreate", { ns: "appShell", lng: "en" })).toBe(
      "You don't have permission to create tasks.",
    );
  });
});

describe("標記工作區的語言檔啟動時就在 (annotation-workspace-open 7.1)", () => {
  it.each([
    ["samples.title", "標記清單", "Samples"],
    [
      "question.readOnly",
      "目前只能閱讀題目，還不能作答。",
      "For now you can only read the sample. You can't annotate it yet.",
    ],
    [
      "question.incomplete",
      "任務設定不完整，沒有可作答的項目，暫時無法送出標記。請聯絡專案負責人。",
      "The task settings are incomplete. There is nothing to answer, so you cannot submit for now. Contact the project leader.",
    ],
  ])("has %s at start-up, in both languages", (key, zhTW, en) => {
    const instance = mod.initI18n();

    expect(instance.t(key, { ns: "annotationWorkspace", lng: "zh-TW" })).toBe(zhTW);
    expect(instance.t(key, { ns: "annotationWorkspace", lng: "en" })).toBe(en);
  });
});

describe("任務詳情的語言檔啟動時就在 (task-detail-overview 4.1)", () => {
  it("has the page error title, the unavailable tab sentence and the overview title at start-up", () => {
    const instance = mod.initI18n();

    expect(instance.t("pageError.title", { ns: "taskDetail", lng: "zh-TW" })).toBe(
      "任務詳情載入失敗",
    );
    expect(instance.t("pageError.title", { ns: "taskDetail", lng: "en" })).toBe(
      "Task detail failed to load",
    );
    expect(instance.t("notAvailable", { ns: "taskDetail", lng: "zh-TW" })).toBe(
      "這個分頁尚未開放，其他分頁可以照常使用。",
    );
    expect(instance.t("notAvailable", { ns: "taskDetail", lng: "en" })).toBe(
      "This tab isn't available yet. The other tabs still work.",
    );
    expect(instance.t("overview.title", { ns: "taskDetail", lng: "zh-TW" })).toBe(
      "任務狀態與執行控制",
    );
    expect(instance.t("overview.title", { ns: "taskDetail", lng: "en" })).toBe(
      "Task status and run control",
    );
  });

  it("has the four stage words the header and the stepper share", () => {
    const instance = mod.initI18n();
    const words = (lng: string) =>
      ["draft", "trial", "official", "completed"].map((stage) =>
        instance.t(`stages.${stage}`, { ns: "taskDetail", lng }),
      );

    expect(words("zh-TW")).toEqual(["草稿", "試標階段", "正式標記中", "已完成"]);
    expect(words("en")).toEqual(["Draft", "Trial stage", "Official run in progress", "Completed"]);
  });
});

describe("設定分頁的文字在任務詳情語言檔 (task-settings-edit 3.2)", () => {
  it("has the basics title, the discard question and the stale-save sentence at start-up", () => {
    const instance = mod.initI18n();
    const zh = (key: string) => instance.t(key, { ns: "taskDetail", lng: "zh-TW" });
    const en = (key: string) => instance.t(key, { ns: "taskDetail", lng: "en" });

    expect(zh("settings.sections.basic")).toBe("基本資料");
    expect(en("settings.sections.basic")).toBe("Task basics");
    expect(zh("settings.leave.title")).toBe("放棄未儲存的變更？");
    expect(en("settings.leave.title")).toBe("Discard unsaved changes?");
    expect(zh("settings.saveResult.conflict")).toBe(
      "這個區塊在你編輯時已經被更新，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。",
    );
    expect(en("settings.saveResult.conflict")).toBe(
      "This section was updated while you were editing, so your changes were not saved. Press Cancel to discard them, then edit again.",
    );
  });
});

describe("成員管理的文字在任務詳情語言檔", () => {
  it("has the add-members title, the last-active column and the review assignment note at start-up", () => {
    const instance = mod.initI18n();
    const zh = (key: string) => instance.t(key, { ns: "taskDetail", lng: "zh-TW" });
    const en = (key: string) => instance.t(key, { ns: "taskDetail", lng: "en" });

    expect(zh("members.add.title")).toBe("加入成員");
    expect(en("members.add.title")).toBe("Add members");
    expect(zh("members.list.columns.lastActivity")).toBe("最後活動");
    expect(en("members.list.columns.lastActivity")).toBe("Last active");
    expect(zh("members.review.note")).toBe(
      "審核指派一律由系統自動執行：試標以樣本為單位、正式標記平均分派給被勾選的審核員；此區塊僅呈現結果，不提供手動操作。",
    );
    expect(en("members.review.note")).toBe(
      "Review assignment is always system-automatic — trial rounds dispatch by sample, official runs distribute evenly across checked reviewers; this section only reports the result and offers no manual actions.",
    );
  });

  it("keeps no invitation mail text in the taskDetail namespace", () => {
    const instance = mod.initI18n();

    for (const language of ["zh-TW", "en"]) {
      const bundle = JSON.stringify(instance.getResourceBundle(language, "taskDetail"));
      expect(bundle).not.toMatch(/subject|接受邀請|Accept the invitation/i);
    }
  });
});

describe("註冊頁與落地頁的文字在 auth 語言檔 (the register page's half)", () => {
  it("has the register title and the closed notice's title at start-up, in both languages", () => {
    const instance = mod.initI18n();

    expect(instance.t("register.title", { ns: "auth", lng: "zh-TW" })).toBe("建立帳號");
    expect(instance.t("register.title", { ns: "auth", lng: "en" })).toBe("Create Account");
    expect(instance.t("register.closed.title", { ns: "auth", lng: "zh-TW" })).toBe(
      "目前不開放自行註冊",
    );
    expect(instance.t("register.closed.title", { ns: "auth", lng: "en" })).toBe(
      "Self-registration is closed",
    );
  });

  it("keeps no mail subject in the auth namespace", () => {
    const instance = mod.initI18n();

    for (const language of ["zh-TW", "en"]) {
      const bundle: unknown = instance.getResourceBundle(language, "auth");
      expect(JSON.stringify(bundle)).not.toMatch(/subject/i);
    }
  });
});

describe("註冊頁與落地頁的文字在 auth 語言檔 (the landing page's half)", () => {
  it("has the landing card title and the link-unusable sentence at start-up, in both languages", () => {
    const instance = mod.initI18n();

    expect(instance.t("verifyEmail.title", { ns: "auth", lng: "zh-TW" })).toBe("完成註冊");
    expect(instance.t("verifyEmail.title", { ns: "auth", lng: "en" })).toBe("Finish Signing Up");
    expect(instance.t("oneTimeLink.unusable", { ns: "auth", lng: "zh-TW" })).toBe(
      "連結無法使用，請重新申請",
    );
    expect(instance.t("oneTimeLink.unusable", { ns: "auth", lng: "en" })).toBe(
      "This link can no longer be used. Please request a new one.",
    );
  });
});

describe("工作頁籤的文字啟動時就在 (workspace-tabs task 2.4)", () => {
  it.each([
    ["workspaceTabs.emptyBar", "沒有開啟的頁籤", "No open tabs"],
    ["workspaceTabs.pageName.dashboard", "儀表板", "Dashboard"],
    ["workspaceTabs.pageName.dataImport", "資料匯入與版本", "Data Import & Versions"],
    ["workspaceTabs.kindName.annotationWorkspace", "標記工作區", "Annotation Workspace"],
    ["workspaceTabs.chip.exceptionDisposition", "例外處置", "Exception Disposition"],
  ])("has %s in appShell at start-up, in both languages", (key, zhTW, en) => {
    const instance = mod.initI18n();

    expect(instance.t(key, { ns: "appShell", lng: "zh-TW" })).toBe(zhTW);
    expect(instance.t(key, { ns: "appShell", lng: "en" })).toBe(en);
  });
});

describe("申請頁與設定密碼頁的文字在 auth 語言檔", () => {
  it("has the request page, the set-password page and the invitee texts at start-up, in both languages", () => {
    const instance = mod.initI18n();
    const expected = [
      ["forgotPassword.title", "忘記密碼", "Forgot Password"],
      [
        "forgotPassword.sent",
        "若此電子郵件已註冊，重設連結已寄出，請查收信箱。",
        "If this email is registered, a reset link has been sent. Please check your inbox.",
      ],
      ["resetPassword.title", "重設密碼", "Reset Password"],
      [
        "resetPassword.successAllDevices",
        "所有裝置上的登入狀態都已失效，請用新密碼重新登入。",
        "You have been signed out on all devices. Please sign in with your new password.",
      ],
      ["setPassword.title", "設定密碼", "Set Password"],
    ] as const;

    for (const [key, zhTW, en] of expected) {
      expect(instance.t(key, { ns: "auth", lng: "zh-TW" })).toBe(zhTW);
      expect(instance.t(key, { ns: "auth", lng: "en" })).toBe(en);
    }
  });

  it("keeps no reset mail subject in the auth namespace", () => {
    const instance = mod.initI18n();

    for (const language of ["zh-TW", "en"]) {
      const bundle: unknown = instance.getResourceBundle(language, "auth");
      expect(JSON.stringify(bundle)).not.toMatch(/subject|主旨/i);
    }
  });
});

describe("a key missing from the current language (sidebar-nav P1, design D10)", () => {
  it("shows the Traditional Chinese text, never the key name", async () => {
    const i18n = mod.initI18n();
    // Simulate an English locale file without the 任務管理 nav item.
    const nav = Object.fromEntries(
      Object.entries(enAppShell.nav).filter(([key]) => key !== "taskManagement"),
    );
    i18n.removeResourceBundle("en", "appShell");
    i18n.addResourceBundle("en", "appShell", { ...enAppShell, nav });

    await mod.changeInterfaceLanguage("en");

    expect(i18n.t("nav.taskManagement", { ns: "appShell" })).toBe("任務管理");
    expect(i18n.t("nav.dashboard", { ns: "appShell" })).toBe("Dashboard");
    expect(i18n.t("nav.profile", { ns: "appShell" })).toBe("Profile");
  });
});

describe("changeInterfaceLanguage", () => {
  it("switches the interface, the page language and the remembered choice", async () => {
    const i18n = mod.initI18n();

    await mod.changeInterfaceLanguage("en");

    expect(mod.getCurrentLanguage()).toBe("en");
    expect(i18n.t("login.error.invalidCredentials", { ns: "auth" })).toBe(
      "Invalid email or password",
    );
    expect(document.documentElement.lang).toBe("en");
    expect(window.localStorage.getItem("labelsuite.lang")).toBe("en");
  });

  it("is remembered for the next start", async () => {
    mod.initI18n();
    await mod.changeInterfaceLanguage("en");

    vi.resetModules();
    const reloaded = await import("./index");
    reloaded.initI18n();

    expect(reloaded.getCurrentLanguage()).toBe("en");
  });

  it("still switches the interface when storage cannot be written", async () => {
    mod.initI18n();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    await mod.changeInterfaceLanguage("en");

    expect(mod.getCurrentLanguage()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });
});

describe("registerNamespace", () => {
  it("makes a namespace's keys available in both languages", async () => {
    const i18n = mod.initI18n();

    mod.registerNamespace("systemHealth", { "zh-TW": { probe: "中文" }, en: { probe: "English" } });

    expect(i18n.t("probe", { ns: "systemHealth" })).toBe("中文");
    await i18n.changeLanguage("en");
    expect(i18n.t("probe", { ns: "systemHealth" })).toBe("English");
    expect(mod.getCurrentLanguage()).toBe("en");
  });

  it("accepts the same namespace twice and keeps the latest text", () => {
    const i18n = mod.initI18n();
    const register = (text: string) => {
      mod.registerNamespace("systemHealth", { "zh-TW": { probe: text }, en: { probe: text } });
    };

    register("first");
    expect(() => {
      register("second");
    }).not.toThrow();
    expect(i18n.t("probe", { ns: "systemHealth" })).toBe("second");
  });
});

describe("作答控制項的文字只有一份 (annotation-answering 5.1)", () => {
  /** The words as `taskNew` had them before the controls moved, letter by letter. */
  const BEFORE = {
    "zh-TW": {
      text: "原始文本",
      labelTypes: "標籤類型",
      markedSpans: "已標記清單",
      overlap: "新圈選範圍與既有標記重疊：{{list}}，請重新選取。",
      overlapItem: "{{label}}「{{text}}」",
      entityTypes: "實體類型",
      entityList: "已標記實體",
      delete: "刪除",
      relationType: "關係類型",
      relationHelp:
        "在上方文字中反白選取後，依序按下按鈕：實體 → E1/Arg1、關係觸發詞 → Relation、實體 → E2/Arg2，最後按「新增」。",
      slotE1: "E1：{{value}}",
      slotRel: "Rel：{{value}}",
      slotE2: "E2：{{value}}",
      selection: "目前選取：{{value}}",
      none: "（無）",
      empty: "—",
      stepE1: "E1/Arg1",
      stepRel: "Relation",
      stepE2: "E2/Arg2",
      undo: "退回",
      add: "新增",
      selectFirst: "請先在文字中選取",
      triples: "已建立的三元組",
      noTriples: "（尚無三元組，請從上方新增）",
      typeButton: "類型",
      typeBadge: "類型：{{type}}",
      valueInput: "{{name}} 數值輸入",
      answerPlaceholder: "在此輸入回答…",
      count: "{{count}} / {{max}}",
      unifiedTitle: "整合預覽",
      notEntity: "該選取不是資料中的既有實體，請選取已高亮的實體",
      notMarked: "該選取不是已標記的實體，請先在上方標記實體",
      selector: {
        trigger: "選擇標籤",
        triggerCount: "已選 {{count}} 個 — 選擇標籤",
        title: "選擇階層標籤",
        close: "關閉標籤選擇器",
        search: "搜尋標籤名稱（含上層分類）",
        options: "可選標籤",
        noMatch: "找不到符合的標籤。",
        remove: "移除 {{path}}",
        added: "已新增 {{name}}，共已選 {{count}} 個",
        removed: "已移除 {{name}}，共已選 {{count}} 個",
        overLimit: "最多可選數量（{{max}}）大於可選節點數（{{count}}），視為不限。",
      },
      bypass: {
        label: "無法判定 (Bypass)",
        prefixed: "{{name}}：無法判定 (Bypass)",
      },
    },
    en: {
      text: "Text",
      labelTypes: "Label types",
      markedSpans: "Marked spans",
      overlap: "The new selection overlaps existing mark(s): {{list}}. Please reselect.",
      overlapItem: '{{label}} "{{text}}"',
      entityTypes: "Entity Type",
      entityList: "Entity List",
      delete: "Del",
      relationType: "Relation Type",
      relationHelp:
        "Select text above, then click in order: entity → E1/Arg1, trigger word → Relation, entity → E2/Arg2, then Add.",
      slotE1: "E1: {{value}}",
      slotRel: "Rel: {{value}}",
      slotE2: "E2: {{value}}",
      selection: "Selection: {{value}}",
      none: "(none)",
      empty: "—",
      stepE1: "E1/Arg1",
      stepRel: "Relation",
      stepE2: "E2/Arg2",
      undo: "Undo",
      add: "Add",
      selectFirst: "Select text first",
      triples: "{{name}}",
      noTriples: "(No triples yet — add above)",
      typeButton: "type",
      typeBadge: "type: {{type}}",
      valueInput: "{{name}} value input",
      answerPlaceholder: "Type your answer here…",
      count: "{{count}} / {{max}}",
      unifiedTitle: "Unified preview",
      notEntity: "Selection is not an existing entity — select a highlighted entity",
      notMarked: "That selection isn't a marked entity. Mark the entity above first.",
      selector: {
        trigger: "Choose labels",
        triggerCount: "{{count}} selected — choose labels",
        title: "Choose hierarchical labels",
        close: "Close label selector",
        search: "Search label names (matches parent categories too)",
        options: "Available labels",
        noMatch: "No matching labels.",
        remove: "Remove {{path}}",
        added: "Added {{name}}, {{count}} selected",
        removed: "Removed {{name}}, {{count}} selected",
        overLimit:
          "Max selections ({{max}}) exceeds the {{count}} selectable nodes; treated as unlimited.",
      },
      bypass: {
        label: "Unable to determine (Bypass)",
        prefixed: "{{name}}: Unable to determine (Bypass)",
      },
    },
  };

  it.each(["zh-TW", "en"] as const)(
    "has the same words as before the move, at start-up, in %s",
    (lng) => {
      const instance = mod.initI18n();

      expect(instance.getResourceBundle(lng, "answerControls")).toMatchObject(BEFORE[lng]);
    },
  );

  it.each(["taskNew", "annotationWorkspace"])("keeps no second copy in %s", (ns) => {
    const instance = mod.initI18n();

    for (const lng of ["zh-TW", "en"] as const) {
      const words = JSON.stringify(instance.getResourceBundle(lng, ns));
      for (const word of [BEFORE[lng].markedSpans, BEFORE[lng].undo, BEFORE[lng].bypass.prefixed])
        expect(words).not.toContain(JSON.stringify(word));
    }
  });
});

describe("the words of the list controls (list-controls design D5)", () => {
  it("are there at start-up in both languages, with the months and the weekdays", () => {
    const instance = mod.initI18n();
    const zh = instance.getFixedT("zh-TW", "listControls");
    const en = instance.getFixedT("en", "listControls");

    expect(zh("sort")).toBe("排序");
    expect(en("sort")).toBe("Sort");
    expect(zh("month", { year: 2026, name: zh("months.12") })).toBe("2026 年 12 月");
    expect(en("month", { year: 2026, name: en("months.12") })).toBe("December 2026");
    const days = [0, 1, 2, 3, 4, 5, 6];
    expect(days.map((day) => zh(`weekdays.${String(day)}`)).join(" ")).toBe("日 一 二 三 四 五 六");
    expect(days.map((day) => en(`weekdays.${String(day)}`)).join(" ")).toBe("Su Mo Tu We Th Fr Sa");
  });
});
