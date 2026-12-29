/**
 * The reviewer's workspace on its real route (annotation-review-unit 7.3; spec
 * 04-02, 07-01 §快捷鍵總覽): what stands in each column, what a move changes,
 * the keys, and what is saved. The real router, guards and shell are rendered;
 * MSW only drives the screen states.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  taskBody,
  taskData,
  taskHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import { unitsPageHandler } from "@/features/annotation/annotation-list/review/review-fixtures.test-helper";
import {
  ENTITY,
  FREE_TEXT,
  MULTI,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  TASK_ID,
  annotatorIdOf,
  itemIdOf,
  reviewBackend,
  reviewUrl,
  type ReviewBackend,
} from "@/features/annotation/annotation-workspace/review/review-fixtures.test-helper";
import { pruneUnsavedReviews } from "@/features/annotation/annotation-workspace/review/unsaved-reviews";
import {
  workspaceBackend,
  workspaceUrl,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { taskRoleSummaryHandler } from "@/test/task-role-fixtures";

import {
  DASHBOARD_PATH,
  LIST_PATH,
  currentQuery,
  currentRouter,
  currentUrl,
  openAt,
  tabNames,
} from "./annotation-list-page.test-helper";

let backend: ReviewBackend;

beforeEach(() => {
  backend = reviewBackend(3, 2);
  server.use(
    ...backend.handlers,
    taskHandler(() =>
      HttpResponse.json(
        taskBody(
          taskData({
            actingRole: "reviewer",
            itemCount: null,
            workStats: null,
            resumeDatasetItemId: null,
          }),
        ),
      ),
    ),
    unitsPageHandler({ items: [] }),
  );
});
afterEach(() => {
  pruneUnsavedReviews([]);
});

/** Opens a unit and waits for its cards, his column and every answer. */
async function open(item = 1, who: number | null = 1, more = ""): Promise<void> {
  openAt(reviewUrl(item, who, more));
  await screen.findAllByTestId("ws-original-answer");
  await screen.findByTestId("ws-unit-list");
  await settled();
}
async function settled(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
}
/** Three output types, all answered. */
function withThree(): string[] {
  const outputs = [SINGLE, MULTI, FREE_TEXT];
  backend.outputTypes = outputs;
  for (const unit of backend.units) {
    unit.outputs = [
      ...unit.outputs,
      {
        outputType: MULTI.key,
        value: { paths: [["surprise"]] },
        bypassed: false,
        bypassReason: "",
      },
      {
        outputType: FREE_TEXT.key,
        value: { text: "CANARY-原來的回答" },
        bypassed: false,
        bypassReason: "",
      },
    ];
  }
  return outputs.map(({ name }) => name);
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => userEvent.click(button(name));
const crumbs = () =>
  within(screen.getByTestId("entry-breadcrumb"))
    .getAllByRole("listitem")
    .map(({ textContent }) => textContent);
const middle = () => screen.getByTestId("ws-content-scroll");
const row = (name: string) => screen.getByRole("button", { name });
/** What is decided, by the cards in order. */
const decided = () =>
  screen
    .getAllByTestId("ws-decision-row")
    .map(
      (each) => within(each).queryAllByRole("button", { pressed: true })[0]?.textContent ?? null,
    );
const actions = () => screen.queryByTestId("ws-action-row");
const DRAFT = "你的決策會自動存成草稿，目前還不能送出審核。";

describe("打開", () => {
  it("[04-02-S12] 進度摘要（審核員）", async () => {
    backend = reviewBackend(5, 3);
    backend.submittedCount = 2;
    server.use(...backend.handlers);
    await open();

    expect(within(middle()).getByText("我已送出審核 2 / 15 個審核單位")).toBeVisible();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("[04-02-S14] 麵包屑有三層: only the third is the current one", async () => {
    openAt(reviewUrl(1).replace("dry_run", "official_run"));
    await screen.findAllByTestId("ws-original-answer");

    expect(crumbs()).toEqual(["審核作業", "CANARY-任務甲（正式標記）", "審核單位 s-1 · 標記員1"]);
    const trail = screen.getByTestId("entry-breadcrumb");
    expect(trail.querySelectorAll("[aria-current=page]")).toHaveLength(1);
    expect(within(trail).getByText("審核單位 s-1 · 標記員1")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "審核作業 - CANARY-任務甲 - s-1 · 標記員1",
    );
    expect(tabNames()).toEqual(["審核 CANARY-任務甲"]);
  });

  it.each([
    ["(1) the place in the list", "3"],
    ["(2) the first 200 characters of the id", `${"長".repeat(200)}…`],
  ])("[04-02-S15] 第 3 層（審核員）: %s", async (_what, sampleId) => {
    backend.sampleId = () => sampleId;
    await open();

    expect(crumbs()[2]).toBe(`審核單位 ${sampleId} · 標記員1`);
  });

  it("[04-02-S45] 中欄沒有任務標題卡: for an annotator and for a reviewer", async () => {
    server.use(...workspaceBackend(2).handlers);
    openAt(workspaceUrl(1));
    await screen.findByText("CANARY-題目 1");
    const isBare = () => {
      expect(middle()).toHaveTextContent("CANARY-題目 1");
      expect(middle()).not.toHaveTextContent("CANARY-任務甲");
      expect(within(middle()).queryByRole("button", { name: /語言|English|中文/ })).toBeNull();
    };
    isBare();
    await act(() => currentRouter().navigate(reviewUrl(1)));
    await screen.findByTestId("ws-review-card");

    isBare();
  });

  it("審核員在標記工作區的瀏覽器標題: the same in every state and unit", async () => {
    await open();
    expect(document.title).toBe("Label Suite — 審核作業");
    await press("下一筆");
    await waitFor(() => {
      expect(crumbs()[2]).toBe("審核單位 s-1 · 標記員2");
    });
    expect(document.title).toBe("Label Suite — 審核作業");
    await act(() => changeInterfaceLanguage("en"));
    expect(document.title).toBe("Label Suite — Review");
  });

  it("the third item of the sidebar is the reviewer's, and leads back to his list", async () => {
    server.use(taskRoleSummaryHandler(["reviewer"]));
    await open(1, 1, "&page=2");

    // Until the summary of his roles is there, the item has no address.
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "審核作業", current: "page" })).toHaveAttribute(
        "href",
        `${LIST_PATH}?task_id=${TASK_ID}&role=reviewer&run_type=dry_run&annotator_id=${annotatorIdOf(1)}&page=2`,
      );
    });
  });
});

