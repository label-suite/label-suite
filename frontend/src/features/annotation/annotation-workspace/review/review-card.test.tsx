/**
 * The cards of a unit that can be reviewed (spec 04-02 §審核卡, §逐輸出類型的直接修正
 * 入口; review-decisions): the original answer, the correction with the
 * annotator's own controls, and the decision.
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AnswerMarkData, ReviewedOutputData } from "@/api/generated/label-suite.schemas";
import {
  dragSelect,
  pairText,
  tripleEnds,
} from "@/components/answer-controls/answer-controls.test-helper";
import { turnText } from "@/components/answer-controls/dialogue-sources.test-helper";

import type { OutputType } from "../answering/answer-blocks";
import {
  ENTITY,
  FREE_TEXT,
  MULTI,
  RELATION,
  SCORES,
  SEQUENCE,
  SINGLE,
  dialogue,
  input,
} from "../answering/answering-fixtures.test-helper";
import { compareAnswers, formOf } from "./answer-diff";
import { ReviewCards } from "./review-cards";
import { REVIEW_KEY, openUnit, type UnitOptions } from "./review-harness.test-helper";
import { reviewed, unitIdOf } from "./review-unit-data.test-helper";
import {
  getReview,
  leaveReview,
  openReview,
  pruneUnsavedReviews,
  type ReviewPlace,
  reviewKey,
} from "./unsaved-reviews";

const notify = vi.fn();
const RESET = "直接修正的值已變更，對應的審核決策已重置，請重新確認後再送出";
const ALONE: OutputType = { ...RELATION, entitySource: "entity_recognition" };

const ORG = { label: "ORG", text: "台積電", start: 0, end: 3 };
const PLACE = { label: "PER", text: "台北", start: 4, end: 6 };
const TRIPLE = {
  subject: { text: "台積電", start: 0, end: 3 },
  relation: { text: "在", start: 3, end: 4 },
  object: { text: "台北", start: 4, end: 6 },
  type: "causes",
};
const PICKED = reviewed(SINGLE, { paths: [["negative"]] });

beforeEach(() => {
  pruneUnsavedReviews([]);
  notify.mockClear();
});

/** Opens a unit with these answers and draws its cards. */
function show(
  outputTypes: readonly OutputType[],
  outputs: ReviewedOutputData[],
  options: UnitOptions = {},
  isDryRun = true,
) {
  openUnit(outputTypes, outputs, options);
  return render(
    <ReviewCards
      reviewKey={REVIEW_KEY}
      outputTypes={outputTypes}
      itemNames={options.itemNames ?? []}
      isDryRun={isDryRun}
      notify={notify}
      onReasonDone={() => undefined}
    />,
  );
}

const cards = () => screen.getAllByTestId("ws-review-card");
const card = (index = 0) => {
  const found = cards()[index];
  if (found === undefined) throw new Error(`no card ${String(index)}`);
  return found;
};
const correction = (index = 0) => within(card(index)).getByTestId("ws-correction");
const press = (name: string, index = 0) =>
  userEvent.click(within(card(index)).getByRole("button", { name }));
const text = (words: string) =>
  within(correction()).getByText((_, node) => node?.tagName === "P" && node.textContent === words);
const held = () => {
  const review = getReview(REVIEW_KEY);
  if (review === null) throw new Error("not open");
  return review;
};
const content = (output: OutputType) =>
  held().content.find(({ outputType }) => outputType === output.key);

