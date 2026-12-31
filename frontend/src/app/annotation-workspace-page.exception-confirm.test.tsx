/**
 * Confirming on the real route (final-exceptions 7.5; spec 04-02 §最終例外池
 * 第 9、11、12 條): what is told, what is sent, and where he is afterwards. What
 * the platform stores is proved by its own tests.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dragSelect } from "@/components/answer-controls/answer-controls.test-helper";
import {
  ENTITY,
  RELATION,
  SINGLE,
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
import { pruneUnsavedExceptions } from "@/features/annotation/annotation-workspace/exception/unsaved-exceptions";
import {
  ABSENT,
  LONGER,
  TEXT,
  UNDECIDABLE,
  dispute,
  entity,
  relationTo,
  sideWith,
} from "@/features/annotation/annotation-workspace/review/arbitration/arbitration-fixtures.test-helper";
import { reviewed } from "@/features/annotation/annotation-workspace/review/review-unit-data.test-helper";
import {
  getTaskHandler,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  DASHBOARD_PATH,
  currentQuery,
  currentRouter,
  currentUrl,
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

const WORDS = {
  "zh-TW": {
    done: "已完成處置",
    own: "先送出自己的標記，才能處置這一筆",
    changed: "這個審核單位的處置在你開啟之後有變動，這次沒有存入。請重新載入後再處置。",
    reload: "重新載入",
    first: "內容有變動，重新載入後再確認。",
    entities: "用到的實體在你開啟之後有變動，這次沒有存入。清單已經更新，請看過再確認一次。",
    leaves: "用到的實體不在最終答案裡，一起不列入",
    empty: "關係識別的最終答案會是空的。",
    value: "定稿值：",
    nothing: "（無）",
    add: "新增",
    overlap: "這幾項合起來不符合作答規則：選的範圍互相重疊。請改選其中一項。",
  },
  en: {
    done: "Disposition recorded",
    own: "Submit your own annotation before handling this item",
    changed:
      "Something in this review unit changed after you opened it, so nothing was saved. Reload and decide again.",
    reload: "Reload",
    first: "Something changed. Reload before you confirm.",
    entities:
      "The entities used here changed after you opened this, so nothing was saved. The list is up to date now; check it and confirm again.",
    leaves: "left out because an entity it uses is not in the final answer",
    empty: "The final answer for 關係識別 will be empty.",
    value: "Final value: ",
    nothing: "(none)",
    add: "Add",
    overlap: "These choices don't work together: the selected ranges overlap. Change one of them.",
  },
} as const;
const ZH = WORDS["zh-TW"];

let backend: ExceptionBackend;
beforeEach(() => {
  backend = exceptionBackend([
    exceptionUnit({ n: 1, disputes: [left("心房"), left("淤滯")] }),
    exceptionUnit({ n: 2, disputes: [left("心房"), left("淤滯")] }),
  ]);
  server.use(
    getTaskHandler(taskData({ id: TASK_ID, status: "official_run_in_progress" }), TASK_ID).handler,
  );
});
afterEach(() => {
  pruneUnsavedExceptions([]);
});

const at = () => currentQuery().get("exception_id");
const action = (name: string) => screen.getByTestId(`ws-exception-pool-action-${name}`);
const choose = (name: string) => userEvent.click(action(name));
const adopt = () => choose("adopt_annotator");
const confirmButton = () => screen.getByTestId("ws-exception-pool-confirm");
const confirm = () => userEvent.click(confirmButton());
const reason = () => screen.getByTestId("ws-exception-pool-reason");
const summary = () => screen.getByTestId("ws-exception-pool-summary").textContent;
const pressed = () =>
  within(screen.getByTestId("ws-exception-pool-item"))
    .queryAllByRole("button", { pressed: true })
    .map(({ dataset }) => dataset.testid?.replace("ws-exception-pool-action-", ""));
const custom = () => screen.getByTestId("ws-exception-pool-custom-answer");
async function atPool(): Promise<void> {
  await waitFor(() => {
    expect(`${currentUrl()}${currentRouter().state.location.hash}`).toBe(
      `/task-management/task-detail?task_id=${TASK_ID}&tab=annotation-progress#final-exception-pool`,
    );
  });
}
async function goneOnTo(exceptionId: string): Promise<void> {
  await waitFor(() => {
    expect(at()).toBe(exceptionId);
  });
  await screen.findByTestId("ws-exception-pool-item-name");
  await settled();
}
/** Selects words in the text of the control. */
function mark(text: string): void {
  const place = custom().querySelector<HTMLElement>("[data-testid=preview-segment] p, p");
  const from = TEXT.indexOf(text);
  dragSelect(place ?? custom(), from, from + text.length);
}
async function relate(e1: string, rel: string, e2: string, add: string): Promise<void> {
  for (const [text, step] of [
    [e1, "E1/Arg1"],
    [rel, "Relation"],
    [e2, "E2/Arg2"],
  ] as const) {
    mark(text);
    await userEvent.click(within(custom()).getByRole("button", { name: step }));
  }
  await userEvent.click(within(custom()).getByRole("button", { name: add }));
}

