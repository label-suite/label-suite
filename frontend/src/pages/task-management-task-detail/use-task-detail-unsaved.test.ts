/**
 * The task detail page's side of unsaved settings (task-settings-edit design
 * D12; spec workspace-tabs 「任務詳情的設定編輯算未儲存」). The settings edit
 * store is stood in for, so the page's wiring is tested alone; the real store
 * and dialog run in the page test under src/app/.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearWorkspaceTabs,
  commitWorkspaceTabs,
  emptyWorkspaceTabs,
  getWorkspaceTabsSnapshot,
  loadWorkspaceTabs,
  unsavedConfirmFor,
  type WorkspaceTab,
} from "@/features/app-shell";

import { useTaskDetailUnsaved } from "./use-task-detail-unsaved";

const store = vi.hoisted(() => {
  let dirty = false;
  const listeners = new Set<() => void>();
  return {
    setDirty: (next: boolean) => {
      dirty = next;
      for (const listener of listeners) listener();
    },
    isDirty: () => dirty,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    prune: vi.fn<(ids: readonly string[]) => void>(),
    discard: vi.fn<(key: string) => void>(),
  };
});

vi.mock("@/features/task-management", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  hasUnsavedWork: () => store.isDirty(),
  subscribeUnsavedWork: store.subscribe,
  pruneUnsavedWork: store.prune,
}));

// The leave question itself is the real one, over the same stand-in.
vi.mock("@/features/task-management/task-detail/unsaved-work", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  hasUnsavedWork: () => store.isDirty(),
  discardUnsavedWork: store.discard,
}));

function tab(id: string): WorkspaceTab {
  return {
    id,
    url: `/task-management/task-detail?task_id=${id}`,
    display: {
      kind: "taskDetail",
      title: { pageNameKey: "pages.taskDetail" },
      iconNavKey: "taskManagement",
      identity: "viewState",
      reportsUnsaved: true,
    },
    taskName: null,
    taskId: id,
    lastActiveAt: 0,
    unsaved: false,
    scrollY: 0,
  };
}

function unsavedOf(id: string): boolean | undefined {
  return getWorkspaceTabsSnapshot().state.tabs.find((each) => each.id === id)?.unsaved;
}

function asksBeforeUnload(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  loadWorkspaceTabs("owner");
  commitWorkspaceTabs({
    ...emptyWorkspaceTabs,
    tabs: [tab("tab-a"), tab("tab-b")],
    activeId: "tab-a",
  });
  store.setDirty(false);
  store.prune.mockClear();
  store.discard.mockClear();
});

afterEach(() => {
  clearWorkspaceTabs();
});

describe("useTaskDetailUnsaved", () => {
  it("reports unsaved work and arms the browser's question only while changed", () => {
    renderHook(() => useTaskDetailUnsaved("tab-a\u0000T"));
    expect(unsavedOf("tab-a")).toBe(false);
    expect(asksBeforeUnload()).toBe(false);

    act(() => {
      store.setDirty(true);
    });
    expect(unsavedOf("tab-a")).toBe(true);
    expect(asksBeforeUnload()).toBe(true);

    act(() => {
      store.setDirty(false);
    });
    expect(unsavedOf("tab-a")).toBe(false);
    expect(asksBeforeUnload()).toBe(false);
  });

  it("registers the close question for the active tab while mounted", () => {
    const { unmount } = renderHook(() => useTaskDetailUnsaved("tab-a\u0000T"));

    expect(unsavedConfirmFor("tab-a")).toBeTypeOf("function");
    unmount();
    expect(unsavedConfirmFor("tab-a")).toBeUndefined();
  });

  it("prunes the edits of closed tabs on mount and when the tab list changes", () => {
    renderHook(() => useTaskDetailUnsaved("tab-a\u0000T"));
    expect(store.prune).toHaveBeenLastCalledWith(["tab-a", "tab-b"]);

    act(() => {
      commitWorkspaceTabs({ ...emptyWorkspaceTabs, tabs: [tab("tab-a")], activeId: "tab-a" });
    });
    expect(store.prune).toHaveBeenLastCalledWith(["tab-a"]);
    expect(store.prune).toHaveBeenCalledTimes(2);
  });
});

describe("任務詳情的離開確認開著時按上一頁", () => {
  /** Moves the active tab to `url`, as the shell does once the address has changed. */
  function arrive(url: string): void {
    const { state } = getWorkspaceTabsSnapshot();
    commitWorkspaceTabs({
      ...state,
      tabs: state.tabs.map((each) => (each.id === "tab-a" ? { ...each, url } : each)),
    });
  }

  it("takes the question away as 「取消」 would: the edit stays, that close is off", async () => {
    const view = renderHook(() => useTaskDetailUnsaved("tab-a\u0000T"));
    act(() => {
      store.setDirty(true);
    });
    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = unsavedConfirmFor("tab-a")?.();
    });
    expect(view.result.current.dialog.open).toBe(true);

    act(() => {
      arrive("/task-management/task-detail?task_id=tab-a&tab=overview");
    });

    expect(view.result.current.dialog.open).toBe(false);
    await expect(answer).resolves.toBe(false);
    expect(store.discard).not.toHaveBeenCalled();
    expect(unsavedOf("tab-a")).toBe(true);

    // Closing again asks again.
    act(() => {
      answer = unsavedConfirmFor("tab-a")?.();
    });
    expect(view.result.current.dialog.open).toBe(true);
    act(() => {
      view.result.current.dialog.onKeepEditing();
    });
    await expect(answer).resolves.toBe(false);
  });
});
