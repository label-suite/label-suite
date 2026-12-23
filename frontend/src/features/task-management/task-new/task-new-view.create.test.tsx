/**
 * Pressing 「建立任務」 inside the New Task body (ui-design §建立任務, §建立失敗與
 * 其他四種狀態; spec task-creation 「送出中不能重複送出」「建立沒有成功時留在標記說明」).
 * The real store and view; MSW answers the creation and only drives the
 * screen's states.
 */
import { act, screen, waitFor } from "@testing-library/react";
import { delay, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ToastNotice } from "@/components/ui/toast";
import { server } from "@/test/msw-server";

import { getCreateAttempt } from "./create/create-attempt-store";
import { finishAll } from "./dataset/worker-stand-in.test-helper";
import { createDraftPersistence } from "./draft-persistence";
import { getDraftPersistence, setDraftPersistence } from "./draft-persistence-browser";
import {
  channelHub,
  memoryDatabase,
  tabDeps,
  type MemoryDatabase,
} from "./draft-persistence.test-helper";
import {
  createdResponse,
  createErrorResponse,
  createTaskHandler,
} from "./create/create-task.test-helper";
import { setGuidelineText } from "./guidelines/task-new-guidelines-store";
import {
  addDatasetFiles,
  getTaskNewDraft,
  selectListTitle,
  setCategoryKeys,
  setInputTypeKey,
  setOutputSetting,
  setOutputTypeKeys,
  setStep,
  setTaskName,
} from "./task-new-draft-store";
import { optionsHandler } from "./task-new-fixtures.test-helper";
import {
  classifyEverything,
  reachStep,
  recordsFile,
  renderTaskNewHost,
  type TaskNewHost,
} from "./task-new-host.test-helper";

const FAILED = "任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。";

async function atGuidelines(): Promise<TaskNewHost> {
  const host = await renderTaskNewHost("account-a");
  await reachStep(host, "guidelines");
  act(() => {
    setGuidelineText("annotator", "先讀完整句");
  });
  return host;
}

const create = () => screen.getByRole("button", { name: "建立任務" });

async function pressAndSee(host: TaskNewHost): Promise<HTMLElement> {
  await host.user.click(create());
  return screen.findByRole("alert");
}

function expectStillOnGuidelines(): void {
  expect(screen.getByRole("heading", { level: 2, name: "標記說明" })).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "標記說明內容" })).toHaveValue("先讀完整句");
  expect(create()).toBeEnabled();
  expect(screen.queryByText("無法開啟新增任務")).toBeNull();
}

beforeEach(() => {
  server.use(optionsHandler());
});

describe("送出中不能重複送出", () => {
  it("[03-02-S205] 建立中不能重複點: Creating…, one request, Back and Cancel and the fields locked", async () => {
    const { handler, seen } = createTaskHandler(async () => {
      await delay("infinite");
      return createdResponse("T-1");
    });
    server.use(handler);
    const host = await atGuidelines();

    await host.user.click(create());
    const busy = screen.getByRole("button", { name: "建立中…" });
    await host.user.click(busy);
    busy.focus();
    await host.user.keyboard("{Enter}");

    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "上一步" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "取消" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("textbox", { name: "標記說明內容" })).toHaveAttribute("readonly");
    expect(screen.getByRole("textbox", { name: "審核說明內容" })).toHaveAttribute("readonly");
    await waitFor(() => {
      expect(seen).toHaveLength(1);
    });
    await host.user.click(screen.getByRole("button", { name: "上一步" }));
    expect(getTaskNewDraft().step).toBe("guidelines");
  });

  it("設定沒過時不送出: no request, the C1 sentence above the action bar", async () => {
    const { handler, seen } = createTaskHandler(() => createdResponse("T-1"));
    server.use(handler);
    const host = await atGuidelines();
    act(() => {
      setOutputSetting("single_label", "label_options", "not a list");
    });

    const alert = await pressAndSee(host);

    expect(alert.textContent).toMatch(
      /^第三步的設定沒有通過檢查：1\. 單一標籤：.+請按「上一步」回去修正。$/,
    );
    expect(alert).toHaveFocus();
    expect(seen).toEqual([]);
    expect(create()).toBeEnabled();
  });
});