describe("進不來就回清單", () => {
  it("審核員回到自己的清單: one without any unit sees his own list", async () => {
    backend.units = [];
    openAt(reviewUrl(1));
    await waitFor(() => {
      expect(currentUrl()).toContain(LIST_PATH);
    });

    expect(currentQuery().get("role")).toBe("reviewer");
    expect(currentQuery().has("notice")).toBe(false);
    expect(await screen.findByRole("button", { name: "快速審核" })).toBeVisible();
    expect(screen.queryByText("找不到這個任務")).toBeNull();
    expect(getWorkspaceTabsSnapshot().state.recentlyClosed).toEqual([]);
  });

  it("an item he has to annotate first: the list says so, and nothing of the unit was drawn", async () => {
    backend.owed = new Set([1]);
    openAt(reviewUrl(1));

    expect(await screen.findByTestId("list-own-annotation-first")).toHaveTextContent(
      "先送出自己的標記，才能審核這一筆",
    );
    expect(currentQuery().get("notice")).toBe("own_annotation_first");
    expect(backend.count("unit")).toBe(0);
    expect(tabNames()).toEqual(["標記清單"]);
  });
});

describe("換單位", () => {
  it("換審核單位時兩個值一起換, and everything else of the address stays", async () => {
    await open(1, 1, "&reviewer_id=r-1&status=x&q=y&page=2&limit=50");
    const before = currentQuery();
    await press("下一筆");
    await waitFor(() => {
      expect(crumbs()[2]).toBe("審核單位 s-1 · 標記員2");
    });
    const without = (query: URLSearchParams, ...names: string[]) => {
      const rest = new URLSearchParams(query);
      for (const name of names) rest.delete(name);
      return rest.toString();
    };
    expect(without(currentQuery(), "annotator_id")).toBe(without(before, "annotator_id"));
    await press("下一筆");
    await waitFor(() => {
      expect(crumbs()[2]).toBe("審核單位 s-2 · 標記員1");
    });

    expect(currentQuery().get("sample_id")).toBe(itemIdOf(2));
    expect(currentQuery().get("annotator_id")).toBe(annotatorIdOf(1));
    expect(without(currentQuery(), "annotator_id", "sample_id")).toBe(
      without(before, "annotator_id", "sample_id"),
    );
  });

  it("the place is read out once the unit is there, and the focus stays where he pressed", async () => {
    await open();
    expect(screen.getByTestId("ws-status")).toBeEmptyDOMElement();
    const release = backend.hold(({ part }) => part === "unit");
    await press("下一筆");
    expect(screen.queryByTestId("ws-review-card")).toBeNull();
    expect(actions()).toBeNull();
    act(release);
    await screen.findByTestId("ws-review-card");

    expect(screen.getByTestId("ws-status")).toHaveTextContent("審核單位 s-1 · 標記員2");
    expect(button("下一筆")).toHaveFocus();
  });

  it.each([
    ["zh-TW", "下一筆", "先送出自己的標記，才能審核這一筆"],
    ["en", "Next", "Submit your own annotation before reviewing this item"],
  ] as const)("[04-02-S387] 翻筆跳過還不能審的單位 (%s)", async (language, next, words) => {
    backend = reviewBackend(3);
    backend.owed = new Set([2]);
    server.use(...backend.handlers);
    await open();
    await act(() => changeInterfaceLanguage(language));
    await settled();
    await userEvent.click(await screen.findByRole("button", { name: next }));
    await waitFor(() => {
      expect(currentQuery().get("sample_id")).toBe(itemIdOf(3));
    });

    const rows = within(screen.getByTestId("ws-unit-list")).getAllByTestId("ws-unit-item");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveAttribute("aria-disabled", "true");
    expect(rows[1]).toHaveTextContent(words);
    expect(screen.getByTestId("ws-progress-text")).toHaveTextContent(/0 \/ 3/);
  });

  it("a press on a row opens that unit, and the focus stays on it", async () => {
    await open();
    await userEvent.click(row("樣本 s-3，標記員 標記員1，待審"));
    await waitFor(() => {
      expect(crumbs()[2]).toBe("審核單位 s-3 · 標記員1");
    });

    expect(row("樣本 s-3，標記員 標記員1，待審")).toHaveFocus();
  });
});

