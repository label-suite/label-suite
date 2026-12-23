/**
 * The tab store and its sessionStorage copy (workspace-tabs design D1, D4,
 * D10): restored after a reload, read as empty for another owner, the single
 * tab mode when storage throws, exactly the stored fields of design D1, and
 * tampered URLs dropped. sessionStorage is replaced by an in-memory double or
 * by one that throws; nothing of this project is mocked.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isRecord } from "@/lib/type-guards";

import {
  WORKSPACE_TABS_STORAGE_KEY,
  clearWorkspaceTabs,
  commitWorkspaceTabs,
  consumeFresh,
  getWorkspaceTabsSnapshot,
  loadWorkspaceTabs,
  registerUnsavedConfirm,
  reportBlocked,
  reportTaskName,
  reportUnsaved,
  removeTab,
  subscribeWorkspaceTabs,
  unsavedConfirmFor,
  useActiveTabBlocked,
  useActiveTabFresh,
} from "./store";
import {
  ITEM_WORKSPACE,
  WORKSPACE,
  itemUrl,
  plainTabs,
  stateOf,
  tab,
} from "./tab-fixtures.test-helper";
import { toClosed } from "./tab-model";

/** An in-memory Storage. */
function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => {
      data.clear();
    },
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

/** A Storage whose every call throws, as when the browser refuses storage. */
function refusingStorage(): Storage {
  const refuse = (): never => {
    throw new DOMException("denied", "SecurityError");
  };
  return {
    length: 0,
    clear: refuse,
    getItem: refuse,
    key: refuse,
    removeItem: refuse,
    setItem: refuse,
  };
}

function useStorage(storage: Storage): Storage {
  vi.stubGlobal("sessionStorage", storage);
  return storage;
}

function stored(storage: Storage): unknown {
  const raw = storage.getItem(WORKSPACE_TABS_STORAGE_KEY);
  return raw === null ? null : JSON.parse(raw);
}

/** The sorted keys of a record, or a marker when it is not one. */
function keysOf(value: unknown): string[] {
  return isRecord(value) ? Object.keys(value).sort() : ["(not a record)"];
}

/** A, B, C with B active and one recently closed entry. */
function sample() {
  const tabs = plainTabs("A", "B", "C");
  const closed = toClosed(tab("Z", "/p/Z"));
  return stateOf(tabs, "B", [closed]);
}

beforeEach(() => {
  useStorage(memoryStorage());
  clearWorkspaceTabs();
});

afterEach(() => {
  clearWorkspaceTabs();
  vi.unstubAllGlobals();
});

