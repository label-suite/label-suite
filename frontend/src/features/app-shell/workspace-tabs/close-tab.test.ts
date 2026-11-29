/**
 * Closing one tab (workspace-tabs design D4, D6; specs/workspace-tabs
 * 「關閉有未儲存變更的頁籤時沿用該頁的確認對話」「關閉頁籤後焦點依側欄的焦點規則移動」
 * 「換成攔阻畫面的頁籤由使用者主動關閉時不再確認」): the new state, where focus
 * goes, and for unsaved tabs the two-step "switch over, then confirm" result.
 */
import { describe, expect, it } from "vitest";

import { closeAfterConfirm, closeTab, requestClose } from "./close-tab";
import { setBlocked } from "./tab-flags";
import { closedUrls, context, ids, plainTabs, stateOf } from "./tab-fixtures.test-helper";

describe("closeTab focus targets", () => {
  it("關閉作用中的頁籤後焦點移動: the right neighbour becomes active and takes focus", () => {
    const result = closeTab(stateOf(plainTabs("A", "B", "C", "D"), "B"), "B", context(4000));

    expect(ids(result.state)).toEqual(["A", "C", "D"]);
    expect(result.state.activeId).toBe("C");
    expect(result.state.tabs[1]?.lastActiveAt).toBe(4000);
    expect(result.focus).toEqual({ type: "tab", tabId: "C" });
    expect(result.navigateTo).toBe("/p/C");
    expect(closedUrls(result.state)).toEqual(["/p/B"]);
  });

  it("關閉最右側的作用中頁籤後焦點移動: the left neighbour", () => {
    const result = closeTab(stateOf(plainTabs("A", "B", "C"), "C"), "C", context());

    expect(ids(result.state)).toEqual(["A", "B"]);
    expect(result.state.activeId).toBe("B");
    expect(result.focus).toEqual({ type: "tab", tabId: "B" });
  });

  it("關閉非作用中的頁籤不動焦點", () => {
    const result = closeTab(stateOf(plainTabs("A", "B", "C"), "A"), "C", context());

    expect(ids(result.state)).toEqual(["A", "B"]);
    expect(result.state.activeId).toBe("A");
    expect(result.focus).toEqual({ type: "none" });
    expect(result.navigateTo).toBeNull();
  });

  it("關閉鈕持有焦點時關閉非作用中的頁籤: focus goes to the active tab", () => {
    const result = closeTab(stateOf(plainTabs("A", "B", "C"), "A"), "C", context(), {
      closeButtonFocused: true,
    });

    expect(result.state.activeId).toBe("A");
    expect(result.focus).toEqual({ type: "tab", tabId: "A" });
  });

  it("關閉後沒有任何工作頁籤: focus lands on the empty-state title", () => {
    const result = closeTab(stateOf(plainTabs("A"), "A"), "A", context());

    expect(result.state.tabs).toEqual([]);
    expect(result.state.activeId).toBeNull();
    expect(result.focus).toEqual({ type: "emptyTitle" });
    expect(result.navigateTo).toBeNull();
  });

  it("forgets the closed tab's blocked mark", () => {
    const state = setBlocked(stateOf(plainTabs("A", "B"), "A"), "B", true);

    expect(closeTab(state, "B", context()).state.blockedIds).toEqual([]);
  });
});

describe("requestClose", () => {
  it("closes a tab without unsaved changes at once (其餘頁面一律視為沒有未儲存變更)", () => {
    const request = requestClose(stateOf(plainTabs("A", "B"), "A"), "B", context());

    expect(request.type).toBe("closed");
    if (request.type === "closed") expect(ids(request.state)).toEqual(["A"]);
  });

  it("asks the active tab's own confirmation when it has unsaved changes", () => {
    const tabs = plainTabs("A", "B").map((each) => ({ ...each, unsaved: each.id === "A" }));

    expect(requestClose(stateOf(tabs, "A"), "A", context())).toEqual({
      type: "confirm",
      tabId: "A",
    });
  });

  it("關閉有未儲存變更的非作用中頁籤先切過去, remembering where to go back", () => {
    const tabs = plainTabs("A", "B").map((each) => ({ ...each, unsaved: each.id === "B" }));

    const request = requestClose(stateOf(tabs, "A"), "B", context(6000));

    expect(request).toMatchObject({
      type: "switchThenConfirm",
      tabId: "B",
      navigateTo: "/p/B",
      returnToId: "A",
    });
    if (request.type !== "switchThenConfirm") return;
    expect(request.state.activeId).toBe("B");
    expect(ids(request.state)).toEqual(["A", "B"]);
  });

  it("ignores a tab that is not open", () => {
    expect(requestClose(stateOf(plainTabs("A"), "A"), "Z", context())).toEqual({
      type: "ignored",
    });
  });

  it("回報攔阻後使用者主動關閉直接關, and the unsaved flag stays until then", () => {
    const tabs = plainTabs("A", "B").map((each) => ({ ...each, unsaved: each.id === "B" }));
    const blocked = setBlocked(stateOf(tabs, "B"), "B", true);

    expect(blocked.tabs[1]?.unsaved).toBe(true);
    const request = requestClose(blocked, "B", context());

    expect(request.type).toBe("closed");
    if (request.type === "closed") expect(ids(request.state)).toEqual(["A"]);
  });

  it("asks again once the page reports it is no longer blocked", () => {
    const tabs = plainTabs("A", "B").map((each) => ({ ...each, unsaved: each.id === "B" }));
    const restored = setBlocked(setBlocked(stateOf(tabs, "B"), "B", true), "B", false);

    expect(requestClose(restored, "B", context())).toEqual({ type: "confirm", tabId: "B" });
  });
});

describe("closeAfterConfirm", () => {
  it("確認關閉非作用中的未儲存頁籤後回到原本的頁籤, focus on it", () => {
    const tabs = plainTabs("A", "B", "C").map((each) => ({ ...each, unsaved: each.id === "B" }));

    const result = closeAfterConfirm(stateOf(tabs, "B"), "B", "A", context(8000));

    expect(ids(result.state)).toEqual(["A", "C"]);
    expect(result.state.activeId).toBe("A");
    expect(result.state.tabs[0]?.lastActiveAt).toBe(8000);
    expect(result.focus).toEqual({ type: "tab", tabId: "A" });
    expect(result.navigateTo).toBe("/p/A");
  });

  it("falls back to the ordinary neighbour when the original tab is gone", () => {
    const result = closeAfterConfirm(stateOf(plainTabs("B", "C"), "B"), "B", "A", context());

    expect(result.state.activeId).toBe("C");
    expect(result.focus).toEqual({ type: "tab", tabId: "C" });
  });
});
