/**
 * The task detail's URL state (task-detail-overview design D7; ui-design
 * §網址狀態; clarification Q17): the shell owns only `tab` and `ap_stage`,
 * tidies them by replacing the history entry, switches tabs by pushing one,
 * keeps every other parameter as it is, and sends a reviewer who asked for
 * member management back to the overview once the roles are known.
 */
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { TaskViewerDataRolesItem } from "@/api/generated/label-suite.schemas";

import { tidyTaskDetailSearch, useTaskDetailParams } from "./use-task-detail-params";

const DETAIL = "/task-management/task-detail";
const LEADER: TaskViewerDataRolesItem[] = ["project_leader"];
const REVIEWER: TaskViewerDataRolesItem[] = ["reviewer"];

interface HookProps {
  roles: readonly TaskViewerDataRolesItem[] | null;
}

/** Renders the hook at `url` and reports the location, the navigation type and the history. */
function renderAt(url: string, roles: readonly TaskViewerDataRolesItem[] | null = LEADER) {
  let location = "";
  let navigation = "";
  const entries: string[] = [];
  const onReviewerRedirect = vi.fn();
  function Probe({ children }: { children: ReactNode }) {
    const current = useLocation();
    location = `${current.pathname}${current.search}`;
    navigation = useNavigationType();
    if (entries.at(-1) !== location) entries.push(location);
    return children;
  }
  const view = renderHook(
    ({ roles: current }: HookProps) => useTaskDetailParams({ roles: current, onReviewerRedirect }),
    {
      initialProps: { roles },
      wrapper: ({ children }) => (
        <MemoryRouter useTransitions={false} initialEntries={[url]}>
          <Probe>{children}</Probe>
        </MemoryRouter>
      ),
    },
  );
  return {
    ...view,
    onReviewerRedirect,
    location: () => location,
    navigation: () => navigation,
    entries,
  };
}

describe("tidyTaskDetailSearch", () => {
  it.each([
    ["task_id=T&tab=nope", "task_id=T"],
    ["task_id=T&tab=overview", "task_id=T"],
    ["task_id=T&tab=work-log", "task_id=T&tab=work-log"],
    ["task_id=T&ap_stage=r0", "task_id=T"],
    ["task_id=T&ap_stage=rx", "task_id=T"],
    ["task_id=T&ap_stage=r03", "task_id=T"],
    ["task_id=T&ap_stage=r12", "task_id=T&ap_stage=r12"],
    ["task_id=T&ap_stage=official", "task_id=T&ap_stage=official"],
    ["task_id=T&tab=work-log&ap_stage=r2", "task_id=T&tab=work-log&ap_stage=r2"],
  ])("%s becomes %s", (search, tidy) => {
    expect(tidyTaskDetailSearch(new URLSearchParams(search), LEADER).toString()).toBe(tidy);
  });

  it("keeps every parameter the shell does not own, in order", () => {
    const search = "wl_from=2026-12-01&task_id=T&tab=settings&mm_page=2&ar_x=1&section=x&zz=9";

    expect(tidyTaskDetailSearch(new URLSearchParams(search), LEADER).toString()).toBe(search);
  });

  it("drops member management, its page and its order for a reviewer, but not before the roles are known", () => {
    const search = new URLSearchParams(
      "task_id=T&tab=member-management&mm_page=2&mm_limit=50&mm_sort=name.desc&x=1",
    );

    expect(tidyTaskDetailSearch(search, REVIEWER).toString()).toBe("task_id=T&x=1");
    expect(tidyTaskDetailSearch(search, null).toString()).toBe(search.toString());
    expect(tidyTaskDetailSearch(search, ["project_leader", "reviewer"]).toString()).toBe(
      search.toString(),
    );
  });
});

