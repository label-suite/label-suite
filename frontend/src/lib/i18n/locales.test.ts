import { describe, expect, it, vi } from "vitest";

import { isRecord } from "@/lib/type-guards";

const NAMESPACES = [
  "admin",
  "annotationList",
  "annotationWorkspace",
  "answerControls",
  "appShell",
  "auth",
  "common",
  "dashboard",
  "devGallery",
  "devTabFixtures",
  "listControls",
  "profile",
  "systemHealth",
  "taskDetail",
  "taskList",
  "taskNew",
];
const LANGUAGES = ["en", "zh-TW"];

/** Every locale file, read straight from disk (not through i18next). */
const files = import.meta.glob<unknown>("./locales/*/*.json", { eager: true, import: "default" });

/** Returns the dotted path of every leaf key in a locale tree. */
function collectKeys(tree: unknown, prefix = ""): string[] {
  if (typeof tree !== "object" || tree === null || Array.isArray(tree)) {
    return [prefix];
  }
  return Object.entries(tree).flatMap(([key, value]) =>
    collectKeys(value, prefix === "" ? key : `${prefix}.${key}`),
  );
}

/** Throws an error naming every key that one language has and the other lacks. */
function assertSameKeys(namespace: string, byLanguage: Record<string, unknown>): void {
  const keySets = Object.entries(byLanguage).map(
    ([language, tree]) => [language, new Set(collectKeys(tree).filter(Boolean))] as const,
  );
  const problems = keySets.flatMap(([language, keys]) =>
    keySets
      .filter(([other]) => other !== language)
      .flatMap(([other, otherKeys]) =>
        [...otherKeys]
          .filter((key) => !keys.has(key))
          .map((key) => `${language}/${namespace} is missing "${key}" (present in ${other})`),
      ),
  );
  if (problems.length > 0) {
    throw new Error(problems.join("\n"));
  }
}

/** Groups the globbed files as namespace -> language -> tree. */
function groupByNamespace(): Map<string, Record<string, unknown>> {
  const grouped = new Map<string, Record<string, unknown>>();
  for (const [path, tree] of Object.entries(files)) {
    const match = /^\.\/locales\/([^/]+)\/([^/]+)\.json$/.exec(path);
    if (match?.[1] === undefined || match[2] === undefined) {
      throw new Error(`Unexpected locale file path: ${path}`);
    }
    const [, language, namespace] = match;
    grouped.set(namespace, { ...grouped.get(namespace), [language]: tree });
  }
  return grouped;
}

describe("locale files", () => {
  it("has every namespace in both languages", () => {
    const grouped = groupByNamespace();
    expect([...grouped.keys()].sort()).toEqual(NAMESPACES);
    for (const byLanguage of grouped.values()) {
      expect(Object.keys(byLanguage).sort()).toEqual(LANGUAGES);
    }
  });

  it.each(NAMESPACES)("has the same keys in zh-TW and en for %s", (namespace) => {
    const byLanguage = groupByNamespace().get(namespace) ?? {};
    expect(() => {
      assertSameKeys(namespace, byLanguage);
    }).not.toThrow();
  });

  it("fails and names the missing key when en/auth lacks a key zh-TW has", () => {
    const zhTW = files["./locales/zh-TW/auth.json"];
    const byLanguage = { "zh-TW": zhTW, en: { login: { error: {} } } };
    expect(() => {
      assertSameKeys("auth", byLanguage);
    }).toThrow('en/auth is missing "login.error.invalidCredentials" (present in zh-TW)');
  });

  it("fails and names the missing key when one language lacks a key", () => {
    const byLanguage = {
      "zh-TW": { title: "x", status: { ok: "x", down: "x" } },
      en: { title: "x", status: { ok: "x" } },
    };
    expect(() => {
      assertSameKeys("systemHealth", byLanguage);
    }).toThrow('en/systemHealth is missing "status.down" (present in zh-TW)');
  });
});

