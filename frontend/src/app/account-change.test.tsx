/**
 * Another account signed in in another tab of this browser (dataset-classify
 * design D17; spec 07-02 §切換頁籤與狀態還原 第 6 條, 03-02 §離開這一頁與重新整理
 * 第 9、10 條, 03-03 §設定分頁的區塊導覽與編輯 第 26 條), through the real router,
 * guards and shell. The tabs of a browser share its cookies: here the CSRF
 * cookie's value stands for the session, and MSW answers for whoever has it.
 */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionUserData } from "@/api/generated/label-suite.schemas";
import {
  WORKSPACE_TABS_STORAGE_KEY,
  clearWorkspaceTabs,
  getWorkspaceTabsSnapshot,
} from "@/features/app-shell";
import {
  notFound as listNotFound,
  taskHandler as listTaskHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  exceptionBackend,
  exceptionUnit,
  exceptionUrl,
} from "@/features/annotation/annotation-workspace/exception/exception-fixtures.test-helper";
import {
  hasUnsavedExceptions,
  pruneUnsavedExceptions,
} from "@/features/annotation/annotation-workspace/exception/unsaved-exceptions";
import {
  reviewBackend,
  reviewUrl,
} from "@/features/annotation/annotation-workspace/review/review-fixtures.test-helper";
import {
  hasLosableReviews,
  hasMarkedReviews,
  pruneUnsavedReviews,
} from "@/features/annotation/annotation-workspace/review/unsaved-reviews";
import {
  idOf,
  workspaceBackend,
  workspaceUrl,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { hasUnsavedLeaderRulings } from "@/features/annotation";
import {
  leaderBackend,
  leaderUnit,
} from "@/features/annotation/leader-rulings/leader-fixtures.test-helper";
import { getToastSnapshot } from "@/features/app-shell/toast-store";
import { keptTaskInvitation } from "@/features/auth";
import {
  createErrorResponse,
  createdResponse,
  createTaskHandler,
} from "@/features/task-management/task-new/create/create-task.test-helper";
import { finishAll } from "@/features/task-management/task-new/dataset/worker-stand-in.test-helper";
import { createDraftPersistence } from "@/features/task-management/task-new/draft-persistence";
import { setDraftPersistence } from "@/features/task-management/task-new/draft-persistence-browser";
import {
  channelHub,
  memoryDatabase,
  memoryTabIds,
  tabDeps,
  type MemoryDatabase,
} from "@/features/task-management/task-new/draft-persistence.test-helper";
import {
  addDatasetFiles,
  getTaskNewDraft,
  isTaskNewDirty,
  resetTaskNewDraft,
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  setStep,
  setTaskName,
} from "@/features/task-management/task-new/task-new-draft-store";
import {
  classifyEverything,
  recordsFile,
} from "@/features/task-management/task-new/task-new-host.test-helper";
import { overviewHandler } from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import {
  TASK_ID,
  TASK_NAME,
  getTaskHandler,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { stubDatasetWorkers } from "@/features/task-management/task-detail/settings/basic-info/basic-info.test-helper";
import {
  basicInfoHandler,
  datasetHandler,
  datasetImpactHandler,
  datasetSaveHandler,
  detailHandler,
  settingsBody,
  settingsData,
  settingsOptionsHandler,
  settingsUrl,
} from "@/features/task-management/task-detail/settings/settings-fixtures.test-helper";
import {
  TASKS_URL,
  pageBody,
  pageHandler,
  taskItem,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { clearInvalidInvitation, markInvalidInvitation } from "@/lib/invalid-invitation";
import { peekListFocus, requestListFocusAt } from "@/lib/list-focus";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  CURRENT_PASSWORD_URL,
  CURRENT_PROFILE_URL,
  EMAIL_CHANGES_URL,
  NOTIFICATION_PREFERENCES_URL,
  SPEC_PROFILE,
  preferencesHandler,
  profileBody,
  profileErrorResponse,
  profileHandler,
} from "@/test/profile-fixtures";
import { ROLE_MATRIX_URL, roleMatrixHandler } from "@/test/role-matrix-fixtures";
import { SAMPLE_ADMIN, SPEC_MEMBER, signedInHandler } from "@/test/session-fixtures";

import { answeringBackend } from "./annotation-workspace-page.answers.test-helper";
import type { AppRouter } from "./router";
import {
  DASHBOARD_PATH,
  LIST_PATH,
  currentUrl,
  openAt,
  tabNames,
} from "./task-list-page.test-helper";
import { NEW_PATH, createClosed, standIns, stepOne } from "./task-new-page.test-helper";

const DETAIL_URL = `/task-management/task-detail?task_id=${TASK_ID}`;
const SETTINGS_URL = `${DETAIL_URL}&tab=settings`;
const NOTICE = {
  "zh-TW": "已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。",
  en: "Another account is now signed in. Unsent content from the previous account was cleared.",
} as const;
const DENIED = {
  "zh-TW": "無權限建立任務",
  en: "You don't have permission to create tasks.",
} as const;
const EDIT_BASICS = /^(編輯基本資料|Edit Task basics)$/i;
const OTHER_ADMIN_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const LANGUAGES = ["zh-TW", "en"] as const;

/** Account B: a platform member too, who does not lead or join A's task. */
const OTHER: SessionUserData = { ...SAMPLE_ADMIN, role: "user", name: "帳號乙" };

let session = "session-1";

/** Someone signs in in another tab of the browser: the cookies change, this tab hears nothing. */
function signInElsewhere(user: SessionUserData): void {
  session = `session-of-${user.id}-${String(Math.random())}`;
  server.use(signedInHandler(user));
}

const notices = () => screen.queryAllByText((text) => Object.values<string>(NOTICE).includes(text));

/**
 * No notice was raised. It asks the shell's store, which is set at the moment
 * of the change: the notice itself is drawn a little later, so its absence
 * from the page would prove nothing yet.
 */
function expectNoNotice(): void {
  expect(Object.values<string | undefined>(NOTICE)).not.toContain(getToastSnapshot()?.message);
}

const recentlyClosed = () => getWorkspaceTabsSnapshot().state.recentlyClosed;

/** Goes to `url` and waits for its page's heading, so the tab is no longer a fresh one. */
async function go(router: AppRouter, url: string, heading: string): Promise<void> {
  await act(async () => {
    await router.navigate(url);
  });
  await screen.findByRole("heading", { level: 1, name: heading });
}

beforeEach(() => {
  session = "session-1";
  vi.spyOn(document, "cookie", "get").mockImplementation(() => `__Host-ls_csrf=${session}`);
  server.use(
    getTaskHandler(taskData()).handler,
    overviewHandler().handler,
    detailHandler(settingsData()).handler,
    settingsOptionsHandler().handler,
    datasetHandler().handler,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setDraftPersistence(null);
  resetTaskNewDraft();
  clearInvalidInvitation();
});

describe("the workspace tabs", () => {
  /** The dashboard, the list and the task open, 個人設定 closed again; on `last`. */
  async function threeTabs(user: UserEvent, last: string): Promise<AppRouter> {
    server.use(pageHandler({ items: [taskItem({ id: TASK_ID, name: TASK_NAME })] }));
    const router = openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await go(router, "/account/profile", "個人設定");
    await user.click(await screen.findByRole("button", { name: "關閉 個人設定" }));
    await go(router, LIST_PATH, "任務列表");
    await screen.findByRole("link", { name: TASK_NAME });
    await go(router, DETAIL_URL, TASK_NAME);
    if (last !== DETAIL_URL) await go(router, last, "任務列表");
    expect(tabNames()).toHaveLength(3);
    expect(recentlyClosed()).toHaveLength(1);
    return router;
  }

  function expectOneTab(url: string): void {
    const { state } = getWorkspaceTabsSnapshot();
    expect(state.tabs.map((tab) => tab.url)).toEqual([url]);
    expect(recentlyClosed()).toEqual([]);
    expect(document.body.textContent).not.toContain(TASK_NAME);
    expect(window.sessionStorage.getItem(WORKSPACE_TABS_STORAGE_KEY)).not.toContain(TASK_NAME);
    expectNoNotice();
  }

  it("[07-02-S87] 別的分頁換了帳號時清空頁籤 (1): a search on the task list lists B's tasks under one tab", async () => {
    const user = userEvent.setup();
    await threeTabs(user, LIST_PATH);
    await screen.findByRole("link", { name: TASK_NAME });

    signInElsewhere(OTHER);
    server.use(pageHandler({ items: [taskItem({ name: "乙的任務" })] }));
    await user.type(screen.getByRole("searchbox"), "任務");

    expect(await screen.findByRole("link", { name: "乙的任務" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: TASK_NAME })).toBeNull();
    });
    expect(currentUrl().startsWith(LIST_PATH)).toBe(true);
    expectOneTab(currentUrl());
    await user.click(screen.getByRole("button", { name: "已開啟 1 頁" }));
    expect(await screen.findByRole("button", { name: "重開剛關閉的" })).toBeDisabled();
  });

  it("[07-02-S87] 別的分頁換了帳號時清空頁籤 (2): the settings of a task B cannot see end in the not-found screen", async () => {
    const user = userEvent.setup();
    await threeTabs(user, DETAIL_URL);

    signInElsewhere(OTHER);
    server.use(getTaskHandler("NOT_FOUND").handler);
    await user.click(screen.getByRole("tab", { name: "設定" }));

    expect(await screen.findByRole("heading", { name: "找不到任務" })).toBeInTheDocument();
    expectOneTab(SETTINGS_URL);
  });

  it.each(LANGUAGES)(
    "[07-02-S87] 別的分頁換了帳號時清空頁籤 (3): unsent content in tabs not shown goes with one notice (%s)",
    async (language) => {
      const user = userEvent.setup();
      const router = await threeTabs(user, DETAIL_URL);
      await user.click(screen.getByRole("tab", { name: "設定" }));
      await user.click(await screen.findByRole("button", { name: "編輯基本資料" }));
      await user.type(screen.getByLabelText(/任務名稱/), "改過的名稱");
      await go(router, NEW_PATH, "新增任務");
      await stepOne();
      await fillTo("labelConfig");
      await go(router, LIST_PATH, "任務列表");
      const unsaved = getWorkspaceTabsSnapshot().state.tabs.filter((tab) => tab.unsaved);
      expect(unsaved).toHaveLength(2);
      await act(async () => {
        await changeInterfaceLanguage(language);
      });

      signInElsewhere(OTHER);
      server.use(pageHandler({ items: [taskItem({ name: "乙的任務" })] }));
      await user.type(screen.getByRole("searchbox"), "任務");

      expect(await screen.findByText(NOTICE[language])).toBeInTheDocument();
      expect(await screen.findByRole("link", { name: "乙的任務" })).toBeInTheDocument();
      expect(notices()).toHaveLength(1);
      expect(getWorkspaceTabsSnapshot().state.tabs.map((tab) => tab.url)).toEqual([currentUrl()]);
      expect(recentlyClosed()).toEqual([]);
      expect(isTaskNewDirty()).toBe(false);
      const stored = JSON.stringify(
        [window.sessionStorage, window.localStorage].map((storage) => Object.entries(storage)),
      );
      for (const text of [TASK_NAME, "改過的名稱", "機密任務", "SECRET-VALUE"]) {
        expect(document.body.textContent).not.toContain(text);
        expect(stored).not.toContain(text);
      }

      // Nothing waits for A in the settings either.
      await go(router, SETTINGS_URL, TASK_NAME);
      expect(await screen.findByRole("button", { name: EDIT_BASICS })).toBeInTheDocument();
    },
  );

  it("[07-02-S88] 同一個帳號重新登入時內容還在 (1): New Task keeps its step and its file", async () => {
    const user = userEvent.setup();
    const router = openAt(LIST_PATH);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    await go(router, DETAIL_URL, TASK_NAME);
    await go(router, NEW_PATH, "新增任務");
    await stepOne();
    await fillTo("labelConfig");

    signInElsewhere(SPEC_MEMBER);
    await user.click(screen.getByRole("button", { name: "上一步" }));

    expect(await screen.findByRole("heading", { level: 2, name: "欄位分類" })).toBeInTheDocument();
    expect(getTaskNewDraft()).toMatchObject({ taskName: "機密任務" });
    expect(getTaskNewDraft().files).toHaveLength(1);
    expect(tabNames()).toHaveLength(3);
    expectNoNotice();
  });

  it("[07-02-S88] 同一個帳號重新登入時內容還在 (2): the sampling settings are saved", async () => {
    const user = userEvent.setup();
    const sent: unknown[] = [];
    server.use(
      http.put(settingsUrl("task-sampling"), async ({ request }) => {
        sent.push(await request.json());
        const saved = settingsData();
        return HttpResponse.json(
          settingsBody({ ...saved, sampling: { ...saved.sampling, minAnnotators: 4 } }),
        );
      }),
    );
    const router = openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await go(router, LIST_PATH, "任務列表");
    await go(router, SETTINGS_URL, TASK_NAME);
    await user.click(await screen.findByRole("tab", { name: "抽樣設定" }));
    await user.click(await screen.findByRole("button", { name: "編輯抽樣設定" }));
    await user.clear(screen.getByLabelText("最少標記者數"));
    await user.type(screen.getByLabelText("最少標記者數"), "4");

    signInElsewhere(SPEC_MEMBER);
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByText("抽樣設定已更新")).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ minAnnotators: 4 });
    expect(tabNames()).toHaveLength(3);
    expectNoNotice();
  });
});

