/**
 * The task-role source seam (sidebar-nav design D3; task-members-settings
 * design D11; sidebar-task-role-disable design D4). Without a provider it
 * reads the generated task-role summary on mount and again on every in-app
 * page change (never on window focus or while staying on a page), keeping
 * the last answer while it reads again, and answers loading, error with a
 * retry, or ready with the held roles; the current task's role comes from
 * what the task detail page reports. Tests inject other states through
 * TaskRoleSourceProvider. `fetchLatestHeldRoles` reads the newest summary
 * for a click and answers null when the read fails.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse, delay } from "msw";
import { useState, type ReactNode } from "react";
import { MemoryRouter, useNavigate, type NavigateFunction } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import { TASK_ROLE_SUMMARY_URL, taskRoleSummaryHandler } from "@/test/task-role-fixtures";

import {
  TaskRoleSourceProvider,
  fetchLatestHeldRoles,
  reportCurrentTaskRoles,
  useTaskRoleSource,
  type TaskRoleAnswer,
  type TaskRoleSourceState,
} from "./task-role-source";

let requests: string[] = [];

beforeEach(() => {
  requests = [];
  server.events.on("request:start", ({ request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
  });
});

afterEach(() => {
  server.events.removeAllListeners();
  act(() => {
    reportCurrentTaskRoles(null);
  });
});

/** Wraps the hook in a provider that injects `state`. */
function injecting(state: TaskRoleSourceState) {
  const client = createQueryClient();
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <TaskRoleSourceProvider value={state}>{children}</TaskRoleSourceProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
  };
}

/** Wraps a hook in a fresh app query client and a router at `/dashboard/dashboard`. */
function liveWrapper(client: QueryClient = createQueryClient()) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/dashboard/dashboard"]}>{children}</MemoryRouter>
      </QueryClientProvider>
    );
  };
}

/** Renders the live hook with a fresh app query client. */
function renderLive() {
  return renderHook(() => useTaskRoleSource(), { wrapper: liveWrapper() });
}

/** What {@link renderNavigable} reads each render: two sources, as the sidebar and a page, and the router's navigate. */
interface Navigable {
  /** The sidebar's source. */
  sidebar: TaskRoleSourceState;
  /** A page's source, such as the dashboard's. */
  page: TaskRoleSourceState;
  /** Moves within the app. */
  navigate: NavigateFunction;
}

/** Renders two live sources under one router, with the navigate function to change pages. */
function renderNavigable(client: QueryClient = createQueryClient()) {
  return renderHook(
    (): Navigable => ({
      sidebar: useTaskRoleSource(),
      page: useTaskRoleSource(),
      navigate: useNavigate(),
    }),
    { wrapper: liveWrapper(client) },
  );
}

/** The held roles of a ready state, in order; null for any other state. */
function heldOf(state: TaskRoleSourceState): string[] | null {
  return state.status === "ready" ? [...state.answer.heldRoles] : null;
}

const SUMMARY_READ = "GET /api/v1/task-role-summary";