describe("auth locale text", () => {
  /** Reads one dotted key from a locale file, or undefined when it is absent. */
  function text(language: string, key: string): unknown {
    let node: unknown = files[`./locales/${language}/auth.json`];
    for (const part of key.split(".")) {
      node = isRecord(node) ? node[part] : undefined;
    }
    return node;
  }

  it.each([
    ["login.error.invalidCredentials", "帳號或密碼錯誤，請再試一次", "Invalid email or password"],
    [
      "login.error.googleRejected",
      "無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。",
      "You can't sign in with this Google account. If you need an account, ask an administrator to invite you.",
    ],
    [
      "login.error.sessionExpired",
      "登入已過期，請重新登入",
      "Session expired, please sign in again",
    ],
    ["login.error.sessionInvalid", "驗證失敗，請重新登入", "Authentication failed, please sign in"],
    [
      "login.error.unavailable",
      "平台暫時沒有回應，請稍後再試。",
      "The platform is not responding. Please try again later.",
    ],
  ])("has the approved text for %s (design D7, D12)", (key, zhTW, en) => {
    expect(text("zh-TW", key)).toBe(zhTW);
    expect(text("en", key)).toBe(en);
  });
});

describe("forgot-password and set-password locale text (reset-password task 6.2)", () => {
  /** Reads one dotted key from the auth locale file, or undefined when it is absent. */
  function text(language: string, key: string): unknown {
    let node: unknown = files[`./locales/${language}/auth.json`];
    for (const part of key.split(".")) {
      node = isRecord(node) ? node[part] : undefined;
    }
    return node;
  }

  it.each([
    ["forgotPassword.pageName", "忘記密碼", "Forgot Password"],
    ["forgotPassword.region", "忘記密碼", "Forgot Password"],
    ["forgotPassword.title", "忘記密碼", "Forgot Password"],
    [
      "forgotPassword.subtitle",
      "輸入你的電子郵件，我們將寄送重設連結",
      "Enter your email and we'll send you a reset link",
    ],
    ["forgotPassword.subtitleSent", "請查看你的信箱", "Check your inbox"],
    ["forgotPassword.email", "電子郵件", "Email"],
    ["forgotPassword.emailPlaceholder", "name@example.com", "name@example.com"],
    ["forgotPassword.submit", "寄送重設連結", "Send Reset Link"],
    ["forgotPassword.backToLogin", "返回登入", "Back to Login"],
    ["forgotPassword.error.emailRequired", "請輸入電子郵件", "Email is required"],
    [
      "forgotPassword.sent",
      "若此電子郵件已註冊，重設連結已寄出，請查收信箱。",
      "If this email is registered, a reset link has been sent. Please check your inbox.",
    ],
    ["resetPassword.pageName", "重設密碼", "Reset Password"],
    ["resetPassword.region", "重設密碼", "Reset Password"],
    ["resetPassword.title", "重設密碼", "Reset Password"],
    ["resetPassword.subtitle", "設定新密碼以完成重設", "Set a new password to complete your reset"],
    ["resetPassword.subtitleDone", "密碼已更新", "Password updated"],
    ["resetPassword.subtitleInvalid", "連結無效", "Invalid link"],
    ["resetPassword.subtitlePending", "連結尚未確認", "Link not yet confirmed"],
    ["resetPassword.newPassword", "新密碼", "New Password"],
    ["resetPassword.confirmPassword", "確認新密碼", "Confirm New Password"],
    ["resetPassword.passwordPlaceholder", "••••••••", "••••••••"],
    ["resetPassword.submit", "更新密碼", "Update Password"],
    ["resetPassword.backToLogin", "返回登入", "Back to Login"],
    ["resetPassword.error.newPasswordRequired", "請輸入新密碼", "Please enter a new password"],
    [
      "resetPassword.error.confirmPasswordRequired",
      "請輸入確認密碼",
      "Please confirm your password",
    ],
    ["resetPassword.error.passwordMismatch", "密碼不一致", "Passwords do not match"],
    [
      "resetPassword.success",
      "密碼重設成功，請重新登入。",
      "Password reset successfully. Please sign in.",
    ],
    [
      "resetPassword.successAllDevices",
      "所有裝置上的登入狀態都已失效，請用新密碼重新登入。",
      "You have been signed out on all devices. Please sign in with your new password.",
    ],
    ["resetPassword.goToLogin", "前往登入", "Go to Login"],
    ["resetPassword.requestNewLink", "重新申請", "Request New Link"],
    ["setPassword.pageName", "設定密碼", "Set Password"],
    ["setPassword.region", "設定密碼", "Set Password"],
    ["setPassword.title", "設定密碼", "Set Password"],
    ["setPassword.subtitle", "設定密碼以啟用你的帳號", "Set a password to activate your account"],
    ["setPassword.subtitleDone", "密碼已設定", "Password set"],
    ["setPassword.submit", "設定密碼", "Set Password"],
    [
      "setPassword.success",
      "密碼設定完成，請登入。",
      "Your password has been set. Please sign in.",
    ],
  ])("has the settled text for %s (clarification Q3, Q5, D3)", (key, zhTW, en) => {
    expect(text("zh-TW", key)).toBe(zhTW);
    expect(text("en", key)).toBe(en);
  });

  it.each(["forgotPassword.error.unavailable", "resetPassword.error.unavailable"])(
    "words %s exactly as login.error.unavailable in both languages",
    (key) => {
      for (const language of LANGUAGES) {
        expect(text(language, key)).toBe(text(language, "login.error.unavailable"));
      }
    },
  );

  it("has no rate-limit sentence for the request page (01-03 Q17)", () => {
    for (const language of LANGUAGES) {
      const page = text(language, "forgotPassword");
      expect(isRecord(page)).toBe(true);
      expect(JSON.stringify(page)).not.toMatch(/次數|too many|limit/i);
    }
  });
});