describe("useTaskDetailParams", () => {
  it("reads the task id, the tab and the stage", () => {
    const view = renderAt(`${DETAIL}?task_id=T-1&tab=settings&ap_stage=official`);

    expect(view.result.current).toMatchObject({
      taskId: "T-1",
      tab: "settings",
      stage: "official",
    });
  });

  it("has no task id when the URL names none", () => {
    expect(renderAt(DETAIL).result.current.taskId).toBeNull();
    expect(renderAt(`${DETAIL}?task_id=`).result.current.taskId).toBeNull();
  });

  it("無效的分頁參數回到概覽: the overview, and the URL tidied by replacing", () => {
    const view = renderAt(`${DETAIL}?task_id=T&tab=nope`);

    expect(view.result.current.tab).toBe("overview");
    expect(view.location()).toBe(`${DETAIL}?task_id=T`);
    expect(view.navigation()).toBe("REPLACE");
  });

  it("格式不對的階段被拿掉: by replacing the history entry", () => {
    const view = renderAt(`${DETAIL}?task_id=T&ap_stage=r0`);

    expect(view.result.current.stage).toBeNull();
    expect(view.location()).toBe(`${DETAIL}?task_id=T`);
    expect(view.navigation()).toBe("REPLACE");
  });

  it("沒有分頁認領的參數原樣保留", () => {
    const url = `${DETAIL}?task_id=T&tab=work-log&wl_from=2026-12-01&mm_page=2`;
    const view = renderAt(url);

    expect(view.result.current.tab).toBe("work-log");
    expect(view.location()).toBe(url);
  });

  it("切換分頁: pushes the tab, drops it for the overview, and keeps ap_stage and the rest", () => {
    const view = renderAt(`${DETAIL}?task_id=T&ap_stage=r2&wl_from=2026-12-01`);

    act(() => {
      view.result.current.selectTab("work-log");
    });
    expect(view.location()).toBe(`${DETAIL}?task_id=T&ap_stage=r2&wl_from=2026-12-01&tab=work-log`);
    expect(view.navigation()).toBe("PUSH");
    expect(view.result.current.tab).toBe("work-log");

    act(() => {
      view.result.current.selectTab("overview");
    });
    expect(view.location()).toBe(`${DETAIL}?task_id=T&ap_stage=r2&wl_from=2026-12-01`);
    expect(view.navigation()).toBe("PUSH");
    expect(view.entries).toHaveLength(3);
  });

  it("審核員直連成員管理被導回概覽: waits for the roles, then replaces and notifies once", () => {
    const url = `${DETAIL}?task_id=T&tab=member-management&mm_page=2&mm_sort=name.desc`;
    const view = renderAt(url, null);

    expect(view.location()).toBe(url);
    expect(view.onReviewerRedirect).not.toHaveBeenCalled();

    view.rerender({ roles: REVIEWER });

    expect(view.result.current.tab).toBe("overview");
    expect(view.location()).toBe(`${DETAIL}?task_id=T`);
    expect(view.navigation()).toBe("REPLACE");
    expect(view.onReviewerRedirect).toHaveBeenCalledOnce();

    view.rerender({ roles: [...REVIEWER] });
    expect(view.onReviewerRedirect).toHaveBeenCalledOnce();
  });

  it("再次到達成員管理時再通知: one notice for each arrival, on the same page", () => {
    const url = `${DETAIL}?task_id=T&tab=member-management`;
    const view = renderAt(url, REVIEWER);
    expect(view.onReviewerRedirect).toHaveBeenCalledOnce();

    act(() => {
      view.result.current.selectTab("member-management");
    });

    expect(view.location()).toBe(`${DETAIL}?task_id=T`);
    expect(view.result.current.tab).toBe("overview");
    expect(view.onReviewerRedirect).toHaveBeenCalledTimes(2);
  });

  it("審核員的網址給專案負責人看得到", () => {
    const url = `${DETAIL}?task_id=T&tab=member-management&mm_page=2`;
    const view = renderAt(url, LEADER);

    expect(view.result.current.tab).toBe("member-management");
    expect(view.location()).toBe(url);
    expect(view.onReviewerRedirect).not.toHaveBeenCalled();
  });

  it("keeps the member list's order while another tab is shown, for the way back", () => {
    const view = renderAt(`${DETAIL}?task_id=T&tab=member-management&mm_sort=name.desc`);

    act(() => {
      view.result.current.selectTab("overview");
    });
    expect(view.location()).toBe(`${DETAIL}?task_id=T&mm_sort=name.desc`);
    act(() => {
      view.result.current.selectTab("member-management");
    });

    expect(view.location()).toBe(`${DETAIL}?task_id=T&mm_sort=name.desc&tab=member-management`);
  });

  it("離開設定分頁就不帶區塊: switching from settings drops section", () => {
    const view = renderAt(`${DETAIL}?task_id=T&tab=settings&section=review`);

    act(() => {
      view.result.current.selectTab("work-log");
    });

    expect(view.location()).toBe(`${DETAIL}?task_id=T&tab=work-log`);
    expect(view.navigation()).toBe("PUSH");
    expect(view.result.current.tabHref("settings")).toBe(`${DETAIL}?task_id=T&tab=settings`);
  });

  it("不在設定分頁時網址上的區塊被拿掉: by replacing the history entry", () => {
    const view = renderAt(`${DETAIL}?task_id=T&tab=work-log&section=labeling`);

    expect(view.result.current.tab).toBe("work-log");
    expect(view.location()).toBe(`${DETAIL}?task_id=T&tab=work-log`);
    expect(view.navigation()).toBe("REPLACE");
  });

  it("keeps section under the settings tab", () => {
    const url = `${DETAIL}?task_id=T&tab=settings&section=labeling`;
    const view = renderAt(url);

    expect(view.location()).toBe(url);
  });

  it("gives each tab's address on the current path, keeping the other parameters", () => {
    const view = renderAt(`${DETAIL}?task_id=T&tab=settings&ap_stage=r2`);

    expect(view.result.current.tabHref("work-log")).toBe(
      `${DETAIL}?task_id=T&tab=work-log&ap_stage=r2`,
    );
    expect(view.result.current.tabHref("overview")).toBe(`${DETAIL}?task_id=T&ap_stage=r2`);
  });

  it.each([
    ["settings", "basic", "&tab=settings"],
    ["settings", "sampling", "&tab=settings&section=sampling"],
    ["settings", "review", "&tab=settings&section=review"],
    ["member-management", undefined, "&tab=member-management"],
  ] as const)(
    "一次切到分頁與區塊: %s and %s are one new history entry, and one address",
    (tab, section, added) => {
      const from = `${DETAIL}?task_id=T&ap_stage=r2&wl_from=2026-12-01`;
      const view = renderAt(from);
      expect(view.result.current.tabHref(tab, section)).toBe(from + added);

      act(() => {
        view.result.current.selectTab(tab, section);
      });

      expect(view.result.current.tab).toBe(tab);
      expect(view.navigation()).toBe("PUSH");
      expect(view.entries).toEqual([from, from + added]);
      // What the tab row waits for before it takes the focus.
      expect(view.result.current.tabHref(tab)).toBe(from + added);
    },
  );

  it("takes the section already in the address away for the default one, and only then", () => {
    const view = renderAt(`${DETAIL}?task_id=T&tab=settings&section=review`);

    expect(view.result.current.tabHref("settings", "basic")).toBe(
      `${DETAIL}?task_id=T&tab=settings`,
    );
    expect(view.result.current.tabHref("settings")).toBe(
      `${DETAIL}?task_id=T&tab=settings&section=review`,
    );
  });

  it("網址只有座標: selecting each tab writes only task_id and tab", () => {
    const view = renderAt(`${DETAIL}?task_id=T`);

    for (const tab of [
      "settings",
      "member-management",
      "annotation-progress",
      "annotation-results",
      "work-log",
    ] as const) {
      act(() => {
        view.result.current.selectTab(tab);
      });
      expect([...new URLSearchParams(view.location().split("?")[1]).keys()]).toEqual([
        "task_id",
        "tab",
      ]);
    }
  });
});