describe("看得到但不能審", () => {
  /** An item whose annotator has not submitted it. */
  function emptyUnit(): void {
    backend.empty = {
      unitId: null,
      branch: "empty",
      datasetItemId: itemIdOf(9),
      sampleId: "s-9",
      annotator: { annotatorId: annotatorIdOf(1), name: "標記員1", code: null },
      position: null,
    };
  }
  async function openEmpty(): Promise<void> {
    emptyUnit();
    openAt(reviewUrl(9));
    await screen.findByText("暫無可審核內容");
    await settled();
  }

  it("[04-02-S204] 空單位顯示空狀態卡: the same whatever the annotator has saved", async () => {
    await openEmpty();

    expect(within(middle()).getByText("此標記員尚未送出此樣本，暫無可審核的內容。")).toBeVisible();
    expect(screen.getByTestId("ws-unit-context")).toHaveTextContent(/^試標 R2尚無已送出的標記$/);
    expect(screen.queryByRole("button", { name: "審核決策說明" })).toBeNull();
    expect(screen.queryByTestId("ws-decision-row")).toBeNull();
    expect(screen.queryByTestId("ws-correction")).toBeNull();
    expect(actions()).toBeNull();
    expect(middle()).not.toHaveTextContent("草稿");
    expect(crumbs()[2]).toBe("審核單位 s-9 · 標記員1");
  });

  it("[04-02-S205] 空單位的快捷鍵失效", async () => {
    await openEmpty();
    const before = middle().innerHTML;
    await userEvent.keyboard("a");
    await settled();

    expect(middle().innerHTML).toBe(before);
    expect(backend.count("draft")).toBe(0);
  });

  it("[04-02-S331] 空單位先於未指派", async () => {
    await openEmpty();

    expect(screen.queryByText("無法送出審核決策")).toBeNull();
  });

  it("[04-02-S337] 不能互動的單位按快捷鍵不寫草稿: (1) one that is not his", async () => {
    backend.unit(1).branch = "not_assigned";
    await open();
    await userEvent.keyboard("a");
    await settled();

    expect(
      screen.getByText("這個審核單位未指派給你，可檢視內容但無法送出審核決策。"),
    ).toBeVisible();
    expect(screen.queryByRole("button", { pressed: true })).toBeNull();
    expect(actions()).toBeNull();
    expect(backend.count("draft")).toBe(0);
  });

  it("[04-02-S337] (2) one that was given to somebody else while it was open", async () => {
    await open();
    backend.unit(1).branch = "not_assigned";
    await userEvent.keyboard("a");

    expect(
      await screen.findByText("這個審核單位未指派給你，可檢視內容但無法送出審核決策。"),
    ).toBeVisible();
    expect(screen.queryByTestId("ws-decision-row")).toBeNull();
    expect(screen.getByRole("heading", { name: "無法送出審核決策" })).toHaveFocus();
    expect(backend.unit(1).draft).toBeNull();
    await settled();
    expect(backend.count("draft")).toBe(1);
  });
});

