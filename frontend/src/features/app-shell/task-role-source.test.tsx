/**
 * The task-role source seam (sidebar-nav design D3; task-members-settings
 * design D11). Without a provider it reads the generated task-role summary
 * once (no read on window focus) and answers loading, error with a retry,
 * or ready with the held roles; the current task's role comes from what the
 * task detail page reports. Tests inject other states through
 * TaskRoleSourceProvider.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse, delay } from "msw";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import { TASK_ROLE_SUMMARY_URL, taskRoleSummaryHandler } from "@/test/task-role-fixtures";

import {
  TaskRoleSourceProvider,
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
        <TaskRoleSourceProvider value={state}>{children}</TaskRoleSourceProvider>
      </QueryClientProvider>
    );
  };
}

/** Renders the live hook with a fresh app query client. */
function renderLive() {
  const client = createQueryClient();
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return renderHook(() => useTaskRoleSource(), { wrapper: Wrapper });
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
          <TaskRoleSourceProvider value={state}>{children}</TaskRoleSourceProvider>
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