/** Fills New Task and stands on `step`. */
async function fillTo(step: "labelConfig" | "guidelines"): Promise<void> {
  await act(async () => {
    setTaskName("機密任務");
    addDatasetFiles([recordsFile(100, { note: "SECRET-VALUE" })]);
    await finishAll(standIns);
    setCategoryKeys(["classification"]);
    setOutputTypeKeys(["single_label"]);
    setInputTypeKey("single_item");
    classifyEverything();
    setStep("labelConfig");
    await finishAll(standIns);
    if (step === "labelConfig") return;
    setStep("startup");
    setStep("guidelines");
  });
}

describe("New Task", () => {
  let database: MemoryDatabase;
  let tabIds: ReturnType<typeof memoryTabIds>;

  /** This tab's saving, a new one for each page load. */
  function load(): ReturnType<typeof createDraftPersistence> {
    const saving = createDraftPersistence({ ...tabDeps(database, channelHub(), "tab-a"), tabIds });
    setDraftPersistence(saving);
    return saving;
  }

  beforeEach(() => {
    database = memoryDatabase();
    tabIds = memoryTabIds();
  });

  /** The blank first step in either language, and nothing of A in the page or the browser. */
  async function expectBlank(): Promise<void> {
    expect(await screen.findByRole("textbox", { name: /任務名稱|Task name/ })).toHaveValue("");
    await waitFor(() => {
      expect(database.entries.size).toBe(0);
    });
    expect(isTaskNewDirty()).toBe(false);
    expect(getTaskNewDraft().step).toBe("basicInfo");
    expect(document.body.textContent).not.toMatch(/機密任務|rows-100|SECRET-VALUE/);
    expect(window.sessionStorage.getItem(WORKSPACE_TABS_STORAGE_KEY)).not.toContain("機密任務");
    expect(getWorkspaceTabsSnapshot().state.tabs.map((tab) => tab.url)).toEqual([NEW_PATH]);
  }

  /** F5 in this tab: the page's memory goes, its sessionStorage and the database stay. */
  async function reload(): Promise<void> {
    cleanup();
    const stored = window.sessionStorage.getItem(WORKSPACE_TABS_STORAGE_KEY);
    setDraftPersistence(createDraftPersistence(tabDeps(memoryDatabase(), channelHub(), "gone")));
    resetTaskNewDraft({ createWorker: standIns.createWorker });
    clearWorkspaceTabs();
    if (stored !== null) window.sessionStorage.setItem(WORKSPACE_TABS_STORAGE_KEY, stored);
    load();
    openAt(NEW_PATH);
    await screen.findByRole("textbox", { name: /任務名稱|Task name/ });
  }

  describe.each(LANGUAGES)("%s", (language) => {
    beforeEach(async () => {
      await changeInterfaceLanguage(language);
    });

    it("[03-02-S279] 換了帳號就清掉新增任務的內容 (1): on 「建立任務」, and nothing is sent", async () => {
      const user = userEvent.setup();
      const { handler, seen } = createTaskHandler(() => createErrorResponse("INTERNAL_ERROR", 500));
      server.use(handler);
      const saving = load();
      openAt(NEW_PATH);
      await screen.findByRole("textbox", { name: /任務名稱|Task name/ });
      await fillTo("guidelines");
      await act(() => saving.flush());
      expect(database.entries.size).toBeGreaterThan(0);

      signInElsewhere(OTHER);
      await user.click(screen.getByRole("button", { name: /^(建立任務|Create task)$/ }));

      expect(await screen.findByText(NOTICE[language])).toBeInTheDocument();
      await expectBlank();
      expect(notices()).toHaveLength(1);
      expect(seen).toEqual([]);
    });

    it("[03-02-S279] 換了帳號就清掉新增任務的內容 (2): on a reload, with one notice", async () => {
      const saving = load();
      openAt(NEW_PATH);
      await screen.findByRole("textbox", { name: /任務名稱|Task name/ });
      await fillTo("guidelines");
      await act(() => saving.flush());

      signInElsewhere(OTHER);
      // The other tab, opened by B, has already deleted A's saves.
      database.entries.clear();
      await reload();

      expect(await screen.findByText(NOTICE[language])).toBeInTheDocument();
      await expectBlank();
      expect(notices()).toHaveLength(1);
    });

    it("[03-02-S279] 換了帳號就清掉新增任務的內容 (4): B, who may not create, is taken to the task list", async () => {
      const user = userEvent.setup();
      const { handler, seen } = createTaskHandler(() => createErrorResponse("INTERNAL_ERROR", 500));
      server.use(handler);
      const saving = load();
      openAt(NEW_PATH);
      await screen.findByRole("textbox", { name: /任務名稱|Task name/ });
      await fillTo("guidelines");
      await act(() => saving.flush());

      signInElsewhere(OTHER);
      createClosed();
      await user.click(screen.getByRole("button", { name: /^(建立任務|Create task)$/ }));

      expect(await screen.findByText(DENIED[language])).toBeInTheDocument();
      expect(currentUrl()).toBe(LIST_PATH);
      expect(await screen.findByText(NOTICE[language])).toBeInTheDocument();
      expect(notices()).toHaveLength(1);
      expect(seen).toEqual([]);
      expect(isTaskNewDirty()).toBe(false);
      expect(database.entries.size).toBe(0);
      expect(document.body.textContent).not.toMatch(/機密任務|rows-100|SECRET-VALUE/);
    });

    it.each([
      ["created", () => createdResponse("T-1")],
      ["failed", () => createErrorResponse("INTERNAL_ERROR", 500)],
    ])(
      "[03-02-S279] 換了帳號就清掉新增任務的內容 (5): already sent, the answer (%s) shows nothing and there is no notice",
      async (_, answer) => {
        const user = userEvent.setup();
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        const { handler, seen } = createTaskHandler(async () => {
          await held;
          return answer();
        });
        server.use(handler);
        const saving = load();
        openAt(NEW_PATH);
        await screen.findByRole("textbox", { name: /任務名稱|Task name/ });
        await fillTo("guidelines");
        await act(() => saving.flush());
        await user.click(screen.getByRole("button", { name: /^(建立任務|Create task)$/ }));
        await waitFor(() => {
          expect(seen).toHaveLength(1);
        });

        signInElsewhere(OTHER);
        release();

        await waitFor(() => {
          expect(isTaskNewDirty()).toBe(false);
        });
        await expectBlank();
        expect(currentUrl()).toBe(NEW_PATH);
        expect(screen.queryByRole("alert")).toBeNull();
        expect(getToastSnapshot()).toBeNull();
      },
    );

    it("[03-02-S279] 換了帳號就清掉新增任務的內容 (3): a blank page is reloaded without a notice", async () => {
      load();
      openAt(NEW_PATH);
      await screen.findByRole("textbox", { name: /任務名稱|Task name/ });

      signInElsewhere(OTHER);
      await reload();

      await expectBlank();
      expectNoNotice();
    });
  });

  it("the platform's own refusal of the other account does the same", async () => {
    const user = userEvent.setup();
    const { handler, seen } = createTaskHandler(() => {
      // Signed in elsewhere once the request was on its way.
      signInElsewhere(OTHER);
      return createErrorResponse("TASK_CREATE_ACCOUNT_MISMATCH", 403);
    });
    server.use(handler);
    load();
    openAt(NEW_PATH);
    await stepOne();
    await fillTo("guidelines");

    await user.click(screen.getByRole("button", { name: "建立任務" }));

    expect(await screen.findByText(NOTICE["zh-TW"])).toBeInTheDocument();
    await expectBlank();
    expect(seen).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("unsaved settings", () => {
  describe.each(LANGUAGES)("%s", (language) => {
    beforeEach(async () => {
      await changeInterfaceLanguage(language);
    });

    it("[03-03-S448] 換了帳號就丟掉還沒儲存的設定 (1): the edit and its file go, nothing is saved", async () => {
      const user = userEvent.setup({ applyAccept: false });
      const workers = stubDatasetWorkers();
      const saves = [
        basicInfoHandler(settingsData()),
        datasetSaveHandler(settingsData()),
        datasetImpactHandler([]),
      ];
      server.use(...saves.map(({ handler }) => handler));
      openAt(SETTINGS_URL);
      await user.click(await screen.findByRole("button", { name: EDIT_BASICS }));
      const name = screen.getByLabelText(/任務名稱|Task name/);
      await screen.findByText("complaints.json");
      await user.clear(name);
      await user.type(name, "新名稱");
      const input = document.querySelector<HTMLInputElement>('input[type="file"]');
      if (input === null) throw new Error("no file input");
      await user.upload(input, recordsFile(5));
      await act(() => finishAll(workers));
      expect(screen.getByTestId("dataset-file-row")).toHaveTextContent("rows-5.json");
      for (const select of screen.getAllByRole("combobox", {
        name: /的分類$|^Classification for/,
      })) {
        await user.selectOptions(select, "public");
      }
      await user.click(
        screen.getAllByRole("radio", { name: /去識別化|de-?identified/i })[0] ?? name,
      );
      await user.type(screen.getByRole("textbox", { name: /審查依據|basis/i }), "OK");

      signInElsewhere(OTHER);
      await user.click(screen.getByRole("button", { name: /^(儲存|Save)$/ }));

      expect(await screen.findByText(NOTICE[language])).toBeInTheDocument();
      const edit = await screen.findByRole("button", { name: EDIT_BASICS });
      expect(notices()).toHaveLength(1);
      expect(document.body.textContent).not.toMatch(/新名稱|rows-5/);
      expect(saves.map((save) => save.requests().length)).toEqual([0, 0, 0]);

      await user.click(edit);
      expect(await screen.findByText("complaints.json")).toBeInTheDocument();
      expect(screen.queryByTestId("dataset-file-row")).toBeNull();
      expect(screen.getByLabelText(/任務名稱|Task name/)).toHaveValue(settingsData().name);
    });

    it("[03-03-S448] 換了帳號就丟掉還沒儲存的設定 (2): without a change the section switches without a notice", async () => {
      const user = userEvent.setup();
      openAt(SETTINGS_URL);
      await screen.findByRole("button", { name: EDIT_BASICS });

      signInElsewhere(OTHER);
      await user.click(screen.getByRole("tab", { name: /抽樣設定|Sampling/ }));

      expect(
        await screen.findByRole("button", { name: /編輯抽樣設定|Edit sampling/i }),
      ).toBeInTheDocument();
      expectNoNotice();
    });
  });
});

describe("a reload without a change of account", () => {
  it("mounts the page once and reads what it shows once", async () => {
    let reads = 0;
    const first = openAt(LIST_PATH);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    first.dispose();
    cleanup();
    server.use(
      http.get(TASKS_URL, () => {
        reads += 1;
        return HttpResponse.json(pageBody({ items: [taskItem({ name: "甲的任務" })] }));
      }),
    );
    const headings = new Set<Node>();
    const watching = new MutationObserver(() => {
      for (const heading of document.querySelectorAll("h1")) headings.add(heading);
    });
    watching.observe(document.body, { childList: true, subtree: true });

    openAt(LIST_PATH);
    await screen.findByRole("link", { name: "甲的任務" });
    // Whatever would be mounted or read a second time has had its turn.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    watching.disconnect();

    expect(headings.size).toBe(1);
    expect(reads).toBe(1);
    expectNoNotice();
  });
});

describe("the forms of a page", () => {
  /** 個人設定 as A, with the platform counting what is saved. */
  async function openProfile(): Promise<{ saves: () => number }> {
    let saves = 0;
    server.use(
      profileHandler(SPEC_PROFILE),
      preferencesHandler(),
      http.patch(CURRENT_PROFILE_URL, () => {
        saves += 1;
        return HttpResponse.json(profileBody(SPEC_PROFILE));
      }),
    );
    openAt("/account/profile");
    await screen.findByRole("textbox", { name: /姓名/ });
    return { saves: () => saves };
  }

  it("a changed name in 個人設定 goes with one notice, and nothing is saved", async () => {
    const user = userEvent.setup();
    const { saves } = await openProfile();
    await user.type(screen.getByRole("textbox", { name: /姓名/ }), "改過的姓名");

    signInElsewhere(OTHER);
    server.use(profileHandler({ ...SPEC_PROFILE, name: OTHER.name }));
    await user.click(screen.getAllByRole("button", { name: "儲存" })[0] ?? document.body);

    expect(await screen.findByText(NOTICE["zh-TW"])).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: /姓名/ })).toHaveValue(OTHER.name);
    });
    expect(notices()).toHaveLength(1);
    expect(saves()).toBe(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  /** The other forms of 個人設定: what is typed, what sends it, and where it goes. */
  const FORMS = [
    {
      form: "密碼",
      url: CURRENT_PASSWORD_URL,
      method: http.put,
      fill: async (user: UserEvent) => {
        await user.type(screen.getByLabelText("現有密碼", { selector: "input" }), "OldPass123");
        await user.type(screen.getByLabelText("新密碼", { selector: "input" }), "NewPass456");
        await user.type(screen.getByLabelText("確認新密碼", { selector: "input" }), "NewPass456");
      },
      send: "修改密碼",
    },
    {
      form: "換 Email",
      url: EMAIL_CHANGES_URL,
      method: http.post,
      fill: async (user: UserEvent) => {
        await user.click(screen.getByRole("button", { name: "變更電子郵件" }));
        await user.type(
          await screen.findByRole("textbox", { name: "新電子郵件" }),
          "new@example.com",
        );
        await user.type(screen.getByLabelText("現有密碼", { selector: "input" }), "OldPass123");
      },
      send: "下一步",
    },
    {
      form: "通知設定",
      url: NOTIFICATION_PREFERENCES_URL,
      method: http.put,
      fill: async (user: UserEvent) => {
        const [first] = await screen.findAllByRole("switch");
        if (first === undefined) throw new Error("no switch");
        await user.click(first);
      },
      send: "儲存設定",
    },
  ];

  it.each(FORMS)(
    "$form: what was typed goes with one notice, and nothing is sent",
    async (entry) => {
      const user = userEvent.setup();
      const reached = vi.fn();
      await openProfile();
      server.use(
        entry.method(entry.url, () => {
          reached();
          return profileErrorResponse("DATABASE_UNAVAILABLE", 503);
        }),
      );
      await entry.fill(user);

      signInElsewhere(OTHER);
      await user.click(screen.getByRole("button", { name: entry.send }));

      expect(await screen.findByText(NOTICE["zh-TW"])).toBeInTheDocument();
      expect(await screen.findByRole("textbox", { name: /姓名/ })).toBeInTheDocument();
      expect(notices()).toHaveLength(1);
      expect(reached).not.toHaveBeenCalled();
      expect(document.body.textContent).not.toContain("new@example.com");
    },
  );

  it.each(FORMS)("$form: what had been sent before goes without a notice", async (entry) => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reached = vi.fn();
    await openProfile();
    server.use(
      entry.method(entry.url, async () => {
        reached();
        await held;
        return profileErrorResponse("DATABASE_UNAVAILABLE", 503);
      }),
    );
    await entry.fill(user);
    await user.click(screen.getByRole("button", { name: entry.send }));
    await waitFor(() => {
      expect(reached).toHaveBeenCalledTimes(1);
    });

    signInElsewhere(OTHER);
    server.use(profileHandler({ ...SPEC_PROFILE, name: OTHER.name }));
    release();

    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: /姓名/ })).toHaveValue(OTHER.name);
    });
    expectNoNotice();
    expect(getToastSnapshot()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("several forms with something in them give one notice", async () => {
    const user = userEvent.setup();
    await openProfile();
    await user.type(screen.getByRole("textbox", { name: /姓名/ }), "改過的姓名");
    await FORMS[0]?.fill(user);
    await FORMS[2]?.fill(user);

    signInElsewhere(OTHER);
    await user.click(screen.getByRole("button", { name: "修改密碼" }));

    expect(await screen.findByText(NOTICE["zh-TW"])).toBeInTheDocument();
    expect(notices()).toHaveLength(1);
  });

  it("個人設定 without a change goes on for the other account without a notice", async () => {
    const user = userEvent.setup();
    const { saves } = await openProfile();

    signInElsewhere(OTHER);
    server.use(profileHandler({ ...SPEC_PROFILE, name: OTHER.name }));
    await user.click(screen.getAllByRole("button", { name: "儲存" })[0] ?? document.body);

    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: /姓名/ })).toHaveValue(OTHER.name);
    });
    expectNoNotice();
    expect(saves()).toBe(0);
  });

  it("a changed role matrix goes with the one notice, not with a failed save", async () => {
    const user = userEvent.setup();
    const saves = vi.fn();
    server.use(
      signedInHandler(SAMPLE_ADMIN),
      roleMatrixHandler(),
      http.put(ROLE_MATRIX_URL, () => {
        saves();
        return new HttpResponse(null, { status: 500 });
      }),
    );
    openAt("/admin/role-settings");
    await user.click(await screen.findByRole("button", { name: "編輯" }));
    const cell = screen
      .getAllByRole("checkbox")
      .find((box) => !box.hasAttribute("disabled") && box.getAttribute("aria-disabled") !== "true");
    if (cell === undefined) throw new Error("no cell to change");
    await user.click(cell);

    signInElsewhere({ ...SAMPLE_ADMIN, id: OTHER_ADMIN_ID, name: "管理員乙" });
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByText(NOTICE["zh-TW"])).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "編輯" })).toBeInTheDocument();
    expect(notices()).toHaveLength(1);
    expect(saves).not.toHaveBeenCalled();
  });
});

