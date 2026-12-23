/**
 * The save's line at the card's foot and what each failure does (ui-design
 * §儲存的狀態; spec frontend-i18n 「設定分頁的儲存錯誤不顯示後端訊息」).
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import { SectionSaveError } from "./section-save-error";
import type { SaveOutcome } from "./settings-edit-store";
import { REVISION, basicInfoHandler, settingsError } from "./settings-fixtures.test-helper";
import { saveFailureEffect, useSaveTaskSettings } from "./use-task-settings";

/** Saves on each press and shows what the settings tab would: the line, or the notice's text. */
function SaveHarness() {
  const { t } = useTranslation("taskDetail");
  const { saveBasicInfo } = useSaveTaskSettings(TASK_ID);
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const save = async () => {
    const result = await saveBasicInfo({
      revision: REVISION,
      name: "任務",
      categories: ["classification"],
      inputType: "single_item",
      outputTypes: ["single_label"],
      fieldRoles: { message: "input" },
      listTitle: null,
      threadFields: null,
      acknowledgeResets: false,
    });
    if (result.ok) return;
    const effect = saveFailureEffect(result.failure);
    setOutcome(effect.kind === "line" ? effect.outcome : null);
    // The tab raises this one as an error notice; the harness shows its text.
    setNotice(effect.kind === "notDraft" ? t("settings.saveResult.notDraft") : null);
  };
  return (
    <>
      <button type="button" onClick={() => void save()}>
        save
      </button>
      <SectionSaveError outcome={outcome} />
      {notice === null ? null : <p>{notice}</p>}
    </>
  );
}

describe("SectionSaveError", () => {
  it.each<[SaveOutcome, string]>([
    ["failed", "儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。"],
    [
      "conflict",
      "這個區塊在你編輯時已經被更新，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。",
    ],
    ["tooLarge", "設定內容太大，無法儲存。請縮減內容後再按一次「儲存」。"],
  ])("says %s in one alert line", (outcome, sentence) => {
    render(<SectionSaveError outcome={outcome} />);

    expect(screen.getByRole("alert")).toHaveTextContent(sentence);
  });

  it("說檔案清單和平台上的不同", () => {
    render(<SectionSaveError outcome="filesChanged" />);

    expect(screen.getByRole("alert")).toHaveTextContent("檔案清單和平台上的不同");
  });

  it.each([null, "unknown", "unreadable"] as const)("draws nothing for %s", (outcome) => {
    render(<SectionSaveError outcome={outcome} />);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("設定分頁的儲存錯誤不顯示後端訊息: four refusals, the locale's four sentences", async () => {
    server.use(
      basicInfoHandler(
        settingsError(409, "TASK_SETTINGS_CONFLICT", "CANARY-conflict"),
        settingsError(413, "TASK_SETTINGS_REQUEST_TOO_LARGE", "CANARY-too-large"),
        settingsError(500, "INTERNAL_ERROR", "CANARY-internal"),
        settingsError(409, "TASK_NOT_DRAFT", "CANARY-not-draft"),
      ).handler,
    );
    render(
      <QueryClientProvider client={createQueryClient()}>
        <SaveHarness />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    const press = () => user.click(screen.getByRole("button", { name: "save" }));

    await press();
    expect(
      await screen.findByText(
        "這個區塊在你編輯時已經被更新，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。",
      ),
    ).toBeInTheDocument();
    await press();
    expect(
      await screen.findByText("設定內容太大，無法儲存。請縮減內容後再按一次「儲存」。"),
    ).toBeInTheDocument();
    await press();
    expect(
      await screen.findByText("儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。"),
    ).toBeInTheDocument();
    await press();
    expect(
      await screen.findByText("任務已經不是草稿，這個區塊不能再改，這次的變更沒有儲存。"),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("CANARY-");
  });

  it.each([
    ["accessLoss", { kind: "accessLoss" }],
    ["notDraft", { kind: "notDraft" }],
    ["resetUnconfirmed", { kind: "resetUnconfirmed" }],
    ["invalid", { kind: "invalid", errors: [] }],
  ] as const)("maps %s to its own effect", (kind, expected) => {
    expect(saveFailureEffect({ kind, errors: [] })).toEqual(expected);
  });
});
