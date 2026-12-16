/**
 * Shared set-up for the New Task page tests that go through the real router,
 * guards and signed-in shell (task-new-basics design 決策 11; tasks 5.1, 5.2).
 * MSW answers the session, the creation options and the task list, and only
 * drives the screen states. Dataset files are read by Worker stand-ins that
 * run the real per-file checks.
 */
import { act, screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { http } from "msw";
import { beforeEach } from "vitest";

import {
  getTaskHandler,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { resetTaskNewDraft } from "@/features/task-management/task-new/task-new-draft-store";
import {
  OPTIONS_URL,
  optionsErrorResponse,
  optionsHandler,
} from "@/features/task-management/task-new/task-new-fixtures.test-helper";
import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "@/features/task-management/task-new/dataset/worker-stand-in.test-helper";
import { server } from "@/test/msw-server";

import { currentPath } from "./task-list-page.test-helper";

export {
  DASHBOARD_PATH,
  LIST_PATH,
  VIEW_NOTICE,
  currentPath,
  currentUrl,
  openAt,
  tabNames,
  viewClosed,
} from "./task-list-page.test-helper";

export const NEW_PATH = "/task-management/task-new";
export const CREATE_NOTICE = "無權限建立任務";
export const BLOCKED_TITLE = "無法開啟新增任務";
export const BLOCKED_DESCRIPTION =
  "目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。";

/** The Worker stand-ins of the current test. */
export let standIns: WorkerStandIns = workerStandIns();

/** Makes the creation options answer 403 PERMISSION_DENIED: the create cell is closed. */
export function createClosed(): void {
  server.use(http.get(OPTIONS_URL, () => optionsErrorResponse("PERMISSION_DENIED", 403)));
}

/** Uploads `files` through the page's file input and lets each one finish reading. */
export async function uploadFiles(user: UserEvent, ...files: File[]): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await user.upload(input, files);
  await act(async () => {
    await finishAll(standIns);
  });
}

/** Waits for step one of New Task. */
export async function stepOne(): Promise<HTMLElement> {
  return screen.findByRole("textbox", { name: "任務名稱" });
}

/** Asserts the router is on `path`. */
export function onPath(path: string): boolean {
  return currentPath() === path;
}

beforeEach(() => {
  standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  // A created task's detail page reads it once it is reached (task-detail-overview).
  server.use(optionsHandler(), getTaskHandler(taskData({ id: "T-1" }), "T-1").handler);
});
