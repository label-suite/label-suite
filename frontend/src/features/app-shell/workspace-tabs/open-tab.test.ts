/**
 * The open rule (workspace-tabs design D1–D4; specs/workspace-tabs 「開啟頁籤
 * 依同一性規則去重並插在作用中頁籤右邊」 and 「頁籤數上限 8 個…」): switch to an
 * open tab with the same identity, otherwise insert to the right of the
 * active tab, evicting the longest-unused tab without unsaved changes at the
 * cap, or refusing when every tab has unsaved changes.
 */
import { describe, expect, it } from "vitest";

import { openOrSwitch } from "./open-tab";
import {
  ITEM_WORKSPACE,
  PLAIN,
  TASK_DETAIL,
  TASK_NEW,
  WORKSPACE,
  arrival,
  closedUrls,
  context,
  ids,
  itemUrl,
  plainTabs,
  stateOf,
  tab,
} from "./tab-fixtures.test-helper";

describe("openOrSwitch", () => {
  it("新頁籤插在作用中頁籤右邊", () => {
    const state = stateOf(plainTabs("A", "B", "C"), "A");

    const outcome = openOrSwitch(state, arrival("/p/D"), context(5000));

    expect(outcome.type).toBe("opened");
    expect(ids(outcome.state)).toEqual(["A", "new-1", "B", "C"]);
    expect(outcome.state.activeId).toBe("new-1");
    const opened = outcome.state.tabs[1];
    expect(opened?.url).toBe("/p/D");
    expect(opened?.lastActiveAt).toBe(5000);
  });

  it("appends at the end when no tab is active", () => {
    const outcome = openOrSwitch(stateOf(plainTabs("A"), null), arrival("/p/D"), context());

    expect(ids(outcome.state)).toEqual(["A", "new-1"]);
  });

  it("同一頁再點一次切到既有頁籤", () => {
    const state = stateOf(
      [tab("dashboard", "/dashboard/dashboard", { lastActiveAt: 1 }), tab("B", "/p/B")],
      "B",
    );

    const outcome = openOrSwitch(state, arrival("/dashboard/dashboard"), context(7000));

    expect(outcome).toMatchObject({ type: "switched", tabId: "dashboard", navigateTo: null });
    expect(ids(outcome.state)).toEqual(["dashboard", "B"]);
    expect(outcome.state.activeId).toBe("dashboard");
    expect(outcome.state.tabs[0]?.lastActiveAt).toBe(7000);
  });

  it("同一任務的標記與審核各一個頁籤, and 例外處置 is a third", () => {
    const annotate = tab("annotate", "/tasks/T-1/workspace?mode=annotate", {
      declaration: WORKSPACE,
    });
    let state = stateOf([annotate], "annotate");

    const review = openOrSwitch(
      state,
      arrival("/tasks/T-1/workspace?mode=review", WORKSPACE, { taskId: "T-1" }),
      context(),
    );
    expect(review.type).toBe("opened");
    state = review.state;
    const exception = openOrSwitch(
      state,
      arrival("/tasks/T-1/workspace?mode=exception", WORKSPACE, { taskId: "T-1" }),
      context(),
    );

    expect(exception.type).toBe("opened");
    expect(exception.state.tabs.map((each) => each.display.title)).toMatchObject([
      { chipKey: "workspaceTabs.chip.annotate" },
      { chipKey: "workspaceTabs.chip.review" },
      { chipKey: "workspaceTabs.chip.exceptionDisposition" },
    ]);
    expect(exception.state.tabs[2]?.taskId).toBe("T-1");
  });

  it("新增任務只能開一個: another entry with other params switches to it", () => {
    const state = stateOf(
      [tab("new", "/task-new?from=list", { declaration: TASK_NEW }), tab("B", "/p/B")],
      "B",
    );

    const outcome = openOrSwitch(state, arrival("/task-new?from=dashboard", TASK_NEW), context());

    expect(outcome).toMatchObject({
      type: "switched",
      tabId: "new",
      navigateTo: "/task-new?from=list",
    });
    expect(ids(outcome.state)).toEqual(["new", "B"]);
  });

  it("同一任務不同階段各一個頁籤", () => {
    const dryRun = tab("dry", "/tasks/T-1/detail?stage=dry_run&round=1", {
      declaration: TASK_DETAIL,
    });

    const outcome = openOrSwitch(
      stateOf([dryRun], "dry"),
      arrival("/tasks/T-1/detail?stage=official", TASK_DETAIL, { taskId: "T-1" }),
      context(),
    );

    expect(outcome.type).toBe("opened");
    expect(outcome.state.tabs).toHaveLength(2);
  });

  it("達上限時淘汰最久沒用的, pushing it onto the recently closed list", () => {
    const tabs = plainTabs("A", "B", "C", "D", "E", "F", "G", "H");
    tabs[0] = { ...tabs[0], ...tab("X", "/p/X", { lastActiveAt: 0 }) };
    const state = stateOf(tabs, "H");

    const outcome = openOrSwitch(state, arrival("/p/new"), context());

    expect(outcome.type).toBe("opened");
    expect(ids(outcome.state)).not.toContain("X");
    expect(outcome.state.tabs).toHaveLength(8);
    expect(outcome.state.activeId).toBe("new-1");
    expect(closedUrls(outcome.state)).toEqual(["/p/X"]);
  });

  it("有未儲存變更的頁籤不被淘汰 (例外處置還沒送出也算未儲存)", () => {
    const tabs = plainTabs("X", "Y", "C", "D", "E", "F", "G", "H");
    tabs[0] = tab("X", "/tasks/T-1/workspace?mode=exception", {
      declaration: WORKSPACE,
      lastActiveAt: 1,
      unsaved: true,
    });

    const outcome = openOrSwitch(stateOf(tabs, "H"), arrival("/p/new"), context());

    expect(ids(outcome.state)).toContain("X");
    expect(ids(outcome.state)).not.toContain("Y");
  });

  it("全部都有未儲存變更時擋下, leaving everything as it was", () => {
    const tabs = plainTabs("A", "B", "C", "D", "E", "F", "G", "H").map((each) => ({
      ...each,
      unsaved: true,
    }));
    const state = stateOf(tabs, "C");

    const outcome = openOrSwitch(state, arrival("/p/new"), context());

    expect(outcome).toEqual({ type: "blocked", state, navigateTo: "/p/C" });
  });

  it("does not evict a blocked tab with unsaved changes, and does evict a blocked one without", () => {
    const tabs = plainTabs("A", "B", "C", "D", "E", "F", "G", "H");
    tabs[0] = { ...tabs[0], ...tab("A", "/p/A", { lastActiveAt: 1, unsaved: true }) };
    const state = stateOf(tabs, "H", [], ["A", "B"]);

    const outcome = openOrSwitch(state, arrival("/p/new"), context());

    expect(ids(outcome.state)).toContain("A");
    expect(ids(outcome.state)).not.toContain("B");
    expect(outcome.state.blockedIds).toEqual(["A"]);
  });

  it("淘汰判定只看觸發那一刻: a flag set after the open changes nothing", () => {
    const tabs = plainTabs("X", "B", "C", "D", "E", "F", "G", "H");
    const outcome = openOrSwitch(stateOf(tabs, "H"), arrival("/p/new"), context());

    const later = { ...outcome.state, tabs: outcome.state.tabs.map((each) => ({ ...each })) };

    expect(ids(later)).not.toContain("X");
    expect(closedUrls(later)).toEqual(["/p/X"]);
  });

  it("不同模組的頁籤互不影響", () => {
    const detail = tab("detail", "/tasks/T-1/detail", { declaration: TASK_DETAIL });
    const list = tab("list", "/analysis-list?page=2");
    const state = stateOf([detail, list], "list");

    const outcome = openOrSwitch(
      state,
      arrival("/tasks/T-1/detail", TASK_DETAIL, { taskId: "T-1" }),
      context(),
    );

    expect(outcome).toMatchObject({ type: "switched", tabId: "detail" });
    expect(outcome.state.tabs[1]).toEqual(list);
  });

  it("replaces the only tab in single-tab mode and keeps no recently closed list", () => {
    const state = stateOf(plainTabs("A"), "A");

    const outcome = openOrSwitch(state, arrival("/p/B"), context(), { singleTab: true });

    expect(outcome.type).toBe("opened");
    expect(outcome.state.tabs.map((each) => each.url)).toEqual(["/p/B"]);
    expect(outcome.state.recentlyClosed).toEqual([]);
  });

  it("新的頁面種類只靠宣告就能開成頁籤 (model part)", () => {
    const review = {
      ...WORKSPACE,
      kind: "brandNewKind",
      title: {
        chip: {
          param: "mode",
          values: {
            first: { key: "test:chip.first", tone: "neutral" as const },
            second: { key: "test:chip.second", tone: "info" as const },
          },
          fallback: { key: "test:chip.first", tone: "neutral" as const },
        },
        kindNameKey: "test:kindName",
      },
    };
    let state = stateOf([], null);
    const shared = context();
    for (const url of ["/new-kind/T-1?mode=first", "/new-kind/T-1?mode=second"]) {
      state = openOrSwitch(state, arrival(url, review, { taskId: "T-1" }), shared).state;
    }
    const third = openOrSwitch(
      state,
      arrival("/new-kind/T-1?mode=first", review, { taskId: "T-1" }),
      shared,
    );

    expect(third.type).toBe("switched");
    expect(third.state.tabs.map((each) => each.display.title)).toMatchObject([
      { chipKey: "test:chip.first" },
      { chipKey: "test:chip.second" },
    ]);
    expect(PLAIN.kind).not.toBe(review.kind);
  });
});

