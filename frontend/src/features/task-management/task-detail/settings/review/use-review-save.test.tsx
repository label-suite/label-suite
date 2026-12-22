/**
 * Reading the roster and saving review settings (task-members-settings design
 * D6, D14; spec task-settings 「審核設定的編輯」「審核設定的編輯在畫面上擋下並說明
 * 空狀態與失效的人選」; ui-design U9): the roster is read on 「編輯」, the screen's
 * checks stop the send, a stale save words U9's sentence and keeps only the
 * reviewers still eligible, and the backend's message is never shown.
 */
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getGetTaskOverviewQueryKey } from "@/api/generated/label-suite";
import type {
  TaskReviewRosterData,
  TaskReviewRosterDataResponse,
} from "@/api/generated/label-suite.schemas";
import { server } from "@/test/msw-server";

import { draftOverview } from "../../overview/overview-fixtures.test-helper";
import { TASK_ID, taskData } from "../../task-detail-fixtures.test-helper";
import { renderSection } from "../section-harness.test-helper";
import { pruneSettingsEdits } from "../settings-edit-store";
import {
  settingsBody,
  settingsData,
  settingsError,
  settingsUrl,
} from "../settings-fixtures.test-helper";
import { ReviewSettingsSection } from "./review-settings-section";

const R1 = "0d9a2f7e-0000-4000-8000-000000000001";
const R2 = "0d9a2f7e-0000-4000-8000-000000000002";

