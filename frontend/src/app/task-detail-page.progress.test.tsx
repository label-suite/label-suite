/**
 * 「標記進度」 through the real router and shell (leader-rulings specs
 * leader-dispute-blocks, task-detail). MSW drives the screens only; who may read
 * the two blocks is the backend's.
 */
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  TASK_NAME,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import {
  DETAIL_URL,
  answerTask,
  currentRouter,
  currentUrl,
  openAt,
} from "./task-detail-page.test-helper";

const PROGRESS_URL = `${DETAIL_URL}&tab=annotation-progress`;
const POOL_URL = `${PROGRESS_URL}#final-exception-pool`;
const RUNNING = { status: "dry_run_in_progress", currentRoundNo: 1 } as const;
const NOT_OPEN = "這個分頁尚未開放，其他分頁可以照常使用。";
const LINE = "每位成員的進度之後開放，這裡先處理裁定與例外。";

describe("標記進度依角色打開", () => {
  it.each([[["project_leader"]], [["project_leader", "reviewer"]]] as const)(
    "%s: it has its content",
    async (roles) => {
      answerTask(taskData({ ...RUNNING, roles: [...roles] }));
      openAt(PROGRESS_URL);

      expect(await screen.findByText(LINE)).toBeInTheDocument();
      expect(screen.queryByText(NOT_OPEN)).toBeNull();
    },
  );

  it("only a reviewer: it is not open yet", async () => {
    answerTask(taskData({ ...RUNNING, roles: ["reviewer"] }));
    openAt(PROGRESS_URL);

    expect(await screen.findByText(NOT_OPEN)).toBeInTheDocument();
    expect(screen.queryByText(LINE)).toBeNull();
    expect(currentUrl()).toBe(PROGRESS_URL);
  });
});

describe("[03-03-S292] 只有負責人看得到例外池", () => {
  it.each([
    ["zh-TW", "審核員無權限檢視最終例外池，已導回概覽。"],
    ["en", "Reviewers cannot access the final exception pool. Redirected to overview."],
  ] as const)(
    "%s: a reviewer who opens its address is sent to the overview and told so",
    async (language, notice) => {
      await changeInterfaceLanguage(language);
      answerTask(taskData({ ...RUNNING, roles: ["reviewer"] }));
      openAt(POOL_URL);

      expect(await screen.findByText(notice)).toBeInTheDocument();
      await waitFor(() => {
        expect(currentUrl()).toBe(DETAIL_URL);
      });
      expect(currentRouter().state.location.hash).toBe("");
      expect(screen.getByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();
    },
  );

  it("a project leader stays there, also when the address has to be tidied", async () => {
    answerTask(taskData(RUNNING));
    openAt(`${PROGRESS_URL}&ap_stage=nope#final-exception-pool`);

    expect(await screen.findByText(LINE)).toBeInTheDocument();
    await waitFor(() => {
      expect(currentUrl()).toBe(PROGRESS_URL);
    });
    expect(currentRouter().state.location.hash).toBe("#final-exception-pool");
  });
});