describe("the annotation workspace", () => {
  it.each(["his own share", "nothing of the task"])(
    "is read again for the other account, who may see %s",
    async (sees) => {
      const user = userEvent.setup();
      const mine = workspaceBackend(3);
      server.use(...mine.handlers);
      openAt(workspaceUrl(1));
      await screen.findByText("CANARY-題目 1");
      await screen.findByText("CANARY-摘要 3");
      requestListFocusAt("annotation", "row", LIST_PATH, { stay: true });

      const his = workspaceBackend(3);
      his.share = [2, 7];
      his.taskName = "CANARY-任務乙";
      his.fields = (n) => [
        { name: "text", role: "input", format: "text", text: `乙的題目 ${String(n)}`, turns: null },
      ];
      if (sees === "nothing of the task") {
        his.access = "notFound";
        // The workspace hands a task that is gone over to the list, which says so.
        server.use(listTaskHandler(() => listNotFound()));
      }
      signInElsewhere(OTHER);
      server.use(...his.handlers);
      await user.click(screen.getByRole("button", { name: "下一筆" }));

      const shown = sees === "his own share" ? "乙的題目 2" : "找不到這個任務";
      expect(await screen.findByText(shown)).toBeInTheDocument();
      expect(screen.queryAllByText(/^CANARY-(題目|任務甲)/)).toEqual([]);
      expect(tabNames()).toHaveLength(1);
      expect(his.count("frame")).toBeGreaterThan(0);
      expect(his.count("item", idOf(1))).toBeLessThanOrEqual(1);
      expect(peekListFocus("annotation")).toBeNull();
      expectNoNotice();
    },
  );
});

