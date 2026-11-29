/**
 * The tab fixtures' in-memory data and its query (workspace-tabs design D9):
 * every control only changes the memory store, never a query; the query
 * re-reads on mount (staleTime 0) and never on window focus.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  FIXTURE_TASKS,
  fixtureTaskQueryKey,
  hideFixtureName,
  readFixtureTask,
  removeFixtureTask,
  resetFixtureTasks,
  restoreFixtureTask,
  restoreFixtureTaskLater,
  revokeFixtureTask,
  useFixtureTask,
} from "./fixture-store";

/** Props of the query wrapper. */
interface WrapperProps {
  /** The hook under test. */
  children: ReactNode;
}

function wrapperWith(client: QueryClient) {
  return function Wrapper({ children }: WrapperProps) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  resetFixtureTasks();
});

afterEach(() => {
  vi.useRealTimers();
  resetFixtureTasks();
});

describe("fixture tasks", () => {
  it("has at least three tasks: both names, Chinese only, and a 120-character name", () => {
    expect(FIXTURE_TASKS.length).toBeGreaterThanOrEqual(3);
    expect(FIXTURE_TASKS.some((task) => task.zh !== null && task.en !== null)).toBe(true);
    expect(FIXTURE_TASKS.some((task) => task.en === null)).toBe(true);
    expect(FIXTURE_TASKS.some((task) => (task.zh ?? "").length === 120)).toBe(true);
  });

  it("reads as visible, denied, not found, and name unavailable by the controls", () => {
    const [first] = FIXTURE_TASKS;
    if (first === undefined) throw new Error("a fixture task");
    expect(readFixtureTask(first.id)).toMatchObject({ kind: "visible", task: { zh: first.zh } });

    revokeFixtureTask(first.id);
    expect(readFixtureTask(first.id)).toEqual({ kind: "denied" });
    removeFixtureTask(first.id);
    expect(readFixtureTask(first.id)).toEqual({ kind: "notFound" });
    restoreFixtureTask(first.id);
    hideFixtureName(first.id);
    expect(readFixtureTask(first.id)).toMatchObject({ kind: "visible", nameUnavailable: true });
    expect(readFixtureTask("T-unknown")).toEqual({ kind: "notFound" });
  });
});

describe("useFixtureTask", () => {
  it("restores in the background after N seconds without invalidating or refetching", async () => {
    const [first] = FIXTURE_TASKS;
    if (first === undefined) throw new Error("a fixture task");
    const client = new QueryClient();
    revokeFixtureTask(first.id);
    const { result } = renderHook(() => useFixtureTask(first.id), {
      wrapper: wrapperWith(client),
    });
    await waitFor(() => {
      expect(result.current.data).toEqual({ kind: "denied" });
    });
    const query = client.getQueryCache().find({ queryKey: fixtureTaskQueryKey(first.id) });
    const fetchesBefore = query?.state.dataUpdateCount;

    vi.useFakeTimers();
    restoreFixtureTaskLater(first.id, 3);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    vi.useRealTimers();

    expect(readFixtureTask(first.id).kind).toBe("visible");
    expect(query?.state.isInvalidated).toBe(false);
    expect(query?.state.dataUpdateCount).toBe(fetchesBefore);
    expect(result.current.data).toEqual({ kind: "denied" });
  });

  it("does not check again when the window regains focus (視窗回焦時不重新檢查)", async () => {
    const [first] = FIXTURE_TASKS;
    if (first === undefined) throw new Error("a fixture task");
    const client = new QueryClient();
    const { result } = renderHook(() => useFixtureTask(first.id), {
      wrapper: wrapperWith(client),
    });
    await waitFor(() => {
      expect(result.current.data?.kind).toBe("visible");
    });
    revokeFixtureTask(first.id);

    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });

    expect(result.current.data?.kind).toBe("visible");
    const query = client.getQueryCache().find({ queryKey: fixtureTaskQueryKey(first.id) });
    expect(query?.state.dataUpdateCount).toBe(1);
  });
});
