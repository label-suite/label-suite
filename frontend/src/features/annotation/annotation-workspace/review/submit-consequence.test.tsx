/**
 * The sentence beside 「送出審核」 (spec 04-02 §送出前的後果提示): what sending now
 * would do, said before anything is pressed. The rule behind it is held to the
 * platform's in `review-check.test.ts`.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { FREE_TEXT, SINGLE } from "../answering/answering-fixtures.test-helper";
import { renderCard } from "../answering/answer-harness.test-helper";
import { ReviewActions } from "./review-actions";
import { ReviewCards } from "./review-cards";
import { REVIEW_KEY, openUnit, type UnitOptions } from "./review-harness.test-helper";
import { reviewed } from "./review-unit-data.test-helper";
import { draftFailed, pruneUnsavedReviews, rememberDraft } from "./unsaved-reviews";

const TYPES = [SINGLE, FREE_TEXT];
const DISPUTED = "送出後進入爭議池，待仲裁定案";
const FINALIZED = "送出後即定稿，成為最終答案";

beforeEach(() => {
  pruneUnsavedReviews([]);
});

function show(runType: "dry_run" | "official_run" = "official_run", options: UnitOptions = {}) {
  const outputs = [
    reviewed(SINGLE, { paths: [["negative"]] }),
    reviewed(FREE_TEXT, { text: "CANARY-原來的回答" }),
  ];
  openUnit(TYPES, outputs, options);
  return render(
    <>
      <ReviewCards
        reviewKey={REVIEW_KEY}
        outputTypes={TYPES}
        itemNames={[]}
        isDryRun={runType === "dry_run"}
        notify={vi.fn()}
        onReasonDone={vi.fn()}
      />
      <ReviewActions reviewKey={REVIEW_KEY} runType={runType} onSubmit={vi.fn()} />
    </>,
  );
}

const card = (index: number) => screen.getAllByTestId("ws-review-card")[index] ?? document.body;
const press = (name: string, index = 0) =>
  userEvent.click(within(card(index)).getByRole("button", { name }));
const consequence = () => screen.getByTestId("ws-review-submit-consequence").textContent;
const submit = () => screen.getByRole("button", { name: "送出審核" });

describe("後果提示", () => {
  it("[04-02-S190] 後果提示：尚未決策, left of the button, which is described by it", async () => {
    show();

    expect(consequence()).toBe("尚未選擇決策");
    expect(submit()).toHaveAccessibleDescription("尚未選擇決策");
    expect(submit().previousElementSibling).toHaveTextContent("尚未選擇決策");
    await press("通過");
    expect(consequence()).toBe("尚未選擇決策");
  });

  it("[04-02-S191] 後果提示：全部通過", async () => {
    show();
    await press("通過");
    await press("通過", 1);

    expect(consequence()).toBe(FINALIZED);
  });

  it("[04-02-S192] 後果提示：試標加註", async () => {
    show("dry_run");
    await press("通過");
    await press("通過", 1);

    expect(consequence()).toBe(`${FINALIZED}（試標不產生最終答案，僅計入一致性統計）`);
  });

  it("[04-02-S193] 後果提示：選了修正", async () => {
    show();
    await press("通過");
    await press("修正", 1);

    expect(consequence()).toBe(DISPUTED);
  });

  it("[04-02-S194] 修正與無法裁決同一句", async () => {
    show();
    await press("修正");
    const modified = consequence();
    await press("無法裁決");

    expect(modified).toBe(DISPUTED);
    expect(consequence()).toBe(modified);
  });

  it("[04-02-S195] 決策值與答案值的字面分開", () => {
    const { unmount } = show();
    const row = screen.getAllByTestId("ws-decision-row")[0] ?? document.body;
    expect(within(row).getByRole("button", { name: "無法裁決" })).toBeVisible();
    expect(row).not.toHaveTextContent("無法判定");
    unmount();
    const { container } = renderCard([{ ...SINGLE, allowsBypass: true }]);

    expect(screen.getByRole("button", { name: "無法判定 (Bypass)" })).toBeVisible();
    expect(container).not.toHaveTextContent("無法裁決");
  });

  it("[04-02-S196] 後果提示：改了答案再按通過, and the first one again once it is changed back", async () => {
    show();
    await press("通過", 1);
    await press("positive");
    await press("通過");
    expect(consequence()).toBe(DISPUTED);
    await press("negative");
    await press("通過");

    expect(consequence()).toBe(FINALIZED);
  });

  it("[04-02-S197] 爭議池那一句優先", async () => {
    show();
    await press("修正");

    expect(consequence()).toBe(DISPUTED);
  });

  it("[04-02-S199] 後果提示即時更新", async () => {
    show();
    await press("通過");
    await press("通過", 1);
    expect(consequence()).toBe(FINALIZED);
    await press("修正", 1);

    expect(consequence()).toBe(DISPUTED);
  });

  it("is said in English, and a change of it is not read out", async () => {
    show("dry_run");
    await changeInterfaceLanguage("en");
    expect(consequence()).toBe("No decision selected yet");
    await press("Approve");
    await press("Approve", 1);
    expect(consequence()).toBe(
      "Submitting finalizes this item as the final answer (a dry run produces no final answer — it only counts toward agreement statistics)",
    );
    await press("Modify");

    expect(consequence()).toBe("Submitting sends this item to the dispute pool for arbitration");
    expect(screen.getByRole("button", { name: "Submit review" })).toBeVisible();
    expect(screen.getByTestId("ws-review-submit-consequence").closest("[role=status]")).toBeNull();
    expect(screen.getByTestId("ws-action-status")).toBeEmptyDOMElement();
  });
});

describe("操作列", () => {
  it("沒存下來時不說會自動存: the line above says it, and the consequence stays", async () => {
    show();
    await press("通過");
    const sent = rememberDraft(REVIEW_KEY);
    if (sent !== null) draftFailed(REVIEW_KEY, sent);

    const row = await screen.findByTestId("ws-action-note");
    expect(row).toHaveTextContent("剛才的決策沒有存下來，重新整理會不見。");
    expect(screen.getByTestId("ws-action-row")).not.toHaveTextContent("自動");
    expect(consequence()).toBe("尚未選擇決策");
    expect(submit()).toHaveAccessibleDescription(
      "尚未選擇決策 剛才的決策沒有存下來，重新整理會不見。",
    );
  });

  it("goes with the button: a unit that can only be read has neither", () => {
    show("official_run", { branch: "finalized", state: "finalized", draft: null });

    expect(screen.queryByTestId("ws-review-submit-consequence")).toBeNull();
    expect(screen.queryByRole("button", { name: "送出審核" })).toBeNull();
  });
});
