/**
 * reconcileLocation, the five rows of workspace-tabs design D3: the first
 * judgement of a shell mount, the tab layer's own navigation, a query-only
 * change of the active tab's path, a POP to another path, and every other
 * page change; plus "no active tab means every change opens".
 */
import { describe, expect, it } from "vitest";

import { isOwnPage, ownsEntry, reconcileLocation, type ReconcileInput } from "./reconcile-location";
import {
  ITEM_WORKSPACE,
  PLAIN,
  TASK_NEW,
  arrival,
  closedUrls,
  context,
  ids,
  itemUrl,
  plainTabs,
  stateOf,
  tab,
} from "./tab-fixtures.test-helper";
import type { WorkspaceTabsState } from "./tab-model";

function input(
  state: WorkspaceTabsState,
  url: string,
  overrides: Partial<ReconcileInput> = {},
): ReconcileInput {
  return {
    state,
    arrival: arrival(url),
    navigationType: "PUSH",
    firstInMount: false,
    expectedUrl: null,
    ...overrides,
  };
}

/** A, B (B at view=overview), C; B active. */
function threeTabs(): WorkspaceTabsState {
  const tabs = plainTabs("A", "B", "C");
  tabs[1] = tab("B", "/p/B?view=overview", { lastActiveAt: 2 });
  return stateOf(tabs, "B");
}

describe("reconcileLocation, row 1: the first judgement after the shell mounts", () => {
  it("switches to the tab already open at the URL, without a notice (重新整理後頁籤還在)", () => {
    const result = reconcileLocation(
      input(threeTabs(), "/p/B?view=overview", { firstInMount: true }),
      context(),
    );

    expect(result).toMatchObject({ action: "switch", navigateTo: null, notice: null });
    expect(result.state.activeId).toBe("B");
    expect(ids(result.state)).toEqual(["A", "B", "C"]);
  });

  it("opens a new tab when the URL is not open (空狀態重新整理依網址重開)", () => {
    const result = reconcileLocation(
      input(stateOf([], null), "/p/P", { firstInMount: true }),
      context(),
    );

    expect(result.action).toBe("open");
    expect(result.state.tabs.map((each) => each.url)).toEqual(["/p/P"]);
    expect(result.state.activeId).toBe("new-1");
  });

  it("applies the open rule even when the navigation type is POP", () => {
    const result = reconcileLocation(
      input(threeTabs(), "/p/D", { firstInMount: true, navigationType: "POP" }),
      context(),
    );

    expect(result.action).toBe("open");
    expect(ids(result.state)).toEqual(["A", "B", "new-1", "C"]);
  });
});

describe("reconcileLocation, row 2: the tab layer's own navigation", () => {
  it("only marks the target active, without the open rule", () => {
    const result = reconcileLocation(
      input(threeTabs(), "/p/C", { expectedUrl: "/p/C" }),
      context(9000),
    );

    expect(result).toMatchObject({ action: "sync", navigateTo: null, notice: null });
    expect(result.state.activeId).toBe("C");
    expect(result.state.tabs[2]?.lastActiveAt).toBe(9000);
  });
});

describe("reconcileLocation, row 3: the active tab's path with another query", () => {
  it("updates the active tab's URL when no other tab has that view state", () => {
    const result = reconcileLocation(input(threeTabs(), "/p/B?view=members"), context());

    expect(result).toMatchObject({ action: "update", navigateTo: null, notice: null });
    expect(result.state.tabs[1]?.url).toBe("/p/B?view=members");
    expect(ids(result.state)).toEqual(["A", "B", "C"]);
  });

  it("頁內切換撞到已開的頁籤: switches with a notice, the old tab keeps its URL", () => {
    const tabs = [
      tab("A", "/p/x?view=overview", { lastActiveAt: 2 }),
      tab("B", "/p/x?view=members&page=1", { lastActiveAt: 1 }),
    ];

    const result = reconcileLocation(
      input(stateOf(tabs, "A"), "/p/x?page=1&view=members"),
      context(),
    );

    expect(result).toMatchObject({
      action: "switch",
      navigateTo: "/p/x?view=members&page=1",
      notice: "switchedToExisting",
    });
    expect(result.state.activeId).toBe("B");
    expect(result.state.tabs[0]?.url).toBe("/p/x?view=overview");
    expect(result.state.tabs).toHaveLength(2);
  });

  it("opens a new tab when a sidebar link reaches the active tab's path with another query (07-02 §開啟頁籤與去重 第 1 條)", () => {
    const result = reconcileLocation(input(threeTabs(), "/p/B", { sidebarLink: true }), context());

    expect(result.action).toBe("open");
    expect(result.state.tabs).toHaveLength(4);
    expect(result.state.tabs[1]?.url).toBe("/p/B?view=overview");
  });

  it("does nothing when the URL is the active tab's URL", () => {
    const state = threeTabs();

    expect(reconcileLocation(input(state, "/p/B?view=overview"), context())).toEqual({
      action: "none",
      state,
      navigateTo: null,
      notice: null,
    });
  });

  it("上一頁只在同一個頁籤內移動: a POP inside the active tab's path updates it", () => {
    const tabs = plainTabs("A", "B");
    tabs[1] = tab("B", "/p/B?view=members", { lastActiveAt: 2 });

    const result = reconcileLocation(
      // The entry is B's own: being on B's path alone is no reason to rewrite it (#1396).
      input(stateOf(tabs, "B"), "/p/B?view=overview", { navigationType: "POP", entryTabId: "B" }),
      context(),
    );

    expect(result.action).toBe("update");
    expect(result.state.activeId).toBe("B");
    expect(result.state.tabs[1]?.url).toBe("/p/B?view=overview");
  });
});