describe("a submission that is answered after the account changed", () => {
  it("tells the other account nothing and takes it nowhere", async () => {
    const user = userEvent.setup();
    const mine = answeringBackend(3);
    openAt(workspaceUrl(1));
    await screen.findByTestId("ws-sample-list");
    const release = mine.hold(({ part }) => part === "submission");
    await user.click(await screen.findByTestId("ws-submit-btn"));
    await waitFor(() => {
      expect(mine.submitted.has(1)).toBe(true);
    });

    const his = workspaceBackend(3);
    his.fields = (n) => [
      { name: "text", role: "input", format: "text", text: `乙的題目 ${String(n)}`, turns: null },
    ];
    signInElsewhere(OTHER);
    server.use(...his.handlers);
    await user.click(screen.getByRole("button", { name: "下一筆" }));
    await screen.findByText(/^乙的題目/);
    const url = currentUrl();
    release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));

    expect(currentUrl()).toBe(url);
    expect(screen.getByTestId("ws-progress-text")).toHaveTextContent("0 / 3 已送出");
    expectNoNotice();
  });
});

describe("the review of a unit", () => {
  afterEach(() => {
    pruneUnsavedReviews([]);
  });

  /** Opens a unit, presses `name` in the card, and lets the draft be saved. */
  async function pressed(user: UserEvent, name: string): Promise<void> {
    server.use(...reviewBackend(2, 2).handlers);
    openAt(reviewUrl(1));
    const card = await screen.findByTestId("ws-review-card");
    await screen.findByTestId("ws-unit-list");
    await user.click(within(card).getByRole("button", { name }));
    await waitFor(() => {
      expect(hasMarkedReviews()).toBe(true);
    });
  }

  /** The other account signs in elsewhere, and this tab asks the platform for something. */
  async function changes(user: UserEvent): Promise<void> {
    signInElsewhere(OTHER);
    await user.click(screen.getByRole("button", { name: "下一筆" }));
    await waitFor(() => {
      expect(hasMarkedReviews()).toBe(false);
    });
  }

  it("decisions that were all saved go without a notice, for nothing is lost", async () => {
    const user = userEvent.setup();
    await pressed(user, "通過");
    await waitFor(() => {
      expect(hasLosableReviews()).toBe(false);
    });
    expect(getWorkspaceTabsSnapshot().state.tabs.map(({ unsaved }) => unsaved)).toEqual([true]);
    await changes(user);

    expectNoNotice();
  });

  it("a correction, which is saved nowhere, goes with one notice", async () => {
    const user = userEvent.setup();
    await pressed(user, "positive");
    await changes(user);

    await waitFor(() => {
      expect(notices()).toHaveLength(1);
    });
  });
});

