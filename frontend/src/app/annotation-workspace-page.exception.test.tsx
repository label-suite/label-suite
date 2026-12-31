/**
 * A project leader's workspace on its real route (final-exceptions 7.2; spec
 * 04-02 §例外處置畫面的外殼, §入口麵包屑的第三層): how he comes in, what the
 * column and the breadcrumb say, how he moves and how he leaves.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ENTITY,
  RELATION,
  SCORES,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  TASK_ID,
  exceptionBackend,
  exceptionIdOf,
  exceptionUnit,
  exceptionUrl,
  left,
  type ExceptionBackend,
} from "@/features/annotation/annotation-workspace/exception/exception-fixtures.test-helper";
import {
  ABSENT,
  RELATED,
  dispute,
  sideWith,
} from "@/features/annotation/annotation-workspace/review/arbitration/arbitration-fixtures.test-helper";
import { reviewed } from "@/features/annotation/annotation-workspace/review/review-unit-data.test-helper";
import {
  reviewBackend,
  reviewUrl,
} from "@/features/annotation/annotation-workspace/review/review-fixtures.test-helper";
import {
  getTaskHandler,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import {
  leaderBackend,
  poolRow,
} from "@/features/annotation/leader-rulings/leader-fixtures.test-helper";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { taskRoleSummaryHandler } from "@/test/task-role-fixtures";

import {
  DASHBOARD_PATH,
  currentQuery,
  currentRouter,
  currentUrl,
  openAt,
  tabNames,
} from "./annotation-list-page.test-helper";
import {
  LANGUAGES,
  button,
  crumbs,
  itemName,
  notices,
  openException,
  press,
  rows,
  settled,
} from "./annotation-workspace-page.exception.test-helper";

const POOL = `/task-management/task-detail?task_id=${TASK_ID}&tab=annotation-progress`;
const WORDS = {
  "zh-TW": {
    progress: "待處置例外 3 項",
    title: "最終例外池",
    count: "3 項",
    groups: ["2 項例外", "1 項例外"],
    previous: "上一項",
    next: "下一項",
    samples: ["上一筆", "下一筆"],
    own: "先送出自己的標記，才能處置這一筆",
    handled: "這一項已經處置過了，換到另一項。",
    empty: "最終例外池已清空",
  },
  en: {
    progress: "3 exceptions awaiting disposition",
    title: "Final exception pool",
    count: "3 items",
    groups: ["2 exceptions", "1 exception"],
    previous: "Previous exception",
    next: "Next exception",
    samples: ["Previous", "Next"],
    own: "Submit your own annotation before handling this item",
    handled: "This exception was already handled. Here is another one.",
    empty: "Final exception pool is empty",
  },
} as const;
const [FIRST, SECOND, OTHER] = [exceptionIdOf(1, 1), exceptionIdOf(1, 2), exceptionIdOf(2)];

let backend: ExceptionBackend;

/** Two items of the first unit and one of the second are left. */
beforeEach(() => {
  backend = exceptionBackend([
    exceptionUnit({ n: 1, disputes: [left("心房"), left("淤滯")] }),
    exceptionUnit({ n: 2 }),
  ]);
  server.use(
    getTaskHandler(taskData({ id: TASK_ID, status: "official_run_in_progress" }), TASK_ID).handler,
  );
});
afterEach(() => {
  vi.restoreAllMocks();
});

const at = () => currentQuery().get("exception_id");
const place = () => `${currentUrl()}${currentRouter().state.location.hash}`;
async function atPool(): Promise<void> {
  await waitFor(() => {
    expect(place()).toBe(`${POOL}#final-exception-pool`);
  });
}