describe("workspace tab store", () => {
  it("重新整理後頁籤還在: the list, the active tab and the recently closed list come back", () => {
    loadWorkspaceTabs("user-1");
    commitWorkspaceTabs(sample());
    const before = getWorkspaceTabsSnapshot().state;

    loadWorkspaceTabs("user-1");

    const after = getWorkspaceTabsSnapshot();
    expect(after.singleTab).toBe(false);
    expect(after.state.tabs).toEqual(before.tabs);
    expect(after.state.activeId).toBe("B");
    expect(after.state.recentlyClosed).toEqual(before.recentlyClosed);
  });

  it("reads another owner's tabs as empty", () => {
    loadWorkspaceTabs("user-1");
    commitWorkspaceTabs(sample());

    loadWorkspaceTabs("user-2");

    expect(getWorkspaceTabsSnapshot().state.tabs).toEqual([]);
    expect(getWorkspaceTabsSnapshot().state.recentlyClosed).toEqual([]);
  });

  it("clears the tabs, the recently closed list and the stored copy", () => {
    const storage = useStorage(memoryStorage());
    loadWorkspaceTabs("user-1");
    commitWorkspaceTabs(sample());

    clearWorkspaceTabs();
    clearWorkspaceTabs();

    expect(getWorkspaceTabsSnapshot().state).toEqual(stateOf([], null));
    expect(stored(storage)).toBeNull();
  });

  it("瀏覽器不讓記東西時退回單頁籤, without throwing", () => {
    useStorage(refusingStorage());

    expect(() => {
      loadWorkspaceTabs("user-1");
    }).not.toThrow();
    expect(getWorkspaceTabsSnapshot().singleTab).toBe(true);
    expect(() => {
      commitWorkspaceTabs(sample());
    }).not.toThrow();
    const { state } = getWorkspaceTabsSnapshot();
    expect(state.tabs.map((each) => each.id)).toEqual(["B"]);
    expect(state.recentlyClosed).toEqual([]);
  });

  it("falls back to one tab when only writing fails", () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    useStorage(storage);
    loadWorkspaceTabs("user-1");

    commitWorkspaceTabs(sample());

    expect(getWorkspaceTabsSnapshot().singleTab).toBe(true);
    expect(getWorkspaceTabsSnapshot().state.tabs).toHaveLength(1);
  });

  it("reads a different format version or shape as no data", () => {
    useStorage(
      memoryStorage({ [WORKSPACE_TABS_STORAGE_KEY]: JSON.stringify({ version: 99, tabs: [] }) }),
    );
    loadWorkspaceTabs("user-1");
    expect(getWorkspaceTabsSnapshot().state.tabs).toEqual([]);

    useStorage(memoryStorage({ [WORKSPACE_TABS_STORAGE_KEY]: "{not json" }));
    loadWorkspaceTabs("user-1");
    expect(getWorkspaceTabsSnapshot().state.tabs).toEqual([]);
  });

  it("舊格式的保存資料當成沒有資料: a version 1 copy with two names comes back empty", () => {
    loadWorkspaceTabs("user-1");
    commitWorkspaceTabs(sample());
    const data = stored(window.sessionStorage);
    if (!isRecord(data) || !Array.isArray(data.tabs)) {
      throw new Error("the stored copy has the expected shape");
    }
    const tabEntries: unknown[] = data.tabs;
    const legacy = {
      ...data,
      version: 1,
      tabs: tabEntries.map((each) => ({
        ...(isRecord(each) ? each : {}),
        taskName: { zh: "新聞情緒標記", en: "News Sentiment" },
      })),
    };
    useStorage(memoryStorage({ [WORKSPACE_TABS_STORAGE_KEY]: JSON.stringify(legacy) }));

    loadWorkspaceTabs("user-1");

    expect(getWorkspaceTabsSnapshot().state.tabs).toEqual([]);
    expect(getWorkspaceTabsSnapshot().state.recentlyClosed).toEqual([]);
  });

  it("reads back identity params stored by name only, and ones with allowed values and a default", () => {
    loadWorkspaceTabs("user-1");
    const byName = tab("N", "/tasks/T-1/workspace?mode=annotate", { declaration: WORKSPACE });
    const withDefault = tab("W", itemUrl("2"), { declaration: ITEM_WORKSPACE });
    commitWorkspaceTabs(stateOf([byName, withDefault], "W", [toClosed(withDefault)]));
    expect(stored(window.sessionStorage)).toMatchObject({ version: 2 });

    loadWorkspaceTabs("user-1");

    const { state } = getWorkspaceTabsSnapshot();
    expect(state.tabs).toEqual([byName, withDefault]);
    expect(state.recentlyClosed).toEqual([toClosed(withDefault)]);
  });

  it("drops only the stored tab whose identity params are not valid", () => {
    loadWorkspaceTabs("user-1");
    const broken = tab("W", itemUrl("2"), { declaration: ITEM_WORKSPACE });
    const params = [{ name: "role", values: ["reviewer"], default: "annotator" }];
    commitWorkspaceTabs(
      stateOf(
        [tab("A", "/p/A"), { ...broken, display: { ...broken.display, identity: { params } } }],
        "A",
      ),
    );

    loadWorkspaceTabs("user-1");

    expect(getWorkspaceTabsSnapshot().state.tabs.map((each) => each.id)).toEqual(["A"]);
  });

  it("notifies subscribers on every commit and stops after unsubscribing", () => {
    loadWorkspaceTabs("user-1");
    const listener = vi.fn();
    const unsubscribe = subscribeWorkspaceTabs(listener);

    commitWorkspaceTabs(sample());
    unsubscribe();
    commitWorkspaceTabs(stateOf([], null));

    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("what is stored (標記員的頁籤資料取不到作答內容)", () => {
  it("holds exactly the fields of design D1 and none of the page's input", () => {
    const storage = useStorage(memoryStorage());
    loadWorkspaceTabs("user-1");
    const workspace = tab("W", "/tasks/T-1/workspace?mode=annotate", {
      declaration: WORKSPACE,
      taskId: "T-1",
      lastActiveAt: 5,
    });
    commitWorkspaceTabs(stateOf([tab("A", "/p/A"), workspace], "W", [toClosed(tab("Z", "/p/Z"))]));
    // The page reports only a flag and a name; what the annotator typed never reaches the store.
    const typed = ["ANSWER", "CANARY", "7731"].join("-");
    reportUnsaved(true);
    reportTaskName({ name: "新聞情緒標記" });

    const data = stored(storage);
    expect(keysOf(data)).toEqual(["activeId", "ownerId", "recentlyClosed", "tabs", "version"]);
    const tabs = isRecord(data) && Array.isArray(data.tabs) ? data.tabs : [];
    const closed = isRecord(data) && Array.isArray(data.recentlyClosed) ? data.recentlyClosed : [];
    expect(tabs).toHaveLength(2);
    for (const each of tabs) {
      expect(keysOf(each)).toEqual([
        "display",
        "id",
        "lastActiveAt",
        "scrollY",
        "taskId",
        "taskName",
        "unsaved",
        "url",
      ]);
      expect(keysOf(isRecord(each) ? each.display : null)).toEqual([
        "iconNavKey",
        "identity",
        "kind",
        "reportsUnsaved",
        "title",
      ]);
    }
    expect(tabs[1]).toMatchObject({ taskName: "新聞情緒標記" });
    expect(closed).toHaveLength(1);
    for (const each of closed) {
      expect(keysOf(each)).toEqual(["display", "taskId", "taskName", "url"]);
    }
    expect(tabs[1]).toMatchObject({ unsaved: true, taskId: "T-1" });
    expect(JSON.stringify(data)).not.toContain(typed);
  });
});

describe("restoring validates every URL (被竄改的頁籤網址不會被還原)", () => {
  it("keeps only the same-site path and drops tampered tabs and closed entries", () => {
    loadWorkspaceTabs("user-1");
    commitWorkspaceTabs(sample());
    const data = stored(window.sessionStorage);
    if (!isRecord(data) || !Array.isArray(data.tabs) || !Array.isArray(data.recentlyClosed)) {
      throw new Error("the stored copy has the expected shape");
    }
    const tabEntries: unknown[] = data.tabs;
    const closedEntries: unknown[] = data.recentlyClosed;
    const [template] = tabEntries;
    const [closedTemplate] = closedEntries;
    const bad = [
      "//evil.example/x",
      "https://evil.example/x",
      "/\\evil.example",
      "javascript:alert(1)",
    ];
    const tampered = {
      ...data,
      tabs: [
        { ...(isRecord(template) ? template : {}), id: "ok", url: "/dashboard/dashboard" },
        ...bad.map((url, index) => ({
          ...(isRecord(template) ? template : {}),
          id: `bad-${String(index)}`,
          url,
        })),
      ],
      activeId: "bad-0",
      recentlyClosed: bad.map((url) => ({
        ...(isRecord(closedTemplate) ? closedTemplate : {}),
        url,
      })),
    };
    useStorage(memoryStorage({ [WORKSPACE_TABS_STORAGE_KEY]: JSON.stringify(tampered) }));

    loadWorkspaceTabs("user-1");

    const { state } = getWorkspaceTabsSnapshot();
    expect(state.tabs.map((each) => each.url)).toEqual(["/dashboard/dashboard"]);
    expect(state.activeId).toBeNull();
    expect(state.recentlyClosed).toEqual([]);
  });
});

describe("the page-facing reports", () => {
  beforeEach(() => {
    loadWorkspaceTabs("user-1");
    commitWorkspaceTabs(sample());
  });

  it("reports the task name, keeping the recorded one when the page cannot find it", () => {
    reportTaskName({ name: "新聞情緒標記" });
    reportTaskName("unavailable");

    expect(getWorkspaceTabsSnapshot().state.tabs[1]?.taskName).toBe("新聞情緒標記");
  });

  it("sets and clears the active tab's unsaved flag", () => {
    reportUnsaved(true);
    expect(getWorkspaceTabsSnapshot().state.tabs[1]?.unsaved).toBe(true);

    reportUnsaved(false);
    expect(getWorkspaceTabsSnapshot().state.tabs[1]?.unsaved).toBe(false);
  });

  it("registers the active tab's confirmation until it unregisters", async () => {
    const confirm = vi.fn(() => Promise.resolve(true));
    const unregister = registerUnsavedConfirm(confirm);

    await expect(unsavedConfirmFor("B")?.()).resolves.toBe(true);
    expect(unsavedConfirmFor("A")).toBeUndefined();
    unregister();
    expect(unsavedConfirmFor("B")).toBeUndefined();
  });

  it("tells subscribers when a confirmation is registered or unregistered", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeWorkspaceTabs(listener);

    const unregister = registerUnsavedConfirm(() => Promise.resolve(true));
    unregister();
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("marks and unmarks the active tab as blocked, keeping its unsaved flag", () => {
    reportUnsaved(true);
    reportBlocked(true);
    expect(getWorkspaceTabsSnapshot().state.blockedIds).toEqual(["B"]);
    expect(getWorkspaceTabsSnapshot().state.tabs[1]?.unsaved).toBe(true);

    reportBlocked(false);
    expect(getWorkspaceTabsSnapshot().state.blockedIds).toEqual([]);
  });

  it("never stores the blocked mark", () => {
    reportBlocked(true);

    expect(JSON.stringify(stored(window.sessionStorage))).not.toContain("blocked");
  });
});

describe("fresh marks and removing a tab", () => {
  beforeEach(() => {
    loadWorkspaceTabs("user-1");
  });

  it("never stores the fresh marks, and a reload restores tabs as not fresh", () => {
    commitWorkspaceTabs(stateOf(plainTabs("A", "B"), "B", [], [], ["B"]));

    expect(JSON.stringify(stored(window.sessionStorage))).not.toContain("fresh");
    loadWorkspaceTabs("user-1");
    expect(getWorkspaceTabsSnapshot().state.freshIds).toEqual([]);
  });

  it("consumeFresh drops only that tab's mark", () => {
    commitWorkspaceTabs(stateOf(plainTabs("A", "B"), "B", [], [], ["A", "B"]));

    consumeFresh("B");

    expect(getWorkspaceTabsSnapshot().state.freshIds).toEqual(["A"]);
  });

  it("removeTab leaves the recently closed list alone and clears the tab's marks", () => {
    const closed = toClosed(tab("Z", "/p/Z"));
    commitWorkspaceTabs(stateOf(plainTabs("A", "B"), "B", [closed], ["B"], ["B"]));

    removeTab("B");

    const { state } = getWorkspaceTabsSnapshot();
    expect(state.tabs.map((each) => each.id)).toEqual(["A"]);
    expect(state.recentlyClosed).toEqual([closed]);
    expect(state.freshIds).toEqual([]);
    expect(state.blockedIds).toEqual([]);
    expect(state.activeId).toBeNull();
  });

  it("removeTab of an unknown id changes nothing", () => {
    commitWorkspaceTabs(stateOf(plainTabs("A"), "A"));
    const before = getWorkspaceTabsSnapshot();

    removeTab("nope");

    expect(getWorkspaceTabsSnapshot()).toBe(before);
  });

  it("useActiveTabFresh follows the active tab's mark until it is consumed", () => {
    commitWorkspaceTabs(stateOf(plainTabs("A", "B"), "B", [], [], ["B"]));
    const { result } = renderHook(() => useActiveTabFresh());
    expect(result.current).toBe(true);

    act(() => {
      consumeFresh("B");
    });

    expect(result.current).toBe(false);
  });

  it("useActiveTabBlocked survives a switch away and back, and ends on reportBlocked(false)", () => {
    commitWorkspaceTabs(stateOf(plainTabs("A", "B"), "B"));
    const { result } = renderHook(() => useActiveTabBlocked());
    expect(result.current).toBe(false);

    act(() => {
      reportBlocked(true);
    });
    expect(result.current).toBe(true);

    act(() => {
      commitWorkspaceTabs({ ...getWorkspaceTabsSnapshot().state, activeId: "A" });
    });
    expect(result.current).toBe(false);
    act(() => {
      commitWorkspaceTabs({ ...getWorkspaceTabsSnapshot().state, activeId: "B" });
    });
    expect(result.current).toBe(true);

    act(() => {
      reportBlocked(false);
    });
    expect(result.current).toBe(false);
  });

  it("keeps only the active tab's fresh mark in the single-tab mode", () => {
    useStorage(refusingStorage());
    loadWorkspaceTabs("user-1");

    commitWorkspaceTabs(stateOf(plainTabs("A", "B"), "B", [], [], ["A", "B"]));

    expect(getWorkspaceTabsSnapshot().state.freshIds).toEqual(["B"]);
  });
});