describe("appShell and common locale text", () => {
  /** Reads one dotted key from a namespace's locale file, or undefined when it is absent. */
  function text(language: string, namespace: string, key: string): unknown {
    let node: unknown = files[`./locales/${language}/${namespace}.json`];
    for (const part of key.split(".")) {
      node = isRecord(node) ? node[part] : undefined;
    }
    return node;
  }

  it.each([
    ["appShell", "nav.dashboard", "儀表板", "Dashboard"],
    ["appShell", "nav.taskManagement", "任務管理", "Task Management"],
    ["appShell", "nav.annotation", "標記作業", "Annotation"],
    ["appShell", "nav.review", "審核作業", "Review"],
    ["appShell", "nav.exceptionDisposition", "例外處置", "Exception Disposition"],
    ["appShell", "nav.datasetAnalysis", "資料集分析", "Dataset Analytics"],
    ["appShell", "nav.systemAdmin", "系統管理", "System Administration"],
    ["appShell", "nav.profile", "個人設定", "Profile"],
    ["appShell", "adminNav.userManagement", "使用者管理", "User Management"],
    ["appShell", "adminNav.roleSettings", "角色設定", "Role Settings"],
    ["appShell", "role.annotator", "標記員", "Annotator"],
    ["appShell", "role.reviewer", "審核員", "Reviewer"],
    ["appShell", "role.projectLeader", "專案負責人", "Project leader"],
    ["appShell", "role.generalUser", "一般使用者", "General user"],
    ["appShell", "role.systemAdmin", "系統管理員", "System Admin"],
    ["appShell", "shortcuts.open", "快捷鍵", "Keyboard shortcuts"],
    ["appShell", "shortcuts.title", "目前頁面可用快捷鍵", "Available shortcuts for this page"],
    ["appShell", "shortcuts.close", "關閉快捷鍵", "Close keyboard shortcuts"],
    ["appShell", "shortcuts.groups.global", "全域", "Global"],
    ["appShell", "shortcuts.actions.openOverview", "開啟快捷鍵總覽", "Open shortcut overview"],
    [
      "appShell",
      "shortcuts.actions.closeDialog",
      "關閉視窗或取消選取",
      "Close dialog or clear selection",
    ],
    [
      "appShell",
      "blocked.annotation",
      "你目前在任何任務都沒有標記或審核角色，所以還不能進入標記作業。",
      "You don't have an annotation or review role in any task yet, so you can't open Annotation.",
    ],
    [
      "appShell",
      "blocked.datasetAnalysis",
      "資料集分析只開放給專案負責人，你目前不是任何任務的專案負責人。",
      "Dataset analysis is only for project leads, and you don't lead any task right now.",
    ],
    ["appShell", "collapse.collapse", "收合側欄", "Collapse sidebar"],
    ["appShell", "collapse.expand", "展開側欄", "Expand sidebar"],
    ["appShell", "landmarks.mainNav", "主導覽", "Main navigation"],
    ["appShell", "landmarks.tools", "全域工具", "Global tools"],
    ["appShell", "landmarks.profileLink", "前往個人設定", "Go to Profile"],
    ["appShell", "signOut", "登出", "Sign out"],
    ["common", "brandHome", "Label Suite 首頁", "Label Suite home"],
    ["common", "languageToggle", "{{code}}，切換語言", "{{code}}, Switch language"],
    ["common", "theme.switchToDark", "切換為深色模式", "Switch to dark mode"],
    ["common", "theme.switchToLight", "切換為淺色模式", "Switch to light mode"],
  ])(
    "has the approved text for %s %s (sidebar-nav ui-design §文案)",
    (namespace, key, zhTW, en) => {
      expect(text("zh-TW", namespace, key)).toBe(zhTW);
      expect(text("en", namespace, key)).toBe(en);
    },
  );

  it("has phone labels with soft hyphens in English and the plain labels in zh-TW (Q13)", () => {
    const SHY = "\u00AD";
    const plain = [
      "dashboard",
      "taskManagement",
      "annotation",
      "review",
      "exceptionDisposition",
      "datasetAnalysis",
      "systemAdmin",
      "profile",
    ];
    for (const key of plain) {
      expect(text("zh-TW", "appShell", `navMobile.${key}`)).toBe(
        text("zh-TW", "appShell", `nav.${key}`),
      );
      const phone = text("en", "appShell", `navMobile.${key}`);
      expect(typeof phone === "string" ? phone.replaceAll(SHY, "") : phone).toBe(
        text("en", "appShell", `nav.${key}`),
      );
    }
    expect(text("en", "appShell", "navMobile.dashboard")).toBe(`Dash${SHY}board`);
    expect(text("en", "appShell", "navMobile.taskManagement")).toBe(`Task Man${SHY}age${SHY}ment`);
    expect(text("en", "appShell", "navMobile.annotation")).toBe(`Anno${SHY}ta${SHY}tion`);
    expect(text("en", "appShell", "navMobile.datasetAnalysis")).toBe(
      `Data${SHY}set Ana${SHY}lyt${SHY}ics`,
    );
    expect(text("en", "appShell", "navMobile.systemAdmin")).toBe(
      `Sys${SHY}tem Admin${SHY}is${SHY}tra${SHY}tion`,
    );
    expect(text("en", "appShell", "navMobile.profile")).toBe("Profile");
  });

  it("儀表板的語言檔啟動時就在: auth no longer keeps the temporary landing page (dashboard-shell D8)", () => {
    for (const language of LANGUAGES) {
      expect(text(language, "auth", "dashboard")).toBeUndefined();
      const all = JSON.stringify(files[`./locales/${language}/auth.json`]);
      expect(all).not.toContain("你已登入");
      expect(all).not.toContain("儀表板還在建置中");
      expect(all).not.toContain("You're signed in");
    }
  });

  it("no longer keeps the shared components' text under auth (design D10)", () => {
    expect(text("zh-TW", "auth", "nav")).toBeUndefined();
    expect(text("en", "auth", "nav")).toBeUndefined();
    // Signing out moved to the sidebar: its text is appShell's `signOut`.
    expect(text("zh-TW", "auth", "dashboard.signOut")).toBeUndefined();
    expect(text("en", "auth", "dashboard.signOut")).toBeUndefined();
  });

  it("no longer keeps the gallery's own theme switch text (clarification Q5)", () => {
    expect(text("zh-TW", "devGallery", "theme")).toBeUndefined();
    expect(text("en", "devGallery", "theme")).toBeUndefined();
  });
});

