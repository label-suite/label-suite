/**
 * What a reviewer sees of the review he sent while its unit is in dispute (spec
 * 04-02 §當事審核員重入爭議單位; annotation-review-submission ui-design §自己送出的
 * 審核).
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OwnReviewOutputData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { FREE_TEXT, MULTI, SINGLE } from "../answering/answering-fixtures.test-helper";
import { settled } from "./arbitration/arbitration-fixtures.test-helper";
import { ReviewActions } from "./review-actions";
import { REVIEW_KEY, openUnit, type UnitOptions } from "./review-harness.test-helper";
import { ReviewUnit } from "./review-unit";
import { reviewed } from "./review-unit-data.test-helper";
import { getReview, pruneUnsavedReviews, refreshReview } from "./unsaved-reviews";

const TYPES = [SINGLE, MULTI, FREE_TEXT];
const ANSWERS = [
  reviewed(SINGLE, { paths: [["negative"]] }),
  reviewed(MULTI, { paths: [["surprise"]] }),
  reviewed(FREE_TEXT, { text: "CANARY-原來的回答" }),
];
const own = (
  outputType: string,
  decision: OwnReviewOutputData["decision"],
  value: OwnReviewOutputData["value"],
  reason = "",
): OwnReviewOutputData => ({
  outputType,
  decision,
  value,
  reason,
  bypassed: false,
  bypassReason: "",
});
const OWN = [
  own(SINGLE.key, "modify", { paths: [["positive"]] }, "CANARY-語氣是反諷"),
  // Approved with another answer than the annotator's.
  own(MULTI.key, "accept", { paths: [["emotion", "joy"]] }),
  own(FREE_TEXT.key, "bypass", { text: "CANARY-原來的回答" }),
];

beforeEach(() => {
  pruneUnsavedReviews([]);
});
afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

function show(options: UnitOptions = {}) {
  openUnit(TYPES, ANSWERS, {
    branch: "own_dispute",
    state: "disputed",
    draft: null,
    reviewRevision: "1",
    review: { outputs: OWN },
    ...options,
  });
  return render(
    <>
      <ReviewUnit
        unit={{ kind: "ready", key: REVIEW_KEY }}
        outputTypes={TYPES}
        itemNames={[]}
        runType="official_run"
        roundNo={null}
        sheetSide="right"
        notify={vi.fn()}
        onReasonDone={() => undefined}
      />
      <ReviewActions reviewKey={REVIEW_KEY} runType="official_run" onSubmit={vi.fn()} />
    </>,
  );
}

const card = () => screen.getByTestId("ws-review-submitted-card");
const lines = (part: string) =>
  within(within(card()).getByTestId(part))
    .getAllByTestId("ws-result-value")
    .map(({ textContent }) => textContent);
const change = () => userEvent.click(within(card()).getByRole("button", { name: "修改我的審核" }));

describe("自己送出的審核", () => {
  it("[04-02-S243] 當事人看到唯讀摘要: with 「修改我的審核」 and without a way to send", () => {
    show();

    expect(screen.getByRole("region", { name: "你已送出此單位的審核決策" })).toBe(card());
    expect(card()).toHaveTextContent(
      "你的審核有修正、無法裁決或改過答案的項目，這個單位已進入爭議中。以下是你送出的決策與修正內容，唯讀顯示。",
    );
    expect(
      within(card())
        .getAllByRole("button")
        .map(({ textContent }) => textContent),
    ).toEqual(["修改我的審核"]);
    expect(within(card()).queryByRole("textbox")).toBeNull();
    expect(screen.queryByTestId("ws-review-card")).toBeNull();
    expect(screen.queryByRole("button", { name: "送出審核" })).toBeNull();
    expect(screen.queryByTestId("ws-review-submit-consequence")).toBeNull();
    expect(screen.queryByTestId("ws-readonly-answers")).toBeNull();
  });

  it("只有「修正」寫修正值: beside the decision, and the annotator's answer stays his", () => {
    show();

    expect(lines("ws-review-submitted-original")[0]).toBe("單一標籤：negative");
    const [single, multi, text] = lines("ws-review-submitted-decision");
    expect(single).toBe("單一標籤：修正（修正值：positive）");
    expect(multi).toBe(`${MULTI.name}：通過`);
    expect(text).toBe(`${FREE_TEXT.name}：無法裁決`);
  });

  it("the reason of each decision that takes one; 未填寫理由 where he gave none", () => {
    show();

    const reasons = within(card()).getByTestId("ws-review-submitted-reason");
    expect(within(reasons).getByTestId("ws-result-label")).toHaveTextContent("理由（選填）：");
    expect(lines("ws-review-submitted-reason")).toEqual([
      "單一標籤：CANARY-語氣是反諷",
      `${FREE_TEXT.name}：未填寫理由`,
    ]);
  });

  it("a corrected text is whole, in its own lines", () => {
    show({
      review: {
        outputs: [
          own(SINGLE.key, "accept", { paths: [["negative"]] }),
          own(MULTI.key, "accept", { paths: [["surprise"]] }),
          own(FREE_TEXT.key, "modify", { text: "CANARY-第一行\nCANARY-第二行" }),
        ],
      },
    });

    expect(lines("ws-review-submitted-decision")[2]).toBe(
      `${FREE_TEXT.name}：修正修正值：CANARY-第一行\nCANARY-第二行`,
    );
  });

  it("in English", async () => {
    await changeInterfaceLanguage("en");
    show();

    expect(card()).toHaveTextContent("You already submitted a decision on this unit");
    expect(card()).toHaveTextContent("Your decision:");
    expect(lines("ws-review-submitted-decision")[0]).toContain("(Corrected value: positive)");
    expect(card()).toHaveTextContent("No reason given");
    expect(within(card()).getByRole("button", { name: "Edit my decision" })).toBeVisible();
  });
});

describe("有仲裁票之後", () => {
  it.each([
    ["zh-TW", "這個單位已有仲裁票，無法再修改你的審核。", "單一標籤：兩者皆非，等專案負責人處置"],
    [
      "en",
      "This unit already has an arbitration vote, so you can no longer change your review.",
      "單一標籤: Neither, awaiting the project leader",
    ],
  ] as const)("[04-02-S365] 有仲裁票後改判入口顯示原因 (%s)", async (language, reason, result) => {
    await changeInterfaceLanguage(language);
    show({
      reviewRevision: null,
      ruling: {
        pendingCount: 1,
        items: [settled(SINGLE, { isWhole: true, outcome: "pending" })],
      },
    });

    expect(within(card()).queryByRole("button")).toBeNull();
    const frozen = within(card()).getByText(reason);
    const row = within(card()).getByTestId("ws-arbitration-awaiting");
    expect(row).toHaveTextContent(result);
    expect(frozen.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("comes while he changes it: the card with the reason, and the focus on its title", async () => {
    show();
    await change();
    const unit = getReview(REVIEW_KEY)?.unit;
    if (unit === undefined) throw new Error("not open");
    act(() => {
      refreshReview(REVIEW_KEY, {
        ...unit,
        ruling: {
          pendingCount: 1,
          items: [settled(SINGLE, { isWhole: true, outcome: "pending" })],
        },
      });
    });

    expect(screen.queryByTestId("ws-review-card")).toBeNull();
    expect(screen.queryByRole("button", { name: "送出審核" })).toBeNull();
    expect(within(card()).getByTestId("ws-review-frozen-by-vote")).toBeVisible();
    expect(within(card()).getByRole("heading", { level: 3 })).toHaveFocus();
  });
});

describe("修改我的審核", () => {
  it("the same cards with what he sent; above them the annotator's own answer", async () => {
    show();
    await change();

    const cards = screen.getAllByTestId("ws-review-card");
    expect(cards).toHaveLength(3);
    const [first, second] = cards.map((each) => within(each));
    expect(first?.getByTestId("ws-original-answer")).toHaveTextContent("negative");
    expect(first?.getByRole("button", { name: "positive", pressed: true })).toBeVisible();
    expect(first?.getByRole("button", { name: "修正", pressed: true })).toBeVisible();
    expect(first?.getByRole("textbox")).toHaveValue("CANARY-語氣是反諷");
    expect(second?.getByRole("button", { name: "通過", pressed: true })).toBeVisible();
    expect(screen.queryByTestId("ws-review-submitted-card")).toBeNull();
    // What he sent still leads into the dispute, and that is said by what is decided now.
    expect(screen.getByTestId("ws-review-submit-consequence")).toHaveTextContent(
      "送出後進入爭議池，待仲裁定案",
    );
    expect(cards[0]).toHaveFocus();
    const cancel = screen.getByRole("button", { name: "取消，維持原決策" });
    expect(
      (cards[2]?.compareDocumentPosition(cancel) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("取消: back to what he sent, and the focus to the button he came from", async () => {
    show();
    await change();
    await userEvent.click(
      within(screen.getAllByTestId("ws-review-card")[0] ?? document.body).getByRole("button", {
        name: "通過",
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "取消，維持原決策" }));

    expect(lines("ws-review-submitted-decision")[0]).toBe("單一標籤：修正（修正值：positive）");
    expect(within(card()).getByRole("button", { name: "修改我的審核" })).toHaveFocus();
    await change();
    expect(
      within(screen.getAllByTestId("ws-review-card")[0] ?? document.body).getByRole("button", {
        name: "修正",
      }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("changing back to what the annotator had, and approving all, settles it", async () => {
    show();
    await change();
    const cards = () => screen.getAllByTestId("ws-review-card");
    const press = (index: number, name: string) =>
      userEvent.click(within(cards()[index] ?? document.body).getByRole("button", { name }));
    await press(0, "negative");
    await press(0, "通過");
    act(() => undefined);
    await press(2, "通過");
    expect(getReview(REVIEW_KEY)?.edited).toMatchObject({ [MULTI.key]: true, [SINGLE.key]: false });
    expect(screen.getByTestId("ws-review-submit-consequence")).toHaveTextContent("爭議池");
  });
});