describe("確認才寫入", () => {
  it("[04-02-S261] 確認才寫入", async () => {
    await openException(backend);
    await adopt();
    await settled();
    expect(backend.sent()).toEqual([]);
    await userEvent.type(reason(), "CANARY-理由");
    await confirm();
    await screen.findByText(ZH.done);
    await goneOnTo(exceptionIdOf(1, 2));

    expect(backend.sent()).toHaveLength(1);
    expect(backend.sent()[0]).toMatchObject({
      ...{ action: "annotator", reason: "CANARY-理由", customAnswer: null, resolutionRevision: 0 },
    });
    await waitFor(() => {
      expect(rows()).toHaveLength(3);
    });
    expect(screen.getByTestId("ws-progress-text")).toHaveTextContent("待處置例外 3 項");
    expect(reason()).toHaveValue("");
    expect(pressed()).toEqual([]);
  });

  it("[04-02-S488] 確認之後先開同一個單位的下一項", async () => {
    await openException(backend, exceptionUrl(exceptionIdOf(2, 1)));
    await adopt();
    await confirm();
    await goneOnTo(exceptionIdOf(2, 2));
    expect(itemName()).toHaveFocus();
    await adopt();
    await confirm();
    await goneOnTo(exceptionIdOf(1, 1));

    expect(itemName()).toHaveFocus();
    expect(crumbs()[2]).toHaveTextContent("s-1");
  });

  it.each(LANGUAGES)("[04-02-S270] 例外收尾完回到最終例外池 (%s)", async (language) => {
    backend.units = [exceptionUnit({ n: 1 })];
    await openException(backend, exceptionUrl(), language);
    const { length } = window.history;
    await adopt();
    await confirm();
    await atPool();

    expect(notices()).toBe(WORDS[language].done);
    expect(
      await screen.findByText(
        language === "en" ? "Final exception pool is empty" : "最終例外池已清空",
      ),
    ).toBeVisible();
    expect(screen.getByTestId("final-exception-card")).toBeVisible();
    expect(getWorkspaceTabsSnapshot().state.tabs).toHaveLength(1);
    // The task took the place of the item, so going back a page does not come to it.
    expect(window.history).toHaveLength(length);
  });

  it.each(LANGUAGES)("剩下的都是自己還沒送出的 (%s)", async (language) => {
    backend.units = [exceptionUnit({ n: 1 }), exceptionUnit({ n: 2 })];
    backend.owed = new Set([2]);
    await openException(backend, exceptionUrl(), language);
    await adopt();
    await confirm();
    await atPool();

    expect(notices()).toContain(WORDS[language].done);
    expect(notices()).toContain(WORDS[language].own);
  });

  it("連按只送一次, and while it is on its way nothing can be changed", async () => {
    await openException(backend);
    await adopt();
    await userEvent.type(reason(), "一");
    const release = backend.hold(({ part }) => part === "resolution");
    await confirm();
    await confirm();
    await choose("exclude_from_dataset");
    await userEvent.type(reason(), "二");
    expect(pressed()).toEqual(["adopt_annotator"]);
    expect(reason()).toHaveValue("一");
    release();
    await goneOnTo(exceptionIdOf(1, 2));

    expect(backend.sent()).toHaveLength(1);
  });
});

