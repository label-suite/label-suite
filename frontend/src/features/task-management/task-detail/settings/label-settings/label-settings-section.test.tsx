/** The label settings section's card (ui-design §元件樹 LabelSettingsSection). */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { TASK_ID, taskData } from "../../task-detail-fixtures.test-helper";
import { SettingsContext } from "../settings-context";
import { settingsEditKey } from "../settings-edit-store";
import { settingsData } from "../settings-fixtures.test-helper";
import { LabelSettingsSection } from "./label-settings-section";

describe("LabelSettingsSection", () => {
  it("draws the view in the label settings card with 編輯", () => {
    render(
      <SettingsContext
        value={{
          task: taskData(),
          detail: settingsData(),
          options: OPTIONS_ZH,
          editKey: settingsEditKey("tab-1", TASK_ID),
          guardLeave: vi.fn(),
          onAccessLoss: vi.fn(),
          notify: vi.fn(),
        }}
      >
        <LabelSettingsSection />
      </SettingsContext>,
    );

    const card = screen.getByRole("tabpanel");
    expect(within(card).getByRole("heading", { level: 2, name: "標記設定" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "編輯標記設定" })).toBeInTheDocument();
    expect(within(card).getAllByTestId("settings-row")).toHaveLength(4);
  });
});
