/**
 * The dimension previews (spec task-label-config 「維度預覽的滑桿與數字欄位」).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { chosenOf, defaultValues } from "../label-config.test-helper";
import type { OutputSettingsValue } from "../output-config";
import { LabelPreviewPanel } from "./label-preview-panel";

function panel(keys: string[], values: Record<string, OutputSettingsValue> = defaultValues(keys)) {
  return render(
    <LabelPreviewPanel
      chosen={chosenOf(keys, values)}
      record={null}
      inputFieldCount={1}
      locale="zh-TW"
    />,
  );
}

const slider = () => screen.getByRole("slider", { name: "score" });
const box = () => screen.getByRole("spinbutton", { name: "score 數值輸入" });

describe("DimensionPreview", () => {
  it("starts in the middle with the bounds as text", () => {
    panel(["single_dimension"]);

    expect(screen.getByText("score")).toBeInTheDocument();
    expect(slider()).toHaveValue("3");
    expect(box()).toHaveValue(3);
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  it("[03-02-S115] keeps the slider, its label and the box in step", () => {
    panel(["single_dimension"]);

    fireEvent.change(slider(), { target: { value: "4" } });

    expect(box()).toHaveValue(4);
    expect(screen.getByRole("status")).toHaveTextContent("4");
  });

  it("[03-02-S116] takes a fraction in range without snapping it to the step", async () => {
    const user = userEvent.setup();
    panel(["single_dimension"]);

    await user.clear(box());
    await user.type(box(), "3.4{Enter}");

    expect(box()).toHaveValue(3.4);
    expect(slider()).toHaveValue("3.4");
  });

  it("[03-02-S117] moves an out-of-range number to the bound on Enter", async () => {
    const user = userEvent.setup();
    panel(["single_dimension"]);

    await user.clear(box());
    await user.type(box(), "20{Enter}");

    expect(box()).toHaveValue(5);
    expect(slider()).toHaveValue("5");
  });

  it("gives each of several dimensions its own row", () => {
    panel(["multi_dimension"]);

    expect(screen.getByRole("slider", { name: "valence" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "arousal" })).toBeInTheDocument();
  });

  it("[03-02-S146] (preview half) says 請先新增維度 when there is no dimension, not a blank", () => {
    const values = defaultValues(["multi_dimension"]);
    panel(["multi_dimension"], { multi_dimension: { ...values.multi_dimension, dimensions: [] } });

    expect(screen.getByText("請先新增維度")).toBeInTheDocument();
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("titles an unnamed dimension (unnamed)", () => {
    const values = defaultValues(["single_dimension"]);
    panel(["single_dimension"], {
      single_dimension: { ...values.single_dimension, dimension_name: "" },
    });

    expect(screen.getByText("(unnamed)")).toBeInTheDocument();
  });
});

describe("RegressionSlider keyboard", () => {
  it("moves by the step on the arrow keys and to the ends on Home and End", async () => {
    const user = userEvent.setup();
    panel(["single_dimension"]);
    slider().focus();

    await user.keyboard("{ArrowRight}");
    expect(box()).toHaveValue(4);
    await user.keyboard("{Home}");
    expect(box()).toHaveValue(1);
    await user.keyboard("{End}");
    expect(box()).toHaveValue(5);
    await user.keyboard("{ArrowLeft}");
    expect(box()).toHaveValue(4);
  });
});