describe("the exceptions of a project leader", () => {
  afterEach(() => {
    pruneUnsavedExceptions([]);
  });

  it("what he had not confirmed goes with one notice, and the other account sees none of it", async () => {
    const user = userEvent.setup();
    const backend = exceptionBackend([exceptionUnit({ n: 1 }), exceptionUnit({ n: 2 })]);
    server.use(...backend.handlers);
    openAt(exceptionUrl());
    await user.click(await screen.findByTestId("ws-exception-pool-action-exclude_from_dataset"));
    await user.type(screen.getByTestId("ws-exception-pool-reason"), "CANARY-處置理由");
    await screen.findByTestId("ws-exception-queue");
    expect(hasUnsavedExceptions()).toBe(true);
    signInElsewhere(OTHER);
    await user.click(screen.getByRole("button", { name: "下一項" }));
    await waitFor(() => {
      expect(hasUnsavedExceptions()).toBe(false);
    });

    await waitFor(() => {
      expect(notices()).toHaveLength(1);
    });
    expect(document.body).not.toHaveTextContent("CANARY-處置理由");
  });
});

describe("the rulings of a project leader", () => {
  it("what he had not confirmed goes with one notice, and the other account sees none of it", async () => {
    const user = userEvent.setup();
    const backend = leaderBackend([leaderUnit({ n: 1 })]);
    const task = taskData({ status: "official_run_in_progress" });
    server.use(...backend.handlers, getTaskHandler(task).handler);
    openAt(`/task-management/task-detail?task_id=${task.id}&tab=annotation-progress`);
    await user.click(await screen.findByTestId("ws-arbitration-choose-a"));
    await user.type(screen.getByTestId("ws-arbitration-reason"), "CANARY-裁定理由");
    expect(hasUnsavedLeaderRulings()).toBe(true);
    signInElsewhere(OTHER);
    await user.click(screen.getByRole("tab", { name: "概覽" }));
    await waitFor(() => {
      expect(hasUnsavedLeaderRulings()).toBe(false);
    });

    await waitFor(() => {
      expect(notices()).toHaveLength(1);
    });
    expect(document.body).not.toHaveTextContent("CANARY-裁定理由");
  });
});

