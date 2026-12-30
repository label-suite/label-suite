/**
 * What a reviewer changed and has not saved (annotation-review-unit 7.5; spec
 * 04-02 §決策草稿 第 6、9–11 條; 07-02 §未儲存保護): the correction stays in the
 * workspace tab, unit by unit, and closing the tab asks only when something
 * would be lost. MSW only drives the screen states.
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
import {
  reviewSummaryDataHandler,
  unitsPageHandler,
} from "@/features/annotation/annotation-list/review/review-fixtures.test-helper";
import {
  FREE_TEXT,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  dispute,
  sideWith,
} from "@/features/annotation/annotation-workspace/review/arbitration/arbitration-fixtures.test-helper";
import {
  itemIdOf,
  reviewBackend,
  reviewUrl,
  type ReviewBackend,
} from "@/features/annotation/annotation-workspace/review/review-fixtures.test-helper";
import {
  hasLosableReviews,
  hasMarkedReviews,
  pruneUnsavedReviews,
} from "@/features/annotation/annotation-workspace/review/unsaved-reviews";
import { closeAll, commitWorkspaceTabs, getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  DASHBOARD_PATH,
  currentQuery,
  currentRouter,
  openAt,
} from "./annotation-list-page.test-helper";

const LANGUAGES = ["zh-TW", "en"] as const;
const WORDS = {
  "zh-TW": {
    title: "放棄還沒存下來的審核內容？",
    keep: "取消",
    discard: "放棄變更",
    accept: "通過",
    says: (n: number, list: string) =>
      `還沒存下來的有 ${String(n)} 個審核單位：${list}。關閉後這些內容就沒了。`,
    separator: "、",
    more: " 等",
  },
  en: {
    title: "Discard unsaved review changes?",
    keep: "Cancel",
    discard: "Discard changes",
    accept: "Approve",
    says: (n: number, list: string) =>
      `Review units with unsaved changes: ${String(n)} (${list}). These changes will be lost if you close this tab.`,
    separator: ", ",
    more: " and more",
  },
} as const;

let backend: ReviewBackend;

/** `items` items; the annotators of each are 王小明 and, with two, 李小華. */
function serve(items: number, per: 1 | 2): void {
  backend = reviewBackend(items, per);
  for (const unit of backend.units) {
    const name = (unit.n - 1) % per === 0 ? "王小明" : "李小華";
    unit.annotator = { ...unit.annotator, name };
  }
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
    reviewSummaryDataHandler(),
  );
}

beforeEach(() => {
  serve(2, 2);
});
afterEach(() => {
  pruneUnsavedReviews([]);
});

async function settled(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
}
async function open(item = 1, who = 1): Promise<void> {
  openAt(reviewUrl(item, who));
  await arrived();
}
async function arrived(): Promise<void> {
  await screen.findByTestId("ws-review-card");
  await screen.findByTestId("ws-unit-list");
  await settled();
}
/** Goes to the n-th row of the left column. */
async function goTo(n: number): Promise<void> {
  const row = screen.getAllByTestId("ws-unit-item")[n - 1];
  if (row === undefined) throw new Error(`no row ${String(n)}`);
  if (row.getAttribute("aria-current") === "true") return;
  await userEvent.click(row);
  await settled();
  await arrived();
}
const label = (name: string) =>
  within(screen.getByTestId("ws-correction")).getByRole("button", { name });
const correct = () => userEvent.click(label("positive"));
const decide = (name: string) =>
  userEvent.click(within(screen.getByTestId("ws-decision-row")).getByRole("button", { name }));
const decided = () =>
  within(screen.getByTestId("ws-decision-row"))
    .queryAllByRole("button", { pressed: true })
    .map(({ textContent }) => textContent);

const tabs = () => getWorkspaceTabsSnapshot().state.tabs;
const reviewTab = () =>
  tabs().find(({ display }) => display.kind === "annotationWorkspace") ?? null;
