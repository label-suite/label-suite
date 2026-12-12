/**
 * One task row: its tags, badges and date, the two flags the backend works
 * out, and where a click goes (task-list ui-design §元件樹 TaskRow, §每列的兩個
 * 旗標, §列上的操作; Q3, D7, D9, D18, D25; design decision 12). MSW only drives
 * the screen; who may delete or open a task is the backend's call.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { LIST_PATH, renderTaskList } from "./render-task-list.test-helper";
import {
  accessHandler,
  catalogHandler,
  pageHandler,
  taskItem,
} from "./task-list-fixtures.test-helper";

const DETAIL = "/task-management/task-detail?task_id=";

afterEach(async () => {
  vi.restoreAllMocks();
  await changeInterfaceLanguage("zh-TW");
});

/** Serves `items` and renders the list. */
async function showRows(...items: ReturnType<typeof taskItem>[]) {
  server.use(catalogHandler(), accessHandler(true), pageHandler({ items }));
  const view = renderTaskList();
  const first = items[0];
  if (first !== undefined) await screen.findByRole("link", { name: first.name });
  return view;
}

/** The row that holds `name`. */
function rowOf(name: string): HTMLElement {
  const row = screen.getByRole("link", { name }).closest("tr");
  if (row === null) throw new Error(`no row for ${name}`);
  return row;
}

describe("任務列的欄位", () => {
  it("[03-01-S37] 輸出類型逐項顯示標籤: three read-only tags in the task's order", async () => {
    await showRows(
      taskItem({
        name: "複合任務",
        outputTypes: ["relation_identification", "single_label", "entity_recognition"],
      }),
    );

    const tags = within(within(rowOf("複合任務")).getByRole("list")).getAllByRole("listitem");
    expect(tags.map((tag) => tag.textContent)).toEqual(["關係識別", "單一標籤", "實體辨識"]);
    expect(within(rowOf("複合任務")).queryByRole("button", { name: "關係識別" })).toBeNull();
  });

  it("[03-01-S39] 標籤不只靠顏色表達: every tag shows its type's name", async () => {
    await showRows(
      taskItem({ name: "甲", outputTypes: ["single_label"] }),
      taskItem({ name: "乙", outputTypes: ["free_text", "sequence_tagging"] }),
    );

    const table = screen.getByRole("table", { name: "任務列表" });
    for (const name of ["單一標籤", "自由文字", "序列標註"]) {
      expect(within(table).getByText(name)).toBeVisible();
    }
  });

  it("[03-01-S40] 整組標籤可以當成清單讀出來: 「輸出類型：實體辨識、關係識別」", async () => {
    await showRows(
      taskItem({ name: "兩種", outputTypes: ["entity_recognition", "relation_identification"] }),
    );

    expect(
      within(rowOf("兩種")).getByRole("list", { name: "輸出類型：實體辨識、關係識別" }),
    ).toBeInTheDocument();
  });

  it("[03-01-S47] 草稿任務的標記階段欄顯示未建立清單 (the screen half), and the stages show their words", async () => {
    await showRows(
      taskItem({ name: "草稿任務", status: "draft", annotationStage: null }),
      taskItem({
        name: "正式任務",
        status: "official_run_in_progress",
        annotationStage: "official_run",
      }),
    );

    expect(within(rowOf("草稿任務")).getByText("未建立清單")).toBeVisible();
    expect(within(rowOf("草稿任務")).getByText("草稿")).toBeVisible();
    const official = within(rowOf("正式任務")).getByText("正式標記");
    expect(official).toHaveAttribute("data-variant", "official");
    expect(within(rowOf("正式任務")).getByText("正式標記中")).toHaveAttribute(
      "data-variant",
      "info",
    );
  });

  it("[03-01-S16] 預設依更新時間由新到舊 (the date half): YYYY-MM-DD in the viewer's time zone", async () => {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone: "Asia/Taipei",
    });

    await showRows(taskItem({ name: "夜間更新", updatedAt: "2026-12-08T17:30:00.000Z" }));

    expect(within(rowOf("夜間更新")).getByText("2026-12-09")).toBeVisible();
  });

  it("切換語言後任務名稱不變: the name stays, the tags and badges change language", async () => {
    await showRows(taskItem({ name: "情緒分類 2026 秋", outputTypes: ["single_label"] }));

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    const row = rowOf("情緒分類 2026 秋");
    expect(await within(row).findByText("Single Label")).toBeVisible();
    expect(within(row).getByText("Draft")).toBeVisible();
    expect(within(row).getByText("No List Yet")).toBeVisible();
  });
});