describe("畫面狀態", () => {
  const problem = (words: string) => screen.findByText(words);

  it("before the frame is there: 「載入中」, and nothing of the task, a count or a unit", async () => {
    const release = backend.hold(({ part }) => part === "frame");
    openAt(reviewUrl(1));
    const root = await screen.findByTestId("ws-root");

    expect(screen.getByTestId("ws-status")).toHaveTextContent("載入中");
    expect(root.textContent).not.toMatch(/CANARY|\d|標記員1/);
    act(release);
    await screen.findByTestId("ws-review-card");
  });

  it("the whole page could not be read: 重試 brings it, and the focus goes to its title", async () => {
    backend.trouble.set("frame", "broken");
    openAt(reviewUrl(1));
    await problem("標記工作區載入失敗");
    expect(crumbs()).toEqual(["審核作業", `${TASK_ID}（試標）`]);
    backend.trouble.clear();
    await press("重試");
    await screen.findByTestId("ws-review-card");

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    });
  });

  it("the unit alone could not be read: the column stays in use, there is no row at the bottom", async () => {
    backend.outputTypes = [ENTITY];
    for (const unit of backend.units) {
      unit.outputs = [
        { outputType: ENTITY.key, value: null, bypassed: true, bypassReason: "CANARY-太短" },
      ];
    }
    backend.trouble.set("unit", "broken");
    openAt(reviewUrl(1));
    await problem("這一筆載入失敗");
    await settled();
    expect(actions()).toBeNull();
    expect(row("樣本 s-3，標記員 標記員1，待審")).toBeVisible();
    await userEvent.keyboard("a");
    expect(backend.count("draft")).toBe(0);
    backend.trouble.clear();
    await press("重試");
    await screen.findByTestId("ws-review-card");

    // No card has the question for itself, so the first title of the cards is it.
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "標記員原答案：" })).toHaveFocus();
    });
  });

  it("the column alone could not be read: the unit can be reviewed, there is no way on", async () => {
    backend.trouble.set("queue", "broken");
    openAt(reviewUrl(1));
    await problem("清單載入失敗");
    await screen.findByTestId("ws-review-card");
    expect(button("下一筆")).toHaveAttribute("aria-disabled", "true");
    backend.trouble.clear();
    await press("重試");
    await screen.findByTestId("ws-unit-list");

    await waitFor(() => {
      expect(row("樣本 s-1，標記員 標記員1，待審")).toHaveFocus();
    });
  });

  it.each([
    ["the platform closed the reviewer's cell", "denied", "無法開啟標記工作區"],
    ["the task cannot be seen any more", "notFound", "找不到這個任務"],
  ] as const)(
    "while it is open, %s: nothing of it stays, and there is no 重試",
    async (_what, access, title) => {
      await open();
      await press("通過");
      await settled();
      backend.access = access;
      await press("下一筆");

      expect(await screen.findByRole("heading", { name: title })).toHaveFocus();
      expect(screen.getByTestId("ws-root")).not.toHaveTextContent(/CANARY|標記員1/);
      expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
      expect(crumbs()).toEqual(["審核作業"]);
    },
  );

  it("the other stage starts from nothing", async () => {
    await open();
    await press("通過");
    await settled();
    await act(() => currentRouter().navigate(reviewUrl(1).replace("dry_run", "official_run")));
    await waitFor(() => {
      expect(screen.getByTestId("ws-unit-run")).toHaveTextContent("正式標記");
    });
    await settled();

    expect(backend.asked.filter(({ url }) => url.includes("official_run")).length).toBeGreaterThan(
      2,
    );
  });
});