const dialog = () => screen.queryByRole("alertdialog");
const closeTab = () =>
  userEvent.click(screen.getByRole("button", { name: /^(關閉|Close) .*CANARY-任務甲/ }));
const comeBack = async () => {
  await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));
  await arrived();
};
/** Whether the browser is made to ask before the page goes. */
function browserAsks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("[04-02-S416] 修正內容換單位還在", () => {
  it("another unit and back, another tab and back: nothing is asked, and all of it is there", async () => {
    await open();
    await decide("修正");
    await correct();
    await goTo(2);
    expect(label("negative")).toHaveAttribute("aria-pressed", "true");
    expect(decided()).toEqual([]);
    await goTo(1);
    expect(label("positive")).toHaveAttribute("aria-pressed", "true");
    expect(decided()).toEqual(["修正"]);

    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    expect(browserAsks()).toBe(true);
    await comeBack();
    expect(label("positive")).toHaveAttribute("aria-pressed", "true");
    expect(decided()).toEqual(["修正"]);
    expect(dialog()).toBeNull();
  });
});

describe.each(LANGUAGES)("[04-02-S417] 關閉審核頁籤前列出沒存下來的單位 (%s)", (language) => {
  const words = WORDS[language];
  async function asked(n: number, names: string[], rest = ""): Promise<void> {
    await closeTab();
    const question = await screen.findByRole("alertdialog", { name: words.title });
    expect(question).toHaveAccessibleDescription(words.says(n, names.join(words.separator) + rest));
    expect(
      within(question)
        .getAllByRole("button")
        .map(({ textContent }) => textContent),
    ).toEqual([words.keep, words.discard]);
  }
  beforeEach(() => changeInterfaceLanguage(language));

  it("(1) two units with a correction", async () => {
    await open();
    await correct();
    await goTo(2);
    await correct();

    await asked(2, ["s-1 · 王小明", "s-1 · 李小華"]);
    await userEvent.click(screen.getByRole("button", { name: words.keep }));
    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    expect(label("positive")).toHaveAttribute("aria-pressed", "true");
  });

  it("(2) only decisions that are saved: it closes at once, and they are there again", async () => {
    await open();
    await decide(words.accept);
    await waitFor(() => {
      expect(hasLosableReviews()).toBe(false);
    });
    expect(reviewTab()?.unsaved).toBe(true);
    expect(browserAsks()).toBe(false);
    await closeTab();
    await waitFor(() => {
      expect(reviewTab()).toBeNull();
    });
    expect(dialog()).toBeNull();
    await act(() => currentRouter().navigate(reviewUrl(1)));
    await arrived();

    expect(decided()).toEqual([words.accept]);
  });

  it.each([
    ["the connection is gone", () => void backend.trouble.set("draft", "offline")],
    [
      "another window has newer ones",
      () => {
        backend.saveElsewhere(1, [{ outputType: SINGLE.key, decision: "bypass" }]);
      },
    ],
  ])("(3) one decision that is not saved: %s", async (_why, prepare) => {
    await open();
    prepare();
    await decide(words.accept);
    await screen.findByTestId("ws-action-note");

    await asked(1, ["s-1 · 王小明"]);
  });

  it("(4) six units: all are counted and five are named, in the column's order", async () => {
    serve(6, 1);
    await open(6);
    await correct();
    for (const n of [2, 1, 3, 5, 4]) {
      await goTo(n);
      await correct();
    }

    await asked(
      6,
      [1, 2, 3, 4, 5].map((n) => `s-${String(n)} · 王小明`),
      words.more,
    );
  });
});

