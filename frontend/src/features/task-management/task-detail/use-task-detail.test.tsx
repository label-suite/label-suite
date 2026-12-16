/**
 * Reading the task detail (task-detail-overview design D5, D6; api-contract
 * §前端呼叫的期待): one model from `getTask`, the refusal kept in the hook's
 * state before the task's cache is dropped, a read again when the check key
 * changes, and a Retry that reads this task's queries only. MSW answers.
 */
import { QueryClientProvider, useQuery, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { getGetTaskQueryKey } from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";

import {
  OTHER_TASK_ID,
  TASK_ID,
  getTaskHandler,
  taskData,
  type TaskAnswer,
} from "./task-detail-fixtures.test-helper";
import { useTaskDetail } from "./use-task-detail";

interface HookProps {
  taskId: string | null;
  checkKey: string;
}

function renderDetail(
  answers: TaskAnswer | readonly TaskAnswer[],
  initial: HookProps = { taskId: TASK_ID, checkKey: "tab-1:overview" },
  client: QueryClient = createQueryClient(),
) {
  const read = getTaskHandler(answers);
  server.use(read.handler);
  const view = renderHook((props: HookProps) => useTaskDetail(props), {
    initialProps: initial,
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { ...view, requests: read.requests, client };
}

describe("useTaskDetail", () => {
  it("is notFound without a task id and sends nothing", async () => {
    const view = renderDetail(taskData(), { taskId: null, checkKey: "tab-1:overview" });

    expect(view.result.current).toMatchObject({ kind: "notFound", taskId: null });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.requests()).toBe(0);
  });

  it("is loading, then ready with the task", async () => {
    const view = renderDetail(taskData({ status: "waiting_iaa_confirmation" }));

    expect(view.result.current.kind).toBe("loading");
    await waitFor(() => {
      expect(view.result.current.kind).toBe("ready");
    });
    expect(view.result.current).toMatchObject({
      task: { id: TASK_ID, status: "waiting_iaa_confirmation" },
    });
  });

  it.each([
    ["PERMISSION_DENIED", "denied"],
    ["NOT_FOUND", "notFound"],
  ] as const)(
    "keeps %s as %s, reads once, and drops only this task's cache",
    async (code, kind) => {
      const view = renderDetail(code);

      await waitFor(() => {
        expect(view.result.current.kind).toBe(kind);
      });
      view.rerender({ taskId: TASK_ID, checkKey: "tab-1:overview" });
      view.rerender({ taskId: TASK_ID, checkKey: "tab-1:overview" });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(view.result.current).toMatchObject({ kind, taskId: TASK_ID });
      expect(view.requests()).toBe(1);
      // The answer is gone from the cache; the read stays off, so nothing is read again.
      const query = view.client.getQueryCache().find({ queryKey: getGetTaskQueryKey(TASK_ID) });
      expect(query?.state.error ?? null).toBeNull();
      expect(query?.state.data).toBeUndefined();
    },
  );

  it.each(["INTERNAL_ERROR"] as const)("is error for any other failure (%s)", async (code) => {
    const view = renderDetail(code);

    await waitFor(() => {
      expect(view.result.current.kind).toBe("error");
    });
  });

  it("is error when the network fails", async () => {
    server.use(
      http.get(`${TEST_API_BASE_URL}/api/v1/tasks/${TASK_ID}`, () => HttpResponse.error()),
    );
    const view = renderHook(() => useTaskDetail({ taskId: TASK_ID, checkKey: "k" }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={createQueryClient()}>{children}</QueryClientProvider>
      ),
    });

    await waitFor(() => {
      expect(view.result.current.kind).toBe("error");
    });
  });

  it("reads once on mount and once more each time the check key changes, keeping the last data", async () => {
    const view = renderDetail([taskData(), taskData({ name: "改過的名稱" })]);
    await waitFor(() => {
      expect(view.result.current.kind).toBe("ready");
    });
    expect(view.requests()).toBe(1);

    view.rerender({ taskId: TASK_ID, checkKey: "tab-1:overview" });
    expect(view.requests()).toBe(1);

    view.rerender({ taskId: TASK_ID, checkKey: "tab-1:settings" });
    expect(view.result.current).toMatchObject({ kind: "ready", task: { name: taskData().name } });
    await waitFor(() => {
      expect(view.result.current).toMatchObject({ task: { name: "改過的名稱" } });
    });
    expect(view.requests()).toBe(2);
  });

  it("does not read again when the window regains focus", async () => {
    const view = renderDetail(taskData());
    await waitFor(() => {
      expect(view.result.current.kind).toBe("ready");
    });

    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(view.requests()).toBe(1);
  });

  it("forgets a refusal when the task id changes", async () => {
    const view = renderDetail("NOT_FOUND");
    await waitFor(() => {
      expect(view.result.current.kind).toBe("notFound");
    });
    server.use(getTaskHandler(taskData({ id: OTHER_TASK_ID }), OTHER_TASK_ID).handler);

    view.rerender({ taskId: OTHER_TASK_ID, checkKey: "tab-1:overview" });

    await waitFor(() => {
      expect(view.result.current).toMatchObject({ kind: "ready", task: { id: OTHER_TASK_ID } });
    });
  });

  it("retryAll clears a refusal and reads this task again", async () => {
    const view = renderDetail(["PERMISSION_DENIED", taskData()]);
    await waitFor(() => {
      expect(view.result.current.kind).toBe("denied");
    });

    act(() => {
      view.result.current.retryAll();
    });

    await waitFor(() => {
      expect(view.result.current.kind).toBe("ready");
    });
    expect(view.requests()).toBe(2);
  });

  it("retryAll reads this task's queries again, not the task list or another task", async () => {
    const client = createQueryClient();
    const fetched: string[] = [];
    const queryFnFor = (key: string) => () => {
      fetched.push(key);
      return key;
    };
    const seed = (key: string) => client.query({ queryKey: [key], queryFn: queryFnFor(key) });
    const own = `/api/v1/tasks/${TASK_ID}`;
    const keys = [`${own}/work-logs`, "/api/v1/tasks", `/api/v1/tasks/${OTHER_TASK_ID}`];
    await Promise.all(keys.map(seed));
    // Keep the seeded reads observed, as a mounted tab's would be.
    const observers = renderHook(
      () =>
        keys.map((key) =>
          useQuery({ queryKey: [key], queryFn: queryFnFor(key), staleTime: Infinity }),
        ),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    fetched.length = 0;
    const view = renderDetail(["INTERNAL_ERROR", taskData()], undefined, client);
    await waitFor(() => {
      expect(view.result.current.kind).toBe("error");
    });

    act(() => {
      view.result.current.retryAll();
    });

    await waitFor(() => {
      expect(view.result.current.kind).toBe("ready");
    });
    expect(view.requests()).toBe(2);
    expect(fetched).toEqual([`${own}/work-logs`]);
    observers.unmount();
  });
});