describe.each(LANGUAGES)("另一個視窗先收尾時整批不寫入 (%s)", (language) => {
  const words = WORDS[language];

  it("[04-02-S357] (1) the same output type: he reads it again and decides again", async () => {
    await openException(backend, exceptionUrl(), language);
    await choose("custom_answer");
    mark("心房");
    await userEvent.click(within(custom()).getByRole("button", { name: /^ORG/ }));
    await userEvent.type(reason(), "CANARY-理由");
    backend.resolveElsewhere(1, 2, { action: "annotator" });
    await confirm();
    await screen.findByText(words.changed);

    expect(backend.unit(1).batches).toHaveLength(1);
    expect(at()).toBe(exceptionIdOf(1, 1));
    expect(confirmButton()).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(words.first)).toBeVisible();
    expect(reason()).toHaveValue("CANARY-理由");
    expect(pressed()).toContain("custom_answer");
    await press(words.reload);
    await waitFor(() => {
      expect(pressed()).toEqual([]);
    });
    expect(screen.queryByRole("button", { name: words.reload })).toBeNull();
    expect(screen.queryByText(words.first)).toBeNull();
    expect(reason()).toHaveValue("CANARY-理由");
    // The button he pressed is gone, and the focus is not lost with it.
    expect(itemName()).toHaveFocus();
    await adopt();
    await confirm();
    await waitFor(() => {
      expect(backend.unit(1).batches).toHaveLength(2);
    });
  });

  /** Two relations he drew, and the entities another window leaves. */
  async function drawnThen(texts: string[]): Promise<void> {
    const triples = [relationTo("左心房"), relationTo("淤滯", "產生")];
    backend.outputTypes = [ENTITY, RELATION];
    backend.units = [
      exceptionUnit({
        n: 1,
        answer: [
          reviewed(
            ENTITY,
            { spans: ["左心耳", "左心房", "心房", "淤滯"].map((text) => entity(text)) },
            { answerMark: null },
          ),
          reviewed(RELATION, { triples }, { answerMark: null }),
        ],
        disputes: [
          left("心房"),
          { ...dispute(RELATION, sideWith({ triples }), UNDECIDABLE), isWhole: true },
        ],
      }),
    ];
    await openException(backend, exceptionUrl(exceptionIdOf(1, 2)), language);
    await choose("custom_answer");
    await relate("左心耳", "位於", "左心房", words.add);
    await relate("左心耳", "產生", "淤滯", words.add);
    await userEvent.type(reason(), "CANARY-理由");
    backend.resolveElsewhere(1, 1, {
      action: "custom",
      customAnswer: { value: { spans: texts.map((text) => entity(text)) }, bypassed: false },
    });
    await confirm();
    await screen.findByText(words.entities);
    await settled();
  }
  const marked = () =>
    within(custom())
      .getAllByTestId("relation-triple-row")
      .map((row) => row.textContent.includes(words.leaves));

  it("[04-02-S357] (2) the entities: everything he drew is there, and a second press stores it", async () => {
    await drawnThen(["左心耳", "淤滯"]);

    expect(backend.unit(1).batches).toHaveLength(1);
    expect(document.querySelector("[data-slot=toast]")).toHaveAttribute("data-variant", "error");
    expect(marked()).toEqual([true, false]);
    expect(within(custom()).getAllByRole("listitem")).toHaveLength(4);
    expect(reason()).toHaveValue("CANARY-理由");
    expect(confirmButton()).not.toHaveAttribute("aria-disabled", "true");
    await confirm();
    await atPool();

    expect(backend.unit(1).batches).toHaveLength(2);
  });

  it("[04-02-S491] 自訂的關係會不列入時寫在那一筆 (1)", async () => {
    await drawnThen(["左心耳", "淤滯"]);

    expect(marked()).toEqual([true, false]);
    expect(summary().split(words.value)[1]).toMatch(/左心耳.*產生.*淤滯/);
    expect(summary()).not.toContain("位於");
    expect(screen.queryByText(words.empty)).toBeNull();
    expect(screen.queryByTestId("ws-relations-leaving")).toBeNull();
  });

  it("[04-02-S491] 自訂的關係會不列入時寫在那一筆 (2)", async () => {
    await drawnThen(["心房"]);

    expect(marked()).toEqual([true, true]);
    expect(summary().split(words.value)[1]?.startsWith(words.nothing)).toBe(true);
    expect(screen.getByText(words.empty)).toBeVisible();
    expect(screen.queryByTestId("ws-relations-leaving")).toBeNull();
  });

  it("[04-02-S473] 例外池採用答案也要合得起來", async () => {
    backend.units = [
      exceptionUnit({
        n: 1,
        disputes: LONGER.items.map((each, index) =>
          index === 0 ? each : { ...each, taken: "reviewer" as const },
        ),
      }),
      exceptionUnit({ n: 2 }),
    ];
    await openException(backend, exceptionUrl(), language);
    await adopt();
    await confirm();

    expect(screen.getByRole("alert")).toHaveTextContent(words.overlap);
    expect(screen.getByRole("group", { name: itemName().textContent })).toHaveAccessibleDescription(
      words.overlap,
    );
    await waitFor(() => {
      expect(action("adopt_annotator")).toHaveFocus();
    });
    expect(backend.sent()).toEqual([]);
    await choose("exclude_from_dataset");
    expect(screen.queryByRole("alert")).toBeNull();
    await confirm();
    await goneOnTo(exceptionIdOf(2));

    expect(backend.unit(1).batches).toHaveLength(1);
  });
});