describe("關了不會不見的就不問", () => {
  it("(2) another tab is active: it closes, that one stays active and gets the focus", async () => {
    await open();
    await decide("通過");
    await settled();
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    // 「全部關閉」 would leave it: it still counts as something not sent.
    const afterAll = closeAll(getWorkspaceTabsSnapshot().state, {
      now: 0,
      createId: () => "tab-x",
    });
    expect(afterAll.state.tabs.map(({ id }) => id)).toEqual([reviewTab()?.id]);
    await closeTab();
    await waitFor(() => {
      expect(reviewTab()).toBeNull();
    });
    await settled();

    expect(dialog()).toBeNull();
    const active = screen.getByRole("tab", { selected: true });
    expect(active).toHaveTextContent("儀表板");
    expect(active).toHaveFocus();
    expect(hasMarkedReviews()).toBe(false);
  });

  it("a unit that was only looked at marks nothing", async () => {
    await open();

    expect(reviewTab()?.unsaved).toBe(false);
    await closeTab();
    await waitFor(() => {
      expect(reviewTab()).toBeNull();
    });
  });
});

describe("放棄變更只丟掉沒存的", () => {
  it("the saved decision is there again, the correction is not", async () => {
    await open();
    await decide("通過");
    await settled();
    await goTo(2);
    await correct();
    await closeTab();
    await userEvent.click(await screen.findByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(reviewTab()).toBeNull();
    });
    await act(() => currentRouter().navigate(reviewUrl(1)));
    await arrived();
    expect(decided()).toEqual(["通過"]);
    await goTo(2);

    expect(label("negative")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("清掉", () => {
  it("登入結束時清掉: the tabs go, and what was kept for them goes with them", async () => {
    await open();
    await correct();
    expect(hasLosableReviews()).toBe(true);
    act(() => {
      commitWorkspaceTabs({ ...getWorkspaceTabsSnapshot().state, tabs: [], activeId: null });
    });

    expect(hasLosableReviews()).toBe(false);
  });

  it("nothing of it is in the address, the storage or the browser's history", async () => {
    backend.outputTypes = [FREE_TEXT];
    for (const unit of backend.units) {
      unit.outputs = [
        {
          outputType: FREE_TEXT.key,
          value: { text: "CANARY-原來的回答" },
          bypassed: false,
          bypassReason: "",
        },
      ];
    }
    await open();
    await userEvent.type(
      within(screen.getByTestId("ws-correction")).getByRole("textbox"),
      "CANARY-改過",
    );
    await decide("無法裁決");
    await userEvent.type(screen.getByRole("textbox", { name: "理由（選填）" }), "CANARY-理由");
    await settled();

    expect(currentQuery().get("sample_id")).toBe(itemIdOf(1));
    const stored = [
      window.location.href,
      window.history.state,
      Object.entries(localStorage),
      Object.entries(sessionStorage),
    ];
    expect(JSON.stringify(stored)).not.toMatch(/改過|理由|原來的回答/);
  });
});

describe("還沒送出的裁定", () => {
  const ITEM = dispute(
    SINGLE,
    sideWith({ paths: [["negative"]] }, []),
    sideWith({ paths: [["positive"]] }, []),
    { isWhole: true, itemKey: "whole" },
  );
  const TWO = { items: [ITEM, { ...ITEM, itemKey: "CANARY-鍵" }], agreedRelations: [] };
  const rows = () => screen.getAllByTestId("ws-arbitration-item").map((each) => within(each));
  const chosenNow = () =>
    rows().map((each) => each.queryByRole("button", { pressed: true })?.textContent ?? null);
  const choose = async (index: number, side: "a" | "b" | "reject") => {
    const button = rows()[index]?.getByTestId(`ws-arbitration-choose-${side}`);
    await userEvent.click(button ?? document.body);
  };
  const openDispute = async (item = 1) => {
    openAt(reviewUrl(item, 1));
    await screen.findByTestId("ws-arbitration-card");
    await screen.findByTestId("ws-unit-list");
    await settled();
  };
  const go = async (name: "上一筆" | "下一筆" | "Next" | "Previous") => {
    await userEvent.click(screen.getByRole("button", { name }));
    await settled();
  };
  /** Everything the page wrote where it could be found later. */
  const written = () =>
    JSON.stringify([
      window.location.href,
      currentRouter().state.location,
      window.localStorage,
      window.sessionStorage,
    ]);

  beforeEach(async () => {
    await changeInterfaceLanguage("zh-TW");
    serve(3, 1);
    backend.dispute(1, TWO);
    const second = backend.unit(2);
    second.annotator = { ...second.annotator, name: "李小華" };
  });
  afterEach(() => changeInterfaceLanguage("zh-TW"));

  it("[04-02-S476] 沒送出的選擇換單位還在: nothing is asked, and the platform got nothing", async () => {
    await openDispute();
    await choose(0, "b");
    await choose(1, "reject");
    await userEvent.type(rows()[0]?.getByRole("textbox") ?? document.body, "CANARY-裁定理由");
    await waitFor(() => {
      expect(reviewTab()?.unsaved).toBe(true);
    });
    await go("下一筆");
    await screen.findByTestId("ws-review-card");
    expect(dialog()).toBeNull();
    expect(browserAsks()).toBe(true);
    await go("上一筆");
    await screen.findByTestId("ws-arbitration-card");

    expect(chosenNow()).toEqual(["B · 審核員：positive", "兩者皆非"]);
    expect(rows()[0]?.getByRole("textbox")).toHaveValue("CANARY-裁定理由");
    expect(backend.count("ruling")).toBe(0);
    expect(backend.count("draft")).toBe(0);
    expect(written()).not.toMatch(/CANARY-(鍵|裁定理由)/);
  });

  it.each(LANGUAGES)("[04-02-S477] 關閉頁籤先問沒送出的裁定與處置 (%s)", async (language) => {
    const words = WORDS[language];
    await changeInterfaceLanguage(language);
    await openDispute();
    await choose(0, "a");
    await go(language === "en" ? "Next" : "下一筆");
    await screen.findByTestId("ws-review-card");
    await correct();
    await closeTab();
    const both = await screen.findByRole("alertdialog", { name: words.title });
    expect(both).toHaveAccessibleDescription(
      words.says(2, ["s-1 · 王小明", "s-2 · 李小華"].join(words.separator)),
    );
    await userEvent.click(within(both).getByRole("button", { name: words.keep }));
    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    await userEvent.click(label("negative"));
    await closeTab();
    const one = await screen.findByRole("alertdialog", { name: words.title });
    expect(one).toHaveAccessibleDescription(words.says(1, "s-1 · 王小明"));
    await userEvent.click(within(one).getByRole("button", { name: words.discard }));
    await waitFor(() => {
      expect(reviewTab()).toBeNull();
    });
    await act(() => currentRouter().navigate(reviewUrl(1)));
    await screen.findByTestId("ws-arbitration-card");
    await settled();

    expect(chosenNow()).toEqual([null, null]);
    expect(backend.count("ruling")).toBe(0);
  });

  it("看過新的審核之後從頭選: he comes back to the unit, and the items are the new ones", async () => {
    await openDispute();
    await choose(0, "b");
    backend.dispute(1, { ...TWO, items: [ITEM] });
    await go("下一筆");
    await screen.findByTestId("ws-review-card");
    await go("上一筆");
    await screen.findByTestId("ws-arbitration-card");

    expect(chosenNow()).toEqual([null]);
    expect(hasLosableReviews()).toBe(false);
  });

  it("another language and another tab leave it as it is", async () => {
    await openDispute();
    await choose(0, "b");
    await act(() => changeInterfaceLanguage("en"));
    expect(chosenNow()).toEqual(["B · Reviewer: positive", null]);
    await act(() => changeInterfaceLanguage("zh-TW"));
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));
    await screen.findByTestId("ws-arbitration-card");

    expect(chosenNow()).toEqual(["B · 審核員：positive", null]);
  });

  it("登入結束時清掉", async () => {
    await openDispute();
    await choose(0, "b");
    expect(hasLosableReviews()).toBe(true);
    act(() => {
      commitWorkspaceTabs({ ...getWorkspaceTabsSnapshot().state, tabs: [], activeId: null });
    });

    expect(hasLosableReviews()).toBe(false);
  });
});
