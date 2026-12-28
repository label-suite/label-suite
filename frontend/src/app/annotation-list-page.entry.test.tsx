/**
 * How the annotation list is entered (annotation-list-shell 8.1; spec 04-01
 * §路由上下文與回退, §進入標記模組; spec frontend-routing 「標記清單的瀏覽器
 * 標題」): from the sidebar with the entry mark, from a link that names a
 * task, and from an address that names nothing. The real router, guards and
 * shell are rendered; MSW only drives the screen states.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  OTHER_TASK_ID,
  TASK_ID,
  taskDataHandler,
  taskData,
  taskOption,
  tasksPageHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import { server } from "@/test/msw-server";

import {
  DASHBOARD_PATH,
  LIST_PATH,
  currentQuery,
  currentRouter,
  currentUrl,
  openAt,
  tabNames,
} from "./annotation-list-page.test-helper";

const ANNOTATOR_GUIDE = "請先選擇要處理的資料筆次，再進入標記作業頁。";
const REVIEWER_GUIDE = "請先選擇要審查的資料筆次，再進入審核作業頁。";

/** The breadcrumb the page draws. */
function breadcrumb(): HTMLElement {
  return screen.getByRole("navigation", { name: "頁面路徑" });
}

describe("開啟的網址沒有帶任務", () => {
  it("[04-01-S10] 沒帶任務不進空白清單: the title, the sentence and the way back, no table", async () => {
    openAt(LIST_PATH);

    expect(await screen.findByRole("heading", { name: "尚未選擇任務" })).toBeVisible();
    expect(screen.getByText("未指定任務，請回到儀表板重新選擇任務。")).toBeVisible();
    expect(screen.getByRole("link", { name: "回儀表板" })).toHaveAttribute("href", DASHBOARD_PATH);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "標記清單" })).toBeVisible();
  });

  it("[04-01-S50] 沒帶任務時麵包屑零個連結: only the first level, no link, and it is the current one", async () => {
    openAt(LIST_PATH);
    await screen.findByRole("heading", { name: "尚未選擇任務" });

    const trail = breadcrumb();
    expect(within(trail).getByText("標記作業")).toHaveAttribute("aria-current", "page");
    expect(within(trail).queryByRole("link")).toBeNull();
    expect(within(trail).getAllByRole("listitem")).toHaveLength(1);
  });

  it("[04-01-S34] 上下文只從網址來: opening a task and then the bare address shows no task", async () => {
    server.use(taskDataHandler(taskData()));
    openAt(`${LIST_PATH}?task_id=${TASK_ID}&role=annotator&run_type=dry_run`);
    await screen.findByRole("heading", { level: 1, name: "標記清單" });

    await act(() => currentRouter().navigate(LIST_PATH));

    expect(await screen.findByRole("heading", { name: "尚未選擇任務" })).toBeVisible();
    expect(screen.queryByText("CANARY-任務甲")).toBeNull();
  });

  it("the browser title and the tab name carry no task name", async () => {
    openAt(LIST_PATH);
    await screen.findByRole("heading", { name: "尚未選擇任務" });

    expect(document.title).toBe("Label Suite — 標記清單");
    expect(tabNames()).toContain("標記清單");
  });
});

describe("從側欄帶著入口標記進來", () => {
  it("lists the tasks to pick under the sentence for picking, not the one for no task", async () => {
    server.use(
      tasksPageHandler({
        items: [
          taskOption({ taskName: "CANARY-任務甲", actingRole: "annotator" }),
          taskOption({ taskId: OTHER_TASK_ID, taskName: "CANARY-任務乙", actingRole: "reviewer" }),
        ],
      }),
    );
    openAt(`${LIST_PATH}?entry=nav`);

    expect(await screen.findByRole("region", { name: "可挑的任務" })).toBeVisible();
    expect(screen.getByText("選一個任務，查看它的資料清單。")).toBeVisible();
    expect(screen.queryByText("未指定任務，請回到儀表板重新選擇任務。")).toBeNull();
    expect(screen.getByRole("link", { name: "進入 CANARY-任務甲（標記員）" })).toBeVisible();
    expect(screen.getByRole("link", { name: "進入 CANARY-任務乙（審核員）" })).toBeVisible();
  });

  it("兼任兩種角色的卡分得出來: one card per role, each opening its own role", async () => {
    server.use(
      tasksPageHandler({
        items: [
          taskOption({ actingRole: "annotator" }),
          taskOption({ actingRole: "reviewer", workStats: null }),
        ],
      }),
    );
    openAt(`${LIST_PATH}?entry=nav`);

    const annotator = await screen.findByRole("link", { name: "進入 CANARY-任務甲（標記員）" });
    const reviewer = screen.getByRole("link", { name: "進入 CANARY-任務甲（審核員）" });
    expect(new URL(annotator.getAttribute("href") ?? "", "http://x").searchParams.get("role")).toBe(
      "annotator",
    );
    expect(new URL(reviewer.getAttribute("href") ?? "", "http://x").searchParams.get("role")).toBe(
      "reviewer",
    );
  });

  it("有角色但任務還沒發布: the same empty view as no role, without saying which", async () => {
    server.use(tasksPageHandler({ items: [] }));
    openAt(`${LIST_PATH}?entry=nav`);

    expect(await screen.findByText("目前沒有可處理的標記任務")).toBeVisible();
    expect(screen.getByRole("link", { name: "回儀表板" })).toHaveAttribute("href", DASHBOARD_PATH);
    expect(screen.queryByText("尚未選擇任務")).toBeNull();
  });

  it("picking a task changes this tab's address and keeps one history entry for the way back", async () => {
    server.use(tasksPageHandler({ items: [taskOption()] }), taskDataHandler(taskData()));
    openAt(`${LIST_PATH}?entry=nav`);
    const link = await screen.findByRole("link", { name: "進入 CANARY-任務甲（標記員）" });

    act(() => {
      link.click();
    });

    await waitFor(() => {
      expect(currentQuery().get("task_id")).toBe(TASK_ID);
    });
    expect(currentQuery().has("entry")).toBe(false);
    expect(currentQuery().get("role")).toBe("annotator");
    expect(currentQuery().get("run_type")).toBe("dry_run");
  });
});

describe("網址帶著任務", () => {
  it.each([
    [
      "[04-01-S07] 角色回退成標記員",
      "role=owner&run_type=official_run",
      "annotator",
      "official_run",
    ],
    ["[04-01-S53] 缺角色就當標記員", "run_type=official_run", "annotator", "official_run"],
    ["[04-01-S08] 標記階段回退成試標", "role=annotator", "annotator", "dry_run"],
    ["[04-01-S54] 不認得的標記階段值當試標", "role=reviewer&run_type=final", "reviewer", "dry_run"],
  ])("%s", async (_name, query, role, runType) => {
    server.use(taskDataHandler(taskData()));
    openAt(`${LIST_PATH}?task_id=${TASK_ID}&${query}`);

    await waitFor(() => {
      expect([currentQuery().get("role"), currentQuery().get("run_type")]).toEqual([role, runType]);
    });
    expect(screen.getByText(role === "reviewer" ? REVIEWER_GUIDE : ANNOTATOR_GUIDE)).toBeVisible();
  });

  it("writes the full values by replacing, so the way back does not run through the old address", async () => {
    server.use(taskDataHandler(taskData()));
    openAt(`${LIST_PATH}?task_id=${TASK_ID}&role=owner`);

    await waitFor(() => {
      expect(currentUrl()).toContain("run_type=dry_run");
    });
    expect(currentRouter().state.historyAction).toBe("REPLACE");
  });
});