describe("自訂答案不合法", () => {
  it("one that is not filled in is marked, told and not sent", async () => {
    await openException(backend);
    await choose("custom_answer");
    await confirm();

    expect(backend.sent()).toEqual([]);
    expect(notices()).not.toBe("");
    expect(custom().querySelector("[data-fault]")).not.toBeNull();
    await waitFor(() => {
      expect(custom().contains(document.activeElement)).toBe(true);
    });
    mark("心房");
    await userEvent.click(within(custom()).getByRole("button", { name: /^ORG/ }));
    expect(custom().querySelector("[data-fault]")).toBeNull();
  });

  it("what only the platform finds is marked, too", async () => {
    await openException(backend);
    await choose("custom_answer");
    mark("心房");
    await userEvent.click(within(custom()).getByRole("button", { name: /^ORG/ }));
    backend.invalid = [{ field: "customAnswer.value.spans.0", code: "not_connectable" }];
    await confirm();
    await waitFor(() => {
      expect(custom().querySelector("[data-fault]")).not.toBeNull();
    });

    expect(notices()).not.toContain("not_connectable");
    expect(at()).toBe(exceptionIdOf(1, 1));
  });
});

describe("沒有寫入的其他原因", () => {
  it("no answer came: all of it is there, and the same again is no second decision", async () => {
    await openException(backend);
    await adopt();
    await userEvent.type(reason(), "CANARY-理由");
    backend.losesAnswers = true;
    await confirm();
    await screen.findByText(/不確定有沒有存入/);
    expect(pressed()).toEqual(["adopt_annotator"]);
    expect(reason()).toHaveValue("CANARY-理由");
    expect(confirmButton()).toHaveFocus();
    backend.losesAnswers = false;
    await confirm();
    await goneOnTo(exceptionIdOf(1, 2));

    expect(backend.unit(1).batches).toHaveLength(1);
  });

  it("another window has settled the very item: reading it again leads to another one", async () => {
    await openException(backend);
    await adopt();
    backend.resolveElsewhere(1, 1, { action: "exclude" });
    await confirm();
    await screen.findByText(ZH.changed);
    await press(ZH.reload);
    await goneOnTo(exceptionIdOf(1, 2));

    expect(notices()).toContain("這一項已經處置過了，換到另一項。");
    expect(itemName()).toHaveFocus();
  });

  it("reading it again fails: he is told, and can press it again", async () => {
    await openException(backend);
    await adopt();
    backend.trouble.set("resolution", "EXCEPTION_ALREADY_RESOLVED");
    await confirm();
    await screen.findByText(ZH.changed);
    backend.trouble.clear();
    backend.trouble.set("item", "broken");
    await press(ZH.reload);
    await screen.findByText("這一筆載入失敗");

    expect(button(ZH.reload)).toBeVisible();
    expect(reason()).toBeVisible();
  });

  it("he has to annotate the item himself by now: back, with the page's own words", async () => {
    await openException(backend);
    await adopt();
    backend.owed = new Set([1]);
    await confirm();
    await atPool();

    expect(notices()).toBe(ZH.own);
  });

  it("he leads the task no longer: nothing of it stays", async () => {
    await openException(backend);
    await adopt();
    backend.access = "notFound";
    await confirm();

    expect(await screen.findByRole("heading", { name: "找不到這個任務" })).toBeVisible();
    expect(document.body).not.toHaveTextContent("CANARY-審核理由");
  });

  it("too large: it is said, and what he chose is there", async () => {
    await openException(backend);
    await adopt();
    backend.trouble.set("resolution", "tooLarge");
    await confirm();
    await screen.findByText(/內容太大/);

    expect(pressed()).toEqual(["adopt_annotator"]);
  });
});

