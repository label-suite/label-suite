/**
 * The 「抽樣設定」 box (ui-design §響應式與 a11y; spec task-creation
 * 「抽樣筆數沒過時下一步不能點」): the field's label, hints and validity.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { SamplingSection } from "./sampling-section";

function renderSection(raw: string, result: "ok" | "blank" | "belowOne" | "notLess") {
  const onSamplingChange = vi.fn();
  render(
    <SamplingSection
      samplingRaw={raw}
      condition={{ result, total: 100, max: 99 }}
      isolationEnabled
      onSamplingChange={onSamplingChange}
      onIsolationChange={vi.fn()}
    />,
  );
  return onSamplingChange;
}

describe("SamplingSection", () => {
  it("is a region named by its title, with a labelled number field hinting 1 to the max", () => {
    renderSection("12", "ok");

    expect(screen.getByRole("region", { name: "抽樣設定" })).toBeInTheDocument();
    const field = screen.getByRole("spinbutton", { name: "每回合抽樣筆數" });
    expect(field).toHaveAttribute("inputmode", "numeric");
    expect(field).toHaveAttribute("min", "1");
    expect(field).toHaveAttribute("max", "99");
    expect(field).toHaveAccessibleDescription(
      "每回合抽樣筆數要是 1 到 99 之間的整數（資料集共 100 筆，試標只抽其中一部分）。",
    );
    expect(field).not.toHaveAttribute("aria-invalid");
  });

  it("marks the field invalid and describes it by the message too", () => {
    renderSection("0", "belowOne");

    const field = screen.getByRole("spinbutton", { name: "每回合抽樣筆數" });
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(/每回合抽樣筆數至少要 1 筆。/);
  });

  it("hands up what is typed as typed", async () => {
    const change = renderSection("", "blank");

    await userEvent.type(screen.getByRole("spinbutton"), "7");

    expect(change).toHaveBeenLastCalledWith("7");
  });
});