describe("麵包屑", () => {
  it("[04-02-S17] 第 1 層（專案負責人）", async () => {
    await openException(backend);

    expect(crumbs().map(({ textContent }) => textContent)).toEqual([
      ...["例外處置", "CANARY-任務甲（正式標記）", "例外項目 s-1 · 王小明"],
    ]);
    expect(within(crumbs()[0] ?? document.body).getByRole("link")).toHaveAttribute(
      "href",
      DASHBOARD_PATH,
    );
    expect(document.title).toBe("Label Suite — 例外處置");
  });

  it("[04-02-S18] 第 2 層（專案負責人）回最終例外池", async () => {
    await openException(backend);
    await userEvent.click(within(crumbs()[1] ?? document.body).getByRole("link"));

    await atPool();
    expect(await screen.findAllByTestId("fep-row")).toHaveLength(3);
  });

  it("speaks English, too", async () => {
    await openException(backend, exceptionUrl(), "en");

    expect(crumbs().map(({ textContent }) => textContent)).toEqual([
      ...["Exception Disposition", "CANARY-任務甲 (Official Run)"],
      "Exception item s-1 · 王小明",
    ]);
    expect(document.title).toBe("Label Suite — Exception Disposition");
  });
});

describe("外殼", () => {
  it("[04-02-S266] 例外畫面沒有自動儲存列", async () => {
    await openException(backend);
    const asked = backend.asked.length;
    const save = new KeyboardEvent("keydown", {
      ...{ key: "s", code: "KeyS", ctrlKey: true, bubbles: true, cancelable: true },
    });
    act(() => {
      document.body.dispatchEvent(save);
    });
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await settled();

    expect(save.defaultPrevented).toBe(true);
    expect(backend.asked).toHaveLength(asked);
    expect(screen.queryByTestId("ws-action-row")).toBeNull();
    for (const name of ["儲存草稿", "送出標記", "送出審核", "送出仲裁"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByText(/已儲存|尚未儲存/)).toBeNull();
  });

  it.each(LANGUAGES)("[04-02-S267] 例外畫面的計數單位 (%s)", async (language) => {
    const words = WORDS[language];
    await openException(backend, exceptionUrl(), language);

    expect(screen.getByTestId("ws-progress-text")).toHaveTextContent(words.progress);
    expect(screen.queryByRole("progressbar")).toBeNull();
    const column = screen.getByRole("navigation", { name: words.title });
    expect(within(column).getByTestId("ws-sample-count")).toHaveTextContent(words.count);
    expect(
      within(column)
        .getAllByTestId("ws-exception-sample-group-count")
        .map(({ textContent }) => textContent),
    ).toEqual(words.groups);
    expect(rows()).toHaveLength(3);
    expect(rows()[0]).toHaveAccessibleName(
      /^王小明 實體辨識 .*心房.* (待處置|Awaiting disposition)$/,
    );
  });

  it("a summary that cannot be had leaves no line", async () => {
    backend.summary = (item) => (item === 1 ? null : "CANARY-摘要 2");
    await openException(backend);

    const summaries = screen.getAllByTestId("ws-exception-sample-group-snippet");
    expect(summaries.map(({ textContent }) => textContent)).toEqual(["CANARY-摘要 2"]);
  });

  it("the shortcut overview has the two moves and nothing that sends", async () => {
    await openException(backend);
    await userEvent.keyboard("?");
    const dialog = await screen.findByRole("dialog");
    const heading = within(dialog).getByRole("heading", { level: 3, name: "工作區" });
    const terms = within(heading.closest("section") ?? dialog).getAllByRole("term");

    expect(terms.map(({ textContent }) => textContent)).toEqual(["上一項", "下一項"]);
  });

  it("[04-02-S271] 處置例外時從側欄離開", async () => {
    await openException(backend);
    await userEvent.click(screen.getByRole("link", { name: "例外處置", current: "page" }));

    await waitFor(() => {
      expect(currentUrl()).toBe("/task-management/task-list");
    });
  });

  it("stands in a tab of its own beside the reviewer's of the same task", async () => {
    const review = reviewBackend(1);
    server.use(...review.handlers);
    await openException(backend);
    await act(() => currentRouter().navigate(reviewUrl(1)));
    await screen.findByTestId("ws-review-card");

    expect(tabNames()).toHaveLength(2);
    expect(tabNames()[0]).toContain("例外處置");
    expect(tabNames()[1]).toContain("審核");
  });
});

describe("左欄與卡片說的是同一項", () => {
  const entry = (row: HTMLElement | undefined) =>
    within(row ?? document.body).queryByTestId("ws-exception-queue-entry")?.textContent ?? null;

  it.each([
    ["zh-TW", "實體辨識 · ", "這個審核單位還有 3 項待處置（含這一項）。"],
    ["en", "實體辨識 · ", "3 exceptions left in this review unit, including this one."],
  ] as const)("[04-02-S489] 左側清單分得出是哪一項 (%s)", async (language, type, leftOver) => {
    const relation = sideWith(RELATED.answers[1].value);
    backend.outputTypes = [ENTITY, RELATION];
    backend.units = [
      exceptionUnit({
        n: 1,
        answer: [...RELATED.answers],
        disputes: [
          left("心房"),
          left("左心房"),
          { ...dispute(RELATION, relation, ABSENT), isWhole: true },
        ],
      }),
      exceptionUnit({
        n: 2,
        item: 1,
        annotator: { annotatorId: "other", name: "李小華", code: null },
        disputes: [left("淤滯")],
      }),
    ];
    await openException(backend, exceptionUrl(), language);

    expect(rows()).toHaveLength(4);
    const [first, second, whole] = rows();
    expect(entry(first)).toMatch(/[「“]心房[」”]/);
    expect(entry(second)).toContain("左心房");
    expect(entry(whole)).toBeNull();
    expect(whole).toHaveTextContent(RELATION.name);
    expect(itemName().textContent).toBe(`${type}${entry(first) ?? ""}`);
    expect(first).toHaveAccessibleName(new RegExp(`王小明.*心房`));
    expect(screen.getAllByTestId("ws-exception-pool-item")).toHaveLength(1);
    expect(screen.getByText(leftOver)).toBeVisible();

    await userEvent.click(rows()[3] ?? document.body);
    await waitFor(() => {
      expect(itemName()).toHaveTextContent("淤滯");
    });
    expect(itemName().textContent).toBe(`${type}${entry(rows()[3]) ?? ""}`);
    expect(screen.queryByTestId("ws-exception-pool-left")).toBeNull();
  });

  it("of a score the dimension is written and not the number", async () => {
    const scores = (value: number) => sideWith({ scores: [{ dimension: "流暢度", value }] });
    backend.outputTypes = [SCORES];
    backend.units = [
      exceptionUnit({
        n: 1,
        answer: [
          reviewed(
            SCORES,
            {
              scores: [
                { dimension: "流暢度", value: 4 },
                { dimension: "忠實度", value: 2 },
              ],
            },
            { answerMark: null },
          ),
        ],
        disputes: [dispute(SCORES, scores(4), scores(1))],
      }),
    ];
    await openException(backend);

    expect(entry(rows()[0])).toBe("流暢度");
    expect(itemName()).toHaveTextContent(/^多維度 · 流暢度$/);
  });
});

describe("移動", () => {
  it.each(LANGUAGES)("手機用上一項與下一項換 (%s)", async (language) => {
    const words = WORDS[language];
    await openException(backend, exceptionUrl(SECOND), language);

    expect(screen.getByTestId("ws-sample-column")).toHaveClass("max-md:hidden");
    expect(screen.getByTestId("ws-guideline-drawer")).toBeInTheDocument();
    for (const name of words.samples) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(button(words.previous)).not.toHaveAttribute("aria-disabled", "true");
    await press(words.next);
    await waitFor(() => {
      expect(at()).toBe(OTHER);
    });
    await settled();
    expect(button(words.next)).toHaveAttribute("aria-disabled", "true");
    expect(crumbs()[2]).toHaveTextContent("s-2");
    expect(itemName()).toHaveFocus();
  });

  it("Alt with an arrow presses the same two, and going back a page does not come back to each", async () => {
    await openException(backend);
    const { length } = window.history;
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() => {
      expect(at()).toBe(SECOND);
    });
    await settled();
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await waitFor(() => {
      expect(at()).toBe(FIRST);
    });

    expect(window.history).toHaveLength(length);
  });

  it("a row of the column opens its item", async () => {
    await openException(backend);
    await userEvent.click(rows()[2] ?? document.body);

    await waitFor(() => {
      expect(crumbs()[2]).toHaveTextContent("s-2");
    });
    expect(rows()[2]).toHaveAttribute("aria-current", "true");
  });

  it("the answer to an item he has left is not drawn", async () => {
    await openException(backend);
    const release = backend.hold(({ id }) => id === SECOND);
    await press("下一項");
    await press("下一項");
    await waitFor(() => {
      expect(crumbs()[2]).toHaveTextContent("s-2");
    });
    release();
    await settled();

    expect(at()).toBe(OTHER);
    expect(crumbs()[2]).toHaveTextContent("s-2");
  });

  it("a long list is read as he comes near its end", async () => {
    backend.units = Array.from({ length: 70 }, (_, index) => exceptionUnit({ n: index + 1 }));
    await openException(backend, exceptionUrl(exceptionIdOf(48)));

    await waitFor(() => {
      expect(rows()).toHaveLength(70);
    });
    expect(
      backend.asked.filter(({ part }) => part === "queue").map(({ offset }) => offset),
    ).toEqual([0, 50]);
  });
});

