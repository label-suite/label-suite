/**
 * The New Task page through the real router, guards and shell (spec
 * task-creation 「進入新增任務時先確認權限再顯示精靈」; spec frontend-routing
 * 「新增任務的瀏覽器標題」; spec 03-01 §新增任務).
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, type MockInstance } from "vitest";

import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import {
  createdResponse,
  createTaskHandler,
} from "@/features/task-management/task-new/create/create-task.test-helper";
import { finishAll } from "@/features/task-management/task-new/dataset/worker-stand-in.test-helper";
import {
  addDatasetFiles,
  getTaskNewDraft,
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  setStep,
  setTaskName,
} from "@/features/task-management/task-new/task-new-draft-store";
import { createDraftPersistence } from "@/features/task-management/task-new/draft-persistence";
import { setDraftPersistence } from "@/features/task-management/task-new/draft-persistence-browser";
import {
  channelHub,
  memoryDatabase,
  tabDeps,
} from "@/features/task-management/task-new/draft-persistence.test-helper";
import {
  classifyEverything,
  recordsFile,
} from "@/features/task-management/task-new/task-new-host.test-helper";
import { server } from "@/test/msw-server";

import { viewOpen } from "./task-list-page.test-helper";
import {
  LIST_PATH,
  NEW_PATH,
  currentUrl,
  openAt,
  standIns,
  stepOne,
  tabNames,
} from "./task-new-page.test-helper";

const DETAIL = "/task-management/task-detail?task_id=T-1";
const CREATED = "任務建立成功，正在前往任務詳情…";

/** Fills the steps before the guidelines through the store and stands on them. */
async function reachGuidelines(): Promise<void> {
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
    setStep("guidelines");
  });
  await screen.findByRole("heading", { level: 2, name: "標記說明" });
}

function pushedDetail(push: MockInstance<History["pushState"]>): boolean {
  return push.mock.calls.some(([, , url]) => String(url).endsWith(DETAIL));
}

describe("TaskNewPage", () => {
  it("五個步驟依序顯示: step one, with 任務管理 as the sidebar's place", async () => {
    openAt(NEW_PATH);

    await stepOne();
    expect(screen.getByRole("heading", { level: 1, name: "新增任務" })).toBeInTheDocument();
    const steps = within(screen.getByRole("list", { name: "建立步驟" }))
      .getAllByRole("listitem")
      .filter((item) => item.getAttribute("aria-hidden") !== "true");
    expect(steps.map((step) => step.textContent.replace(/^\d/, ""))).toEqual([
      "基本資料",
      "欄位分類",
      "標記設定檔",
      "啟動設定",
      "標記說明",
    ]);
    expect(screen.getByRole("link", { name: "任務管理" })).toHaveAttribute("aria-current", "page");
    expect(currentUrl()).toBe(NEW_PATH);
    expect(tabNames()).toEqual(["新增任務"]);
  });

  it("新增任務的瀏覽器標題", async () => {
    openAt(NEW_PATH);

    await stepOne();

    expect(document.title).toBe("Label Suite — 新增任務");
  });

  it("新增任務 on the task list opens New Task in a new tab", async () => {
    const user = userEvent.setup();
    openAt(LIST_PATH);

    await user.click(await screen.findByRole("link", { name: "新增任務" }));

    await stepOne();
    expect(currentUrl()).toBe(NEW_PATH);
    await waitFor(() => {
      expect(tabNames()).toEqual(["任務列表", "新增任務"]);
    });
  });
});

describe("建立成功後前往任務詳情並清掉暫存", () => {
  it("[03-02-S203] 建立成功後前往任務詳情: the notice, a pushed entry for the task, and no New Task tab", async () => {
    server.use(createTaskHandler(() => createdResponse("T-1")).handler);
    const push = vi.spyOn(window.history, "pushState");
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await reachGuidelines();

    await user.click(screen.getByRole("button", { name: "建立任務" }));

    expect(await screen.findByText(CREATED)).toBeInTheDocument();
    await waitFor(() => {
      expect(pushedDetail(push)).toBe(true);
    });
    expect(
      getWorkspaceTabsSnapshot().state.tabs.some((tab) => tab.display.kind === "taskNew"),
    ).toBe(false);
    push.mockRestore();
  });

  it("[03-02-S210] 建立成功後暫存清掉: 新增任務 again is a blank step one, with no save left", async () => {
    server.use(createTaskHandler(() => createdResponse("T-1")).handler, ...viewOpen());
    const database = memoryDatabase();
    const saving = createDraftPersistence(tabDeps(database, channelHub(), "this-tab"));
    setDraftPersistence(saving);
    const user = userEvent.setup();
    const router = openAt(NEW_PATH);
    await reachGuidelines();
    await act(async () => {
      await saving.flush();
    });
    expect(database.entries.size).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "建立任務" }));
    await waitFor(() => {
      expect(currentUrl()).not.toBe(NEW_PATH);
    });

    await act(async () => {
      await router.navigate(LIST_PATH);
    });
    await user.click(await screen.findByRole("link", { name: "新增任務" }));

    expect(await stepOne()).toHaveValue("");
    expect(getTaskNewDraft().step).toBe("basicInfo");
    expect(screen.queryAllByTestId("dataset-file-row")).toEqual([]);
    await act(async () => {
      await saving.flush();
    });
    expect(database.entries.size).toBe(0);
    setDraftPersistence(null);
  });

  it("Back after a success follows the tab rule and returns to the active tab", async () => {
    server.use(createTaskHandler(() => createdResponse("T-1")).handler);
    const user = userEvent.setup();
    const router = openAt(NEW_PATH);
    await reachGuidelines();
    await user.click(screen.getByRole("button", { name: "建立任務" }));
    await waitFor(() => {
      expect(currentUrl()).toBe(DETAIL);
    });

    // Not awaited: the shell keeps another tab's entry from the router, whose promise then never ends.
    act(() => {
      void router.navigate(-1);
    });

    await waitFor(() => {
      expect(currentUrl()).toBe(DETAIL);
    });
    expect(tabNames()).not.toContain("新增任務");
  });

  it("送出中切走時成功之後回來才前往", async () => {
    let release: () => void = () => undefined;
    server.use(
      createTaskHandler(async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return createdResponse("T-1");
      }).handler,
    );
    const push = vi.spyOn(window.history, "pushState");
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await reachGuidelines();
    await user.click(screen.getByRole("button", { name: "建立任務" }));

    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    release();

    expect(await screen.findByText(CREATED)).toBeInTheDocument();
    expect(currentUrl()).toBe("/dashboard/dashboard");
    expect(pushedDetail(push)).toBe(false);

    await user.click(screen.getByRole("tab", { name: /新增任務/ }));

    await waitFor(() => {
      expect(pushedDetail(push)).toBe(true);
    });
    push.mockRestore();
  });
});
