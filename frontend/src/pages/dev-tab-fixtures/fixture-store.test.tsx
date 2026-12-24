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
  holdFixtureReads,
  readFixtureTask,
  releaseFixtureReads,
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
  it("has at least three tasks, each with one name, one of them 120 characters long", () => {
    expect(FIXTURE_TASKS.length).toBeGreaterThanOrEqual(3);
    expect(FIXTURE_TASKS.every((task) => task.name.trim() !== "")).toBe(true);
    expect(FIXTURE_TASKS.some((task) => task.name.length === 120)).toBe(true);
  });

  it("reads as visible, denied, not found, and name unavailable by the controls", () => {
    const [first] = FIXTURE_TASKS;
    if (first === undefined) throw new Error("a fixture task");
    expect(readFixtureTask(first.id)).toMatchObject({
      kind: "visible",
      task: { name: first.name },
    });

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

describe("holding the fixture reads", () => {
  /** Reads the first sample task while reads are held. */
  function readWhileHeld() {
    const [first] = FIXTURE_TASKS;
    if (first === undefined) throw new Error("a fixture task");
    holdFixtureReads();
    const view = renderHook(() => useFixtureTask(first.id), {
      wrapper: wrapperWith(new QueryClient()),
    });
    return { ...view, taskId: first.id };
  }

  /** Lets a read that is not held finish, the first read's short wait included. */
  async function settle(): Promise<void> {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
  }

  it("answers only once released, with the state of that moment", async () => {
    const { result, taskId } = readWhileHeld();
    await settle();
    expect(result.current.data).toBeUndefined();

    revokeFixtureTask(taskId);
    releaseFixtureReads();

    await waitFor(() => {
      expect(result.current.data).toEqual({ kind: "denied" });
    });
  });

  it("is let go by resetFixtureTasks too, and later reads are not held", async () => {
    const { result, taskId } = readWhileHeld();
    await settle();
    expect(result.current.data).toBeUndefined();

    resetFixtureTasks();

    await waitFor(() => {
      expect(result.current.data?.kind).toBe("visible");
    });
    const later = renderHook(() => useFixtureTask(taskId), {
      wrapper: wrapperWith(new QueryClient()),
    });
    await waitFor(() => {
      expect(later.result.current.data?.kind).toBe("visible");
    });
  });
});
