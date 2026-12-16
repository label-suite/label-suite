/**
 * The dialogue section (spec 03-02 §對話串欄位; task-settings-edit design D10,
 * ui-design W4): New Task maps the columns with selects; the settings tab
 * shows the stored mapping as text while the tick can still be switched.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { DialogueDetection, DialogueState } from "./dialogue-detect";
import { DialogueFields } from "./dialogue-fields";

const DETECTION: DialogueDetection = {
  column: "turns",
  textKeys: ["utterance", "who"],
  turnIdKeys: ["seq"],
  replyKeys: [],
};

function state(declined: boolean): DialogueState {
  return {
    column: "turns",
    declined,
    mapping: { text: "utterance", speaker: "who", turnId: "seq", replyTo: null },
  };
}

function renderFields(declined: boolean, readOnlyMapping?: boolean) {
  const onEnabledChange = vi.fn();
  const onFieldChange = vi.fn();
  render(
    <DialogueFields
      dialogue={state(declined)}
      detection={DETECTION}
      onEnabledChange={onEnabledChange}
      onFieldChange={onFieldChange}
      readOnlyMapping={readOnlyMapping}
    />,
  );
  return { user: userEvent.setup(), onEnabledChange };
}

describe("DialogueFields", () => {
  it("maps the columns with selects by default", () => {
    renderFields(false);

    expect(screen.getByRole("combobox", { name: "文字欄位" })).toHaveValue("utterance");
  });

  it("shows the mapping as text with readOnlyMapping, and the tick still switches", async () => {
    const { user, onEnabledChange } = renderFields(false, true);

    expect(screen.queryByRole("combobox")).toBeNull();
    const mapping = screen.getByTestId("dialogue-mapping-text");
    expect(mapping).toHaveTextContent("utterance");
    expect(mapping).toHaveTextContent("who");
    expect(mapping).toHaveTextContent("seq");

    await user.click(screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" }));

    expect(onEnabledChange).toHaveBeenCalledWith(false);
  });

  it("folds the read-only mapping away once the tick is off", () => {
    renderFields(true, true);

    expect(screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" })).not.toBeChecked();
    expect(screen.queryByTestId("dialogue-mapping-text")).toBeNull();
  });
});
