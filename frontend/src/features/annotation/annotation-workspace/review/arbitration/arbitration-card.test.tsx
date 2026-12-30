/**
 * A unit in dispute as an arbiter sees it (spec 04-02 §仲裁版面;
 * annotation-arbitration ui-design §仲裁版面): what is read, what is chosen, and
 * what is said about the choices before anything is sent.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ArbitrationData, ReviewedOutputData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import type { OutputType } from "../../answering/answer-blocks";
import {
  ENTITY,
  MULTI,
  SCORES,
  SINGLE,
  FREE_TEXT,
} from "../../answering/answering-fixtures.test-helper";
import { REVIEW_KEY, openUnit } from "../review-harness.test-helper";
import { ReviewUnit } from "../review-unit";
import { reviewed } from "../review-unit-data.test-helper";
import { getReview, pruneUnsavedReviews } from "../unsaved-reviews";
import {
  ABSENT,
  FIELDS,
  RELATED,
  REMOVED_ONE,
  UNDECIDABLE,
  UNDECIDED_ENTITIES,
  dispute,
  entity,
  sideWith,
} from "./arbitration-fixtures.test-helper";

beforeEach(() => {
  pruneUnsavedReviews([]);
});
afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

interface Shown {
  outputTypes: readonly OutputType[];
  answers: readonly ReviewedOutputData[];
  arbitration: ArbitrationData;
  isDryRun?: boolean;
}
function show({ outputTypes, answers, arbitration, isDryRun = false }: Shown) {
  openUnit(outputTypes, [...answers], {
    fields: FIELDS,
    branch: "arbitration",
    state: "disputed",
    draft: null,
    reviewRevision: "1",
    arbitration,
  });
  return render(
    <ReviewUnit
      unit={{ kind: "ready", key: REVIEW_KEY }}
      outputTypes={outputTypes}
      itemNames={[]}
      runType={isDryRun ? "dry_run" : "official_run"}
      roundNo={isDryRun ? 1 : null}
      sheetSide="right"
      notify={vi.fn()}
      onReasonDone={() => undefined}
    />,
  );
}

const card = () => screen.getByRole("region", { name: /爭議仲裁|Dispute arbitration/ });
const items = () => within(card()).getAllByTestId("ws-arbitration-item");
const item = (index: number) => within(items()[index] ?? document.body);
const names = () =>
  within(card())
    .getAllByTestId("ws-arbitration-item-name")
    .map(({ textContent }) => textContent);
const choices = (index: number) =>
  item(index)
    .getAllByRole("button")
    .map(({ textContent }) => textContent);
const choose = (index: number, side: "a" | "b" | "reject") =>
  userEvent.click(item(index).getByTestId(`ws-arbitration-choose-${side}`));
const leaving = () => within(card()).queryAllByTestId("ws-relations-leaving");

const removed = { ...RELATED, arbitration: REMOVED_ONE };
const undecided = { ...RELATED, arbitration: UNDECIDED_ENTITIES };

describe("仲裁版面", () => {
  it("[04-02-S236] 六個分支恰一個成立: one for arbitration shows neither a review nor a final card", () => {
    show(removed);

    expect(card()).toBeVisible();
    expect(screen.getByTestId("ws-question-card")).toBeVisible();
    for (const other of [
      "ws-review-card",
      "ws-review-finalized-card",
      "ws-review-submitted-card",
      "ws-readonly-answers",
      "ws-cannot-review",
    ])
      expect(screen.queryByTestId(other)).toBeNull();
    expect(document.body).not.toHaveTextContent(/無法送出審核決策|最終結果/);
  });

  it("[04-02-S249] 仲裁版面沒有修正控件: three choices and a reason for each item, and the summary to read", () => {
    show(removed);

    expect(items()).toHaveLength(2);
    for (const each of items()) {
      expect(within(each).getAllByRole("button")).toHaveLength(3);
      expect(within(each).getAllByRole("textbox")).toHaveLength(1);
    }
    expect(within(card()).getAllByRole("button")).toHaveLength(6);
    expect(screen.queryByTestId("ws-correction")).toBeNull();
    expect(screen.queryByTestId("ws-decision-approve")).toBeNull();
    const summary = within(card()).getByTestId("ws-arbitration-agreed");
    expect(within(summary).getByTestId("ws-result-label")).toHaveTextContent("標記內容（唯讀）");
    expect(summary).toHaveTextContent("實體辨識：");
    expect(summary).toHaveTextContent(/左心耳.*左心房.*淤滯/);
    expect(within(card()).getByTestId("ws-arbitration-note")).toHaveTextContent(
      "此審核單位已進入爭議池。請逐項裁定採用 A（標記員）、B（審核員）或兩者皆非；仲裁不重新標記，僅逐爭議項選定定稿值。",
    );
  });

  it("the name of an item says which one it is, and of a whole output type its name alone", () => {
    show({
      outputTypes: [ENTITY, SINGLE, SCORES],
      answers: [
        reviewed(ENTITY, { spans: [entity("心房")] }),
        reviewed(SINGLE, { paths: [["negative"]] }),
        reviewed(SCORES, { scores: [{ dimension: "流暢度", value: 3 }] }),
      ],
      arbitration: {
        items: [
          dispute(ENTITY, sideWith({ spans: [entity("心房")] }), ABSENT),
          dispute(
            SINGLE,
            sideWith({ paths: [["negative"]] }),
            sideWith({ paths: [["positive"]] }),
            { isWhole: true },
          ),
          dispute(
            SCORES,
            sideWith({ scores: [{ dimension: "流暢度", value: 3 }] }),
            sideWith({ scores: [{ dimension: "流暢度", value: 5 }] }),
          ),
        ],
        agreedRelations: [],
      },
    });

    expect(names()).toEqual([
      "實體辨識 · ORG「心房」(6, 8)",
      "單一標籤",
      `${SCORES.name} · 流暢度`,
    ]);
    expect(choices(1)).toEqual(["A · 標記員：negative", "B · 審核員：positive", "兩者皆非"]);
    expect(choices(2).slice(0, 2)).toEqual(["A · 標記員：流暢度 3", "B · 審核員：流暢度 5"]);
  });

  describe.each([
    ["zh-TW", ["B · 審核員：", "無法裁決", "審核員理由：", "未填寫理由"]],
    ["en", ["B · Reviewer: ", "Cannot adjudicate", "Reviewer's reason: ", "No reason given"]],
  ] as const)("[04-02-S250] B 依來源動態呈現 (%s)", (language, [side, cannot, reason, none]) => {
    it.each([
      ["(1) corrected", "modify", "CANARY-反諷", sideWith({ paths: [["positive"]] }), "positive"],
      ["(2) could not decide, and said why", "bypass", "CANARY-看不出來", UNDECIDABLE, cannot],
      ["(3) could not decide, without a reason", "bypass", "", UNDECIDABLE, cannot],
      ["(4) approved another", "accept", null, sideWith({ paths: [["positive"]] }), "positive"],
    ] as const)("%s", async (_what, reviewerDecision, reviewerReason, reviewer, value) => {
      await changeInterfaceLanguage(language);
      show({
        outputTypes: [SINGLE],
        answers: [reviewed(SINGLE, { paths: [["negative"]] })],
        arbitration: {
          items: [
            dispute(SINGLE, sideWith({ paths: [["negative"]] }), reviewer, {
              ...{ isWhole: true, reviewerDecision, reviewerReason },
            }),
          ],
          agreedRelations: [],
        },
      });

      expect(choices(0)[1]).toBe(`${side}${value}`);
      const line = item(0).queryByTestId("ws-arbitration-reviewer-reason");
      if (reviewerReason === null) expect(line).toBeNull();
      else expect(line?.textContent).toBe(`${reason}${reviewerReason || none}`);
    });
  });

  it("an annotator's 「無法判定」 is written so, and a whole text with its lines", () => {
    show({
      outputTypes: [SINGLE, FREE_TEXT],
      answers: [
        reviewed(SINGLE, null, { bypassed: true, bypassReason: "CANARY-太短" }),
        reviewed(FREE_TEXT, { text: "甲" }),
      ],
      arbitration: {
        items: [
          dispute(SINGLE, UNDECIDABLE, sideWith({ paths: [["positive"]] }), { isWhole: true }),
          dispute(FREE_TEXT, sideWith({ text: "甲" }), sideWith({ text: "第一行\n第二行" }), {
            isWhole: true,
          }),
        ],
        agreedRelations: [],
      },
    });

    expect(choices(0)[0]).toBe("A · 標記員：無法判定 (Bypass)");
    expect(choices(1)[1]).toBe("B · 審核員：第一行\n第二行");
  });

  it.each([
    [
      "zh-TW",
      "這一回合結束後，標記員看得到你的姓名和這段理由。請不要寫出其他標記員的答案。",
      "仲裁不重新標記",
    ],
    [
      "en",
      "After this round ends, the annotator can see your name and this reason. Please don't mention other annotators' answers.",
      "arbitration does not re-annotate",
    ],
  ] as const)(
    "[04-02-S428] 試標的裁定理由說明誰會看到 (%s)",
    async (language, words, noteWords) => {
      await changeInterfaceLanguage(language);
      const { unmount } = show({ ...removed, isDryRun: true });
      const line = within(card()).getByText(words);
      expect(card().textContent.split(words)).toHaveLength(2);
      const follows = (one: Element | undefined, other: Element | undefined) =>
        ((one ?? document.body).compareDocumentPosition(other ?? document.body) &
          Node.DOCUMENT_POSITION_FOLLOWING) !==
        0;
      expect(follows(within(card()).getByText(new RegExp(noteWords)), line)).toBe(true);
      expect(follows(line, items()[0])).toBe(true);
      expect(item(1).getByRole("textbox")).toHaveAccessibleDescription(words);
      unmount();
      pruneUnsavedReviews([]);

      show(removed);
      expect(card()).not.toHaveTextContent(words);
    },
  );

  it.each([
    ["zh-TW", "已達字數上限 500 字"],
    ["en", "You have reached the 500-character limit"],
  ] as const)("[04-02-S480] 裁定與處置理由最多 500 字 (%s)", async (language, limit) => {
    await changeInterfaceLanguage(language);
    show(removed);
    const box = item(1).getByRole("textbox");
    fireEvent.change(box, { target: { value: "字".repeat(500) } });
    expect(item(1).getByText(limit)).toBeVisible();
    await userEvent.type(box, "再");

    expect(box).toHaveValue("字".repeat(500));
    expect(getReview(REVIEW_KEY)?.rulings.made[1]?.reason).toHaveLength(500);
    expect(item(0).queryByText(limit)).toBeNull();
  });

  it("two labels of the same name in different branches: each choice and each item has its whole path", () => {
    const branch = (id: string) => ({
      ...{ id, name: id, color: null },
      children: [{ id: `${id}-other`, name: "其他", color: null, children: [] }],
    });
    const output = {
      ...MULTI,
      settings: { ...MULTI.settings, label_options: [branch("人物"), branch("地點")] },
    };
    show({
      outputTypes: [output],
      answers: [reviewed(output, { paths: [["人物", "人物-other"]] })],
      arbitration: {
        items: [
          dispute(output, sideWith({ paths: [["人物", "人物-other"]] }), ABSENT),
          dispute(output, ABSENT, sideWith({ paths: [["地點", "地點-other"]] })),
        ],
        agreedRelations: [],
      },
    });

    expect(item(0).getByRole("button", { name: "A · 標記員：人物 › 其他" })).toBeVisible();
    expect(item(1).getByRole("button", { name: "B · 審核員：地點 › 其他" })).toBeVisible();
    expect(names()).toEqual([`${MULTI.name} · 人物 › 其他`, `${MULTI.name} · 地點 › 其他`]);
    expect(within(card()).getByTestId("ws-arbitration-agreed")).toHaveTextContent("人物 › 其他");
  });

  it("a label with a long path has it under the pointer", () => {
    show({
      outputTypes: [MULTI],
      answers: [reviewed(MULTI, { paths: [["emotion", "joy"]] })],
      arbitration: {
        items: [dispute(MULTI, sideWith({ paths: [["emotion", "joy"]] }), ABSENT)],
        agreedRelations: [],
      },
    });

    expect(within(items()[0] ?? document.body).getAllByTitle("emotion › joy")).toHaveLength(2);
  });
});

describe("what cannot be read", () => {
  it("is said, and not left out: an item of an output type that is not on the screen", () => {
    const [first, second] = REMOVED_ONE.items;
    if (first === undefined || second === undefined) throw new Error("no items");
    const other = { ...second, outputType: "CANARY-別的" };
    show({ ...removed, arbitration: { ...REMOVED_ONE, items: [first, other] } });

    expect(items()).toHaveLength(1);
    expect(within(card()).getByRole("alert")).toHaveTextContent("任務設定不完整");
  });
});

describe("選擇", () => {
  it("one choice for an item; another press changes it, and what is written stays", async () => {
    show(removed);
    await choose(0, "a");
    await userEvent.type(item(0).getByRole("textbox"), "CANARY-理由");
    await choose(0, "reject");

    expect(item(0).getByRole("button", { pressed: true })).toHaveTextContent("兩者皆非");
    expect(item(0).getByRole("textbox")).toHaveValue("CANARY-理由");
    expect(item(1).queryByRole("button", { pressed: true })).toBeNull();
    expect(getReview(REVIEW_KEY)?.rulings.made[0]).toEqual({
      choice: "neither",
      reason: "CANARY-理由",
    });
  });
});

describe("選了就看得到會不列入的關係", () => {
  it.each([
    [
      "zh-TW",
      "用到這些實體的 1 筆關係會一起不進最終答案：左心耳→位於→左心房",
      "關係識別一併記為無法判定，共用實體辨識的理由。",
    ],
    [
      "en",
      "Relations that will also leave the final answer because they use these entities: 1 (左心耳→位於→左心房)",
      "關係識別 is marked undecidable too and shares the reason given for 實體辨識.",
    ],
  ] as const)("%s", async (language, one, all) => {
    await changeInterfaceLanguage(language);
    const { unmount } = show(removed);
    expect(leaving()).toEqual([]);
    await choose(0, "b");
    await choose(1, "a");
    expect(leaving().map(({ textContent }) => textContent)).toEqual([one]);
    expect(leaving()[0]?.closest("[role=status]")).not.toBeNull();
    await choose(0, "a");
    expect(leaving()).toEqual([]);
    await choose(0, "b");
    await choose(0, "reject");
    expect(leaving()).toEqual([]);
    unmount();
    pruneUnsavedReviews([]);

    show(undecided);
    await choose(0, "b");
    expect(leaving().map(({ textContent }) => textContent)).toEqual([all]);
    await choose(0, "reject");
    expect(leaving()).toEqual([]);
  });
});