describe("ownsEntry: which entries the active tab may go to (tab-history-back system-design §規則)", () => {
  /** A and B on one path; B active on task 2, its members. */
  function lists(...more: ReturnType<typeof tab>[]): WorkspaceTabsState {
    return stateOf(
      [tab("A", "/list?task=1&view=work"), tab("B", "/list?task=2&view=members"), ...more],
      "B",
    );
  }

  it.each<[string, string, string | null, boolean]>([
    ["its own, another view state", "/list?task=2&view=work", "B", true],
    ["its own, another task", "/list?task=1", "B", true],
    ["its own, where another tab stands now", "/list?task=1&view=work", "B", false],
    ["the same with its parameters in another order", "/list?view=work&task=1", "B", false],
    ["another open tab's, another task", "/list?task=1", "A", false],
    ["another open tab's, the same task", "/list?task=2&view=work", "A", false],
    ["a closed tab's", "/list?task=2&view=work", "gone", false],
    ["another tab's, another kind of page", "/dashboard", "A", false],
    ["nobody's", "/list?task=2&view=work", null, false],
    ["another tab's, at the active tab's own address", "/list?task=2&view=members", "A", true],
    ["nobody's, at the active tab's own address", "/list?task=2&view=members", null, true],
  ])("%s", (_name, url, entryTabId, owned) => {
    expect(ownsEntry(lists(), url, entryTabId)).toBe(owned);
  });

  it("any entry while no tab is active, which the open rule takes", () => {
    expect(ownsEntry(stateOf(plainTabs("A"), null), "/p/x", null)).toBe(true);
  });
});

describe("isOwnPage: a tab's page with, at most, another view", () => {
  const LIST = { ...PLAIN, taskIdParam: { query: "task" } };

  it.each([
    ["another view of the task", "/list?task=2&view=work", true],
    ["another task", "/list?task=1", false],
    ["another path", "/dashboard?task=2", false],
  ])("%s", (_name, url, own) => {
    expect(isOwnPage(tab("B", "/list?task=2"), arrival(url, LIST))).toBe(own);
  });

  it.each([
    ["another item", itemUrl("2"), true],
    ["another task", itemUrl("2", "T-2"), false],
    ["another role", itemUrl("2", "T-1", "reviewer"), false],
  ])("told apart by named params: %s", (_name, url, own) => {
    const workspace = tab("W", itemUrl("1"), { declaration: ITEM_WORKSPACE });

    expect(isOwnPage(workspace, arrival(url, ITEM_WORKSPACE))).toBe(own);
  });
});

describe("reconcileLocation: a POP to an entry of another tab changes nothing", () => {
  /** B active on /p/x, beside A on the same path. */
  function twoOnOnePath(): WorkspaceTabsState {
    return stateOf([tab("A", "/p/x?task=1"), tab("B", "/p/x?task=2")], "B");
  }

  function pop(url: string, overrides: Partial<ReconcileInput>) {
    const state = twoOnOnePath();
    const result = reconcileLocation(
      input(state, url, { navigationType: "POP", ...overrides }),
      context(),
    );
    return { state, result };
  }

  it.each([
    ["another tab's", "/p/x?task=1&view=work", "A"],
    ["a closed tab's", "/p/x?task=3", "gone"],
    ["its own, where another tab stands", "/p/x?task=1", "B"],
  ])("%s: goes back to the active tab, without a notice", (_name, url, entryTabId) => {
    const { state, result } = pop(url, { entryTabId });

    expect(result).toEqual({
      action: "redirect",
      state,
      navigateTo: "/p/x?task=2",
      notice: null,
    });
  });

  it("does not ask for the owner when it is not known", () => {
    expect(pop("/p/x?task=3", { entryTabId: null }).result.action).toBe("update");
  });

  it("does not ask at the first judgement after mounting", () => {
    const { result } = pop("/p/x?task=1", { entryTabId: "gone", firstInMount: true });

    expect(result.action).toBe("switch");
    expect(result.state.activeId).toBe("A");
  });

  it("does not ask in the single-tab mode", () => {
    const { result } = pop("/p/x?task=3", { entryTabId: "gone", singleTab: true });

    expect(result.action).toBe("update");
  });

  it("does not ask for a link or a page's own change", () => {
    const { result } = pop("/p/x?task=3", { entryTabId: "A", navigationType: "PUSH" });

    expect(result.action).toBe("update");
  });
});