describe("結果回來時已經換到別的項", () => {
  const second = exceptionIdOf(2, 1);
  const named = (words: string) => `例外項目 s-1 · 王小明：${words}`;
  /** Confirms the first, goes on to one of another unit, begins on it, and lets the answer come. */
  async function leaveWhileSending(prepare: () => void = () => undefined): Promise<void> {
    await openException(backend);
    await adopt();
    prepare();
    const release = backend.hold(({ part }) => part === "resolution");
    await confirm();
    await userEvent.click(rows()[2] ?? document.body);
    await goneOnTo(second);
    await choose("exclude_from_dataset");
    release();
    await settled();
  }

  it("it stands: he is told with its name and stays where he is", async () => {
    await leaveWhileSending();

    expect(await screen.findByText(named(ZH.done))).toBeVisible();
    expect(at()).toBe(second);
    expect(pressed()).toEqual(["exclude_from_dataset"]);
    await waitFor(() => {
      expect(rows()).toHaveLength(3);
    });
  });

  it("it changed: he is told, and finds it to be decided again", async () => {
    await leaveWhileSending(() => {
      backend.trouble.set("resolution", "EXCEPTION_ALREADY_RESOLVED");
    });
    expect(await screen.findByText(named(ZH.changed))).toBeVisible();
    expect(at()).toBe(second);
    await userEvent.click(rows()[0] ?? document.body);
    await goneOnTo(exceptionIdOf(1, 1));

    expect(pressed()).toEqual([]);
    expect(screen.queryByRole("button", { name: ZH.reload })).toBeNull();
  });

  it("he owes the item an annotation: it never takes him away from the other one", async () => {
    await leaveWhileSending(() => {
      backend.trouble.set("resolution", "REVIEW_OWN_ITEM_PENDING");
    });

    expect(at()).toBe(second);
    expect(pressed()).toEqual(["exclude_from_dataset"]);
  });

  it("the page is gone: the answer leads nowhere, and what was settled is not kept", async () => {
    await openException(backend);
    await adopt();
    const release = backend.hold(({ part }) => part === "resolution");
    await confirm();
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    release();
    await screen.findByText(named(ZH.done));
    expect(currentUrl()).toContain(DASHBOARD_PATH);
    await userEvent.click(await screen.findByRole("tab", { name: /例外處置 CANARY-任務甲/ }));
    await goneOnTo(exceptionIdOf(1, 2));

    expect(pressed()).toEqual([]);
  });
});

describe("兩個決定同時在路上", () => {
  const [first, second, third] = [exceptionIdOf(1), exceptionIdOf(2), exceptionIdOf(3)];
  /** Confirms the first and then the second, returns to the first, and lets the second answer before it. */
  async function answerInTurn(): Promise<void> {
    await openException(backend);
    const releases = [first, second].map((id) =>
      backend.hold((asked) => asked.part === "resolution" && asked.id === id),
    );
    await adopt();
    await confirm();
    await userEvent.click(rows()[1] ?? document.body);
    await goneOnTo(second);
    await adopt();
    await confirm();
    await userEvent.click(rows()[0] ?? document.body);
    await waitFor(() => {
      expect(at()).toBe(first);
    });
    releases[1]?.();
    await screen.findByText(`例外項目 s-2 · 王小明：${ZH.done}`);
    releases[0]?.();
  }

  it("what the late answer leads to is settled by now: he goes on to one that is left", async () => {
    backend.units = [1, 2, 3].map((n) => exceptionUnit({ n }));
    await answerInTurn();
    await goneOnTo(third);

    expect(backend.count("item", second)).toBe(1);
    expect(notices()).toContain(ZH.done);
    expect(notices()).not.toContain("已經處置過了");
  });

  it("nothing is left by now: he goes back, told that it is done", async () => {
    backend.units = [1, 2].map((n) => exceptionUnit({ n }));
    await answerInTurn();
    await atPool();

    expect(notices()).toContain(ZH.done);
    expect(notices()).not.toContain("最終例外池已清空");
  });
});