describe("一張卡的組成", () => {
  const outputs = [
    PICKED,
    reviewed(MULTI, { paths: [["emotion", "joy"]] }),
    reviewed(FREE_TEXT, { text: "原來的回答" }),
  ];
  const types = [SINGLE, MULTI, FREE_TEXT];

  it("[04-02-S200] 審核卡兩階段同版面: only the sentence under the reason differs", async () => {
    const drawn = async (isDryRun: boolean) => {
      const { container, unmount } = show(types, outputs, {}, isDryRun);
      await press("修正");
      const said = screen.queryAllByTestId("ws-reason-visible");
      expect(said).toHaveLength(isDryRun ? 1 : 0);
      for (const line of said) line.remove();
      const html = container.innerHTML
        .replace(/ aria-describedby="[^"]*"/g, "")
        .replace(/_r_\w+_|«\w+»|:r\w+:/g, "id");
      unmount();
      pruneUnsavedReviews([]);
      return html;
    };

    expect(await drawn(true)).toBe(await drawn(false));
  });

  it("[04-02-S201] 一列只有面板與決策列: no title of the output type in any of the three", () => {
    show(types, outputs);

    expect(cards()).toHaveLength(3);
    types.forEach(({ name }, index) => {
      const own = card(index);
      expect(own).toHaveAccessibleName(name);
      expect(screen.getAllByRole("region", { name })).toHaveLength(1);
      expect(
        within(own)
          .getAllByRole("heading")
          .map(({ textContent }) => textContent)
          .slice(0, 2),
      ).toEqual(["標記員原答案：", "直接修正（審核員修正後答案）"]);
      expect(within(own).queryByRole("heading", { name })).toBeNull();
      const parts = [
        "ws-original-answer",
        "ws-correction-title",
        "ws-correction",
        "ws-decision-row",
      ];
      expect(
        [...own.querySelectorAll("[data-testid]")]
          .map((each) => each.getAttribute("data-testid"))
          .filter((id) => id !== null && parts.includes(id)),
      ).toEqual(parts);
    });
  });

  it("決策列與「無法判定」不在同一個容器", () => {
    show([SINGLE], [PICKED]);

    const bypass = screen.getByRole("button", { name: "無法判定 (Bypass)" });
    expect(screen.getByTestId("ws-decision-row")).not.toContainElement(bypass);
    expect(correction()).toContainElement(bypass);
  });

  it.each([
    ["(1) only one label", SINGLE, PICKED, true],
    ["(2) only a sequence", SEQUENCE, reviewed(SEQUENCE, { spans: [ORG] }), false],
  ])("[04-02-S203] 不該有的六樣東西都沒有: %s", (_what, output, answer, hasQuestion) => {
    const { container } = show([output], [answer]);

    expect(container).not.toHaveTextContent(/一致|分歧|多數決|設為底稿|統計|票|位標記員|退回|備註/);
    const question = screen.queryByTestId("ws-question-card");
    if (hasQuestion) expect(question).toHaveTextContent("台積電在台北設廠");
    else {
      expect(question).toBeNull();
      expect(text("台積電在台北設廠")).toBeVisible();
    }
  });

  it("[04-02-S235] 沒有存不了的備註欄: no box to write in until a decision takes a reason", async () => {
    show([SINGLE], [PICKED]);
    expect(screen.queryByRole("textbox")).toBeNull();
    await press("無法裁決");

    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "理由（選填）" })).toBeVisible();
  });
});