describe("openOrSwitch to an open page told apart by named params", () => {
  /** The list active, and the annotator's workspace on item 2 behind it. */
  function listAndWorkspace(scrollY = 0) {
    const workspace = tab("W", itemUrl("2"), {
      declaration: ITEM_WORKSPACE,
      taskId: "T-1",
      taskName: "新聞情緒標記",
      unsaved: true,
      scrollY,
    });
    const review = tab("R", itemUrl("3", "T-1", "reviewer"), {
      declaration: ITEM_WORKSPACE,
      taskId: "T-1",
    });
    return stateOf([tab("L", "/p/list"), workspace, review], "L");
  }

  it("從清單點另一筆: the tab takes the address that was clicked and keeps its name and flag", () => {
    const state = listAndWorkspace();

    const outcome = openOrSwitch(state, arrival(itemUrl("5"), ITEM_WORKSPACE), context(8000));

    expect(outcome).toMatchObject({ type: "switched", tabId: "W", navigateTo: null });
    expect(ids(outcome.state)).toEqual(["L", "W", "R"]);
    expect(outcome.state.activeId).toBe("W");
    expect(outcome.state.tabs[1]).toMatchObject({
      url: itemUrl("5"),
      taskId: "T-1",
      taskName: "新聞情緒標記",
      unsaved: true,
      lastActiveAt: 8000,
    });
    expect(outcome.state.tabs[2]).toEqual(state.tabs[2]);
  });

  it("takes the display of the address that was clicked, such as a chip from the default mode", () => {
    const outcome = openOrSwitch(
      listAndWorkspace(),
      arrival("/item?task_id=T-1&sample_id=5", ITEM_WORKSPACE),
      context(),
    );

    expect(outcome.state.tabs[1]?.url).toBe("/item?task_id=T-1&sample_id=5");
    expect(outcome.state.tabs[1]?.display.title).toMatchObject({
      chipKey: "workspaceTabs.chip.annotate",
    });
    expect(outcome.state.tabs).toHaveLength(3);
  });

  it("starts another item at the top, and keeps the position of the same address", () => {
    const other = openOrSwitch(
      listAndWorkspace(600),
      arrival(itemUrl("5"), ITEM_WORKSPACE),
      context(),
    );
    const same = openOrSwitch(
      listAndWorkspace(600),
      arrival(itemUrl("2"), ITEM_WORKSPACE),
      context(),
    );

    expect(other.state.tabs[1]?.scrollY).toBe(0);
    expect(same.state.tabs[1]?.scrollY).toBe(600);
  });

  it("開滿未儲存的頁籤時仍點得到另一筆", () => {
    const tabs = [
      tab("W", itemUrl("2"), { declaration: ITEM_WORKSPACE }),
      ...plainTabs("A", "B", "C", "D", "E", "F", "G"),
    ].map((each) => ({ ...each, unsaved: true }));

    const outcome = openOrSwitch(
      stateOf(tabs, "G"),
      arrival(itemUrl("5"), ITEM_WORKSPACE),
      context(),
    );

    expect(outcome.type).toBe("switched");
    expect(outcome.state.tabs).toHaveLength(8);
    expect(outcome.state.tabs[0]).toMatchObject({ id: "W", url: itemUrl("5"), unsaved: true });
  });
});
