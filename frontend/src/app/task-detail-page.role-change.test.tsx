/**
 * A person's role changes while the task detail is open, and the next inner
 * tab is refused (spec task-detail 「審核員直連成員管理時導回概覽並改寫網址」;
 * list-page-stays-mounted specs/task-detail). The refused read has to end: the
 * page asks for the task once more and goes by its answer. The task answers
 * later than the tab here, as it may on the platform, so a page that starts
 * the pair again at every refusal never hears of the new role. MSW only
 * drives the screens; who may read what is the backend's.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import {
  envelope,
  memberError,
  memberUrl,
  overviewData,
} from "@/features/task-management/task-detail/members/member-fixtures.test-helper";
import { draftOverview } from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import {
  settingsBody,
  settingsOptionsHandler,
  settingsUrl,
} from "@/features/task-management/task-detail/settings/settings-fixtures.test-helper";
import {
  TASK_NAME,
  taskBody,
  taskData,
  taskError,
  taskUrl,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { server } from "@/test/msw-server";

import { DETAIL_URL, currentUrl, openAt } from "./task-detail-page.test-helper";

const REVIEWER_NOTICE = "審核員無權限檢視成員管理，已導回概覽。";

/** What the person may do now, and how often each read was asked for. */
interface Platform {
  /** Their role in the task; null once they are out of it, and then the task is not there for them. */
  role: "project_leader" | "reviewer" | "annotator" | null;
  reads: Record<"task" | "members" | "settings" | "overview", number>;
}

/** The refusal of a tab's read: an annotator may not see it, a person taken out is told of no task. */
function refusal(role: Platform["role"]): Response {
  return role === null ? memberError(404, "NOT_FOUND") : memberError(403, "PERMISSION_DENIED");
}

/** Whether `role` may see the task detail at all (spec 03-03 §誰進得來). */
function seesDetail(role: Platform["role"]): role is "project_leader" | "reviewer" {
  return role === "project_leader" || role === "reviewer";
}

/** The four reads, answered by the person's role now; the task answers last. */
function platform(): Platform {
  const now: Platform = {
    role: "project_leader",
    reads: { task: 0, members: 0, settings: 0, overview: 0 },
  };
  server.use(
    http.get(taskUrl(), async () => {
      now.reads.task += 1;
      const { role } = now;
      await delay(150);
      if (seesDetail(role)) return HttpResponse.json(taskBody(taskData({ roles: [role] })));
      return taskError(role === null ? "NOT_FOUND" : "PERMISSION_DENIED");
    }),
    http.get(memberUrl("task-member-overview"), async () => {
      now.reads.members += 1;
      await delay(15);
      return now.role === "project_leader"
        ? HttpResponse.json(envelope(overviewData()))
        : refusal(now.role);
    }),
    http.get(`${taskUrl()}/task-overview`, async () => {
      now.reads.overview += 1;
      await delay(15);
      return seesDetail(now.role)
        ? HttpResponse.json(envelope(draftOverview()))
        : refusal(now.role);
    }),
    settingsOptionsHandler().handler,
    http.get(settingsUrl("task-settings-detail"), async () => {
      now.reads.settings += 1;
      await delay(15);
      return seesDetail(now.role) ? HttpResponse.json(settingsBody()) : refusal(now.role);
    }),
  );
  return now;
}

/** Lets anything that would read again by itself do so. */
async function settle(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
}

describe("開著任務詳情時角色被改掉", () => {
  it("負責人被改成審核員之後點成員管理: one more read of the task, the overview, one notice", async () => {
    const user = userEvent.setup();
    const now = platform();
    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME }, { timeout: 3000 });
    expect(now.reads.task).toBe(1);

    now.role = "reviewer";
    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    expect(await screen.findByText(REVIEWER_NOTICE)).toBeVisible();
    await waitFor(() => {
      expect(currentUrl()).toBe(DETAIL_URL);
    });
    expect(screen.queryByRole("tab", { name: "成員管理" })).toBeNull();
    expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute("aria-selected", "true");
    await settle();
    // Opening, the switch to the tab, the refusal, and the switch back to the overview.
    expect(now.reads.task).toBeLessThanOrEqual(4);
    expect(now.reads.members).toBe(1);
    expect(screen.getAllByText(REVIEWER_NOTICE)).toHaveLength(1);
  });

  it.each([
    ["整個被移出", null, "找不到任務"],
    ["只剩標記員", "annotator", "無權限檢視此任務"],
  ] as const)(
    "%s之後點設定: the page says so, and nothing goes on reading",
    async (_name, role, heading) => {
      const user = userEvent.setup();
      const now = platform();
      openAt(DETAIL_URL);
      await screen.findByRole("heading", { level: 1, name: TASK_NAME });

      now.role = role;
      await user.click(screen.getByRole("tab", { name: "設定" }));

      expect(await screen.findByRole("heading", { name: heading })).toBeVisible();
      await settle();
      expect(now.reads.task).toBeLessThanOrEqual(3);
      expect(now.reads.settings).toBe(1);
    },
  );

  it("整個被移出之後點概覽: the same from the settings, where the overview is what is refused", async () => {
    const user = userEvent.setup();
    const now = platform();
    openAt(`${DETAIL_URL}&tab=settings`);
    await screen.findByRole("tablist", { name: "設定區塊" });

    now.role = null;
    await user.click(screen.getByRole("tab", { name: "概覽" }));

    expect(await screen.findByRole("heading", { name: "找不到任務" })).toBeVisible();
    await settle();
    expect(now.reads.task).toBeLessThanOrEqual(3);
    expect(now.reads.overview).toBe(1);
  });
});