describe("每列的兩個旗標", () => {
  it("[03-01-S60] 不是草稿時沒有可用的刪除: only Edit, no disabled Delete", async () => {
    await showRows(
      taskItem({
        name: "試標中任務",
        status: "dry_run_in_progress",
        annotationStage: "dry_run",
        canDelete: false,
      }),
    );

    const row = rowOf("試標中任務");
    expect(within(row).queryByRole("button", { name: "刪除" })).toBeNull();
    expect(within(row).getByRole("link", { name: "編輯" })).toBeVisible();
  });

  it("[03-01-S41] 刪除不能由別的權限間接取得 (the screen half): canDelete false draws no Delete", async () => {
    await showRows(taskItem({ name: "別人帶的草稿", canDelete: false, canViewDetail: true }));

    expect(within(rowOf("別人帶的草稿")).queryByRole("button", { name: "刪除" })).toBeNull();
  });

  it("draws Delete on the left of Edit when canDelete is true", async () => {
    await showRows(taskItem({ name: "我的草稿", canDelete: true }));

    const actions = within(rowOf("我的草稿"));
    const remove = actions.getByRole("button", { name: "刪除" });
    const edit = actions.getByRole("link", { name: "編輯" });
    expect(remove.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("列上編輯的外觀", () => {
  it("stays the default xs button, not the cta primary action", async () => {
    await showRows(taskItem({ name: "我的草稿" }));

    const edit = within(rowOf("我的草稿")).getByRole("link", { name: "編輯" });
    expect(edit).toHaveAttribute("data-variant", "default");
    expect(edit).toHaveAttribute("data-size", "xs");
  });
});

describe("點任務列或編輯", () => {
  it("點任務列進入任務詳情 (list end): the going-to notice at the bottom right, then the detail address", async () => {
    const user = userEvent.setup();
    const task = taskItem({ name: "看得了的任務", canViewDetail: true });
    const view = await showRows(task);

    await user.click(within(rowOf("看得了的任務")).getByText("草稿"));

    expect(view.notices).toEqual([
      { variant: "info", message: "前往任務詳情…", placement: "bottom-end" },
    ]);
    expect(view.location()).toBe(`${DETAIL}${task.id}`);
  });

  it("點編輯進入任務詳情 (list end): Edit goes to the same task's detail address", async () => {
    const user = userEvent.setup();
    const task = taskItem({ name: "要編輯的任務" });
    const view = await showRows(task);

    await user.click(within(rowOf("要編輯的任務")).getByRole("link", { name: "編輯" }));

    expect(view.location()).toBe(`${DETAIL}${task.id}`);
    expect(within(rowOf("要編輯的任務")).getByRole("link", { name: "編輯" })).toHaveAttribute(
      "href",
      `${DETAIL}${task.id}`,
    );
  });

  it("[03-01-S52] 沒有權限時停在列表: an error notice and no page change", async () => {
    const user = userEvent.setup();
    const view = await showRows(taskItem({ name: "看不了的任務", canViewDetail: false }));

    await user.click(screen.getByRole("link", { name: "看不了的任務" }));

    expect(view.notices).toEqual([
      { variant: "error", message: "無權限檢視任務詳情", placement: "bottom-end" },
    ]);
    expect(view.location()).toBe(LIST_PATH);
    expect(screen.getByText("無權限檢視任務詳情")).toBeVisible();
  });

  it("修飾鍵點擊交給瀏覽器: a Ctrl or ⌘ click on Edit or the name is not taken over", async () => {
    const view = await showRows(taskItem({ name: "新分頁開的任務" }));

    fireEvent.click(screen.getByRole("link", { name: "新分頁開的任務" }), { ctrlKey: true });
    fireEvent.click(within(rowOf("新分頁開的任務")).getByRole("link", { name: "編輯" }), {
      metaKey: true,
    });

    expect(view.notices).toEqual([]);
    expect(view.location()).toBe(LIST_PATH);
  });

  it("從詳情被退回也要有說明 (list end): the one-time state shows the notice once and is cleared", async () => {
    server.use(catalogHandler(), accessHandler(true), pageHandler({ items: [taskItem()] }));
    const view = renderTaskList({ state: { taskDetailDenied: true } });

    await waitFor(() => {
      expect(view.notices).toEqual([
        { variant: "error", message: "無權限檢視任務詳情", placement: "bottom-end" },
      ]);
    });
    await waitFor(() => {
      expect(view.state()).toBeNull();
    });
    expect(view.navigation()).toBe("REPLACE");
  });
});