describe("自己還沒送出標記的那一筆", () => {
  it.each(LANGUAGES)("[04-02-S492] 自己沒送出的那幾項不能處置 (%s)", async (language) => {
    const { own, next } = WORDS[language];
    backend.owed = new Set([1]);
    backend.units.push(exceptionUnit({ n: 3 }));
    await openException(backend, exceptionUrl(OTHER), language);

    const blocked = rows().slice(0, 2);
    expect(rows()).toHaveLength(4);
    for (const row of blocked) {
      expect(row).toHaveAttribute("aria-disabled", "true");
      expect(row).toHaveTextContent(own);
      expect(row).toHaveAccessibleName(new RegExp(own));
      expect(row).not.toHaveTextContent(/心房|淤滯/);
      expect(row).not.toHaveAccessibleName(/心房|淤滯/);
    }
    await userEvent.click(blocked[0] ?? document.body);
    expect(at()).toBe(OTHER);
    expect(button(WORDS[language].previous)).toHaveAttribute("aria-disabled", "true");
    await press(next);
    await waitFor(() => {
      expect(at()).toBe(exceptionIdOf(3));
    });
  });

  it.each(LANGUAGES)("an address that names it leads back and says so (%s)", async (language) => {
    backend.owed = new Set([1]);
    await changeInterfaceLanguage(language);
    server.use(...backend.handlers, taskRoleSummaryHandler(["project_leader"]));
    openAt(exceptionUrl());

    await atPool();
    expect(notices()).toContain(WORDS[language].own);
    // The words are the page's own: the platform's speak of reviewing.
    expect(notices()).not.toContain("REVIEW_OWN_ITEM_PENDING");
  });

  it("when nothing else is left, an address without an item leads back, too", async () => {
    backend.owed = new Set([1, 2]);
    server.use(...backend.handlers);
    openAt(exceptionUrl(null));

    await atPool();
    expect(notices()).toContain(WORDS["zh-TW"].own);
  });
});

