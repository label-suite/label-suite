/** The dataset in the basics editor (ui-design W2, U2; spec task-settings 「資料集在編輯狀態不顯示檔案」). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DatasetSummaryField } from "./dataset-summary-field";

describe("DatasetSummaryField", () => {
  it("is a required group with a dash and the sentence, and nothing to press", () => {
    const { container } = render(<DatasetSummaryField />);

    const group = screen.getByRole("group", { name: /^資料集/ });
    expect(group).toHaveTextContent("—");
    expect(group).toHaveTextContent("資料集的檔案清單、追加與移除要等資料集匯入開放後才能使用。");
    expect(container.querySelector("button, input")).toBeNull();
  });
});