describe("reconcileLocation, row 4: POP to another path within the same mount", () => {
  it("navigates back to the active tab's URL without adding or removing tabs", () => {
    const state = threeTabs();

    expect(reconcileLocation(input(state, "/p/A", { navigationType: "POP" }), context())).toEqual({
      action: "redirect",
      state,
      navigateTo: "/p/B?view=overview",
      notice: null,
    });
  });
});

describe("reconcileLocation in the single-tab mode", () => {
  it("opens the POP target as the one tab instead of going back to it", () => {
    const state = stateOf([tab("B", "/p/B")], "B");

    const result = reconcileLocation(
      input(state, "/p/A", { navigationType: "POP", singleTab: true }),
      context(),
    );

    expect(result.action).toBe("open");
    expect(result.state.tabs.map((each) => each.url)).toEqual(["/p/A"]);
    expect(result.navigateTo).toBeNull();
  });
});

describe("reconcileLocation, row 5: any other page change", () => {
  it("switches silently to an open tab", () => {
    const result = reconcileLocation(input(threeTabs(), "/p/A"), context());

    expect(result).toMatchObject({ action: "switch", navigateTo: null, notice: null });
    expect(result.state.activeId).toBe("A");
  });

  it("opens a new tab to the right of the active one", () => {
    const result = reconcileLocation(input(threeTabs(), "/p/D"), context());

    expect(result.action).toBe("open");
    expect(ids(result.state)).toEqual(["A", "B", "new-1", "C"]);
  });

  it("refuses at the cap when every tab has unsaved changes and goes back to the active tab", () => {
    const tabs = plainTabs("A", "B", "C", "D", "E", "F", "G", "H").map((each) => ({
      ...each,
      unsaved: true,
    }));
    const state = stateOf(tabs, "C");

    expect(reconcileLocation(input(state, "/p/new"), context())).toEqual({
      action: "block",
      state,
      navigateTo: "/p/C",
      notice: "capBlocked",
    });
  });

  it("evicts silently at the cap", () => {
    const state = stateOf(plainTabs("A", "B", "C", "D", "E", "F", "G", "H"), "H");

    const result = reconcileLocation(input(state, "/p/new"), context());

    expect(result).toMatchObject({ action: "open", notice: null });
    expect(closedUrls(result.state)).toEqual(["/p/A"]);
  });

  it("opens on every change, POP included, while no tab is active in this mount", () => {
    const result = reconcileLocation(
      input(stateOf([], null, [], []), "/p/A", { navigationType: "POP" }),
      context(),
    );

    expect(result.action).toBe("open");
    expect(result.state.activeId).toBe("new-1");
  });
});

describe("reconcileLocation and the fresh marks (只有這次到達才新開的頁籤)", () => {
  it("marks a tab the open rule just opened as fresh", () => {
    const result = reconcileLocation(input(threeTabs(), "/p/D"), context());

    expect(result.action).toBe("open");
    expect(result.state.freshIds).toEqual(["new-1"]);
  });

  it("marks the opened tab on the first judgement of a mount too", () => {
    const result = reconcileLocation(input(threeTabs(), "/p/D", { firstInMount: true }), context());

    expect(result.state.freshIds).toEqual(["new-1"]);
  });

  it("does not mark a tab it only switches to", () => {
    const result = reconcileLocation(input(threeTabs(), "/p/A"), context());

    expect(result.action).toBe("switch");
    expect(result.state.freshIds).toEqual([]);
  });

  it("does not mark the tab it syncs, or the one restored after a reload", () => {
    const synced = reconcileLocation(
      input(threeTabs(), "/p/C", { expectedUrl: "/p/C" }),
      context(),
    );
    const restored = reconcileLocation(
      input(threeTabs(), "/p/B?view=overview", { firstInMount: true }),
      context(),
    );

    expect(synced.action).toBe("sync");
    expect(synced.state.freshIds).toEqual([]);
    expect(restored.state.freshIds).toEqual([]);
  });

  it("marks the one tab of the single-tab mode on every arrival", () => {
    const result = reconcileLocation(
      input(stateOf(plainTabs("A"), "A"), "/p/D", { singleTab: true }),
      context(),
    );

    expect(result.state.freshIds).toEqual(["new-1"]);
  });
});