describe("開到已經處置過的，或沒有寫是哪一項", () => {
  describe.each(LANGUAGES)("%s", (language) => {
    const { handled, empty } = WORDS[language];

    it("[04-02-S486] 開到已經處置過的例外項: another one is left", async () => {
      backend.resolveElsewhere(1, 1, { action: "annotator" });
      await openException(backend, exceptionUrl(), language);

      expect(at()).toBe(SECOND);
      expect(notices()).toBe(handled);
      expect(document.querySelector("[data-slot=toast]")).toHaveAttribute("data-variant", "info");
    });

    it("[04-02-S486] 開到已經處置過的例外項: nothing is left", async () => {
      backend.units = [exceptionUnit({ n: 1 })];
      backend.resolveElsewhere(1, 1, { action: "annotator" });
      await changeInterfaceLanguage(language);
      server.use(...backend.handlers);
      openAt(exceptionUrl());

      await atPool();
      expect(await screen.findAllByText(empty)).toHaveLength(1);
      await settled();
      expect(screen.getAllByText(empty)).toHaveLength(1);
      expect(notices()).toBe("");
      expect(getWorkspaceTabsSnapshot().state.tabs).toHaveLength(1);
    });
  });

  it("without one the first he can open is opened, and nothing is told", async () => {
    await openException(backend, exceptionUrl(null));

    expect(at()).toBe(FIRST);
    expect(notices()).toBe("");
  });

  it("one nobody knows is as good as none", async () => {
    await openException(backend, exceptionUrl(exceptionIdOf(9)));

    expect(at()).toBe(FIRST);
    expect(notices()).toBe("");
  });

  it("an address that is no id at all, too", async () => {
    backend.trouble.set("odd", "invalid");
    await openException(backend, exceptionUrl("odd"));

    expect(at()).toBe(FIRST);
  });
});