describe("操作列", () => {
  it.each(["{Control>}s{/Control}", "{Meta>}s{/Meta}", "{Control>}{Enter}{/Control}"])(
    "[04-02-S31] 審核員的存檔鍵無作用: %s only stops the browser",
    async (keys) => {
      await open();
      let isStopped = false;
      const watch = (event: KeyboardEvent) => {
        if (event.key.toLowerCase() === "s" || event.key === "Enter")
          isStopped = event.defaultPrevented;
      };
      window.addEventListener("keydown", watch);
      await userEvent.keyboard(keys);
      window.removeEventListener("keydown", watch);
      await settled();

      expect(isStopped).toBe(true);
      expect(backend.count("draft")).toBe(0);
    },
  );

  it.each([
    ["zh-TW", DRAFT],
    ["en", "Your decisions are saved as a draft. You can't submit the review yet."],
  ] as const)("[04-02-S168] 審核員看不到這個指示器 (%s)", async (language, words) => {
    await open();
    await act(() => changeInterfaceLanguage(language));

    expect(screen.queryByTestId("ws-autosave-status")).toBeNull();
    expect(actions()?.textContent).toBe(words);
    expect(within(actions() ?? document.body).queryByRole("button")).toBeNull();
  });

  it("沒存下來時不說會自動存, and takes it back once it is saved", async () => {
    backend.trouble.set("draft", "offline");
    await open();
    await press("通過");
    const note = await screen.findByTestId("ws-action-note");
    expect(note).toHaveTextContent("剛才的決策沒有存下來，重新整理會不見。");
    expect(screen.getByTestId("ws-action-words")).toHaveTextContent("目前還不能送出審核。");
    expect(actions()).not.toHaveTextContent("自動存成草稿");
    expect(screen.getByTestId("ws-action-status")).toHaveTextContent(
      "剛才的決策沒有存下來，重新整理會不見。",
    );
    expect(decided()).toEqual(["通過"]);
    backend.trouble.clear();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => {
      expect(screen.queryByTestId("ws-action-note")).toBeNull();
    });

    expect(actions()).toHaveTextContent(DRAFT);
    expect(backend.unit(1).draft?.decisions[0]?.decision).toBe("accept");
  });

  it("the line is of the unit on the page: another one has none", async () => {
    await open();
    backend.saveElsewhere(1, [{ outputType: SINGLE.key, decision: "bypass" }]);
    await press("通過");
    expect(await screen.findByTestId("ws-action-note")).toHaveTextContent(
      "這個單位在其他分頁已有較新的決策，這次沒有存下來。請重新載入。",
    );
    expect(backend.unit(1).draft?.decisions[0]?.decision).toBe("bypass");
    await press("下一筆");
    await waitFor(() => {
      expect(crumbs()[2]).toBe("審核單位 s-1 · 標記員2");
    });
    await screen.findByTestId("ws-review-card");

    expect(screen.queryByTestId("ws-action-note")).toBeNull();
    expect(actions()).toHaveTextContent(DRAFT);
  });
});

