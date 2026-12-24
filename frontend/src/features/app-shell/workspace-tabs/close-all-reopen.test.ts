/**
 * Close all and reopen (workspace-tabs design D1, D4, D6; specs/workspace-tabs
 * 「全部關閉只關沒有未儲存變更的頁籤」「重開剛關閉的頁籤」).
 */
import { describe, expect, it } from "vitest";

import { closeAll } from "./close-all";
import { closeTab } from "./close-tab";
import { reopenTab } from "./reopen-tab";
import { setBlocked } from "./tab-flags";
import {
  ITEM_WORKSPACE,
  closedUrls,
  context,
  ids,
  itemUrl,
  plainTabs,
  stateOf,
  tab,
} from "./tab-fixtures.test-helper";
import type { WorkspaceTabsState } from "./tab-model";

/** A–E with B and D unsaved, C active. */
function fiveWithTwoUnsaved(): WorkspaceTabsState {
  const tabs = plainTabs("A", "B", "C", "D", "E").map((each) => ({
    ...each,
    unsaved: each.id === "B" || each.id === "D",
  }));
  return stateOf(tabs, "C");
}

/** Reopens up to `limit` times or until the list is empty; the URLs in the order they came back. */
function reopenAll(start: WorkspaceTabsState, limit = 20): string[] {
  let state = start;
  const reopened: string[] = [];
  const shared = context();
  for (let round = 0; round < limit; round += 1) {
    const result = reopenTab(state, shared);
    if (result.type === "empty") return reopened;
    state = result.state;
    const active = state.tabs.find((each) => each.id === state.activeId);
    reopened.push(active?.url ?? "?");
  }
  return reopened;
}

describe("closeAll", () => {
  it("全部關閉跳過未儲存的: keeps B and D and counts them", () => {
    const result = closeAll(fiveWithTwoUnsaved(), context());

    expect(ids(result.state)).toEqual(["B", "D"]);
    expect(result.skipped).toBe(2);
  });

  it("全部關閉後焦點落在被跳過的: the leftmost skipped tab becomes active", () => {
    const result = closeAll(fiveWithTwoUnsaved(), context(3000));

    expect(result.state.activeId).toBe("B");
    expect(result.state.tabs[0]?.lastActiveAt).toBe(3000);
    expect(result.focus).toEqual({ type: "tab", tabId: "B" });
    expect(result.navigateTo).toBe("/p/B");
  });

  it("keeps an unsaved active tab active, with focus on it", () => {
    const state = { ...fiveWithTwoUnsaved(), activeId: "D" };

    const result = closeAll(state, context());

    expect(result.state.activeId).toBe("D");
    expect(result.focus).toEqual({ type: "tab", tabId: "D" });
    expect(result.navigateTo).toBeNull();
  });

  it("全部關閉後沒有頁籤: focus on the empty-state title, URL untouched", () => {
    const result = closeAll(stateOf(plainTabs("A", "B", "C"), "B"), context());

    expect(result.state.tabs).toEqual([]);
    expect(result.state.activeId).toBeNull();
    expect(result.skipped).toBe(0);
    expect(result.focus).toEqual({ type: "emptyTitle" });
    expect(result.navigateTo).toBeNull();
  });

  it("skips and counts a blocked tab that still has unsaved changes", () => {
    const tabs = [tab("A", "/p/A"), tab("B", "/p/B", { unsaved: true })];
    const state = setBlocked(stateOf(tabs, "A"), "B", true);

    const result = closeAll(state, context());

    expect(ids(result.state)).toEqual(["B"]);
    expect(result.state.activeId).toBe("B");
    expect(result.skipped).toBe(1);
  });

  it("全部關閉後可以逐一重開, in the reverse order of closing", () => {
    const closed = closeAll(fiveWithTwoUnsaved(), context()).state;

    expect(closedUrls(closed)).toEqual(["/p/E", "/p/C", "/p/A"]);
    const reopened = reopenAll(closed);
    expect(reopened).toEqual(["/p/E", "/p/C", "/p/A"]);
  });
});

