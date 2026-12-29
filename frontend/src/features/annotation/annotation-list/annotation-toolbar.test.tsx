/**
 * The filter row above the annotator's list (annotator-list-view ui-design
 * §篩選列, §字面; spec 04-01 §篩選與搜尋 第 11, 12 條).
 */
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import { ANNOTATOR_STATUSES } from "@/lib/annotation-address";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  TASK_ID,
  errorResponse,
  itemData,
  itemsHandler,
  itemsPageHandler,
  notFound,
  taskBody,
  taskData,
  taskDataHandler,
  taskHandler,
  taskOption,
  tasksPageHandler,
} from "./annotation-fixtures.test-helper";
import { unitsPageHandler } from "./review/review-fixtures.test-helper";
import { LIST_PATH, renderAnnotationList } from "./render-annotation-list.test-helper";

const LIST = `${LIST_PATH}?task_id=${TASK_ID}&role=annotator&run_type=dry_run`;

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/** The row, or null when there is none. */
function toolbar(name = "標記清單搜尋與篩選"): HTMLElement | null {
  return screen.queryByRole("search", { name });
}

/** A reviewer's card: no numbers, no item to go on with. */
function reviewerBody() {
  return taskBody(
    taskData({
      actingRole: "reviewer",
      itemCount: null,
      workStats: null,
      resumeDatasetItemId: null,
    }),
  );
}

/** Opens a list of one item at `query`. */
async function openList(query = "") {
  server.use(taskDataHandler(taskData()), itemsPageHandler({ items: [itemData()] }));
  const view = renderAnnotationList({ url: `${LIST}${query}` });
  await screen.findByText("S-0001");
  return view;
}

describe("AnnotationToolbar", () => {
  it("[04-01-S65] 完成狀態篩選的選項: every status first, then the list of the three", async () => {
    await openList();
    const select = screen.getByRole("combobox", { name: "依完成狀態篩選" });
    const options = within(select).getAllByRole<HTMLOptionElement>("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "全部完成狀態",
      "已送出",
      "已儲存",
      "待處理",
    ]);
    expect(options.map((option) => option.value)).toEqual(["", ...ANNOTATOR_STATUSES]);
  });

  it("holds the status, 「清除篩選」 and the search box, in this order, without a button to search", async () => {
    await openList("&status=saved");
    const row = toolbar();
    if (row === null) throw new Error("no filter row");
    const controls = [...row.querySelectorAll("select, button, input")];
    expect(controls.map((each) => each.getAttribute("aria-label") ?? each.textContent)).toEqual([
      "依完成狀態篩選",
      "清除篩選",
      "搜尋 ID、完成狀態、完成時間與資料內容",
    ]);
    expect(within(row).getByRole("combobox")).toHaveValue("saved");
    const box = within(row).getByRole("searchbox");
    expect(box).toHaveAttribute("placeholder", "搜尋");
    expect(box).toHaveAttribute("maxLength", "200");
  });

  it("shows 「清除篩選」 for a status or a letter in the box, not for blanks", async () => {
    const user = userEvent.setup();
    await openList();
    const clear = () => screen.queryByRole("button", { name: "清除篩選" });
    expect(clear()).toBeNull();
    await user.type(screen.getByRole("searchbox"), " ");
    expect(clear()).toBeNull();
    await user.type(screen.getByRole("searchbox"), "a");
    expect(clear()).toBeVisible();
  });

  it("is there while the list loads, and when the list or both reads fail", async () => {
    server.use(
      taskDataHandler(taskData()),
      itemsHandler(() => new Promise<Response>(() => undefined)),
    );
    const loading = renderAnnotationList({ url: LIST });
    expect(toolbar()).toBeInTheDocument();
    loading.unmount();

    server.use(itemsHandler(() => errorResponse("INTERNAL_ERROR", 500)));
    const list = renderAnnotationList({ url: LIST });
    await screen.findByText("標記清單載入失敗");
    expect(toolbar()).toBeInTheDocument();
    list.unmount();

    server.use(taskHandler(() => errorResponse("INTERNAL_ERROR", 500)));
    renderAnnotationList({ url: LIST });
    await screen.findByText("標記清單載入失敗");
    expect(toolbar()).toBeInTheDocument();
  });

  it("is not there while a task is picked and for a task that is not found; a reviewer has his own", async () => {
    server.use(tasksPageHandler({ items: [taskOption()] }));
    const picking = renderAnnotationList({ url: `${LIST_PATH}?entry=nav` });
    await screen.findByText("CANARY-任務甲");
    expect(screen.queryByRole("search")).toBeNull();
    picking.unmount();

    server.use(
      taskHandler(() => HttpResponse.json(reviewerBody())),
      unitsPageHandler({ items: [] }),
    );
    const reviewing = renderAnnotationList({ url: LIST.replace("=annotator", "=reviewer") });
    await screen.findAllByText("目前尚無資料。");
    expect(within(screen.getByRole("search")).getByRole("combobox")).toHaveAccessibleName(
      "依審核狀態篩選",
    );
    reviewing.unmount();

    server.use(taskHandler(notFound), itemsHandler(notFound));
    renderAnnotationList({ url: LIST });
    await screen.findByText("找不到這個任務");
    expect(screen.queryByRole("search")).toBeNull();
  });

  it("is in the interface language", async () => {
    await openList("&status=saved");
    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    const row = toolbar("Annotation list search and filters");
    if (row === null) throw new Error("no filter row");
    const select = within(row).getByRole("combobox", { name: "Filter by status" });
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["All statuses", "Submitted", "Saved", "Pending"]);
    expect(within(row).getByRole("button", { name: "Clear filters" })).toBeVisible();
    expect(
      within(row).getByRole("searchbox", {
        name: "Search by ID, status, completion time or content",
      }),
    ).toHaveAttribute("placeholder", "Search");
  });
});
