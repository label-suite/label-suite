/** The counts and the two actions on a whole file (ui-design §版面與控制項對照「統計列」). */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { BLANK_CLASSIFICATION, type ClassificationState } from "./classification-state";
import { ClassificationSummary, type ClassificationSummaryProps } from "./classification-summary";
import { checkOf, classified, fileOf } from "./classification.test-helper";

const FILE = fileOf("a", "a.json", ["text", "note", "gold", "label", "split"]);
const ALL = classified(BLANK_CLASSIFICATION, "a", {
  text: "public",
  note: "other",
  gold: "answer",
  label: "answer",
  split: "split",
});

function setup(state: ClassificationState, props: Partial<ClassificationSummaryProps> = {}) {
  const onMarkRest = vi.fn();
  const onApply = vi.fn();
  render(
    <ClassificationSummary
      check={checkOf(FILE, state)}
      restCount={0}
      onMarkRest={onMarkRest}
      showApply
      onApply={onApply}
      {...props}
    />,
  );
  return { onMarkRest, onApply };
}

const rest = () => screen.getByRole("button", { name: "其餘都標成「個資或其他」" });
const apply = () => screen.queryByRole("button", { name: "把這份分類套用到其他檔案" });

describe("ClassificationSummary", () => {
  it("counts each kind and the columns without one", () => {
    setup(ALL);

    expect(screen.getByTestId("classification-counts")).toHaveTextContent(
      "可公開 1・標準答案 2・資料切分 1・個資或其他 1・未分類 0",
    );
  });

  it("writes every number bold, a zero of the unclassified ones too", () => {
    setup(ALL);

    const numbers = Array.from(
      screen.getByTestId("classification-counts").querySelectorAll(".font-semibold"),
      (each) => each.textContent,
    );
    expect(numbers).toEqual(["1", "2", "1", "1", "0"]);
  });

  it("writes a thousand with a comma", () => {
    const wide = fileOf(
      "w",
      "wide.json",
      Array.from({ length: 1000 }, (_, i) => `c${String(i)}`),
    );
    setup(BLANK_CLASSIFICATION, { check: checkOf(wide, BLANK_CLASSIFICATION) });

    expect(screen.getByTestId("classification-counts")).toHaveTextContent("未分類 1,000");
  });

  it("[03-02-S257] 沒分類完不能套用到其他檔案: the button is there and does nothing", async () => {
    const { onApply } = setup(classified(BLANK_CLASSIFICATION, "a", { text: "public" }));

    expect(apply()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(rest());
    const button = apply();
    if (button !== null) await userEvent.click(button);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("applies once every column is classified", async () => {
    const { onApply } = setup(ALL);

    const button = apply();
    expect(button).not.toHaveAttribute("aria-disabled");
    if (button !== null) await userEvent.click(button);
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("只有一個檔案時不出現套用: no such button", () => {
    setup(ALL, { showApply: false });

    expect(apply()).toBeNull();
    expect(rest()).toBeInTheDocument();
  });

  it("marks the rest only while there is a column to mark, and keeps the focus", async () => {
    const { onMarkRest } = setup(BLANK_CLASSIFICATION, { restCount: 2 });
    await userEvent.click(rest());
    expect(onMarkRest).toHaveBeenCalledTimes(1);
    expect(rest()).toHaveFocus();
  });

  it("can be reached but not used when nothing is left to mark", async () => {
    const { onMarkRest } = setup(ALL);

    expect(rest()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(rest());
    expect(onMarkRest).not.toHaveBeenCalled();
    expect(rest()).toHaveFocus();
  });
});