describe("回應之前切走又切回來", () => {
  const comeBack = async () => {
    await userEvent.click(await screen.findByRole("tab", { name: /例外處置 CANARY-任務甲/ }));
    await screen.findByTestId("ws-root");
    await settled();
  };
  const leaveTab = async () => {
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
  };

  // The item is read again before the platform has the decision, so nothing tells the new page yet.
  it.each(["delay", "hold"] as const)(
    "the page that is there now goes on to the next (%s)",
    async (how) => {
      await openException(backend);
      await adopt();
      const release = backend[how](({ part }) => part === "resolution");
      await confirm();
      await leaveTab();
      await comeBack();
      release();
      await goneOnTo(exceptionIdOf(1, 2));

      expect(notices()).toBe(ZH.done);
      expect(itemName()).toBeVisible();
      expect(itemName()).toHaveFocus();
    },
  );

  it.each(["delay", "hold"] as const)(
    "the last one: he goes back to the task, with one notice (%s)",
    async (how) => {
      backend.units = [exceptionUnit({ n: 1 })];
      await openException(backend);
      await adopt();
      const release = backend[how](({ part }) => part === "resolution");
      await confirm();
      await leaveTab();
      await comeBack();
      release();
      await atPool();

      expect(notices()).toBe(ZH.done);
    },
  );

  it("no answer came, and it was stored: he is led on once that is known", async () => {
    await openException(backend);
    await adopt();
    backend.losesAnswers = true;
    const release = backend.hold(({ part }) => part === "resolution");
    await confirm();
    await leaveTab();
    await comeBack();
    release();
    await goneOnTo(exceptionIdOf(1, 2));

    expect(itemName()).toBeVisible();
  });

  it("somebody was first: the page that is there says so and lets him read it again", async () => {
    await openException(backend);
    await adopt();
    backend.trouble.set("resolution", "EXCEPTION_ALREADY_RESOLVED");
    const release = backend.hold(({ part }) => part === "resolution");
    await confirm();
    await leaveTab();
    await comeBack();
    release();

    expect(await screen.findByText(ZH.changed)).toBeVisible();
    expect(button(ZH.reload)).toBeVisible();
  });

  it("the interface speaks another language by then, and so does the notice", async () => {
    await openException(backend);
    await adopt();
    const release = backend.hold(({ part }) => part === "resolution");
    await confirm();
    await leaveTab();
    await act(() => changeInterfaceLanguage("en"));
    release();

    expect(await screen.findByText(`Exception item s-1 · 王小明: ${WORDS.en.done}`)).toBeVisible();
  });
});

describe("上一回合的最後一項晚到", () => {
  it("the task was published again and something else is left: he goes on there", async () => {
    backend.units = [exceptionUnit({ n: 1 })];
    await openException(backend);
    await adopt();
    const release = backend.hold(({ part }) => part === "resolution");
    await confirm();
    await waitFor(() => {
      expect(backend.sent()).toHaveLength(1);
    });
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    backend.units = [exceptionUnit({ n: 9 })];
    await userEvent.click(await screen.findByRole("tab", { name: /例外處置 CANARY-任務甲/ }));
    await screen.findByTestId("ws-root");
    await settled();
    release();
    await goneOnTo(exceptionIdOf(9));

    expect(notices()).toContain(ZH.done);
  });
});

describe("重新載入只關那一項的事", () => {
  it("he goes on while it is read again, and what comes back is not told of the other one", async () => {
    await openException(backend);
    await adopt();
    backend.trouble.set("resolution", "EXCEPTION_ALREADY_RESOLVED");
    await confirm();
    await screen.findByText(ZH.changed);
    backend.trouble.clear();
    backend.trouble.set(exceptionIdOf(1, 1), "broken");
    const release = backend.hold(({ part, id }) => part === "item" && id === exceptionIdOf(1, 1));
    await press(ZH.reload);
    await userEvent.click(rows()[1] ?? document.body);
    await goneOnTo(exceptionIdOf(1, 2));
    release();
    await settled();

    expect(notices()).not.toContain("載入失敗");
  });
});

