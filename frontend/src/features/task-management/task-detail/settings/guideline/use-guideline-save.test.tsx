/**
 * Saving the guideline (task-members-settings design D4, D14; spec
 * frontend-i18n 「三個區塊的儲存錯誤不顯示後端訊息」): one multipart request with
 * the payload and the added files; refusals sorted by code alone, never by
 * the backend's message.
 */
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sentForms } from "@/test/blob-stream";
import { server } from "@/test/msw-server";
import { heldVariables } from "@/test/mutation-variables";

import { taskData } from "../../task-detail-fixtures.test-helper";
import { renderSection } from "../section-harness.test-helper";
import { pruneSettingsEdits } from "../settings-edit-store";
import {
  REVISION,
  settingsBody,
  settingsData,
  settingsError,
  settingsUrl,
} from "../settings-fixtures.test-helper";
import { GuidelineSection } from "./guideline-section";

interface Sent {
  payload: unknown;
  annotator: string[];
  reviewer: string[];
}

const DETAIL = settingsData({
  guideline: {
    versionNo: 1,
    forceGuideline: false,
    annotator: {
      text: "舊說明",
      attachments: [
        { index: 0, fileName: "a.pdf", mediaType: "application/pdf", byteSize: 1 },
        { index: 1, fileName: "b.pdf", mediaType: "application/pdf", byteSize: 1 },
      ],
    },
    reviewer: { text: "", attachments: [] },
  },
});

const GUIDELINE_URL = settingsUrl("task-guideline");

/**
 * Answers the guideline save with `answer` and records each multipart request,
 * read from the form handed to `fetch` (see `sentForms`).
 */
function guidelineHandler(answer: () => Response): Sent[] {
  const sent: Sent[] = [];
  const sending = vi.spyOn(globalThis, "fetch");
  server.use(
    http.put(GUIDELINE_URL, async () => {
      const form = sentForms(sending.mock.calls, GUIDELINE_URL)[sent.length];
      if (form === undefined) throw new Error("a guideline save without its form");
      const payload = form.get("payload");
      const names = (key: string) =>
        form.getAll(key).map((value) => (typeof value === "string" ? value : value.name));
      sent.push({
        payload:
          typeof payload === "string" || payload === null
            ? payload
            : JSON.parse(await payload.text()),
        annotator: names("annotatorAttachments"),
        reviewer: names("reviewerAttachments"),
      });
      return answer();
    }),
  );
  return sent;
}

afterEach(() => {
  pruneSettingsEdits([]);
  vi.restoreAllMocks();
});

describe("useGuidelineSave", () => {
  it("sends the payload with the kept indexes and the added files as their own parts", async () => {
    const sent = guidelineHandler(() => HttpResponse.json(settingsBody(DETAIL)));
    const { user, notify } = renderSection(<GuidelineSection />, DETAIL);
    await user.click(screen.getByRole("button", { name: "編輯標記說明" }));
    await user.click(screen.getByRole("button", { name: "移除「a.pdf」" }));
    const input = screen
      .getByRole("region", { name: "提供給審核員" })
      .querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error("no file input");
    await user.upload(input, new File(["# r"], "review.md"));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toEqual({
      payload: {
        revision: REVISION,
        annotatorGuidelineText: "舊說明",
        reviewerGuidelineText: "",
        keptAnnotatorAttachments: [1],
        keptReviewerAttachments: [],
        forceGuideline: false,
      },
      annotator: [],
      reviewer: [expect.any(String)],
    });
    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "標記說明已更新" }));
    });
  });

  it.each(["TASK_GUIDELINE_LOCKED", "TASK_NOT_DRAFT"])(
    "ends the edit on %s with the language file's sentence, never the CANARY message",
    async (code) => {
      guidelineHandler(() => settingsError(409, code));
      const { user, notify } = renderSection(<GuidelineSection />, DETAIL);
      await user.click(screen.getByRole("button", { name: "編輯標記說明" }));
      await user.type(screen.getByLabelText("標記說明內容"), "，補充");

      await user.click(screen.getByRole("button", { name: "儲存" }));

      await waitFor(() => {
        expect(notify).toHaveBeenCalledWith(
          expect.objectContaining({
            variant: "error",
            message: "任務已經不是草稿，這個區塊不能再改，這次的變更沒有儲存。",
          }),
        );
      });
      expect(screen.getByRole("button", { name: "編輯標記說明" })).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/CANARY-/);
    },
  );

  it("keeps the edit with the stale line on TASK_SETTINGS_CONFLICT", async () => {
    guidelineHandler(() => settingsError(409, "TASK_SETTINGS_CONFLICT"));
    const { user, client } = renderSection(<GuidelineSection />, DETAIL);
    await user.click(screen.getByRole("button", { name: "編輯標記說明" }));
    await user.type(screen.getByLabelText("標記說明內容"), "，補充");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "這個區塊在你編輯時已經被更新，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。",
    );
    expect(document.body.textContent).not.toMatch(/CANARY-/);
    // Nor do the attachments stay in the cache.
    await waitFor(() => {
      expect(heldVariables(client)).toEqual([]);
    });
  });

  it("[03-03-S355] 說明超過字數時存不進去: sends nothing, focuses the text, keeps it and says the limit", async () => {
    const sent = guidelineHandler(() => HttpResponse.json(settingsBody(DETAIL)));
    const { user } = renderSection(<GuidelineSection />, DETAIL);
    await user.click(screen.getByRole("button", { name: "編輯標記說明" }));
    const text = screen.getByLabelText("審核說明內容");
    await user.click(text);
    await user.paste("x".repeat(10001));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(text).toHaveFocus();
    });
    expect(sent).toEqual([]);
    expect(text).toHaveValue("x".repeat(10001));
    expect(text).toHaveAccessibleDescription("說明最多 10000 字，目前 10001 字，請刪減後再儲存。");
  });

  it("lets the leader edit the texts while IAA waits, with the switch locked", async () => {
    const { user } = renderSection(
      <GuidelineSection />,
      DETAIL,
      taskData({ status: "waiting_iaa_confirmation" }),
    );

    await user.click(screen.getByRole("button", { name: "編輯標記說明" }));

    expect(screen.getByLabelText("標記說明內容")).not.toHaveAttribute("readonly");
    expect(screen.getByRole("switch", { name: "開始標記前強制顯示" })).toBeDisabled();
  });
});
