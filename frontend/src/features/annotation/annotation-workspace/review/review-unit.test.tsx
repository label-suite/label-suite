/**
 * What a unit shows for each branch the platform says (spec 04-02 §審核單位脈絡
 * 橫幅, §六個互斥分支, §兩種情況下整張審核卡換成別的東西; review-workspace).
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReviewWorkspaceUnitContentData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import type { OutputType } from "../answering/answer-blocks";
import { FREE_TEXT, MULTI, SEQUENCE, SINGLE } from "../answering/answering-fixtures.test-helper";
import { REVIEW_KEY, openUnit, type UnitOptions } from "./review-harness.test-helper";
import type { UnitState } from "./review-model";
import { ReviewUnit } from "./review-unit";
import { reviewed } from "./review-unit-data.test-helper";
import { getReview, pruneUnsavedReviews, refreshReview } from "./unsaved-reviews";

type Branch = ReviewWorkspaceUnitContentData["branch"];

const TYPES: readonly OutputType[] = [SINGLE, MULTI, FREE_TEXT];
const ANSWERS = [
  reviewed(SINGLE, { paths: [["negative"]] }),
  reviewed(MULTI, { paths: [["emotion", "joy"]] }),
  reviewed(FREE_TEXT, { text: "CANARY-原來的回答" }),
];

/** The review he had sent of it. */
const SENT = [
  {
    outputType: SINGLE.key,
    decision: "modify" as const,
    reason: "CANARY-反諷",
    value: { paths: [["positive"]] },
    bypassed: false,
    bypassReason: "",
  },
  ...ANSWERS.slice(1).map(({ outputType, value, bypassed, bypassReason }) => ({
    ...{ outputType, value, bypassed, bypassReason },
    decision: "accept" as const,
    reason: "",
  })),
];

beforeEach(() => {
  pruneUnsavedReviews([]);
});
afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

function draw(
  unit: UnitState,
  more: { outputTypes?: readonly OutputType[]; isDryRun?: boolean } = {},
) {
  const { outputTypes = TYPES, isDryRun = true } = more;
  return render(
    <ReviewUnit
      unit={unit}
      outputTypes={outputTypes}
      itemNames={[]}
      runType={isDryRun ? "dry_run" : "official_run"}
      roundNo={isDryRun ? 2 : null}
      sheetSide="right"
      notify={vi.fn()}
      onReasonDone={() => undefined}
    />,
  );
}

/** Opens the unit in a branch and draws it. */
function show(branch: Branch, options: UnitOptions = {}, isDryRun = true) {
  const state = branch === "finalized" ? "finalized" : "pending";
  openUnit(TYPES, ANSWERS, {
    branch,
    state: branch === "arbitration" || branch === "own_dispute" ? "disputed" : state,
    ...(branch === "reviewable" ? {} : { draft: null }),
    ...options,
  });
  return draw({ kind: "ready", key: REVIEW_KEY }, { isDryRun });
}

const banner = () => screen.getByTestId("ws-unit-context");
const words = () => [...banner().children].map(({ textContent }) => textContent);
const guidance = () => screen.queryAllByRole("button", { name: "審核決策說明" });
const original = () => screen.getAllByTestId("ws-original-answer");
/** Nothing that can be pressed or written into, besides the way of the unit. */
function expectOnlyToBeRead(): void {
  expect(screen.queryByTestId("ws-review-card")).toBeNull();
  expect(screen.queryByTestId("ws-decision-row")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getAllByRole("button").map(({ textContent }) => textContent)).toEqual([
    "流程與目前狀態",
  ]);
}

describe("橫幅", () => {
  it("[04-02-S223] 橫幅恰一次: the run, the state, the way and the guidance, in this order", () => {
    show("reviewable");

    expect(screen.getAllByTestId("ws-unit-context")).toHaveLength(1);
    expect(words()).toEqual(["試標 R2", "待審", "流程與目前狀態", "審核決策說明"]);
  });

  it("an official run has no round", () => {
    show("reviewable", {}, false);

    expect(words()[0]).toBe("正式標記");
  });

  it("[04-02-S224] 狀態 pill 帶文字後綴", () => {
    const { unmount } = show("finalized");
    expect(screen.getByTestId("ws-unit-state-pill").textContent).toBe("已定稿 · 已鎖定");
    unmount();
    show("own_dispute");

    expect(screen.getByTestId("ws-unit-state-pill").textContent).toBe("爭議中 · 未定稿，待仲裁");
  });

  it("[04-02-S226] 沒有定稿門檻標籤, and nothing says what to do next", () => {
    for (const branch of ["reviewable", "finalized", "not_assigned"] as const) {
      const { container, unmount } = show(branch);
      expect(container).not.toHaveTextContent(/定稿門檻|位審核員|下一步|接下來/);
      unmount();
    }
  });

  it("還沒送出時橫幅只有兩項", () => {
    draw({ kind: "empty", branch: "empty" });

    expect(words()).toEqual(["試標 R2", "尚無已送出的標記"]);
  });
});