describe("修正用標記員的控制項", () => {
  it("[04-02-S214] 修正控制項重用標記端控制項: the tree selector with the annotator's labels", async () => {
    show([MULTI], [reviewed(MULTI, { paths: [["emotion", "joy"]] })]);

    expect(within(correction()).getByRole("button", { name: "移除 emotion › joy" })).toBeVisible();
    await userEvent.click(within(correction()).getByRole("button", { name: "移除 emotion › joy" }));
    expect(content(MULTI)?.value).toBeNull();
    expect(screen.getByTestId("ws-original-answer")).toHaveTextContent("joy");
  });

  it("[04-02-S215] 序列標註的修正是圈選面: a drag on the text, no cells to click", async () => {
    show([SEQUENCE], [reviewed(SEQUENCE, { spans: [ORG] })]);
    const source = text("台積電在台北設廠");
    expect(within(source).queryAllByRole("button")).toEqual([]);
    dragSelect(source, 4, 6);
    await userEvent.click(within(correction()).getByRole("button", { name: "PER" }));

    expect(content(SEQUENCE)?.value).toEqual({ spans: [ORG, PLACE] });
  });

  it("[04-02-S217] 初始化不互相覆蓋: entities, relations and scores are all there", () => {
    show(
      [ENTITY, RELATION, SCORES],
      [
        reviewed(ENTITY, { spans: [ORG, PLACE] }),
        reviewed(RELATION, { triples: [TRIPLE] }),
        reviewed(SCORES, {
          scores: [
            { dimension: "流暢度", value: 4 },
            { dimension: "忠實度", value: 3 },
          ],
        }),
      ],
    );

    expect(cards()).toHaveLength(2);
    expect(within(correction()).getAllByRole("button", { name: "刪除" })).toHaveLength(3);
    expect(tripleEnds()).toEqual(["台積電 (0,3)", "在 (3,4)", "台北 (4,6)"]);
    expect(
      within(correction(1))
        .getAllByRole("spinbutton")
        .map((box) => (box as HTMLInputElement).value),
    ).toEqual(["4", "3"]);
    expect(screen.queryByText("尚未評分")).toBeNull();
  });

  it("合成一張: one correction, two named answers and two named decisions", () => {
    show(
      [ENTITY, RELATION],
      [reviewed(ENTITY, { spans: [ORG] }), reviewed(RELATION, null, { bypassed: true })],
    );

    expect(cards()).toHaveLength(1);
    expect(card()).toHaveAccessibleName("實體辨識、關係識別");
    expect(
      within(card())
        .getAllByTestId("ws-original-answer")
        .map((each) => within(each).getByRole("heading").textContent),
    ).toEqual(["實體辨識　標記員原答案：", "關係識別　標記員原答案："]);
    expect(
      within(card())
        .getAllByRole("group")
        .map((each) => each.getAttribute("aria-label"))
        .filter((name) => name?.endsWith("審核決策")),
    ).toEqual(["實體辨識，審核決策", "關係識別，審核決策"]);
    expect(
      within(card())
        .getAllByTestId("ws-decision-type-label")
        .map(({ textContent }) => textContent),
    ).toEqual(["實體辨識", "關係識別"]);
  });

  it("[04-02-S351] 修正後的答案只出現一次", async () => {
    show([FREE_TEXT], [reviewed(FREE_TEXT, { text: "原來的回答" })]);
    await press("修正");
    const box = within(correction()).getByRole("textbox");
    await userEvent.clear(box);
    await userEvent.type(box, "改過的回答");

    expect(screen.getAllByDisplayValue("改過的回答")).toHaveLength(1);
    expect(screen.queryByText("改過的回答", { ignore: "textarea" })).toBeNull();
    expect(document.body).not.toHaveTextContent("審核員修正後答案：");
    expect(screen.getByText("原來的回答")).toBeVisible();
  });
});

describe("可以選的實體", () => {
  const PAIR = [input("premise", "台積電設廠"), input("hypothesis", "台積電在台北")];
  const NAMES = ["前提", "假設"];
  const NONE = reviewed(ALONE, null, { bypassed: false });
  const list = () => {
    const heading = within(correction()).getByRole("heading", { name: "已標記實體" });
    return within(heading.parentElement ?? document.body)
      .getAllByRole("listitem")
      .map(({ textContent }) => textContent);
  };
  /** The words that are highlighted in the text of a pair. */
  const marked = (index: number) =>
    within(pairText(index))
      .queryAllByTestId("sequence-span")
      .map(({ textContent }) => textContent);
  const pair = (entities: AnswerMarkData[]) => {
    show([ALONE], [NONE], { fields: PAIR, itemNames: NAMES, entities });
  };

  it("[04-02-S419] 修正區的實體從三處來: every one the platform gives, and one no triple uses can be chosen", async () => {
    const entities = [
      { text: "台積電", start: 0, end: 3 },
      { text: "在", start: 3, end: 4 },
      { text: "台北", start: 4, end: 6 },
      { text: "設廠", start: 6, end: 8 },
    ];
    const { unmount } = show([ALONE], [reviewed(ALONE, { triples: [TRIPLE] })], { entities });
    expect(list()).toEqual(["台積電(0, 3)", "在(3, 4)", "台北(4, 6)", "設廠(6, 8)"]);

    const source = text("台積電在台北設廠");
    dragSelect(source, 6, 8);
    await press("E1/Arg1");
    dragSelect(source, 3, 4);
    await press("Relation");
    dragSelect(source, 4, 6);
    await press("E2/Arg2");
    await press("新增");
    expect(tripleEnds(1)).toEqual(["設廠 (6,8)", "在 (3,4)", "台北 (4,6)"]);

    unmount();
    pruneUnsavedReviews([]);
    show([ALONE], [reviewed(ALONE, { triples: [TRIPLE] })], { entities: entities.slice(0, 3) });
    expect(list()).toHaveLength(3);
  });

  it("[04-02-S308] 初始實體在兩段都找到就各建一個: each highlighted in its own text", () => {
    pair([
      { text: "台積電", start: 0, end: 3, segment: 0 },
      { text: "台積電", start: 0, end: 3, segment: 1 },
    ]);

    expect(list()).toHaveLength(2);
    expect([marked(0), marked(1)]).toEqual([["台積電"], ["台積電"]]);
  });

  it("[04-02-S309] 初始實體兩段都找不到就維持沒有位置: listed and not highlighted", () => {
    pair([{ text: "火星" }]);

    expect(list()).toEqual(["火星"]);
    expect([marked(0), marked(1)]).toEqual([[], []]);
    expect(screen.queryByTestId("ws-no-entities")).toBeNull();
  });

  it("[04-02-S311] 初始實體只在一段找到就只建那一段", () => {
    pair([{ text: "台北", start: 4, end: 6, segment: 1 }]);

    expect(list()).toHaveLength(1);
    expect([marked(0), marked(1)]).toEqual([[], ["台北"]]);
  });
});

