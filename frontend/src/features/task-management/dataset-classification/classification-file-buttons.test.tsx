/** One button per file (ui-design §第二步與任務詳情共用 第 3 條; spec 「每個檔案都完成才算完成」). */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { ClassificationFileButtons } from "./classification-file-buttons";
import { checkClassification } from "./classification-problems";
import { BLANK_CLASSIFICATION } from "./classification-state";
import { classified, fileOf, reviewed, rolesOf } from "./classification.test-helper";

const A = fileOf("a", "a.json", ["text", "note"]);
const B = fileOf("b", "b.json", ["text", "note"]);
const DONE = reviewed(
  classified(BLANK_CLASSIFICATION, "a", { text: "public", note: "other" }),
  "a",
);

function Buttons({ state = DONE, roles = rolesOf({}) }) {
  const [selected, setSelected] = useState("a");
  const { files } = checkClassification({
    files: [A, B],
    state,
    roles,
    basisMaxLength: 500,
  });
  return <ClassificationFileButtons files={files} selectedId={selected} onSelect={setSelected} />;
}

describe("ClassificationFileButtons", () => {
  it("[03-02-S246] 每個檔案都要完成: the second file's button says what it lacks", () => {
    render(<Buttons />);

    const group = screen.getByRole("group", { name: "資料集" });
    const [first, second] = within(group).getAllByRole("button");
    expect(first).toHaveAccessibleName("a.json 2 欄都已分類・審查完成");
    expect(first).toHaveAttribute("data-complete", "true");
    expect(second).toHaveAccessibleName("b.json 2 欄未分類・審查未完成");
    expect(second).toHaveAttribute("data-complete", "false");
  });

  it("keeps the focus on the button that chose the file", async () => {
    const user = userEvent.setup();
    render(<Buttons />);
    expect(screen.getByRole("button", { name: /a\.json/ })).toHaveAttribute("aria-pressed", "true");

    await user.tab();
    await user.tab();
    await user.keyboard("{Enter}");

    const second = screen.getByRole("button", { name: /b\.json/ });
    expect(second).toHaveAttribute("aria-pressed", "true");
    expect(second).toHaveFocus();
    expect(screen.getByRole("button", { name: /a\.json/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("says the classification has a problem when a role contradicts it (N1)", () => {
    render(<Buttons roles={rolesOf({ note: "evidence" })} />);

    expect(screen.getByRole("button", { name: /a\.json/ })).toHaveTextContent(
      "分類有問題・審查完成",
    );
  });

  it("writes English, one column in the singular", async () => {
    await act(() => i18n.changeLanguage("en"));
    try {
      render(<Buttons state={classified(DONE, "b", { text: "public" })} />);
      expect(screen.getByRole("button", { name: /a\.json/ })).toHaveTextContent(
        "All 2 columns classified · Review complete",
      );
      expect(screen.getByRole("button", { name: /b\.json/ })).toHaveTextContent(
        "1 column not classified · Review incomplete",
      );
    } finally {
      await act(() => i18n.changeLanguage("zh-TW"));
    }
  });
});