describe("an invitation link the previous account opened", () => {
  it("is not handled for the other account, now or on the next page load", async () => {
    const user = userEvent.setup();
    const sent = vi.fn();
    server.use(
      http.post(`${TEST_API_BASE_URL}/api/v1/task-invitation-acceptances`, () => {
        sent();
        return HttpResponse.error();
      }),
    );
    openAt("/account/login?taskInvitation=abc123");
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    expect(sent).toHaveBeenCalledOnce();
    expect(keptTaskInvitation()).toEqual({ token: "abc123", accountId: SPEC_MEMBER.id });

    signInElsewhere(OTHER);
    await user.click(screen.getByRole("link", { name: "任務管理" }));
    await waitFor(() => {
      expect(keptTaskInvitation()).toBeNull();
    });
    cleanup();
    openAt(LIST_PATH);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });

    expect(sent).toHaveBeenCalledOnce();
  });
});

describe("a link of the previous account that had stopped working", () => {
  it("is not explained to the other account", async () => {
    const user = userEvent.setup();
    const router = openAt(LIST_PATH);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    markInvalidInvitation();

    signInElsewhere(OTHER);
    await user.type(screen.getByRole("searchbox"), "任務");
    await waitFor(() => {
      expect(screen.getByText(OTHER.name)).toBeInTheDocument();
    });
    await go(router, DASHBOARD_PATH, "儀表板");

    expect(getToastSnapshot()).toBeNull();
  });
});

describe("what a page keeps for itself", () => {
  it("an open menu and a half-filled form start anew for the other account", async () => {
    const user = userEvent.setup();
    const router = openAt(LIST_PATH);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    await go(router, "/account/profile", "個人設定");
    await user.click(await screen.findByRole("button", { name: "已開啟 2 頁" }));
    expect(await screen.findByTestId("workspace-tab-overview-menu")).toBeInTheDocument();

    signInElsewhere(OTHER);
    server.use(
      http.get(TASKS_URL, () => HttpResponse.json(pageBody({ items: [taskItem({ name: "乙" })] }))),
    );
    await go(router, LIST_PATH, "任務列表");

    expect(await screen.findByRole("link", { name: "乙" })).toBeInTheDocument();
    expect(screen.queryByTestId("workspace-tab-overview-menu")).toBeNull();
    expect(screen.getAllByText("帳號乙")[0]).toBeInTheDocument();
  });
});