describe("dashboard locale text (dashboard-shell ui-design §文案)", () => {
  /** Reads one dotted key from a dashboard locale file, or undefined when it is absent. */
  function text(language: string, key: string): unknown {
    let node: unknown = files[`./locales/${language}/dashboard.json`];
    for (const part of key.split(".")) {
      node = isRecord(node) ? node[part] : undefined;
    }
    return node;
  }

  const card = (id: string, field: string) => `entry.cards.${id}.${field}`;
  const step = (id: string, n: number, field: string) =>
    `entry.cards.${id}.steps.step${String(n)}.${field}`;

  it.each([
    ["pageName", "儀表板", "Dashboard"],
    ["title", "儀表板", "Dashboard"],
    [
      "subtitle",
      "掌握任務進度與團隊協作狀態",
      "Track task progress and team collaboration at a glance",
    ],
    ["loading", "載入中", "Loading"],
    ["error.title", "儀表板載入失敗", "Failed to load dashboard"],
    [
      "error.description",
      "無法載入任務成員資格資料，請稍後再試。",
      "Task membership data could not be loaded. Please try again.",
    ],
    ["error.retry", "重試", "Retry"],
    ["entry.title", "開始你的第一個工作流程", "Start Your First Workflow"],
    [
      "entry.subtitle",
      "建立一個任務，或等專案負責人把你加入任務。",
      "Create a task, or wait for a project lead to add you to one.",
    ],
    [card("leader", "title"), "建立標記專案", "Create Labeling Project"],
    [
      card("leader", "description"),
      "上傳資料、設定標籤規則、指派團隊成員。",
      "Upload data, set labeling rules, and assign team members.",
    ],
    [card("leader", "cta"), "開始建立任務", "Start Creating Task"],
    [step("leader", 1, "name"), "建立任務", "Create Task"],
    [
      step("leader", 1, "description"),
      "設定任務目標與標籤規則",
      "Define task objectives and label rules",
    ],
    [step("leader", 2, "name"), "上傳資料", "Upload Data"],
    [
      step("leader", 2, "description"),
      "上傳第一批資料，確認可被系統讀取",
      "Upload the first batch and verify parsing",
    ],
    [step("leader", 3, "name"), "指派人員", "Assign Team"],
    [
      step("leader", 3, "description"),
      "指派至少 1 位標記員與 1 位審核員",
      "Assign at least one annotator and one reviewer",
    ],
    [card("annotator", "title"), "進行資料標記", "Conduct Data Labeling"],
    [
      card("annotator", "description"),
      "查看待辦任務，完成資料標記並送出結果。",
      "View pending tasks, complete data labeling, and submit results.",
    ],
    [step("annotator", 1, "name"), "開啟任務", "Open Task"],
    [
      step("annotator", 1, "description"),
      "進入標記工作區，查看待辦任務",
      "Enter the annotation workspace and view pending items",
    ],
    [step("annotator", 2, "name"), "進行標記", "Annotate"],
    [
      step("annotator", 2, "description"),
      "依照標籤規則，完成標記工作",
      "Follow label rules and complete annotation work",
    ],
    [step("annotator", 3, "name"), "送出標記", "Submit Annotation"],
    [
      step("annotator", 3, "description"),
      "自我檢查標記一致性，送出標記結果",
      "Self-check consistency, then submit results",
    ],
    [card("reviewer", "title"), "進行標記審核", "Conduct Labeling Review"],
    [
      card("reviewer", "description"),
      "逐標記員獨立審核，直接修正結果，歧異交付仲裁。",
      "Review each annotator independently, correct results directly, and arbitrate disputes.",
    ],
    [step("reviewer", 1, "name"), "審核標記", "Review Annotations"],
    [
      step("reviewer", 1, "description"),
      "檢查標記內容，檢視標記與依據",
      "Inspect annotation content and compare against guidelines",
    ],
    [step("reviewer", 2, "name"), "修正或仲裁", "Correct or Arbitrate"],
    [
      step("reviewer", 2, "description"),
      "通過、修正或無法裁決；歧異交付仲裁與例外池",
      "Approve, modify, or cannot adjudicate; disputes go to arbitration and the exception pool",
    ],
    [step("reviewer", 3, "name"), "完成審核", "Complete Review"],
    [
      step("reviewer", 3, "description"),
      "確認審核列表，標記任務完成",
      "Confirm review list and mark task complete",
    ],
    ["stats.title", "平台使用者統計", "Platform Stats"],
    ["stats.subtitle", "系統概況", "System overview"],
    ["stats.totalUsers.label", "總用戶", "Total Users"],
    ["stats.totalUsers.value", "0 人", "0 Users"],
    ["stats.projectLeaders.label", "專案負責人", "Project Leaders"],
    ["stats.projectLeaders.value", "0 人", "0 Leaders"],
    ["stats.annotators.label", "標記員", "Annotators"],
    ["stats.annotators.value", "0 人", "0 Annotators"],
    ["stats.reviewers.label", "審核員", "Reviewers"],
    ["stats.reviewers.value", "0 人", "0 Reviewers"],
    [
      "stats.demoNote",
      "示範用靜態值：這些指標卡尚未接上實際資料，算法另案定義。",
      "Demo static values: these metric cards are not yet connected to real data; how they are calculated is defined separately.",
    ],
  ])("has the approved text for %s", (key, zhTW, en) => {
    expect(text("zh-TW", key)).toBe(zhTW);
    expect(text("en", key)).toBe(en);
  });

  it("uses 送出 for card B and never 提交 anywhere in the zh-TW file (clarification Q12)", () => {
    const raw = JSON.stringify(files["./locales/zh-TW/dashboard.json"]);
    expect(raw).not.toContain("提交");
    for (const key of [
      card("annotator", "description"),
      step("annotator", 3, "name"),
      step("annotator", 3, "description"),
    ]) {
      expect(text("zh-TW", key)).toContain("送出");
    }
  });
});

