/**
 * New Task as a workspace tab (spec task-creation 「新增任務是只能開一個且會回報
 * 未儲存的工作頁籤」「取消與關閉頁籤共用離開確認」「新增任務的內容只在記憶體並在
 * 離開時清掉」「有輸入的新增任務頁籤不被淘汰也不被全部關閉」; task-new-basics
 * design 決策 4, 6; clarification Q12). The real router, shell, tab store and
 * draft store; MSW and Worker stand-ins only drive the screen states.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import {
  createTaskHandler,
  createdResponse,
} from "@/features/task-management/task-new/create/create-task.test-helper";
import { finishAll } from "@/features/task-management/task-new/dataset/worker-stand-in.test-helper";
import { setGuidelineText } from "@/features/task-management/task-new/guidelines/task-new-guidelines-store";
import {
  addDatasetFiles,
  getTaskNewDraft,
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  setStep,
  setTaskName,
} from "@/features/task-management/task-new/task-new-draft-store";
import {
  classifyEverything,
  passClassification,
  recordsFile,
} from "@/features/task-management/task-new/task-new-host.test-helper";
import {
  datasetSample,
  toFile,
} from "@/features/task-management/task-new/dataset/dataset-samples.test-helper";
import { server } from "@/test/msw-server";
import { SAMPLE_ADMIN, signedInHandler, signedOutHandlers } from "@/test/session-fixtures";

import {
  DASHBOARD_PATH,
  LIST_PATH,
  NEW_PATH,
  createClosed,
  currentPath,
  openAt,
  standIns,
  stepOne,
  tabNames,
  uploadFiles,
} from "./task-new-page.test-helper";

const LEAVE_TITLE = "離開此頁面？";

function newTab() {
  return getWorkspaceTabsSnapshot().state.tabs.find((tab) => tab.display.kind === "taskNew");
}

async function goTo(router: ReturnType<typeof openAt>, path: string): Promise<void> {
  await act(async () => {
    await router.navigate(path);
  });
}

/**
 * Opens task list tabs `?keyword=k<from>` to `k<to>`, each from the dashboard
 * tab, so each one is a new tab and the dashboard stays recently used.
 */
async function openListTabs(
  router: ReturnType<typeof openAt>,
  to: number,
  from = 1,
): Promise<void> {
  for (let n = from; n <= to; n += 1) {
    await goTo(router, DASHBOARD_PATH);
    await goTo(router, `${LIST_PATH}?keyword=k${String(n)}`);
  }
}

async function typeName(user: UserEvent, name = "情感分類"): Promise<void> {
  await user.type(await stepOne(), name);
}

async function toDashboard(user: UserEvent): Promise<void> {
  await user.click(screen.getByRole("link", { name: "儀表板" }));
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
}

describe("取消", () => {
  it("[03-02-S61] asks 離開此頁面？ after a name was typed, focus on 繼續編輯", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await typeName(user);

    await user.click(screen.getByRole("button", { name: "取消" }));

    const dialog = await screen.findByRole("dialog", { name: LEAVE_TITLE });
    expect(
      within(dialog).getByText("你有尚未儲存的變更，離開將會遺失所有已填寫的內容。"),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "繼續編輯" })).toHaveFocus();
    expect(within(dialog).getByRole("button", { name: "離開" })).toBeInTheDocument();
  });

  it("[03-02-S62] 離開 goes to the task list with no New Task tab; New Task is blank again", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await typeName(user);
    await user.click(screen.getByRole("button", { name: "取消" }));

    await user.click(await screen.findByRole("button", { name: "離開" }));

    await waitFor(() => {
      expect(currentPath()).toBe(LIST_PATH);
    });
    expect(tabNames()).toEqual(["任務列表"]);
    await user.click(await screen.findByRole("link", { name: "新增任務" }));
    expect(await stepOne()).toHaveValue("");
  });

  it("[03-02-S65] leaves at once without a question when nothing was changed", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await stepOne();

    await user.click(screen.getByRole("button", { name: "取消" }));

    await waitFor(() => {
      expect(currentPath()).toBe(LIST_PATH);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("選繼續編輯留在原處: Esc on the label settings stays there, step one kept", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await typeName(user);
    await uploadFiles(user, toFile(datasetSample("array")));
    await user.click(screen.getByRole("checkbox", { name: "分類" }));
    await user.click(screen.getByRole("radio", { name: "單一標籤" }));
    await user.click(screen.getByRole("radio", { name: "單一項目" }));
    await user.click(screen.getByRole("button", { name: "下一步" }));
    await passClassification(user);
    await screen.findByRole("heading", { level: 2, name: "標記設定檔" });

    await user.click(screen.getByRole("button", { name: "取消" }));
    await screen.findByRole("dialog", { name: LEAVE_TITLE });
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "取消" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "上一步" }));
    await user.click(screen.getByRole("button", { name: "上一步" }));
    expect(await stepOne()).toHaveValue("情感分類");
  });
});