describe("useTaskRoleSource reading the task-role summary", () => {
  it("is loading until the summary answers, then ready with the held roles", async () => {
    server.use(
      http.get(TASK_ROLE_SUMMARY_URL, async () => {
        await delay(20);
        return HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { heldRoles: ["reviewer", "annotator"] },
          timestamp: "2026-12-17T08:00:00.000Z",
          traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
        });
      }),
    );

    const { result } = renderLive();
    expect(result.current.status).toBe("loading");

    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    if (result.current.status !== "ready") return;
    expect([...result.current.answer.heldRoles]).toEqual(["reviewer", "annotator"]);
    expect(result.current.answer.currentTaskRole).toBeNull();
    expect(requests).toEqual([SUMMARY_READ]);
  });

  it("is ready with no role when the summary holds none", async () => {
    const { result } = renderLive();

    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    if (result.current.status !== "ready") return;
    expect(result.current.answer.heldRoles.size).toBe(0);
  });

  it("fails with a retry that reads again and then answers", async () => {
    server.use(
      http.get(TASK_ROLE_SUMMARY_URL, () =>
        HttpResponse.json(errorBody({ code: "INTERNAL_ERROR" }), { status: 500 }),
      ),
    );
    const { result } = renderLive();
    await waitFor(() => {
      expect(result.current.status).toBe("error");
    });

    server.use(taskRoleSummaryHandler(["project_leader"]));
    const failed = result.current;
    act(() => {
      if (failed.status === "error") failed.retry();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    if (result.current.status !== "ready") return;
    expect([...result.current.answer.heldRoles]).toEqual(["project_leader"]);
    expect(requests).toEqual([SUMMARY_READ, SUMMARY_READ]);
  });

  it("is loading again while a retry after a failure is reading", async () => {
    server.use(
      http.get(TASK_ROLE_SUMMARY_URL, () =>
        HttpResponse.json(errorBody({ code: "INTERNAL_ERROR" }), { status: 500 }),
      ),
    );
    const { result } = renderLive();
    await waitFor(() => {
      expect(result.current.status).toBe("error");
    });
    server.use(
      http.get(TASK_ROLE_SUMMARY_URL, async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );

    const failed = result.current;
    act(() => {
      if (failed.status === "error") failed.retry();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("loading");
    });
  });

  it("ignores a role name outside the frontend's task roles", async () => {
    server.use(
      http.get(TASK_ROLE_SUMMARY_URL, () =>
        HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { heldRoles: ["reviewer", "owner"] },
          timestamp: "2026-12-17T08:00:00.000Z",
          traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
        }),
      ),
    );
    const { result } = renderLive();

    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    if (result.current.status !== "ready") return;
    expect([...result.current.answer.heldRoles]).toEqual(["reviewer"]);
  });

  it("does not read again when the window regains focus", async () => {
    const { result } = renderLive();
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(requests).toEqual([SUMMARY_READ]);
  });
});

describe("useTaskRoleSource reading again on a page change (sidebar-task-role-disable D4)", () => {
  it("reads once more after an in-app page change, once for both sources", async () => {
    const { result } = renderNavigable();
    await waitFor(() => {
      expect(result.current.sidebar.status).toBe("ready");
    });
    expect(requests).toEqual([SUMMARY_READ]);

    await act(async () => {
      await result.current.navigate("/task-management/task-list");
    });

    await waitFor(() => {
      expect(requests).toEqual([SUMMARY_READ, SUMMARY_READ]);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(requests).toEqual([SUMMARY_READ, SUMMARY_READ]);
  });

  it("[07-01-S101] reads again when only the query string changes, such as task A to task B on the same path", async () => {
    const { result } = renderNavigable();
    await waitFor(() => {
      expect(result.current.sidebar.status).toBe("ready");
    });

    await act(async () => {
      await result.current.navigate("/task-management/task-detail?task_id=a");
    });
    await waitFor(() => {
      expect(requests).toHaveLength(2);
    });
    await act(async () => {
      await result.current.navigate("/task-management/task-detail?task_id=b");
    });

    await waitFor(() => {
      expect(requests).toEqual([SUMMARY_READ, SUMMARY_READ, SUMMARY_READ]);
    });
  });

  it("does not read again while the person stays on the page, re-renders or the window regains focus", async () => {
    const { result, rerender } = renderNavigable();
    await waitFor(() => {
      expect(result.current.sidebar.status).toBe("ready");
    });

    rerender();
    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(requests).toEqual([SUMMARY_READ]);
  });

  it("keeps the last answer and stays ready while reading again, and changes only when the new answer arrives", async () => {
    server.use(taskRoleSummaryHandler([]));
    const { result } = renderNavigable();
    await waitFor(() => {
      expect(result.current.sidebar.status).toBe("ready");
    });
    expect(heldOf(result.current.sidebar)).toEqual([]);

    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get(TASK_ROLE_SUMMARY_URL, async () => {
        await answered;
        return HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { heldRoles: ["project_leader"] },
          timestamp: "2026-12-17T08:00:00.000Z",
          traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
        });
      }),
    );

    await act(async () => {
      await result.current.navigate("/task-management/task-list");
    });
    await waitFor(() => {
      expect(requests).toEqual([SUMMARY_READ, SUMMARY_READ]);
    });

    expect(result.current.sidebar.status).toBe("ready");
    expect(heldOf(result.current.sidebar)).toEqual([]);
    expect(heldOf(result.current.page)).toEqual([]);

    answer();

    await waitFor(() => {
      expect(heldOf(result.current.sidebar)).toEqual(["project_leader"]);
    });
    expect(heldOf(result.current.page)).toEqual(["project_leader"]);
  });
});