describe("dashboard namespace preload (frontend-i18n 儀表板的語言檔啟動時就在)", () => {
  it("answers the dashboard heading right after start-up, with no page opened", async () => {
    vi.resetModules();
    window.localStorage.clear();
    const mod = await import("./index");
    mod.initI18n();
    expect(mod.i18n.t("title", { ns: "dashboard" })).toBe("儀表板");
    await mod.changeInterfaceLanguage("en");
    expect(mod.i18n.t("title", { ns: "dashboard" })).toBe("Dashboard");
    window.localStorage.clear();
  });
});

describe("the no-response sentence (self-register design D12)", () => {
  /** Reads a dotted key from a locale tree. */
  function lookup(tree: unknown, path: string): unknown {
    return path.split(".").reduce<unknown>((node, part) => {
      if (typeof node !== "object" || node === null) {
        return undefined;
      }
      const entries: [string, unknown][] = Object.entries(node);
      return entries.find(([key]) => key === part)?.[1];
    }, tree);
  }

  it.each(LANGUAGES)(
    "is the same words for sign-in, register and the landing page in %s",
    (language) => {
      const auth = files[`./locales/${language}/auth.json`];
      const login = lookup(auth, "login.error.unavailable");

      expect(typeof login).toBe("string");
      expect(lookup(auth, "register.error.unavailable")).toBe(login);
      expect(lookup(auth, "verifyEmail.unavailable")).toBe(login);
    },
  );

  it("is the sentence clarification D13 settled", () => {
    expect(lookup(files["./locales/zh-TW/auth.json"], "register.error.unavailable")).toBe(
      "平台暫時沒有回應，請稍後再試。",
    );
    expect(lookup(files["./locales/en/auth.json"], "register.error.unavailable")).toBe(
      "The platform is not responding. Please try again later.",
    );
  });

  it("uses the settled name-length sentence (clarification D13)", () => {
    expect(lookup(files["./locales/zh-TW/auth.json"], "register.error.nameTooLong")).toBe(
      "姓名最多 100 字",
    );
    expect(lookup(files["./locales/en/auth.json"], "register.error.nameTooLong")).toBe(
      "Name must be 100 characters or fewer",
    );
  });
});