describe("closing the tab", () => {
  it("關閉頁籤也會先確認: switches over and asks with the page's dialog", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await typeName(user);
    await toDashboard(user);

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));

    expect(await screen.findByRole("dialog", { name: LEAVE_TITLE })).toBeInTheDocument();
    expect(getWorkspaceTabsSnapshot().state.activeId).toBe(newTab()?.id);
    await user.click(screen.getByRole("button", { name: "繼續編輯" }));
    expect(tabNames()).toEqual(["新增任務", "儀表板"]);

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    await user.click(await screen.findByRole("button", { name: "離開" }));

    await waitFor(() => {
      expect(tabNames()).toEqual(["儀表板"]);
    });
    expect(currentPath()).toBe(DASHBOARD_PATH);
    expect(getTaskNewDraft().taskName).toBe("");
  });

  it("什麼都沒填就關閉新增任務的頁籤: closes without a question", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await stepOne();

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => {
      expect(newTab()).toBeUndefined();
    });
  });

  it("失權的頁籤關掉時不確認, and the kept content is dropped", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await typeName(user);
    await toDashboard(user);
    createClosed();
    await user.click(screen.getByRole("tab", { name: "新增任務" }));
    await screen.findByRole("heading", { level: 1, name: "無法開啟新增任務" });

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => {
      expect(newTab()).toBeUndefined();
    });
    expect(getTaskNewDraft().taskName).toBe("");
  });

  it("從別的地方進來就從空白開始: closed with 離開, New Task from the list is blank", async () => {
    const user = userEvent.setup();
    const router = openAt(NEW_PATH);
    await typeName(user);
    await uploadFiles(user, toFile(datasetSample("array")));
    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    await user.click(await screen.findByRole("button", { name: "離開" }));

    await goTo(router, LIST_PATH);
    await user.click(await screen.findByRole("link", { name: "新增任務" }));

    expect(await stepOne()).toHaveValue("");
    expect(screen.queryAllByTestId("dataset-file-row")).toEqual([]);
  });
});

describe("one New Task tab", () => {
  it("[07-02-S08] 新增任務只能開一個: the address bar and the list both switch to it", async () => {
    const user = userEvent.setup();
    const router = openAt(NEW_PATH);
    await typeName(user);
    await goTo(router, LIST_PATH);

    await goTo(router, NEW_PATH);
    expect(await stepOne()).toHaveValue("情感分類");
    await goTo(router, LIST_PATH);
    await user.click(await screen.findByRole("link", { name: "新增任務" }));

    expect(await stepOne()).toHaveValue("情感分類");
    expect(tabNames().filter((name) => name === "新增任務")).toHaveLength(1);
  });

  it("再點新增任務切回既有頁籤 with the name, file, roles and category, and no skeleton", async () => {
    const user = userEvent.setup();
    const router = openAt(NEW_PATH);
    await typeName(user);
    await uploadFiles(user, toFile(datasetSample("array")));
    await user.selectOptions(screen.getByRole("combobox", { name: "角色：label" }), "output");
    await user.click(screen.getByRole("checkbox", { name: "分類" }));
    await goTo(router, LIST_PATH);

    await user.click(await screen.findByRole("link", { name: "新增任務" }));

    expect(screen.queryByTestId("task-new-skeleton")).toBeNull();
    expect(await stepOne()).toHaveValue("情感分類");
    expect(screen.getByTestId("dataset-file-row")).toHaveTextContent("array.json");
    expect(screen.getByRole("combobox", { name: "角色：label" })).toHaveValue("output");
    expect(screen.getByRole("checkbox", { name: "分類" })).toHaveAttribute("aria-checked", "true");
    expect(tabNames()).toEqual(["新增任務", "任務列表"]);
  });

  it("點側欄切頁籤不跳確認, and the content is back when switching back", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await typeName(user);

    await toDashboard(user);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tabNames()).toEqual(["新增任務", "儀表板"]);
    await user.click(screen.getByRole("tab", { name: "新增任務" }));
    expect(await stepOne()).toHaveValue("情感分類");
  });
});