describe("reconcileLocation and a page told apart by named params", () => {
  /** Task T-1's workspace on item 2 (W), its review on item 3 (R), and the list (L). */
  function workspaces(activeId: string | null): WorkspaceTabsState {
    return stateOf(
      [
        tab("L", "/p/L"),
        tab("W", itemUrl("2"), { declaration: ITEM_WORKSPACE, taskId: "T-1" }),
        tab("R", itemUrl("3", "T-1", "reviewer"), { declaration: ITEM_WORKSPACE, taskId: "T-1" }),
      ],
      activeId,
    );
  }

  /** The input for arriving at `url`, one of ITEM_WORKSPACE's locations. */
  function at(
    state: WorkspaceTabsState,
    url: string,
    overrides: Partial<ReconcileInput> = {},
  ): ReconcileInput {
    return input(state, url, { arrival: arrival(url, ITEM_WORKSPACE), ...overrides });
  }

  it.each(["PUSH", "REPLACE", "POP"] as const)(
    "updates the active tab when a %s changes only the item",
    (navigationType) => {
      const result = reconcileLocation(
        at(workspaces("W"), itemUrl("4"), { navigationType }),
        context(),
      );

      expect(result).toMatchObject({ action: "update", navigateTo: null, notice: null });
      expect(result.state.activeId).toBe("W");
      expect(result.state.tabs[1]?.url).toBe(itemUrl("4"));
      expect(ids(result.state)).toEqual(["L", "W", "R"]);
    },
  );

  it("在工作區裡點別的任務: opens it to the right, and the first task keeps its address", () => {
    const result = reconcileLocation(at(workspaces("W"), itemUrl("1", "T-2")), context());

    expect(result).toMatchObject({ action: "open", navigateTo: null, notice: null });
    expect(ids(result.state)).toEqual(["L", "W", "new-1", "R"]);
    expect(result.state.tabs[1]?.url).toBe(itemUrl("2"));
    expect(result.state.tabs[2]).toMatchObject({ url: itemUrl("1", "T-2"), taskId: "T-2" });
    expect(result.state.freshIds).toEqual(["new-1"]);
  });

  it("點已開著的另一種模式: switches to it at the address that was clicked, without a notice", () => {
    const review = itemUrl("1", "T-1", "reviewer");

    const result = reconcileLocation(at(workspaces("W"), review), context());

    expect(result).toMatchObject({ action: "switch", navigateTo: null, notice: null });
    expect(result.state.activeId).toBe("R");
    expect(result.state.tabs.map((each) => each.url)).toEqual(["/p/L", itemUrl("2"), review]);
  });

  it("上一頁不換成別的任務: a POP to another task goes back to the active tab", () => {
    const state = workspaces("W");

    expect(
      reconcileLocation(at(state, itemUrl("1", "T-2"), { navigationType: "POP" }), context()),
    ).toEqual({ action: "redirect", state, navigateTo: itemUrl("2"), notice: null });
  });

  it("marks the open tab the first judgement lands on as fresh, on a reload or another item", () => {
    for (const [url, activeId] of [
      [itemUrl("2"), "W"],
      [itemUrl("5"), "L"],
    ] as const) {
      const result = reconcileLocation(
        at(workspaces(activeId), url, { firstInMount: true, navigationType: "POP" }),
        context(),
      );

      expect(result.action).toBe("switch");
      expect(result.state.tabs[1]?.url).toBe(url);
      expect(result.state.freshIds).toEqual(["W"]);
    }
  });

  it("does not mark an open page told apart another way on the first judgement", () => {
    const state = stateOf([tab("N", "/task-new", { declaration: TASK_NEW })], "N");

    const result = reconcileLocation(
      input(state, "/task-new", {
        arrival: arrival("/task-new", TASK_NEW),
        firstInMount: true,
      }),
      context(),
    );

    expect(result.action).toBe("switch");
    expect(result.state.freshIds).toEqual([]);
  });

  it("does not mark an open tab it switches to later, nor when no tab is active any more", () => {
    const later = reconcileLocation(at(workspaces("L"), itemUrl("5")), context());
    const noneActive = reconcileLocation(at(workspaces(null), itemUrl("5")), context());

    expect(later).toMatchObject({ action: "switch", state: { activeId: "W", freshIds: [] } });
    expect(noneActive).toMatchObject({ action: "switch", state: { activeId: "W", freshIds: [] } });
  });
});