function roster(
  revision: string,
  entries: { id: string; name: string; selected: boolean; arbiter: boolean }[],
): TaskReviewRosterDataResponse {
  const data: TaskReviewRosterData = {
    revision,
    eligibleReviewers: entries.map((entry) => ({
      membershipId: entry.id,
      name: entry.name,
      deletedCode: null,
      selected: entry.selected,
      arbiter: entry.arbiter,
    })),
  };
  return {
    success: true,
    code: "OK",
    message: "Success",
    data,
    timestamp: "2026-12-17T03:16:00.000Z",
    traceId: "6b2a1c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  };
}

const TWO = roster("rev-1", [
  { id: R1, name: "林美華", selected: true, arbiter: false },
  { id: R2, name: "陳大文", selected: false, arbiter: false },
]);

/** Answers the roster reads in turn (the last repeats) and the save with `save`. */
function handlers(reads: (TaskReviewRosterDataResponse | Response)[], save: () => Response) {
  const sent: unknown[] = [];
  let count = 0;
  server.use(
    http.get(settingsUrl("task-review-roster"), () => {
      const answer = reads[Math.min(count, reads.length - 1)];
      count += 1;
      return answer instanceof Response ? answer.clone() : HttpResponse.json(answer);
    }),
    http.put(settingsUrl("task-review-roster"), async ({ request }) => {
      sent.push(await request.json());
      return save();
    }),
  );
  return { sent, reads: () => count };
}

const SAVED = settingsData({ review: { reviewerCount: 2, arbiterCount: 1 } });

afterEach(() => {
  pruneSettingsEdits([]);
});

describe("useReviewSave", () => {
  it("reads the roster on 編輯 and saves the ticked reviewers in order with their arbiter flag", async () => {
    const { sent } = handlers([TWO], () => HttpResponse.json(settingsBody(SAVED)));
    const { user, notify } = renderSection(<ReviewSettingsSection />);
    await user.click(screen.getByRole("button", { name: "編輯審核設定" }));
    const reviewers = await screen.findByRole("group", { name: "審核員" });
    await user.click(within(reviewers).getByRole("checkbox", { name: "陳大文" }));
    await user.click(
      within(screen.getByRole("group", { name: "仲裁者" })).getByRole("checkbox", {
        name: "陳大文",
      }),
    );

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "審核設定已更新" }));
    });
    expect(sent).toEqual([
      {
        revision: "rev-1",
        reviewers: [
          { membershipId: R1, arbiter: false },
          { membershipId: R2, arbiter: true },
        ],
      },
    ]);
    expect(screen.getByRole("button", { name: "編輯審核設定" })).toBeInTheDocument();
  });

  it("stops a roster with no reviewer on screen and sends nothing", async () => {
    const { sent } = handlers([TWO], () => HttpResponse.json(settingsBody(SAVED)));
    const { user } = renderSection(<ReviewSettingsSection />);
    await user.click(screen.getByRole("button", { name: "編輯審核設定" }));
    const reviewers = await screen.findByRole("group", { name: "審核員" });
    await user.click(within(reviewers).getByRole("checkbox", { name: "林美華" }));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(screen.getByTestId("review-settings-error")).toHaveTextContent("請至少勾選一位審核員。");
    expect(within(reviewers).getByRole("checkbox", { name: "林美華" })).toHaveFocus();
    expect(sent).toEqual([]);
  });

  it("stops every reviewer being an arbiter and clears the line once one is unticked", async () => {
    const both = roster("rev-1", [
      { id: R1, name: "林美華", selected: true, arbiter: false },
      { id: R2, name: "陳大文", selected: true, arbiter: false },
    ]);
    const { sent } = handlers([both], () => HttpResponse.json(settingsBody(SAVED)));
    const { user } = renderSection(<ReviewSettingsSection />);
    await user.click(screen.getByRole("button", { name: "編輯審核設定" }));
    const arbiters = await screen.findByRole("group", { name: "仲裁者" });
    await user.click(within(arbiters).getByRole("checkbox", { name: "林美華" }));
    await user.click(within(arbiters).getByRole("checkbox", { name: "陳大文" }));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(screen.getByTestId("review-settings-error")).toHaveTextContent(
      "請至少保留一位未被指定為仲裁者的審核員",
    );
    expect(sent).toEqual([]);
    await user.click(within(arbiters).getByRole("checkbox", { name: "陳大文" }));
    expect(screen.queryByTestId("review-settings-error")).not.toBeInTheDocument();
  });

  it("words TASK_SETTINGS_CONFLICT with U9's sentence and keeps only the eligible reviewers", async () => {
    const after = roster("rev-2", [{ id: R1, name: "林美華", selected: true, arbiter: false }]);
    const both = roster("rev-1", [
      { id: R1, name: "林美華", selected: true, arbiter: false },
      { id: R2, name: "陳大文", selected: true, arbiter: false },
    ]);
    const { sent } = handlers([both, after], () => settingsError(409, "TASK_SETTINGS_CONFLICT"));
    const { user } = renderSection(<ReviewSettingsSection />);
    await user.click(screen.getByRole("button", { name: "編輯審核設定" }));
    await screen.findByRole("group", { name: "審核員" });

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByTestId("review-settings-error")).toHaveTextContent(
      "勾選的審核員有人已被停用或移除，清單已更新，請再確認一次。",
    );
    expect(screen.queryByRole("checkbox", { name: "陳大文" })).not.toBeInTheDocument();
    expect(screen.queryByText(/這個區塊在你編輯時已經被更新/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/CANARY-/);
    expect(sent).toHaveLength(1);
    expect(screen.getByRole("button", { name: "儲存" })).not.toHaveAttribute("aria-disabled");
  });

  it.each([
    ["a save", () => HttpResponse.json(settingsBody(SAVED))],
    ["a stale save", () => settingsError(409, "TASK_SETTINGS_CONFLICT")],
  ])(
    "has the overview read again after %s, since its conditions count the roster",
    async (_name, save) => {
      handlers([TWO], save);
      const { user, client } = renderSection(<ReviewSettingsSection />);
      client.setQueryData(getGetTaskOverviewQueryKey(TASK_ID), { data: draftOverview() });
      await user.click(screen.getByRole("button", { name: "編輯審核設定" }));
      await screen.findByRole("group", { name: "審核員" });

      await user.click(screen.getByRole("button", { name: "儲存" }));

      await waitFor(() => {
        expect(client.getQueryState(getGetTaskOverviewQueryKey(TASK_ID))?.isInvalidated).toBe(true);
      });
    },
  );

  it("maps the platform's no_plain_reviewer to the list line, never its message", async () => {
    handlers([TWO], () =>
      settingsError(400, "TASK_SETTINGS_INVALID", "CANARY-x", [
        { field: "reviewers", code: "no_plain_reviewer", location: "body", message: "CANARY-y" },
      ]),
    );
    const { user } = renderSection(<ReviewSettingsSection />);
    await user.click(screen.getByRole("button", { name: "編輯審核設定" }));
    await screen.findByRole("group", { name: "審核員" });

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByTestId("review-settings-error")).toHaveTextContent(
      "請至少保留一位未被指定為仲裁者的審核員",
    );
    expect(document.body.textContent).not.toMatch(/CANARY-/);
  });

  it("says the roster read failed and reads again on 重試", async () => {
    const { reads } = handlers([settingsError(500, "INTERNAL_ERROR"), TWO], () =>
      HttpResponse.json(settingsBody(SAVED)),
    );
    const { user } = renderSection(<ReviewSettingsSection />);
    await user.click(screen.getByRole("button", { name: "編輯審核設定" }));

    expect(await screen.findByText("審核員人選載入失敗。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "儲存" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("group", { name: "審核員" })).toBeInTheDocument();
    expect(reads()).toBe(2);
  });

  it("hands a refused roster read to the page", async () => {
    handlers([settingsError(403, "PERMISSION_DENIED")], () => HttpResponse.json(settingsBody()));
    const { user, onAccessLoss } = renderSection(<ReviewSettingsSection />);
    await user.click(screen.getByRole("button", { name: "編輯審核設定" }));

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalled();
    });
  });

  it("offers 前往成員管理 without an active reviewer and runs the switch", async () => {
    handlers([roster("rev-1", [])], () => HttpResponse.json(settingsBody()));
    const openMembers = vi.fn();
    const { user } = renderSection(<ReviewSettingsSection />, settingsData(), taskData(), {
      openMembers,
    });
    await user.click(screen.getByRole("button", { name: "編輯審核設定" }));

    await user.click(await screen.findByRole("button", { name: "前往成員管理" }));

    expect(openMembers).toHaveBeenCalledTimes(1);
  });

  it("gives a reviewer the view and the reason, with no 編輯 or 前往成員管理", () => {
    renderSection(<ReviewSettingsSection />, settingsData(), taskData({ roles: ["reviewer"] }));

    expect(screen.queryByRole("button", { name: "編輯審核設定" })).not.toBeInTheDocument();
    expect(screen.getByText("只有專案負責人能編輯")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "前往成員管理" })).not.toBeInTheDocument();
  });

  it("follows canManageMembers, not canEditSettings", () => {
    const task = taskData();
    renderSection(<ReviewSettingsSection />, settingsData(), {
      ...task,
      viewer: { ...task.viewer, canManageMembers: false },
    });

    expect(screen.queryByRole("button", { name: "編輯審核設定" })).not.toBeInTheDocument();
    expect(screen.getByText("你沒有編輯任務設定的權限")).toBeInTheDocument();
  });
});
