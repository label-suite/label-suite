/**
 * The sentence about a single annotator while the sampling settings are edited
 * and viewed (spec task-settings 「抽樣設定的編輯」「抽樣設定的檢視」; ui-design
 * §什麼時候出現, §焦點、鍵盤與聽到的內容; design D5).
 */
import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { taskData } from "../../task-detail-fixtures.test-helper";
import { renderSection } from "../section-harness.test-helper";
import { pruneSettingsEdits } from "../settings-edit-store";
import { settingsData } from "../settings-fixtures.test-helper";
import { SamplingSection } from "./sampling-section";

const LANGUAGES = [
  {
    language: "zh-TW",
    edit: "編輯抽樣設定",
    save: "儲存",
    field: "最少標記者數",
    note: "只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。",
    error: "最少標記者數需 >= 1。",
  },
  {
    language: "en",
    edit: "Edit Sampling settings",
    save: "Save",
    field: "Minimum annotators",
    note: "With only 1 annotator, agreement between annotators (IAA) can't be computed.",
    error: "Minimum annotators must be >= 1.",
  },
] as const;

/** Settings with `minAnnotators` stored, for a task with `outputTypes`. */
function stored(minAnnotators: number, outputTypes?: string[]) {
  const base = settingsData(outputTypes === undefined ? {} : { outputTypes });
  return { ...base, sampling: { ...base.sampling, minAnnotators } };
}

afterEach(async () => {
  pruneSettingsEdits([]);
  await i18n.changeLanguage("zh-TW");
});

describe.each(LANGUAGES)("in $language", ({ language, edit, save, field, note, error }) => {
  beforeEach(() => i18n.changeLanguage(language));

  /** Opens the editor of a task that stores `minAnnotators`. */
  async function openEditor(minAnnotators: number, outputTypes?: string[]) {
    const { user } = renderSection(<SamplingSection />, stored(minAnnotators, outputTypes));
    await user.click(screen.getByRole("button", { name: edit }));
    return { user, input: screen.getByLabelText(field), status: screen.getByRole("status") };
  }

  it("[03-03-S449] 編輯時填 1 出現說明: from 2 to 1, heard and not an error", async () => {
    const { user, input, status } = await openEditor(2);
    expect(status).toBeEmptyDOMElement();
    expect(input).not.toHaveAttribute("aria-describedby");

    await user.clear(input);
    await user.type(input, "1");

    expect(within(status).getByText(note)).toBeInTheDocument();
    expect(screen.getByRole("status")).toBe(status);
    expect(input).toHaveAccessibleDescription(note);
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveFocus();
  });

  it("[03-03-S449] 編輯時填 1 出現說明: from 1 to 2 it goes away", async () => {
    const { user, input, status } = await openEditor(1);
    expect(status).toHaveTextContent(note);

    await user.clear(input);
    expect(status).toBeEmptyDOMElement();
    await user.type(input, "2");

    expect(screen.queryByText(note)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBe(status);
    expect(input).not.toHaveAttribute("aria-describedby");
  });

  it("counts 1 with spaces around it, and never shows beside the error", async () => {
    const { user, input, status } = await openEditor(2);
    await user.clear(input);
    await user.type(input, " 1 ");
    expect(status).toHaveTextContent(note);

    for (const typed of ["0", "1.5", "11"]) {
      await user.clear(input);
      await user.type(input, typed);
      expect(status).toBeEmptyDOMElement();
    }

    await user.clear(input);
    await user.click(screen.getByRole("button", { name: save }));
    expect(input).toHaveAccessibleDescription(error);
    expect(status).toBeEmptyDOMElement();

    await user.type(input, "1");
    expect(screen.queryByText(error)).not.toBeInTheDocument();
    expect(input).toHaveAccessibleDescription(note);
  });

  it("shows for a task with free text alone too", async () => {
    const { status } = await openEditor(1, ["free_text"]);

    expect(status).toHaveTextContent(note);
  });

  it.each([
    ["a project leader", taskData()],
    ["a reviewer", taskData({ roles: ["reviewer"] })],
  ])("[03-03-S450] 檢視時存著 1 才有說明: %s reads it as plain text", (_name, task) => {
    renderSection(<SamplingSection />, stored(1), task);

    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