describe("讀不到", () => {
  it("not a project leader: the task is not found, and nothing of it is there", async () => {
    backend.access = "notFound";
    server.use(...backend.handlers);
    openAt(exceptionUrl());

    expect(await screen.findByRole("heading", { name: "找不到這個任務" })).toBeVisible();
    expect(screen.queryByTestId("ws-sample-column")).toBeNull();
    expect(document.body).not.toHaveTextContent("CANARY-");
  });

  it("the platform has closed the cell: no permission", async () => {
    backend.access = "denied";
    server.use(...backend.handlers);
    openAt(exceptionUrl());

    expect(await screen.findByRole("link", { name: "回儀表板" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
    expect(screen.queryByTestId("ws-sample-column")).toBeNull();
  });

  it("the frame cannot be read: the whole page, with 「重試」", async () => {
    backend.trouble.set("frame", "broken");
    server.use(...backend.handlers);
    openAt(exceptionUrl());
    const retry = await screen.findByRole("button", { name: "重試" });
    expect(screen.queryByTestId("ws-sample-column")).toBeNull();
    backend.trouble.clear();
    await userEvent.click(retry);

    expect(await screen.findByTestId("ws-exception-pool-item-name")).toBeVisible();
  });

  it("one item cannot be read: only the middle, with 「重試」", async () => {
    backend.trouble.set(FIRST, "broken");
    server.use(...backend.handlers);
    openAt(exceptionUrl());
    const middle = await screen.findByTestId("ws-content-scroll");
    const retry = await within(middle).findByRole("button", { name: "重試" });
    backend.trouble.clear();
    await userEvent.click(retry);

    expect(await screen.findByTestId("ws-exception-pool-item-name")).toBeVisible();
  });

  it("the column cannot be read: only the column, and the item stays", async () => {
    backend.trouble.set("queue", "broken");
    server.use(...backend.handlers);
    openAt(exceptionUrl());
    await screen.findByTestId("ws-exception-pool-item-name");
    const column = screen.getByTestId("ws-sample-column");
    const retry = await within(column).findByRole("button", { name: "重試" });
    backend.trouble.clear();
    await userEvent.click(retry);

    expect(await within(column).findAllByTestId("ws-exception-queue-item")).toHaveLength(3);
  });
});

describe("別人同時在處置", () => {
  it("the column and the count differ: both are read again, and then say the same", async () => {
    server.use(...backend.handlers);
    let isFirst = true;
    // Between the frame and the column another window settles one.
    const release = backend.hold(({ part }) => part === "queue" && isFirst);
    openAt(exceptionUrl());
    await screen.findByTestId("ws-exception-pool-item-name");
    backend.resolveElsewhere(2, 1, { action: "exclude" });
    isFirst = false;
    release();
    await act(() => changeInterfaceLanguage("en"));
    await waitFor(() => {
      expect(screen.getByTestId("ws-progress-text")).toHaveTextContent(
        "2 exceptions awaiting disposition",
      );
    });

    await waitFor(() => {
      expect(rows()).toHaveLength(2);
    });
  });

  it("an item that is refused and still the first: it cannot be read, and 「重試」 asks again", async () => {
    backend.trouble.set(FIRST, "EXCEPTION_ALREADY_RESOLVED");
    server.use(...backend.handlers);
    openAt(exceptionUrl());
    const middle = await screen.findByTestId("ws-content-scroll");
    const retry = await within(middle).findByRole("button", { name: "重試" });
    expect(at()).toBe(FIRST);
    backend.trouble.clear();
    await userEvent.click(retry);

    expect(await screen.findByTestId("ws-exception-pool-item-name")).toBeVisible();
  });

  it("the frame cannot be read after an item was refused: he can ask again", async () => {
    await openException(backend);
    backend.trouble.set(SECOND, "EXCEPTION_ALREADY_RESOLVED");
    backend.trouble.set("frame", "broken");
    await press("下一項");
    const middle = screen.getByTestId("ws-content-scroll");

    expect(await within(middle).findByRole("button", { name: "重試" })).toBeVisible();
    expect(at()).toBe(SECOND);
  });

  it("the other stage of the task is another list", async () => {
    await openException(backend);
    await act(() => currentRouter().navigate(exceptionUrl(null, "dry_run")));
    await waitFor(() => {
      expect(crumbs()[1]).toHaveTextContent("試標");
    });
    await settled();

    expect(backend.asked.some(({ url }) => url.includes("exception-items?runType=dry_run"))).toBe(
      true,
    );
    expect(at()).toBe(FIRST);
  });
});

describe("右欄", () => {
  const GROUPS = [
    { group: "annotator" as const, name: "a.md" },
    { group: "reviewer" as const, name: "b.md" },
  ];

  it("[04-02-S493] 例外處置看得到兩組說明", async () => {
    backend.guidelineGroups = GROUPS.map(({ group, name }) => ({
      group,
      text: `CANARY-${group}`,
      files: [{ index: 0, fileName: name, mediaType: "text/markdown" }],
    }));
    await openException(backend);
    const panel = screen.getByTestId("ws-guideline-panel");

    expect(within(panel).getByText("CANARY-annotator")).toBeVisible();
    expect(within(panel).getByText("CANARY-reviewer")).toBeVisible();
    expect(within(panel).queryByRole("textbox")).toBeNull();
    for (const { name, group } of GROUPS) {
      await userEvent.click(within(panel).getByRole("button", { name: `${name} 預覽` }));
      expect(await screen.findByText(`CANARY-檔案 ${group} ${name}`)).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
    }
    const files = backend.asked.filter(({ part }) => part === "file");
    expect(files.map(({ url }) => url.includes("/acting-roles/project_leader/"))).toEqual([
      ...[true, true],
    ]);
  });
});

describe("從最終例外池進來與回去的焦點", () => {
  const screenTitle = () => screen.getByRole("heading", { level: 1 });
  const poolTitle = () => screen.findByRole("heading", { level: 2, name: /^最終例外池/ });

  it("the keyboard alone: to the title of the screen, and back to the title of the pool", async () => {
    const pool = leaderBackend([], [poolRow(1, { exceptionId: FIRST })]);
    server.use(...pool.handlers, ...backend.handlers, taskRoleSummaryHandler(["project_leader"]));
    openAt(POOL);
    const [link] = await screen.findAllByTestId("fep-resolve-link");
    link?.focus();
    await userEvent.keyboard("{Enter}");

    await waitFor(() => {
      expect(screenTitle()).toHaveTextContent(/^例外處置：/);
    });
    await waitFor(() => {
      expect(screenTitle()).toHaveFocus();
    });
    await userEvent.click(within(crumbs()[1] ?? document.body).getByRole("link"));
    const heading = await poolTitle();
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
  });

  it("opened by its address, as a reload does, it takes the focus from nobody", async () => {
    await openException(backend);

    expect(document.body).toHaveFocus();
  });
});
