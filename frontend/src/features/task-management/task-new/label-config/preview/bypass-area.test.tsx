/**
 * The 「無法判定」 tick of each preview (ui-design §無法判定勾選; design D8; spec
 * task-label-config 「無法判定的預覽勾選」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import {
  chosenOf,
  defaultValues,
  previewPrefillOf,
  previewRecord,
} from "../label-config.test-helper";
import type { OutputSettingsValue } from "../output-config";
import { LabelPreviewPanel } from "./label-preview-panel";
import { gapAround } from "./span-previews.test-helper";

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

function region(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

describe("BypassArea", () => {
  it("[03-02-S123] each preview ends with an unticked 無法判定 while the switch is on", () => {
    render(panel(["single_label"]));

    const tick = within(region("單一標籤")).getByRole("button", { name: "無法判定 (Bypass)" });
    expect(tick).toHaveAttribute("aria-pressed", "false");
  });

  it("[03-02-S124] ticking clears and disables that preview only; the tick stays usable", async () => {
    const user = userEvent.setup();
    render(panel(["single_label", "single_dimension"]));
    const single = region("單一標籤");
    await user.click(within(single).getByRole("button", { name: "positive" }));
    const slider = within(region("單維度")).getByRole("slider");
    slider.focus();
    await user.keyboard("{ArrowRight}");
    const value = (slider as HTMLInputElement).value;

    const tick = within(single).getByRole("button", { name: "無法判定 (Bypass)" });
    await user.click(tick);

    const area = document.getElementById(tick.getAttribute("aria-controls") ?? "");
    expect(area).toHaveAttribute("inert");
    expect(area).toHaveAttribute("aria-disabled", "true");
    expect(within(single).getByRole("button", { name: "positive", hidden: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(tick).toHaveAttribute("aria-pressed", "true");
    expect(tick).toBeEnabled();
    expect(within(region("單維度")).getByRole("slider")).toHaveValue(value);
    expect(value).not.toBe("");
  });

  it("[03-02-S125] (preview half) unticking starts the preview over as on first load", async () => {
    const user = userEvent.setup();
    render(panel(["single_label"]));
    const single = region("單一標籤");
    await user.click(within(single).getByRole("button", { name: "positive" }));
    const tick = within(single).getByRole("button", { name: "無法判定 (Bypass)" });

    await user.click(tick);
    await user.click(tick);

    expect(document.getElementById(tick.getAttribute("aria-controls") ?? "")).not.toHaveAttribute(
      "inert",
    );
    expect(within(single).getByRole("button", { name: "positive" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("[03-02-S125] (prefill half) unticking applies the prefilled preselection again", async () => {
    const user = userEvent.setup();
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["single_label"])}
        record={RECORD}
        inputFieldCount={1}
        locale="zh-TW"
        prefill={previewPrefillOf({
          single_label: { value: { shape: "label", value: "positive" } },
        })}
      />,
    );
    const positive = () =>
      within(region("單一標籤")).getByRole("button", { name: "positive", hidden: true });
    expect(positive()).toHaveAttribute("aria-pressed", "true");
    const tick = within(region("單一標籤")).getByRole("button", { name: "無法判定 (Bypass)" });

    await user.click(tick);
    expect(positive()).toHaveAttribute("aria-pressed", "false");
    await user.click(tick);

    expect(positive()).toHaveAttribute("aria-pressed", "true");
  });

  it("[03-02-S126] turning the switch off removes the tick and frees the preview", async () => {
    const user = userEvent.setup();
    const values = defaultValues(["single_label"]);
    const { rerender } = render(panel(["single_label"], values));
    await user.click(within(region("單一標籤")).getByRole("button", { name: "無法判定 (Bypass)" }));

    rerender(
      panel(["single_label"], { single_label: { ...values.single_label, allow_bypass: false } }),
    );

    expect(
      within(region("單一標籤")).queryByRole("button", { name: "無法判定 (Bypass)" }),
    ).toBeNull();
    expect(region("單一標籤").querySelector("[inert]")).toBeNull();
  });

  it("[03-02-S156] free text disables only its answer box; the instructions and input stay readable", async () => {
    const user = userEvent.setup();
    render(panel(["free_text"]));
    const box = screen.getByTestId("generation-answer-input");
    await user.type(box, "試答");

    await user.click(screen.getByRole("button", { name: "無法判定 (Bypass)" }));

    expect(screen.getByTestId("generation-answer-input")).toHaveValue("");
    expect(screen.getByTestId("generation-answer-input")).toBeDisabled();
    expect(screen.getByTestId("free-text-input-content")).toHaveTextContent("原文內容");
    expect(screen.getByTestId("free-text-input-content").closest("[inert]")).toBeNull();
  });

  it("[03-02-S130] (preview half) a new prefill version clears every tick", async () => {
    const user = userEvent.setup();
    const values = defaultValues(["single_label"]);
    const view = (version: number) => (
      <LabelPreviewPanel
        chosen={chosenOf(["single_label"], values)}
        record={RECORD}
        inputFieldCount={1}
        locale="zh-TW"
        prefill={previewPrefillOf({}, version)}
      />
    );
    const { rerender } = render(view(1));
    await user.click(screen.getByRole("button", { name: "無法判定 (Bypass)" }));

    rerender(view(2));

    expect(screen.getByRole("button", { name: "無法判定 (Bypass)" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("勾選狀態不寫進設定: the tick changes no setting", async () => {
    const user = userEvent.setup();
    const values = defaultValues(["single_label"]);
    const before = structuredClone(values);
    render(panel(["single_label"], values));

    await user.click(screen.getByRole("button", { name: "無法判定 (Bypass)" }));

    expect(values).toEqual(before);
  });

  it("puts the tick's row 12px under the preview, the tick 10px under its dashed rule", () => {
    render(panel(["single_label", "multi_label"]));

    for (const tick of screen.getAllByTestId("bypass-toggle")) {
      const row = tick.parentElement;
      expect(gapAround(row)).toEqual(["gap-3"]);
      expect(row).toHaveClass("border-t", "border-dashed", "pt-2.5", "gap-(--space-sm)");
    }
  });
});