describe("清單變短之後目前這一項換了頁", () => {
  /** A hundred and twenty units with one item each. */
  async function openAt71(): Promise<void> {
    backend.units = Array.from({ length: 120 }, (_, index) => exceptionUnit({ n: index + 1 }));
    await openException(backend, exceptionUrl(exceptionIdOf(71)));
    await waitFor(() => {
      expect(button("下一項")).not.toHaveAttribute("aria-disabled", "true");
    });
  }
  /** Another window settles the first `count`; the list is read again because of what he sends. */
  async function shortenBy(count: number): Promise<void> {
    for (let n = 1; n <= count; n += 1) backend.resolveElsewhere(n, 1, { action: "exclude" });
    backend.trouble.set("resolution", "EXCEPTION_ALREADY_RESOLVED");
    await adopt();
    await confirm();
    await screen.findByText(ZH.changed);
    backend.trouble.clear();
  }

  it("it is found again, and both moves lead to its neighbours", async () => {
    await openAt71();
    await shortenBy(30);
    await waitFor(() => {
      expect(button("下一項")).not.toHaveAttribute("aria-disabled", "true");
    });
    await waitFor(() => {
      expect(rows().some((row) => row.getAttribute("aria-current") === "true")).toBe(true);
    });
    expect(screen.getByTestId("ws-progress-text")).toHaveTextContent("待處置例外 90 項");
    expect(button("上一項")).not.toHaveAttribute("aria-disabled", "true");
    await press("下一項");
    await goneOnTo(exceptionIdOf(72));
  });

  it("until it is found again nothing leads on: the next row he has is not the next exception", async () => {
    await openAt71();
    const reads = () => backend.count("item", exceptionIdOf(71));
    const before = reads();
    const release = backend.hold(({ part }) => part === "item");
    await shortenBy(30);
    await waitFor(() => {
      expect(reads()).toBeGreaterThan(before);
    });
    await press("下一項");
    expect(at()).toBe(exceptionIdOf(71));
    release();
    await waitFor(() => {
      expect(button("下一項")).not.toHaveAttribute("aria-disabled", "true");
    });
    await press("下一項");
    await goneOnTo(exceptionIdOf(72));
  });

  describe("looking for it fails", () => {
    const FAILED = "清單載入失敗";
    const PLACES = {
      "the left column": "ws-sample-column",
      "the middle, on a phone": "ws-content-scroll",
    };
    const inPlace = (name: keyof typeof PLACES) => within(screen.getByTestId(PLACES[name]));
    /** Thirty before it are settled, and the place of the open one cannot be read. */
    async function loseIt(trouble: "broken" | "offline"): Promise<void> {
      await openAt71();
      await adopt();
      await userEvent.type(reason(), "CANARY-理由");
      for (let n = 1; n <= 30; n += 1) backend.resolveElsewhere(n, 1, { action: "exclude" });
      backend.trouble.set("resolution", "EXCEPTION_ALREADY_RESOLVED");
      backend.trouble.set(exceptionIdOf(71), trouble);
      await confirm();
      await inPlace("the left column").findByText(FAILED);
    }

    it.each([
      ["broken", "the left column"],
      ["offline", "the middle, on a phone"],
    ] as const)("%s: %s says so, and after 「重試」 the moves work", async (trouble, name) => {
      await loseIt(trouble);
      const place = inPlace(name);
      expect(place.getByText(FAILED)).toBeVisible();
      expect(reason()).toHaveValue("CANARY-理由");
      // It fails once more, and can be tried again.
      await userEvent.click(place.getByRole("button", { name: "重試" }));
      await settled();
      await waitFor(() => {
        expect(place.getByRole("button", { name: "重試" })).toBeEnabled();
      });
      backend.trouble.clear();
      await userEvent.click(place.getByRole("button", { name: "重試" }));
      await waitFor(() => {
        expect(button("下一項")).not.toHaveAttribute("aria-disabled", "true");
      });
      expect(screen.queryByText(FAILED)).toBeNull();
      expect(document.body).not.toHaveFocus();
      expect(reason()).toHaveValue("CANARY-理由");
      await press("下一項");
      await goneOnTo(exceptionIdOf(72));
    });

    it("「重新載入」 on the card finds it, too: the list is there and the moves work", async () => {
      await loseIt("broken");
      backend.trouble.clear();
      await press(ZH.reload);
      await waitFor(() => {
        expect(button("下一項")).not.toHaveAttribute("aria-disabled", "true");
      });
      expect(screen.queryByText(FAILED)).toBeNull();
      expect(rows().some((row) => row.getAttribute("aria-current") === "true")).toBe(true);
      expect(reason()).toHaveValue("CANARY-理由");
      await press("下一項");
      await goneOnTo(exceptionIdOf(72));
    });

    it("「重新載入」 on the card, and others have settled it: he is led to one that is left", async () => {
      await loseIt("broken");
      backend.trouble.clear();
      backend.resolveElsewhere(71, 1, { action: "exclude" });
      await press(ZH.reload);
      await goneOnTo(exceptionIdOf(31));

      expect(screen.queryByText(FAILED)).toBeNull();
      expect(button("下一項")).not.toHaveAttribute("aria-disabled", "true");
    });

    it("no answer ever comes: the time-out is a failure like the others", async () => {
      const real = globalThis.setTimeout;
      const timeOuts: (() => void)[] = [];
      await openAt71();
      const before = backend.count("item", exceptionIdOf(71));
      const release = backend.hold(({ part }) => part === "item");
      // The time-out of a request is the one timer that is so long.
      const timers = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
        run: () => void,
        ms?: number,
      ) => {
        if (ms === 15_000) timeOuts.push(run);
        return real(run, ms);
      }) as typeof setTimeout);
      try {
        await shortenBy(30);
        await waitFor(() => {
          expect(backend.count("item", exceptionIdOf(71))).toBeGreaterThan(before);
        });
        expect(screen.queryByText(FAILED)).toBeNull();
        act(() => {
          timeOuts.at(-1)?.();
        });

        expect(await inPlace("the left column").findByText(FAILED)).toBeVisible();
      } finally {
        timers.mockRestore();
        release();
      }
    });
  });

  it("it comes back to the page he has while it is looked for: that page is read again", async () => {
    await openAt71();
    const before = backend.count("item", exceptionIdOf(71));
    const release = backend.delay(({ part }) => part === "item");
    await shortenBy(30);
    await waitFor(() => {
      expect(backend.count("item", exceptionIdOf(71))).toBeGreaterThan(before);
    });
    await settled();
    // Twenty others are ruled on before it: the forty-first is the sixty-first.
    const others = Array.from({ length: 20 }, (_, index) => exceptionUnit({ n: index + 121 }));
    backend.units = [...others, ...backend.units];
    release();
    await waitFor(() => {
      expect(button("下一項")).not.toHaveAttribute("aria-disabled", "true");
    });
    await press("下一項");
    await goneOnTo(exceptionIdOf(72));
  });

  it("the left column itself cannot be read: a phone, which has none, says so too", async () => {
    await openAt71();
    backend.trouble.set("queue", "broken");
    backend.trouble.set("resolution", "EXCEPTION_ALREADY_RESOLVED");
    await adopt();
    await confirm();
    const middle = within(screen.getByTestId("ws-content-scroll"));

    expect(await middle.findByText("清單載入失敗")).toBeVisible();
    backend.trouble.clear();
    await userEvent.click(middle.getByRole("button", { name: "重試" }));
    await waitFor(() => {
      expect(button("下一項")).not.toHaveAttribute("aria-disabled", "true");
    });
  });

  it("another window settled this one, too: he stays, is told, and can go on", async () => {
    await openAt71();
    await adopt();
    await userEvent.type(reason(), "CANARY-理由");
    backend.resolveElsewhere(71, 1, { action: "exclude" });
    // What he sent before of another one makes the list be read again.
    await act(() => changeInterfaceLanguage("en"));
    await settled();
    await waitFor(() => {
      expect(screen.getByText(WORDS.en.first)).toBeVisible();
    });

    expect(at()).toBe(exceptionIdOf(71));
    expect(reason()).toHaveValue("CANARY-理由");
    expect(button("Next exception")).not.toHaveAttribute("aria-disabled", "true");
    await press("Next exception");
    await goneOnTo(exceptionIdOf(72));
  });
});

describe("別的輸出類型不受影響", () => {
  it("another window settled another output type: his decision stands", async () => {
    const value = { paths: [["negative"]] };
    backend.outputTypes = [SINGLE, ENTITY];
    backend.units = [
      exceptionUnit({
        n: 1,
        answer: [
          reviewed(SINGLE, value, { answerMark: null }),
          reviewed(ENTITY, { spans: [entity("心房")] }, { answerMark: null }),
        ],
        disputes: [{ ...dispute(SINGLE, sideWith(value), ABSENT), isWhole: true }, left("心房")],
      }),
    ];
    await openException(backend, exceptionUrl(exceptionIdOf(1, 2)));
    await adopt();
    backend.resolveElsewhere(1, 1, { action: "annotator" });
    await confirm();
    await atPool();

    expect(notices()).toBe(ZH.done);
  });
});
