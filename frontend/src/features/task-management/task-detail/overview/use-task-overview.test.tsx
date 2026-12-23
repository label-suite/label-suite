/**
 * Reading the overview (trial-rounds design D7; spec task-overview 「概覽自己
 * 載入並在資料改變後更新」). MSW answers.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { getGetTaskOverviewQueryKey, useGetTask } from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  TASK_ID,
  getTaskHandler,
  taskData,
  taskUrl,
  type TaskAnswer,
} from "../task-detail-fixtures.test-helper";
import {
  draftOverview,
  overviewError,
  overviewHandler,
  runningOverview,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { useTaskOverview } from "./use-task-overview";

function renderRead(...answers: Parameters<typeof overviewHandler>) {
  const read = overviewHandler(...answers);
  server.use(read.handler);
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useTaskOverview(TASK_ID), { wrapper });
  const readAgain = () =>
    act(() => client.invalidateQueries({ queryKey: getGetTaskOverviewQueryKey(TASK_ID) }));
  return { ...view, requests: read.requests, readAgain };
}

describe("useTaskOverview", () => {
  it("is loading, then ready with the overview, after one request", async () => {
    const view = renderRead(draftOverview());

    expect(view.result.current).toEqual({ status: "loading", overview: null });
    await waitFor(() => {
      expect(view.result.current).toEqual({ status: "ready", overview: draftOverview() });
    });
    expect(view.requests()).toBe(1);
  });

  it.each([
    [500, "INTERNAL_ERROR", "failed"],
    [403, "CSRF_FAILED", "failed"],
    [403, "PERMISSION_DENIED", "accessLoss"],
    [404, "NOT_FOUND", "accessLoss"],
  ])("reads %i %s as %s", async (status, code, expected) => {
    const view = renderRead(overviewError(status, code));

    await waitFor(() => {
      expect(view.result.current).toEqual({ status: expected, overview: null });
    });
  });

  it("shows the new overview after it is read again", async () => {
    const view = renderRead(draftOverview(), runningOverview());
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });

    await view.readAgain();

    await waitFor(() => {
      expect(view.result.current.overview).toEqual(runningOverview());
    });
  });

  it("keeps the last overview when reading again fails", async () => {
    const view = renderRead(draftOverview(), overviewError(500, "INTERNAL_ERROR"));
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });

    await view.readAgain();

    expect(view.requests()).toBe(2);
    expect(view.result.current).toEqual({ status: "ready", overview: draftOverview() });
  });

  it("gives up the last overview when reading again finds the permission gone", async () => {
    const view = renderRead(draftOverview(), overviewError(403, "PERMISSION_DENIED"));
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });

    await view.readAgain();

    await waitFor(() => {
      expect(view.result.current).toEqual({ status: "accessLoss", overview: null });
    });
  });
});

describe("useTaskOverview when the language changes", () => {
  afterEach(() => changeInterfaceLanguage("zh-TW"));

  it("切換語言時重讀, in the new language, with the old overview until it is there", async () => {
    const languages: (string | null)[] = [];
    const view = renderRead(runningOverview(), waitingOverview());
    server.use(
      http.get(`${taskUrl()}/task-overview`, ({ request }) => {
        languages.push(request.headers.get("Accept-Language"));
      }),
    );
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });

    await act(() => changeInterfaceLanguage("en"));
    expect(view.result.current).toEqual({ status: "ready", overview: runningOverview() });

    await waitFor(() => {
      expect(view.result.current.overview).toEqual(waitingOverview());
    });
    expect(view.requests()).toBe(2);
    expect(languages.at(-1)).toMatch(/^en/);
  });

  it("does not keep an answer to a request in the old language", async () => {
    const languages: (string | null)[] = [];
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const view = renderRead(waitingOverview());
    server.use(
      http.get(`${taskUrl()}/task-overview`, async ({ request }) => {
        languages.push(request.headers.get("Accept-Language"));
        if (languages.length === 1) {
          await held;
          return HttpResponse.json({ data: runningOverview() });
        }
        return undefined;
      }),
    );
    await waitFor(() => {
      expect(languages).toHaveLength(1);
    });

    await act(() => changeInterfaceLanguage("en"));
    release();

    await waitFor(() => {
      expect(view.result.current.overview).toEqual(waitingOverview());
    });
    expect(languages).toHaveLength(2);
  });
});

/** The hook beside the header's own read of the task, each answering in turn. */
function renderBesideHeader(tasks: TaskAnswer[], ...overviews: Parameters<typeof overviewHandler>) {
  const task = getTaskHandler(tasks);
  const read = overviewHandler(...overviews);
  server.use(task.handler, read.handler);
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    () => {
      const header = useGetTask(TASK_ID).data?.data;
      return { header, read: useTaskOverview(TASK_ID, header) };
    },
    { wrapper },
  );
  return { ...view, requests: () => [task.requests(), read.requests()] };
}

const RUNNING_TASK = taskData({ status: "dry_run_in_progress", currentRoundNo: 1 });
const WAITING_TASK = taskData({ status: "waiting_iaa_confirmation", currentRoundNo: 1 });

describe("useTaskOverview when the header says something else", () => {
  it("切回概覽時任務已經完成試標: reads both together once, and they agree", async () => {
    const view = renderBesideHeader([RUNNING_TASK, WAITING_TASK], waitingOverview());

    await waitFor(() => {
      expect(view.result.current.header?.status).toBe("waiting_iaa_confirmation");
    });

    expect(view.result.current.read.overview?.status).toBe("waiting_iaa_confirmation");
    await delay(30);
    expect(view.requests()).toEqual([2, 2]);
  });

  it("notices another round in the same status", async () => {
    const view = renderBesideHeader(
      [RUNNING_TASK, taskData({ status: "dry_run_in_progress", currentRoundNo: 2 })],
      runningOverview({ currentRoundNo: 2 }),
    );

    await waitFor(() => {
      expect(view.result.current.header?.currentRoundNo).toBe(2);
    });
  });

  it("asks once at most, even if they still differ", async () => {
    const view = renderBesideHeader([RUNNING_TASK], waitingOverview());

    await waitFor(() => {
      expect(view.requests()).toEqual([2, 2]);
    });
    await delay(50);

    expect(view.requests()).toEqual([2, 2]);
    expect(view.result.current.read.status).toBe("ready");
  });

  it("keeps the overview when that reading fails", async () => {
    const view = renderBesideHeader(
      [RUNNING_TASK],
      waitingOverview(),
      overviewError(500, "INTERNAL_ERROR"),
    );

    await waitFor(() => {
      expect(view.requests()).toEqual([2, 2]);
    });
    await delay(30);

    expect(view.result.current.read).toEqual({ status: "ready", overview: waitingOverview() });
  });

  it("reads nothing more while they agree", async () => {
    const view = renderBesideHeader([WAITING_TASK], waitingOverview());

    await waitFor(() => {
      expect(view.result.current.read.status).toBe("ready");
    });
    await delay(30);

    expect(view.requests()).toEqual([1, 1]);
  });
});
