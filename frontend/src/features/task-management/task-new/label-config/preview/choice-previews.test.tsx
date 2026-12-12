/**
 * The single label and multi-label previews, and redrawing only the preview
 * whose settings changed (spec task-label-config 「單一標籤與多標籤預覽」
 * 「預覽隨設定更新且只刷新那一塊」).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { chosenOf, defaultValues, previewRecord } from "../label-config.test-helper";
import type { OutputSettingsValue } from "../output-config";
import { LabelPreviewPanel } from "./label-preview-panel";

const RECORD = previewRecord({ text: "原文內容" }, { text: "input" });

function panel(keys: string[], values: Record<string, OutputSettingsValue> = defaultValues(keys)) {
  return (
    <LabelPreviewPanel
      chosen={chosenOf(keys, values)}
      record={RECORD}
      inputFieldCount={1}
      locale="zh-TW"
    />
  );
}

describe("SingleLabelPreview", () => {
  it("單一標籤只能選一個: choosing one clears the other, and pressing it again clears it", async () => {
    const user = userEvent.setup();
    render(panel(["single_label"]));
    const positive = screen.getByRole("button", { name: "positive" });
    const neutral = screen.getByRole("button", { name: "neutral" });

    await user.click(positive);
    expect(positive).toHaveAttribute("aria-pressed", "true");
    await user.click(neutral);
    expect(positive).toHaveAttribute("aria-pressed", "false");
    expect(neutral).toHaveAttribute("aria-pressed", "true");
    await user.click(neutral);
    expect(screen.queryAllByRole("button", { pressed: true })).toEqual([]);
  });

  it("[03-02-S81] changes only the pressed preview, not the input text or the slider", async () => {
    const user = userEvent.setup();
    render(panel(["single_label", "single_dimension"]));
    const slider = screen.getByRole("slider", { name: "score" });
    const before = (slider as HTMLInputElement).value;

    await user.click(screen.getByRole("button", { name: "positive" }));

    expect(screen.getByRole("button", { name: "positive" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("原文內容")).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "score" })).toHaveValue(before);
  });

  it("改設定預覽立刻更新: a new label shows at once, and the trial choice is not written to settings", async () => {
    const user = userEvent.setup();
    const values = defaultValues(["single_label"]);
    const { rerender } = render(panel(["single_label"], values));
    await user.click(screen.getByRole("button", { name: "positive" }));

    const options = values.single_label?.label_options;
    const list: unknown[] = Array.isArray(options) ? options : [];
    const added = {
      single_label: {
        ...values.single_label,
        label_options: [...list, { name: "mixed", color: "#6366F1" }],
      },
    };
    rerender(panel(["single_label"], added));

    expect(screen.getByRole("button", { name: "mixed" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "positive" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(Object.keys(added.single_label)).toEqual(["label_options", "allow_bypass"]);
  });
});

describe("MultiLabelPreview", () => {
  function withLimit(limit: number) {
    const values = defaultValues(["multi_label"]);
    return panel(["multi_label"], {
      multi_label: { ...values.multi_label, max_selections: limit },
    });
  }

  it("ticks several one-level options with no limit at 0", async () => {
    const user = userEvent.setup();
    render(withLimit(0));

    await user.click(screen.getByRole("checkbox", { name: "emotion" }));
    await user.click(screen.getByRole("checkbox", { name: "surprise" }));

    expect(screen.getByRole("checkbox", { name: "emotion" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "surprise" })).toBeChecked();
  });

  it("多標籤勾到上限後其餘停用: at the limit the others are disabled, and come back when one is unticked", async () => {
    const user = userEvent.setup();
    render(withLimit(1));

    await user.click(screen.getByRole("checkbox", { name: "emotion" }));
    expect(screen.getByRole("checkbox", { name: "surprise" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "emotion" }));
    expect(screen.getByRole("checkbox", { name: "surprise" })).toBeEnabled();
  });
});
