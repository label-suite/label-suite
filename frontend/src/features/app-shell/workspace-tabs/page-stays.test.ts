/**
 * pageStays (list-page-stays-mounted system-design §一條規則), one case for
 * each row of its table: while a location change is not judged yet, the page
 * on screen stays only when the change will do nothing but rewrite the tab
 * that page belongs to.
 */
import { describe, expect, it } from "vitest";

import { pageStays, type NavigationKind } from "./reconcile-location";
import {
  ITEM_WORKSPACE,
  PLAIN,
  TASK_DETAIL,
  arrival,
  itemUrl,
  stateOf,
  tab,
} from "./tab-fixtures.test-helper";
import type { WorkspaceTabDeclaration } from "./declaration";
import type { WorkspaceTab } from "./tab-model";

/** A list whose task is in the query. */
const TASK_LIST: WorkspaceTabDeclaration = { ...PLAIN, taskIdParam: { query: "task_id" } };

/** Whether the page of active tab A stays when the location becomes `url`. */
function stays(
  url: string,
  {
    tabs,
    declaration = TASK_LIST,
    params = {},
    activeId = "A",
    pageTabId = "A",
    sidebarLink = false,
    navigationType = "PUSH",
    blockedIds = [],
  }: {
    tabs: WorkspaceTab[];
    declaration?: WorkspaceTabDeclaration;
    params?: Record<string, string>;
    activeId?: string | null;
    pageTabId?: string | null;
    sidebarLink?: boolean;
    navigationType?: NavigationKind;
    blockedIds?: string[];
  },
): boolean {
  return pageStays({
    state: stateOf(tabs, activeId, [], blockedIds),
    arrival: arrival(url, declaration, params),
    pageTabId,
    sidebarLink,
    navigationType,
  });
}

/** Tab A on the list of task 1. */
const LIST = [tab("A", "/list?task_id=1&page=2", { declaration: TASK_LIST })];

describe("pageStays: only the view state changes", () => {
  it("keeps the page when it searches, filters, pages or tidies its address", () => {
    expect(stays("/list?task_id=1&keyword=news", { tabs: LIST })).toBe(true);
  });

  it("keeps the page when nothing changed, a blocked one too", () => {
    const url = "/list?task_id=1&page=2";
    expect(stays(url, { tabs: LIST })).toBe(true);
    expect(stays(url, { tabs: LIST, blockedIds: ["A"] })).toBe(true);
  });

  it("keeps the page when a sidebar link leads to the address it is at", () => {
    expect(stays("/list?task_id=1&page=2", { tabs: LIST, sidebarLink: true })).toBe(true);
  });

  it("compares the path alone when the route names no task", () => {
    const tabs = [tab("A", "/p/A?task_id=1")];
    expect(stays("/p/A?task_id=2", { tabs, declaration: PLAIN })).toBe(true);
    expect(stays("/p/B?task_id=1", { tabs, declaration: PLAIN })).toBe(false);
  });

  it("takes a task named by the path from the path", () => {
    const tabs = [tab("A", "/t/T-1?view=a", { declaration: TASK_DETAIL, taskId: "T-1" })];
    const same = { tabs, declaration: TASK_DETAIL, params: { taskId: "T-1" } };
    const other = { tabs, declaration: TASK_DETAIL, params: { taskId: "T-2" } };
    expect(stays("/t/T-1?view=b", same)).toBe(true);
    expect(stays("/t/T-2?view=a", other)).toBe(false);
  });
});

describe("pageStays: anything else takes the page away first", () => {
  it("another path, as when Back leaves the page or an open is refused", () => {
    expect(stays("/dashboard", { tabs: LIST })).toBe(false);
  });

  it("a sidebar link to the same path with another query", () => {
    expect(stays("/list?task_id=1", { tabs: LIST, sidebarLink: true })).toBe(false);
  });

  it("another task, or none, on the same path", () => {
    expect(stays("/list?task_id=2&page=2", { tabs: LIST })).toBe(false);
    expect(stays("/list?page=2", { tabs: LIST })).toBe(false);
  });

  it("reads the task from the tab's address, not from what the tab remembers", () => {
    const tabs = [tab("A", "/list?task_id=1", { declaration: TASK_LIST, taskId: "2" })];
    expect(stays("/list?task_id=2", { tabs })).toBe(false);
    expect(stays("/list?task_id=1&page=2", { tabs })).toBe(true);
  });

  it("the conditions of another open tab", () => {
    const tabs = [...LIST, tab("B", "/list?task_id=1&keyword=new", { declaration: TASK_LIST })];
    expect(stays("/list?keyword=new&task_id=1", { tabs })).toBe(false);
  });

  it("another tab became active and the address has not followed", () => {
    const tabs = [...LIST, tab("B", "/list?task_id=1&page=3", { declaration: TASK_LIST })];
    expect(stays("/list?task_id=1&page=2", { tabs, activeId: "B" })).toBe(false);
  });

  it("A was closed for B on the same path and the address is still A's", () => {
    const tabs = [tab("B", "/list?task_id=1&page=3", { declaration: TASK_LIST })];
    expect(stays("/list?task_id=1&page=2", { tabs, activeId: "B", pageTabId: "A" })).toBe(false);
  });

  it("the tab layer is about to navigate itself", () => {
    expect(stays("/list?task_id=1&page=3", { tabs: LIST, pageTabId: null })).toBe(false);
  });

  it("the tab shows the screen without permission", () => {
    expect(stays("/list?task_id=1&page=3", { tabs: LIST, blockedIds: ["A"] })).toBe(false);
  });

  it("no tab is active", () => {
    expect(stays("/list?task_id=1", { tabs: [], activeId: null, pageTabId: null })).toBe(false);
  });
});

describe("pageStays: a page told apart by named params", () => {
  const tabs = [tab("A", itemUrl("1"), { declaration: ITEM_WORKSPACE })];

  it("stays for another item and leaves for another task or role, as before", () => {
    const options = { tabs, declaration: ITEM_WORKSPACE };
    expect(stays(itemUrl("2"), options)).toBe(true);
    expect(stays(itemUrl("2", "T-2"), options)).toBe(false);
    expect(stays(itemUrl("2", "T-1", "reviewer"), options)).toBe(false);
  });

  it("leaves the screen without permission, so the next item is checked anew", () => {
    const options = { tabs, declaration: ITEM_WORKSPACE, blockedIds: ["A"] };
    expect(stays(itemUrl("2"), options)).toBe(false);
    expect(stays(itemUrl("2"), { ...options, navigationType: "POP" })).toBe(false);
    expect(stays(itemUrl("1"), options)).toBe(true);
  });

  it("stays blocked while it puts its own address back to the item it was refused from", () => {
    const options = { tabs, declaration: ITEM_WORKSPACE, blockedIds: ["A"] };
    expect(stays(itemUrl("2"), { ...options, navigationType: "REPLACE" })).toBe(true);
    // A list has no such step: every other address is checked anew.
    const list = { tabs: LIST, navigationType: "REPLACE" } as const;
    expect(stays("/list?task_id=1&page=3", { ...list, blockedIds: ["A"] })).toBe(false);
  });

  it("leaves when the page on screen is another tab's, or a sidebar link was followed", () => {
    const options = { tabs, declaration: ITEM_WORKSPACE };
    expect(stays(itemUrl("2"), { ...options, pageTabId: "B" })).toBe(false);
    expect(stays(itemUrl("2"), { ...options, pageTabId: null })).toBe(false);
    expect(stays(itemUrl("2"), { ...options, sidebarLink: true })).toBe(false);
  });
});