describe("profile locale text (profile-settings ui-design §語言檔鍵)", () => {
  /** Reads one dotted key from a namespace file, or undefined when it is absent. */
  function text(language: string, namespace: string, key: string): unknown {
    let node: unknown = files[`./locales/${language}/${namespace}.json`];
    for (const part of key.split(".")) {
      node = isRecord(node) ? node[part] : undefined;
    }
    return node;
  }

  it.each([
    [
      "reauth.limited",
      "嘗試次數過多，請 30 分鐘後再試",
      "Too many attempts. Try again in 30 minutes.",
    ],
    ["google.currentPassword", "現有密碼", "Current password"],
    [
      "google.confirmHint",
      "為了確認是你本人，連結前請輸入現有密碼",
      "To confirm it's you, enter your current password before linking",
    ],
    ["google.confirm", "確認並前往 Google", "Confirm and continue to Google"],
    ["google.cancel", "取消", "Cancel"],
    [
      "google.failed",
      "沒有連結 Google 帳號，請再試一次",
      "Your Google account was not linked. Please try again.",
    ],
    ["notif.toggleLabel", "{{event}} — {{channel}}", "{{event}} — {{channel}}"],
  ])("has the settled text for %s", (key, zhTW, en) => {
    expect(text("zh-TW", "profile", key)).toBe(zhTW);
    expect(text("en", "profile", key)).toBe(en);
  });

  it.each(LANGUAGES)(
    "reuses the auth sentences for the name limit and no response in %s",
    (language) => {
      expect(text(language, "profile", "info.error.nameTooLong")).toBe(
        text(language, "auth", "register.error.nameTooLong"),
      );
      expect(text(language, "profile", "error.unavailable")).toBe(
        text(language, "auth", "login.error.unavailable"),
      );
    },
  );

  it.each(LANGUAGES)("names and describes the six configurable events in %s", (language) => {
    for (const eventKey of [
      "annotation_completed",
      "review_completed",
      "trial_completed",
      "formal_annotation_completed",
      "annotation_list_assigned",
      "review_list_assigned",
    ]) {
      expect(typeof text(language, "profile", `notif.events.${eventKey}.name`)).toBe("string");
      expect(typeof text(language, "profile", `notif.events.${eventKey}.trigger`)).toBe("string");
    }
  });
});

