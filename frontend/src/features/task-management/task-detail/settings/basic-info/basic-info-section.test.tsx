/**
 * The basics section's card (ui-design §元件樹 BasicInfoSection): the view
 * under the title row with its 「編輯」 entry.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { TASK_ID, taskData } from "../../task-detail-fixtures.test-helper";
import { SettingsContext } from "../settings-context";
import { settingsEditKey } from "../settings-edit-store";
import { settingsData } from "../settings-fixtures.test-helper";
import { BasicInfoSection } from "./basic-info-section";

function renderSection(task: TaskDetailData = taskData()) {
  render(
    <SettingsContext
      value={{
        task,
        detail: settingsData(),
        options: OPTIONS_ZH,
        editKey: settingsEditKey("tab-1", TASK_ID),
        guardLeave: vi.fn(),
        onAccessLoss: vi.fn(),
        notify: vi.fn(),
      }}
    >
      <BasicInfoSection />
    </SettingsContext>,
  );
}

describe("BasicInfoSection", () => {
  it("draws the view in the basics card with 編輯", () => {
    renderSection();

    const card = screen.getByRole("tabpanel");
    expect(within(card).getByRole("heading", { level: 2, name: "基本資料" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "編輯基本資料" })).toBeInTheDocument();
    expect(within(card).getAllByTestId("settings-row")).toHaveLength(6);
  });

  it("disables 編輯 once the task left its draft", () => {
    renderSection(taskData({ status: "official_run_in_progress" }));

    expect(screen.getByRole("button", { name: "編輯基本資料" })).toHaveAccessibleDescription(
      "任務已離開草稿狀態",
    );
  });
});