describe("reopenTab", () => {
  it("重開剛關閉的頁籤: the closed URL comes back active", () => {
    const closed = closeTab(stateOf(plainTabs("A", "P"), "A"), "P", context()).state;

    const result = reopenTab(closed, context(5000));

    expect(result.type).toBe("opened");
    if (result.type !== "opened") return;
    const active = result.state.tabs.find((each) => each.id === result.state.activeId);
    expect(active?.url).toBe("/p/P");
    expect(active?.lastActiveAt).toBe(5000);
    expect(result.navigateTo).toBe("/p/P");
    expect(result.focus).toEqual({ type: "tab", tabId: active?.id });
    expect(result.state.recentlyClosed).toEqual([]);
  });

  it("重開依後關的先出", () => {
    let state = stateOf(plainTabs("X", "A", "B"), "X");
    state = closeTab(state, "A", context()).state;
    state = closeTab(state, "B", context()).state;

    expect(reopenAll(state)).toEqual(["/p/B", "/p/A"]);
  });

  it("最近關閉的清單滿了丟最舊: keeps T11 to T2, never T1, and reopens newest first", () => {
    const names = Array.from({ length: 11 }, (_, index) => `T${String(index + 1)}`);
    let state = stateOf(plainTabs("keep", ...names), "keep");
    for (const name of names) {
      state = closeTab(state, name, context()).state;
    }

    expect(closedUrls(state)).toEqual(
      names
        .slice(1)
        .reverse()
        .map((name) => `/p/${name}`),
    );
    expect(reopenAll(state, 7)).toEqual(
      names
        .slice(4)
        .reverse()
        .map((name) => `/p/${name}`),
    );
  });

  it("重開撞到已開的頁籤: switches to it and drops the entry", () => {
    let state = stateOf(plainTabs("A", "P"), "A");
    state = closeTab(state, "P", context()).state;
    state = { ...state, tabs: [...state.tabs, tab("P2", "/p/P")] };

    const result = reopenTab(state, context());

    expect(result).toMatchObject({ type: "switched", navigateTo: "/p/P" });
    if (result.type !== "switched") return;
    expect(result.state.activeId).toBe("P2");
    expect(result.state.tabs).toHaveLength(2);
    expect(result.state.recentlyClosed).toEqual([]);
    expect(result.focus).toEqual({ type: "tab", tabId: "P2" });
  });

  it("重開時同一個頁籤已開著就停在目前那一筆", () => {
    const workspace = { declaration: ITEM_WORKSPACE };
    const closed = closeTab(
      stateOf([tab("A", "/p/A"), tab("W2", itemUrl("2"), workspace)], "A"),
      "W2",
      context(),
    ).state;
    const state = { ...closed, tabs: [...closed.tabs, tab("W5", itemUrl("5"), workspace)] };

    const result = reopenTab(state, context());

    expect(result).toMatchObject({ type: "switched", navigateTo: itemUrl("5") });
    if (result.type !== "switched") return;
    expect(result.state.activeId).toBe("W5");
    expect(result.state.tabs.map((each) => each.url)).toEqual(["/p/A", itemUrl("5")]);
  });

  it("清單空時不能重開", () => {
    expect(reopenTab(stateOf(plainTabs("A"), "A"), context())).toEqual({ type: "empty" });
  });

  it("puts the entry back when the cap refuses the reopen", () => {
    const full = plainTabs("A", "B", "C", "D", "E", "F", "G", "H").map((each) => ({
      ...each,
      unsaved: true,
    }));
    const state = stateOf(full, "A", [
      {
        url: "/p/Z",
        display: tab("Z", "/p/Z").display,
        taskName: null,
        taskId: null,
      },
    ]);

    const result = reopenTab(state, context());

    expect(result).toEqual({ type: "blocked", state, navigateTo: "/p/A" });
  });

  it("marks a reopened tab as fresh, but not one it only switches to", () => {
    let state = stateOf(plainTabs("A", "P"), "A");
    state = closeTab(state, "P", context()).state;

    const opened = reopenTab(state, context());

    expect(opened).toMatchObject({ type: "opened" });
    if (opened.type !== "opened") return;
    expect(opened.state.freshIds).toEqual(["new-1"]);

    const clash = {
      ...state,
      tabs: [...state.tabs, tab("P2", "/p/P")],
    };
    const switched = reopenTab(clash, context());
    expect(switched).toMatchObject({ type: "switched" });
    if (switched.type !== "switched") return;
    expect(switched.state.freshIds).toEqual([]);
  });
});