describe("決策", () => {
  it("三種決策各改一次答案", async () => {
    show([SINGLE], [PICKED]);
    const decide = (name: string) => within(card()).getByRole("button", { name });
    for (const [name, other] of [
      ["通過", "positive"],
      ["無法裁決", "negative"],
    ] as const) {
      await press(name);
      await press(other);
      expect(decide(name)).toHaveAttribute("aria-pressed", "false");
      expect(within(card()).getByRole("button", { name: other })).toHaveFocus();
      expect(notify).toHaveBeenLastCalledWith({ variant: "warning", message: RESET });
    }
    expect(notify).toHaveBeenCalledTimes(2);

    await press("修正");
    await userEvent.type(screen.getByRole("textbox"), "少一個");
    await press("positive");
    expect(decide("修正")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("textbox")).toHaveValue("少一個");

    await press("修正");
    await press("negative");
    for (const name of ["通過", "修正", "無法裁決"]) {
      expect(decide(name)).toHaveAttribute("aria-pressed", "false");
    }
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("[04-02-S211] (5) with the controls: 「無法判定」 in the correction brings no second field", async () => {
    show([SINGLE], [PICKED]);
    await press("修正");
    await press("無法判定 (Bypass)");

    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(document.body).not.toHaveTextContent("請填寫無法判定的理由");
    expect(content(SINGLE)).toMatchObject({ value: null, bypassed: true });
    expect(within(card()).getByRole("button", { name: "修正" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("取消無法判定回到受審的答案", async () => {
    show([SINGLE], [PICKED]);
    await press("無法判定 (Bypass)");
    await press("無法判定 (Bypass)");

    expect(within(correction()).getByRole("button", { name: "negative" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(compareAnswers(PICKED, content(SINGLE) ?? PICKED, formOf(SINGLE))).toEqual([]);
  });
});

describe("對話串的任務也審得了", () => {
  it("names the turn of each answer, changes one, and has it again after another unit", async () => {
    const fields = [dialogue("chat", ["台積電來了", "台積電走了"])];
    const given = reviewed(ENTITY, {
      spans: [
        { label: "ORG", text: "台積電", start: 0, end: 3, utterance: 1 },
        { label: "PER", text: "火星", utterance: 1 },
      ],
    });
    const { unmount } = show([ENTITY, RELATION], [given, reviewed(RELATION, null)], { fields });
    expect(
      within(screen.getAllByTestId("ws-original-answer")[0] ?? document.body)
        .getAllByRole("listitem")
        .map(({ textContent }) => textContent),
    ).toEqual(["ORG「台積電」#1 (0, 3)", "PER「火星」#1"]);

    const [remove] = within(correction()).getAllByRole("button", { name: "刪除" });
    if (remove !== undefined) await userEvent.click(remove);
    dragSelect(turnText(1), 0, 3);
    await userEvent.click(within(correction()).getByRole("button", { name: "ORG" }));

    const now = content(ENTITY);
    if (now === undefined) throw new Error("no answer");
    expect(compareAnswers(given, now, formOf(ENTITY))).toHaveLength(2);
    expect(JSON.stringify(now.value)).toContain("火星");

    const unit = held();
    unmount();
    act(() => {
      leaveReview(REVIEW_KEY);
      const other: ReviewPlace = {
        tabId: "tab-a",
        taskId: "task-1",
        runType: "dry_run",
        unitId: unitIdOf(2),
      };
      openReview(reviewKey(other), unit);
      openReview(REVIEW_KEY, unit);
    });
    expect(content(ENTITY)?.value).toEqual(now.value);
  });
});