describe("審核決策說明", () => {
  it("[04-02-S230] 說明只有一份: one for three output types, before the first card", () => {
    show("reviewable");

    expect(guidance()).toHaveLength(1);
    const [card] = screen.getAllByTestId("ws-review-card");
    expect(screen.getAllByTestId("ws-review-card")).toHaveLength(3);
    expect(
      (guidance()[0]?.compareDocumentPosition(card ?? document.body) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("[04-02-S231] 說明不在卡內", () => {
    show("reviewable");

    for (const card of screen.getAllByTestId("ws-review-card")) {
      expect(within(card).queryByRole("button", { name: "審核決策說明" })).toBeNull();
      expect(card).not.toHaveTextContent("爭議池");
    }
  });

  it.each([
    ["zh-TW", "審核決策說明", /退回|重新標記|定稿門檻|多數決/, "試標的定稿只彙總一致性"],
    ["en", "Review decision guidance", /return|re-?annotat|threshold|majority/i, "A dry-run"],
  ] as const)("[04-02-S232] 說明不描述已不存在的機制 (%s)", async (language, name, gone, extra) => {
    await changeInterfaceLanguage(language);
    const { unmount } = show("reviewable");
    const button = screen.getByRole("button", { name });
    await userEvent.click(button);
    const told = await screen.findByRole("tooltip");
    expect(button).toHaveAccessibleDescription(told.textContent);
    expect(told).not.toHaveTextContent(gone);
    expect(told).toHaveTextContent(extra);
    unmount();
    pruneUnsavedReviews([]);

    show("reviewable", {}, false);
    await userEvent.hover(screen.getByRole("button", { name }));
    expect(await screen.findByRole("tooltip")).not.toHaveTextContent(extra);
  });

  it("comes with the focus, too, and Esc takes it away", async () => {
    show("reviewable");
    await userEvent.tab();
    expect(screen.queryByRole("tooltip")).toBeNull();
    await userEvent.tab();
    expect(guidance()[0]).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(guidance()[0]).toHaveFocus();
  });
});

describe("六個分支", () => {
  it.each(["arbitration", "own_dispute", "finalized"] as const)(
    "%s has the banner, the question and the original answers, and nothing to press",
    (branch) => {
      show(branch);

      expectOnlyToBeRead();
      expect(screen.getByTestId("ws-question-card")).toHaveTextContent("台積電在台北設廠");
      expect(original()).toHaveLength(3);
      expect(original()[0]).toHaveTextContent("單一標籤 標記員原答案：negative");
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("六個分支恰一個成立: one for arbitration shows neither a review nor a final card", () => {
    show("arbitration");

    expectOnlyToBeRead();
    expect(document.body).not.toHaveTextContent(/無法送出審核決策|最終結果|送出仲裁/);
  });

  it("nothing of a finalized unit can be answered", () => {
    show("finalized");

    expectOnlyToBeRead();
    expect(screen.queryByTestId("ws-correction")).toBeNull();
  });

  it.each([
    [
      "(1) no longer on the roster",
      "off_roster",
      "你已不在本任務的審核員名冊中，可檢視自己審核過的內容與歷程，但無法再送出審核決策。",
    ],
    [
      "(2) back on it, but the unit is not his",
      "not_assigned",
      "這個審核單位未指派給你，可檢視內容但無法送出審核決策。",
    ],
  ] as const)("[04-02-S332] 已離冊的當事審核員不能改判: %s", (_what, branch, told) => {
    show(branch, { state: "disputed", review: { outputs: SENT } });

    expectOnlyToBeRead();
    expect(screen.getByRole("heading", { name: "無法送出審核決策" })).toBeVisible();
    expect(screen.getByText(told)).toBeVisible();
    expect(document.body).not.toHaveTextContent(/修改我的審核|兩者皆非/);
    expect(screen.getByTestId("ws-question-card")).toBeVisible();
    expect(screen.getByTestId("ws-review-submitted-card")).toHaveTextContent("CANARY-反諷");
  });

  it("who never reviewed the unit sees the annotator's answers alone", () => {
    show("not_assigned", { state: "disputed" });

    expect(original()).toHaveLength(3);
    expect(screen.queryByTestId("ws-review-submitted-card")).toBeNull();
  });

  describe.each([
    ["(1) no longer on the roster", "off_roster"],
    ["(2) back on it, but the unit is not his", "not_assigned"],
  ] as const)("[04-02-S471] 不再歸他的人看得到自己送出的審核: %s", (_what, branch) => {
    it.each([
      [
        "zh-TW",
        "你已送出此單位的審核決策",
        "單一標籤：修正（修正值：positive）",
        /修改我的審核|取消/,
      ],
      [
        "en",
        "You already submitted a decision on this unit",
        /: Modify \(Corrected value: positive\)/,
        /Edit my decision|Cancel,/,
      ],
    ] as const)("%s", async (language, title, decision, buttons) => {
      await changeInterfaceLanguage(language);
      show(branch, { state: "disputed", review: { outputs: SENT } });
      const card = screen.getByRole("region", { name: title });

      // Under what is said about it and the question, in the place of the answers alone.
      const why = screen.getByTestId("ws-cannot-review");
      expect(why.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.queryByTestId("ws-readonly-answers")).toBeNull();
      expect(within(card).getByTestId("ws-review-submitted-original")).toHaveTextContent(
        "negative",
      );
      const [made] = within(
        within(card).getByTestId("ws-review-submitted-decision"),
      ).getAllByTestId("ws-result-value");
      expect(made).toHaveTextContent(decision);
      expect(card).toHaveTextContent("CANARY-反諷");
      expect(within(card).queryAllByRole("button")).toEqual([]);
      expect(document.body).not.toHaveTextContent(buttons);
    });
  });

  it.each([
    ["zh-TW", "無法送出審核決策", "你標記過這個單位，不能仲裁。", "未指派給你"],
    [
      "en",
      "Cannot submit review",
      "You annotated this unit, so you cannot arbitrate it.",
      "not assigned to you",
    ],
  ] as const)(
    "[04-01-S241] 標記員不能仲裁自己標的單位: opened by its address (%s)",
    async (language, title, why, other) => {
      await changeInterfaceLanguage(language);
      show("annotated", { state: "disputed" });

      expect(screen.getByRole("heading", { name: title })).toBeVisible();
      expect(screen.getByTestId("ws-cannot-review")).toHaveTextContent(why);
      expect(document.body).not.toHaveTextContent(other);
      expect(screen.queryByTestId("ws-arbitration-item")).toBeNull();
      expect(original()).toHaveLength(3);
      expect(screen.getAllByRole("button")).toHaveLength(1);
    },
  );

  it("a unit nobody submitted is empty: no question, and nothing about a draft", () => {
    const { container } = draw({ kind: "empty", branch: "empty" });

    expect(screen.getByText("暫無可審核內容")).toBeVisible();
    expect(screen.getByText("此標記員尚未送出此樣本，暫無可審核的內容。")).toBeVisible();
    expect(screen.queryByTestId("ws-question-card")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(container).not.toHaveTextContent("草稿");
  });

  it("an empty one for who is not on the roster says that instead", () => {
    draw({ kind: "empty", branch: "off_roster" });

    expect(screen.getByRole("heading", { name: "無法送出審核決策" })).toBeVisible();
    expect(screen.queryByText("暫無可審核內容")).toBeNull();
  });

  it("changing while it is open, it takes the focus to what is said about it", async () => {
    show("reviewable");
    await userEvent.click(screen.getAllByTestId("ws-decision-approve")[0] ?? document.body);
    const unit = getReview(REVIEW_KEY)?.unit;
    if (unit === undefined) throw new Error("not open");
    act(() => {
      refreshReview(REVIEW_KEY, { ...unit, branch: "not_assigned", draft: null });
    });

    expect(screen.getByRole("heading", { name: "無法送出審核決策" })).toHaveFocus();
    expectOnlyToBeRead();
  });
});

describe("題目卡什麼時候留著", () => {
  it.each([
    ["no card shows the question", [SINGLE], true],
    ["a card shows it itself", [SEQUENCE], false],
  ] as const)("%s", (_what, types, isThere) => {
    const answers = types.map((output) => reviewed(output, null));
    openUnit(types, answers);
    draw({ kind: "ready", key: REVIEW_KEY }, { outputTypes: types });

    expect(screen.queryAllByTestId("ws-question-card")).toHaveLength(isThere ? 1 : 0);
  });

  it("one that can only be read always has it", () => {
    openUnit([SEQUENCE], [reviewed(SEQUENCE, null)], { branch: "finalized", draft: null });
    draw({ kind: "ready", key: REVIEW_KEY }, { outputTypes: [SEQUENCE] });

    expect(screen.getByTestId("ws-question-card")).toHaveTextContent("台積電在台北設廠");
  });
});

describe("還沒有單位", () => {
  it("being read: a skeleton without any decision", () => {
    draw({ kind: "loading" });

    expect(screen.getByTestId("ws-unit-skeleton")).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("not read: says so and reads it again", async () => {
    const retry = vi.fn();
    draw({ kind: "failed", retry, retrying: false });
    expect(screen.getByRole("alert")).toHaveTextContent("這一筆載入失敗");
    await userEvent.click(screen.getByRole("button", { name: "重試" }));

    expect(retry).toHaveBeenCalledOnce();
  });

  it("a task without an output type says so", () => {
    draw({ kind: "incomplete" }, { outputTypes: [] });

    expect(screen.getByTestId("ws-task-incomplete")).toHaveTextContent("任務設定不完整");
  });
});