describe("fetchLatestHeldRoles (sidebar-task-role-disable D4)", () => {
  it("reads the summary even when the cached answer is fresh, and writes it to the cache", async () => {
    const client = createQueryClient();
    server.use(taskRoleSummaryHandler(["annotator"]));
    const { result } = renderNavigable(client);
    await waitFor(() => {
      expect(heldOf(result.current.sidebar)).toEqual(["annotator"]);
    });

    server.use(taskRoleSummaryHandler([]));
    let latest: ReadonlySet<string> | null = null;
    await act(async () => {
      latest = await fetchLatestHeldRoles(client);
    });

    expect(latest).toEqual(new Set());
    expect(requests).toEqual([SUMMARY_READ, SUMMARY_READ]);
    await waitFor(() => {
      expect(heldOf(result.current.sidebar)).toEqual([]);
    });
  });

  it("answers the held roles in task-role order", async () => {
    server.use(taskRoleSummaryHandler(["reviewer", "project_leader"]));

    const latest = await fetchLatestHeldRoles(createQueryClient());

    expect(latest === null ? null : [...latest]).toEqual(["project_leader", "reviewer"]);
  });

  it("answers null when the read fails, so nothing is blocked", async () => {
    server.use(
      http.get(TASK_ROLE_SUMMARY_URL, () =>
        HttpResponse.json(errorBody({ code: "INTERNAL_ERROR" }), { status: 500 }),
      ),
    );

    await expect(fetchLatestHeldRoles(createQueryClient())).resolves.toBeNull();
  });

  it("answers null when the connection drops", async () => {
    server.use(http.get(TASK_ROLE_SUMMARY_URL, () => HttpResponse.error()));

    await expect(fetchLatestHeldRoles(createQueryClient())).resolves.toBeNull();
  });
});

describe("reportCurrentTaskRoles", () => {
  it("answers the first role in task-role order as the current task's role, and none after null", async () => {
    server.use(taskRoleSummaryHandler(["project_leader", "reviewer"]));
    const { result } = renderLive();
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    act(() => {
      reportCurrentTaskRoles(["reviewer", "project_leader"]);
    });
    expect(result.current.status === "ready" && result.current.answer.currentTaskRole).toBe(
      "project_leader",
    );

    act(() => {
      reportCurrentTaskRoles(null);
    });
    expect(result.current.status === "ready" && result.current.answer.currentTaskRole).toBeNull();
  });

  it("answers no current role for an empty report", async () => {
    const { result } = renderLive();
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    act(() => {
      reportCurrentTaskRoles([]);
    });

    expect(result.current.status === "ready" && result.current.answer.currentTaskRole).toBeNull();
  });
});

describe("useTaskRoleSource under TaskRoleSourceProvider", () => {
  it("passes a loading state through as it is", () => {
    const loading: TaskRoleSourceState = { status: "loading" };

    const { result } = renderHook(() => useTaskRoleSource(), { wrapper: injecting(loading) });

    expect(result.current).toBe(loading);
  });

  it("passes a ready answer through as it is", () => {
    const answer: TaskRoleAnswer = {
      heldRoles: new Set(["reviewer", "annotator"]),
      currentTaskRole: "reviewer",
    };
    const ready: TaskRoleSourceState = { status: "ready", answer };

    const { result } = renderHook(() => useTaskRoleSource(), { wrapper: injecting(ready) });

    expect(result.current).toBe(ready);
    expect(requests).toEqual([]);
  });

  it("passes an error through, and its retry lets the test choose the next state", () => {
    const next: TaskRoleSourceState = { status: "loading" };
    let retried = 0;
    /** Owns the injected state, so the retry the test hands out can change it. */
    const client = createQueryClient();
    function Switching({ children }: { children: ReactNode }) {
      const [state, setState] = useState<TaskRoleSourceState>(() => ({
        status: "error",
        retry: () => {
          retried += 1;
          setState(next);
        },
      }));
      return (
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <TaskRoleSourceProvider value={state}>{children}</TaskRoleSourceProvider>
          </MemoryRouter>
        </QueryClientProvider>
      );
    }

    const { result } = renderHook(() => useTaskRoleSource(), { wrapper: Switching });
    expect(result.current.status).toBe("error");
    const failed = result.current;

    act(() => {
      if (failed.status === "error") {
        failed.retry();
      }
    });

    expect(retried).toBe(1);
    expect(result.current).toBe(next);
  });
});