describe("disabled navigation and no-task-role dashboard copy (sidebar-task-role-disable task 2.2)", () => {
  /** Reads one dotted key from a namespace's locale file, or undefined when it is absent. */
  function text(language: string, namespace: string, key: string): unknown {
    let node: unknown = files[`./locales/${language}/${namespace}.json`];
    for (const part of key.split(".")) {
      node = isRecord(node) ? node[part] : undefined;
    }
    return node;
  }

  it.each([
    [
      "appShell",
      "navHint.annotation",
      "你還沒有參與任何任務。被加入任務擔任標記員、審核員或專案負責人之後，就能使用標記作業。",
      "You aren't on any task yet. Once you're added to a task as an annotator, reviewer or project lead, you can use Annotation.",
    ],
    [
      "appShell",
      "navHint.datasetAnalysis",
      "資料集分析只開放給專案負責人。你成為任一個任務的專案負責人之後，就能使用。",
      "Dataset analysis is only for project leads. You can use it once you lead a task.",
    ],
    [
      "appShell",
      "blocked.datasetAnalysis",
      "資料集分析只開放給專案負責人，你目前不是任何任務的專案負責人。",
      "Dataset analysis is only for project leads, and you don't lead any task right now.",
    ],
    [
      "dashboard",
      "entry.subtitle",
      "建立一個任務，或等專案負責人把你加入任務。",
      "Create a task, or wait for a project lead to add you to one.",
    ],
    [
      "dashboard",
      "entry.subtitleTwoCards",
      "等專案負責人把你加入任務，就能開始標記或審核。",
      "Once a project lead adds you to a task, you can start annotating or reviewing.",
    ],
    [
      "dashboard",
      "entry.cards.annotator.note",
      "被加入任務擔任標記員之後，就能從側欄開始標記。",
      "Once you're added to a task as an annotator, you can start annotating from the sidebar.",
    ],
    [
      "dashboard",
      "entry.cards.reviewer.note",
      "被加入任務擔任審核員之後，就能從側欄開始審核。",
      "Once you're added to a task as a reviewer, you can start reviewing from the sidebar.",
    ],
  ])(
    "has the spec's exact text for %s %s (07-01 Q31, Q32; 02-01 Q24, Q25)",
    (namespace, key, zhTW, en) => {
      expect(text("zh-TW", namespace, key)).toBe(zhTW);
      expect(text("en", namespace, key)).toBe(en);
    },
  );

  it("drops the old buttons of cards B and C: no annotator or reviewer cta in either language", () => {
    for (const language of LANGUAGES) {
      expect(text(language, "dashboard", "entry.cards.annotator.cta")).toBeUndefined();
      expect(text(language, "dashboard", "entry.cards.reviewer.cta")).toBeUndefined();
      expect(text(language, "dashboard", "entry.cards.leader.cta")).toBeDefined();
    }
  });

  it("keeps none of the replaced sentences in either language", () => {
    const replaced = [
      "從三個行動入口開始，快速達成第一個可交付成果",
      "從兩個行動入口開始，快速達成第一個可交付成果",
      "資料集分析需要你在這個任務擔任專案負責人或審核員。",
      "Use these three action entry points to reach your first success quickly.",
      "Use these two action entry points to reach your first success quickly.",
      "Dataset Analytics requires you to be the project leader or a reviewer on this task.",
    ];
    for (const language of LANGUAGES) {
      for (const namespace of ["appShell", "dashboard"]) {
        const leaves = JSON.stringify(files[`./locales/${language}/${namespace}.json`]);
        for (const sentence of replaced) {
          expect(leaves, `${language}/${namespace}`).not.toContain(sentence);
        }
      }
    }
  });
});