describe("決策快捷鍵", () => {
  it("快捷鍵一次決定全部: read out each time, the focus stays, and each result is saved", async () => {
    withThree();
    await open();
    await userEvent.click(screen.getAllByTestId("ws-decision-approve")[0] ?? document.body);
    const focused = document.activeElement;
    const said = () => screen.getByTestId("ws-decision-status").textContent.trim();
    await userEvent.keyboard("a");
    expect(decided()).toEqual(["通過", "通過", "通過"]);
    expect(said()).toBe("全部選為「通過」");
    await userEvent.keyboard("a");
    expect(decided()).toEqual([null, null, null]);
    expect(said()).toBe("已取消全部決策");
    await userEvent.keyboard("b");
    expect(decided()).toEqual(["無法裁決", "無法裁決", "無法裁決"]);
    expect(said()).toBe("全部選為「無法裁決」");
    expect(document.activeElement).toBe(focused);
    await settled();

    expect(backend.unit(1).draft?.decisions.map(({ decision }) => decision)).toEqual([
      "bypass",
      "bypass",
      "bypass",
    ]);
  });

  it("不該觸發的時候: typing, other keys held down, and a panel on top", async () => {
    withThree();
    await open();
    const box = within(screen.getByRole("region", { name: FREE_TEXT.name })).getByRole("textbox");
    await userEvent.click(box);
    await userEvent.keyboard("a");
    expect(box).toHaveValue("CANARY-原來的回答a");
    act(() => {
      box.blur();
    });
    for (const keys of ["r", "{Shift>}a{/Shift}", "{Control>}b{/Control}", "{Alt>}a{/Alt}"]) {
      await userEvent.keyboard(keys);
    }
    await press("流程與目前狀態");
    await screen.findByRole("dialog");
    await userEvent.keyboard("a");
    await userEvent.keyboard("{Escape}");
    await settled();

    expect(decided()).toEqual([null, null, null]);
    expect(backend.count("draft")).toBe(0);
  });

  it("[07-01-S51] 快捷鍵總覽沒有整批審核: two rows, in the buttons' own words", async () => {
    await open();
    await userEvent.keyboard("?");
    const dialog = await screen.findByRole("dialog", { name: "目前頁面可用快捷鍵" });
    const rowsOf = (name: string) => {
      const group = within(dialog).getByRole("heading", { level: 3, name }).closest("section");
      if (group === null) throw new Error("a group is a section");
      return within(group)
        .getAllByRole("term")
        .map((term) => [
          term.textContent,
          [...(term.nextElementSibling?.querySelectorAll("kbd") ?? [])]
            .map(({ textContent }) => textContent)
            .join("+"),
        ]);
    };

    expect(
      within(dialog)
        .getAllByRole("heading", { level: 3 })
        .map(({ textContent }) => textContent),
    ).toEqual(["全域", "頁籤", "工作區", "審核"]);
    expect(rowsOf("審核")).toEqual([
      ["通過", "A"],
      ["無法裁決", "B"],
    ]);
    expect(rowsOf("工作區")).toEqual([
      ["上一筆", "Alt+←"],
      ["下一筆", "Alt+→"],
    ]);
  });
});

describe("開著的時候不自己換", () => {
  it("another workspace tab and back: the answer, the decision and the correction are as they were", async () => {
    await open();
    await press("修正");
    await press("positive");
    await settled();
    backend.answerAnew(1, SINGLE.key, { paths: [["positive"]] });
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    await userEvent.click(await screen.findByRole("tab", { name: /審核 CANARY-任務甲/ }));
    await screen.findByTestId("ws-review-card");
    await settled();

    expect(backend.count("unit")).toBe(2);
    expect(screen.getByTestId("ws-original-answer")).toHaveTextContent("negative");
    expect(decided()).toEqual(["修正"]);
    expect(
      within(screen.getByTestId("ws-correction")).getByRole("button", { name: "positive" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector("[data-slot=toast]")).toBeNull();
  });
});
