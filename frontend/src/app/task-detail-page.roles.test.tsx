/**
 * The task detail page reports the current task's roles to the task-role
 * source (task-members-settings design D11, tasks 4.5), through the real
 * router and signed-in shell: the sidebar's role label and third item follow
 * the task shown in the foreground, and fall back to 一般使用者 when no task
 * is shown. MSW only drives the screens; the roles' truth is the backend's.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import {
  TASK_NAME,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { server } from "@/test/msw-server";
import { taskRoleSummaryHandler } from "@/test/task-role-fixtures";

import {
  DETAIL_URL,
  LIST_PATH,
  answerTask,
  currentUrl,
  openAt,
} from "./task-detail-page.test-helper";

function roleLabel(): HTMLElement {
  return screen.getByTestId("role-indicator");
}

function mainNav(): HTMLElement {
  return screen.getByRole("navigation", { name: "主導覽" });
}

describe("the current task's role in the sidebar", () => {
  it("審核員看到審核作業: a reviewer of the shown task reads 審核員 and 審核作業", async () => {
    server.use(taskRoleSummaryHandler(["reviewer"]));
    answerTask(taskData({ roles: ["reviewer"] }));

    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    await waitFor(() => {
      expect(roleLabel()).toHaveTextContent("審核員");
    });
    expect(within(mainNav()).getByRole("link", { name: "審核作業" })).toBeInTheDocument();
  });

  it("專案負責人看到例外處置: the shown task's leader reads 專案負責人 and 例外處置, which goes to the task list", async () => {
    const user = userEvent.setup();
    server.use(taskRoleSummaryHandler(["project_leader", "annotator"]));
    answerTask(taskData({ roles: ["project_leader"] }));

    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });
    await waitFor(() => {
      expect(roleLabel()).toHaveTextContent("專案負責人");
    });

    await user.click(within(mainNav()).getByRole("link", { name: "例外處置" }));

    await waitFor(() => {
      expect(currentUrl()).toBe(LIST_PATH);
    });
  });

  it("reads 一般使用者 again after going to the dashboard from the sidebar", async () => {
    const user = userEvent.setup();
    server.use(taskRoleSummaryHandler(["reviewer"]));
    answerTask(taskData({ roles: ["reviewer"] }));
    openAt(DETAIL_URL);
    await waitFor(() => {
      expect(roleLabel()).toHaveTextContent("審核員");
    });

    await user.click(within(mainNav()).getByRole("link", { name: "儀表板" }));

    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    expect(roleLabel()).toHaveTextContent("一般使用者");
    expect(within(mainNav()).getByRole("link", { name: "標記作業" })).toBeInTheDocument();
  });

  it("restores the task's role when its workspace tab is brought back", async () => {
    const user = userEvent.setup();
    server.use(taskRoleSummaryHandler(["reviewer"]));
    answerTask(taskData({ roles: ["reviewer"] }));
    openAt(DETAIL_URL);
    await waitFor(() => {
      expect(roleLabel()).toHaveTextContent("審核員");
    });
    await user.click(within(mainNav()).getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    expect(roleLabel()).toHaveTextContent("一般使用者");

    const tabs = screen.getByRole("tablist", { name: "工作頁籤" });
    await user.click(within(tabs).getByRole("tab", { name: new RegExp(TASK_NAME) }));

    await screen.findByRole("heading", { level: 1, name: TASK_NAME });
    await waitFor(() => {
      expect(roleLabel()).toHaveTextContent("審核員");
    });
  });
});