describe("agreement metric names (iaa-metric-registry)", () => {
  // The words the registered metrics' names are built on, in both languages.
  it.each(["Krippendorff", "ICC", "Intraclass", "Pairwise"])(
    "holds no metric name in any locale file: the platform supplies them (%s)",
    (word) => {
      for (const [path, tree] of Object.entries(files)) {
        expect(JSON.stringify(tree), `${path} holds ${word}`).not.toContain(word);
      }
    },
  );
});

describe("the name of the status 「等待 IAA 確認」 (spec 03-01, #1268)", () => {
  function text(namespace: string, key: string): unknown {
    let node: unknown = files[`./locales/en/${namespace}.json`];
    for (const part of key.split(".")) node = isRecord(node) ? node[part] : undefined;
    return node;
  }

  it("is the task list's wherever an English sentence names it", () => {
    const name = text("taskList", "statuses.waiting_iaa_confirmation");

    expect(name).toBe("Awaiting IAA Confirmation");
    for (const key of ["dryRun.title", "dryRun.description", "dryRunRound.title"]) {
      expect(text("taskDetail", `overview.decision.${key}`)).toContain(name);
    }
    for (const [path, tree] of Object.entries(files)) {
      expect(JSON.stringify(tree), path).not.toMatch(/waiting for IAA confirmation/i);
    }
  });
});