describe("unsaved work", () => {
  it("改過東西才回報未儲存: not on arrival, not after typing and deleting, yes after a file", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    const name = await stepOne();
    expect(newTab()?.unsaved).toBe(false);

    await user.type(name, "x");
    await user.clear(name);
    expect(newTab()?.unsaved).toBe(false);
    await uploadFiles(user, new File(["x"], "notes.txt"));
    expect(newTab()?.unsaved).toBe(false);

    await uploadFiles(user, toFile(datasetSample("array")));
    expect(newTab()?.unsaved).toBe(true);
  });

  it("切到別的頁籤後仍記得未儲存", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await typeName(user);

    await toDashboard(user);

    expect(newTab()?.unsaved).toBe(true);
  });

  it("切回時讀取中的檔案照實際進度顯示", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await stepOne();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await user.upload(input, toFile(datasetSample("array")));
    await toDashboard(user);

    await act(async () => {
      await standIns.workers[0]?.finish();
    });
    await user.click(screen.getByRole("tab", { name: "新增任務" }));

    await waitFor(() => {
      expect(screen.getByTestId("dataset-file-row")).toHaveAttribute("data-status", "ready");
    });
  });

  it("有未儲存變更的頁籤不被淘汰: the next oldest goes instead", async () => {
    const user = userEvent.setup();
    const router = openAt(NEW_PATH);
    await typeName(user);
    await openListTabs(router, 6);
    expect(tabNames()).toHaveLength(8);

    await openListTabs(router, 7, 7);

    expect(tabNames()).toHaveLength(8);
    expect(tabNames()).toContain("新增任務");
    const urls = getWorkspaceTabsSnapshot().state.tabs.map((tab) => tab.url);
    expect(urls).not.toContain(`${LIST_PATH}?keyword=k1`);
    expect(getTaskNewDraft().taskName).toBe("情感分類");
  });

  it("達上限時淘汰最久沒用的: an untouched New Task is evicted, and the next one is blank", async () => {
    const user = userEvent.setup();
    const router = openAt(NEW_PATH);
    await stepOne();
    await openListTabs(router, 7);

    await waitFor(() => {
      expect(newTab()).toBeUndefined();
    });
    expect(getWorkspaceTabsSnapshot().state.recentlyClosed[0]?.display.kind).toBe("taskNew");
    await user.click(await screen.findByRole("link", { name: "新增任務" }));
    expect(await stepOne()).toHaveValue("");
  });

  it("全部關閉跳過未儲存的, and closes an untouched New Task", async () => {
    const user = userEvent.setup();
    const router = openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await goTo(router, LIST_PATH);
    await goTo(router, NEW_PATH);
    await typeName(user);

    await user.click(screen.getByRole("button", { name: /^已開啟 3 頁$/ }));
    await user.click(await screen.findByRole("button", { name: "全部關閉" }));

    expect(tabNames()).toEqual(["新增任務"]);
    expect(await screen.findByText("1 個頁籤有未儲存變更，沒有關閉。")).toBeInTheDocument();
    expect(getTaskNewDraft().taskName).toBe("情感分類");
  });

  it("全部關閉 closes all three when New Task is untouched", async () => {
    const user = userEvent.setup();
    const router = openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await goTo(router, LIST_PATH);
    await goTo(router, NEW_PATH);
    await stepOne();

    await user.click(screen.getByRole("button", { name: /^已開啟 3 頁$/ }));
    await user.click(await screen.findByRole("button", { name: "全部關閉" }));

    await waitFor(() => {
      expect(getWorkspaceTabsSnapshot().state.tabs).toEqual([]);
    });
  });
});