describe("建立沒有成功時留在標記說明", () => {
  it.each([
    ["500", () => createErrorResponse("INTERNAL_ERROR", 500)],
    ["a network failure", () => HttpResponse.error()],
    ["422", () => createErrorResponse("VALIDATION_FAILED", 422)],
    ["403 CSRF_FAILED", () => createErrorResponse("CSRF_FAILED", 403)],
  ])("[03-02-S207] 建立失敗後留在標記說明: %s says the same sentence", async (_name, answer) => {
    server.use(createTaskHandler(answer).handler);
    const host = await atGuidelines();

    const alert = await pressAndSee(host);

    expect(alert).toHaveTextContent(FAILED);
    expect(alert).toHaveFocus();
    expectStillOnGuidelines();
  });

  it("重送衝突時留在標記說明並說明", async () => {
    server.use(createTaskHandler(() => createErrorResponse("TASK_CREATE_CONFLICT", 409)).handler);
    const host = await atGuidelines();

    expect(await pressAndSee(host)).toHaveTextContent(
      "這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。",
    );
    expectStillOnGuidelines();
  });

  it("權限被收回時留在標記說明", async () => {
    server.use(createTaskHandler(() => createErrorResponse("PERMISSION_DENIED", 403)).handler);
    const host = await atGuidelines();

    expect(await pressAndSee(host)).toHaveTextContent("無權限建立任務");
    expectStillOnGuidelines();
  });

  it("換了帳號時留在標記說明並說明", async () => {
    server.use(
      createTaskHandler(() => createErrorResponse("TASK_CREATE_ACCOUNT_MISMATCH", 403)).handler,
    );
    const host = await atGuidelines();

    expect(await pressAndSee(host)).toHaveTextContent(
      "你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。",
    );
    expectStillOnGuidelines();
  });

  it("平台端的抽樣筆數沒過時說明原因", async () => {
    server.use(
      createTaskHandler(() =>
        createErrorResponse("TASK_CREATE_INVALID", 400, [
          { field: "payload.samplingValue", code: "out_of_range", location: "body", message: "m" },
        ]),
      ).handler,
    );
    const host = await atGuidelines();

    const alert = await pressAndSee(host);
    expect(alert).toHaveTextContent("每回合抽樣筆數要小於資料集總筆數 100 筆");
    expect(alert).toHaveTextContent(FAILED);
    expectStillOnGuidelines();
  });

  it("讀不了的紀錄在畫面上說出第幾筆: the page's own file name, and the content stays", async () => {
    server.use(
      createTaskHandler(() =>
        createErrorResponse("TASK_CREATE_INVALID", 400, [
          {
            field: "datasetFiles.0.records.7",
            code: "duplicate_field",
            location: "body",
            message: "m",
          },
        ]),
      ).handler,
    );
    const host = await atGuidelines();

    const alert = await pressAndSee(host);

    expect(alert).toHaveTextContent(
      "「rows-100.json」：第 7 筆有同名的欄位，請修正來源檔後重新上傳",
    );
    expect(alert).not.toHaveTextContent(FAILED);
    expectStillOnGuidelines();
  });

  it("送出的內容太大: 413 says so, and Create task can be pressed again", async () => {
    server.use(
      createTaskHandler(() => createErrorResponse("TASK_CREATE_REQUEST_TOO_LARGE", 413)).handler,
    );
    const host = await atGuidelines();

    expect(await pressAndSee(host)).toHaveTextContent(
      "送出的檔案太大，任務沒有建立。請減少檔案後再試一次。",
    );
    expectStillOnGuidelines();
  });

  it("a list title the platform takes no more goes back to auto, as the sentence says", async () => {
    server.use(
      createTaskHandler(() =>
        createErrorResponse("TASK_CREATE_INVALID", 400, [
          { field: "payload.listTitle", code: "list_title_column", location: "body", message: "m" },
        ]),
      ).handler,
    );
    const host = await atGuidelines();
    act(() => {
      selectListTitle("id");
    });

    expect(await pressAndSee(host)).toHaveTextContent(
      "原本選定的欄位已不可用，清單標題已改回自動。",
    );
    expect(getTaskNewDraft().listTitle).toEqual({ field: null, stale: true });
  });

  it("平台端的設定重驗沒過時說明是哪一個面板", async () => {
    server.use(
      createTaskHandler(() =>
        createErrorResponse("TASK_CREATE_INVALID", 400, [
          {
            field: "payload.config.outputs.1.config.label_options.0.color",
            code: "branch_color",
            location: "body",
            message: "m",
          },
        ]),
      ).handler,
    );
    const host = await renderTaskNewHost("account-a");
    await act(async () => {
      setTaskName("任務");
      addDatasetFiles([recordsFile(100)]);
      await finishAll(host.standIns);
      setCategoryKeys(["sequence", "classification"]);
      setOutputTypeKeys(["sequence_tagging", "multi_label"]);
      setInputTypeKey("single_item");
      classifyEverything();
      setStep("labelConfig");
      await finishAll(host.standIns);
      setStep("startup");
      setStep("guidelines");
    });

    const alert = await pressAndSee(host);

    expect(alert.textContent).toMatch(
      /^第三步的設定沒有通過檢查：2\. 多標籤：.+請按「上一步」回去修正。$/,
    );
    expect(alert.textContent).not.toContain("。。");
  });

  it("再按一次時先拿掉說明: the sentence goes while the next send is out", async () => {
    let release: () => void = () => undefined;
    server.use(
      createTaskHandler(async (n) => {
        if (n === 1) return createErrorResponse("INTERNAL_ERROR", 500);
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return createdResponse("T-1");
      }).handler,
    );
    const host = await atGuidelines();
    await pressAndSee(host);

    await host.user.click(create());

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "建立中…" })).toBeInTheDocument();
    release();
    await waitFor(() => {
      expect(host.notices.some((notice) => notice.variant === "success")).toBe(true);
    });
  });

  it("the sentence goes when going back to the startup settings and on again", async () => {
    server.use(createTaskHandler(() => createErrorResponse("INTERNAL_ERROR", 500)).handler);
    const host = await atGuidelines();
    await pressAndSee(host);

    await host.user.click(screen.getByRole("button", { name: "上一步" }));
    await host.user.click(screen.getByRole("button", { name: "下一步" }));

    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("建立成功的通知", () => {
  let database: MemoryDatabase;

  beforeEach(() => {
    database = memoryDatabase();
    setDraftPersistence(createDraftPersistence(tabDeps(database, channelHub(), "tab-a")));
  });

  afterEach(() => {
    setDraftPersistence(null);
  });

  /** Creates the task, which the platform answers with `count` records. */
  async function created(count: number | null): Promise<ToastNotice | undefined> {
    server.use(createTaskHandler(() => createdResponse("T-1", count)).handler);
    const host = await atGuidelines();
    await act(async () => {
      await getDraftPersistence().flush();
    });
    await host.user.click(create());
    await waitFor(() => {
      expect(host.notices).toHaveLength(1);
    });
    return host.notices[0];
  }

  it("[03-02-S268] 總筆數不同時的畫面: the second line gives both counts", async () => {
    expect(await created(50)).toMatchObject({
      variant: "warning",
      message: "任務建立成功，正在前往任務詳情…",
      description: "實際匯入 50 筆，和剛才顯示的 100 筆不同。",
    });
  });

  it.each([100, null])(
    "says nothing more when the count is the same or not given (%s)",
    async (n) => {
      const notice = await created(n);

      expect(notice?.variant).toBe("success");
      expect(notice?.description).toBeUndefined();
    },
  );

  it("暫存清不掉: the creation still succeeds, and a last line says when the content goes", async () => {
    database.beforeDelete = () => {
      throw new DOMException("refused", "UnknownError");
    };

    expect(await created(50)).toMatchObject({
      variant: "warning",
      message: "任務建立成功，正在前往任務詳情…",
      description:
        "實際匯入 50 筆，和剛才顯示的 100 筆不同。\n這次填寫的內容還留在瀏覽器裡，下次打開平台時會清掉。",
    });
    expect(getCreateAttempt()).toMatchObject({ phase: "succeeded", createdTaskId: "T-1" });
  });
});