describe("memory only", () => {
  it("登出後下一位看不到上一位的內容", async () => {
    const user = userEvent.setup();
    const first = openAt(NEW_PATH);
    await typeName(user);
    await uploadFiles(user, toFile(datasetSample("array")));

    server.use(...signedOutHandlers());
    await user.click(screen.getByRole("button", { name: "登出" }));
    await waitFor(() => {
      expect(first.state.location.pathname).toBe("/account/login");
    });
    server.use(signedInHandler(SAMPLE_ADMIN));
    first.dispose();
    document.body.innerHTML = "";
    openAt(NEW_PATH);

    expect(await stepOne()).toHaveValue("");
    expect(screen.queryAllByTestId("dataset-file-row")).toEqual([]);
  });

  it("頁籤保存的資料不含資料集內容: nothing of the name or dataset in browser storage", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await typeName(user, "機密任務");
    await uploadFiles(user, toFile(datasetSample("cues")));

    const stored = [window.sessionStorage, window.localStorage]
      .flatMap((storage) =>
        Array.from({ length: storage.length }, (_, index) => {
          const key = storage.key(index) ?? "";
          return `${key}=${storage.getItem(key) ?? ""}`;
        }),
      )
      .join("\n");
    expect(stored).not.toContain("機密任務");
    expect(stored).not.toContain("gold_label");
    expect(stored).not.toContain("ctx1");
    expect(stored).toContain(NEW_PATH);
    expect(newTab()?.url).toBe(NEW_PATH);
  });
});

/** Fills step one through the store and stands on `step`. */
async function reachLater(step: "startup" | "guidelines"): Promise<void> {
  await stepOne();
  await act(async () => {
    setTaskName("情感分類");
    addDatasetFiles([recordsFile(100)]);
    await finishAll(standIns);
    setCategoryKeys(["classification"]);
    setOutputTypeKeys(["single_label"]);
    setInputTypeKey("single_item");
    classifyEverything();
    setStep("labelConfig");
    await finishAll(standIns);
    setStep("startup");
    if (step === "guidelines") setStep("guidelines");
  });
}

describe("leaving from the last steps", () => {
  it("在標記說明取消並離開不建立任務", async () => {
    const { handler, seen } = createTaskHandler(() => createdResponse("T-1"));
    server.use(handler);
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await reachLater("guidelines");
    act(() => {
      setGuidelineText("annotator", "先讀完整句");
    });

    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(await screen.findByRole("button", { name: "離開" }));

    await waitFor(() => {
      expect(currentPath()).toBe(LIST_PATH);
    });
    expect(seen).toEqual([]);
    expect(newTab()).toBeUndefined();
    expect(getTaskNewDraft().taskName).toBe("");
  });

  it.each(["startup", "guidelines"] as const)(
    "[03-02-S64] 選繼續編輯留在原處 on %s: the step and its content stay",
    async (step) => {
      const user = userEvent.setup();
      openAt(NEW_PATH);
      await reachLater(step);
      const title = step === "startup" ? "啟動設定" : "標記說明";

      await user.click(screen.getByRole("button", { name: "取消" }));
      await user.click(await screen.findByRole("button", { name: "繼續編輯" }));

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByRole("heading", { level: 2, name: title })).toBeInTheDocument();
      expect(getTaskNewDraft().taskName).toBe("情感分類");
    },
  );

  it("關閉頁籤也會先確認 from the startup settings", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await reachLater("startup");
    await toDashboard(user);

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));

    expect(await screen.findByRole("dialog", { name: LEAVE_TITLE })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "繼續編輯" }));
    expect(screen.getByRole("heading", { level: 2, name: "啟動設定" })).toBeInTheDocument();
  });
});
