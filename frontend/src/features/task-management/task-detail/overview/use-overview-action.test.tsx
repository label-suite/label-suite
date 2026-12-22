/**
 * Sending one of the next-step card's actions (task-lifecycle design D9;
 * ui-design §資料來源 「送出之後」): one lock for all of them, what is read
 * again, and what happens when the session is over. MSW answers.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http as route } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  getGetTaskMemberOverviewQueryKey,
  getGetTaskSettingsDetailQueryKey,
  getListTasksQueryKey,
} from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { settingsEditKey } from "../settings/settings-edit-store";
import { TASK_ID, getTaskHandler, taskData, taskUrl } from "../task-detail-fixtures.test-helper";
import {
  draftOverview,
  overviewError,
  overviewHandler,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import {
  discardPublishWork,
  getPublishWork,
  prunePublishWork,
  type OverviewSend,
} from "./publish-store";
import { useOverviewAction } from "./use-overview-action";
import { useTaskOverview } from "./use-task-overview";

const KEY = settingsEditKey("tab-1", TASK_ID);

const ACTIONS: readonly OverviewSend[] = [
  "dry_run",
  "official_run",
  "returned_to_draft",
  "completed",
  "iaa_retry",
];

/** What is only marked stale; the task and the overview are read at once instead. */
const STALE = [
  getGetTaskSettingsDetailQueryKey(TASK_ID),
  getGetTaskMemberOverviewQueryKey(TASK_ID),
  getListTasksQueryKey(),
]
  .map(([address]) => address)
  .sort();

function http(status: number, code: string): ApiError {
  return new ApiError({ kind: "http", message: "CANARY", status, code });
}

const lost = () => Promise.reject(new ApiError({ kind: "network", message: "x" }));

/** A request that ends when told to. */
function held() {
  let finish = (): void => undefined;
  const answer = new Promise<string>((resolve) => {
    finish = () => {
      resolve("done");
    };
  });
  return { send: () => answer, finish };
}

/** The hook beside the overview on screen, once that was read. */
async function setup(...overviews: Parameters<typeof overviewHandler>) {
  const task = getTaskHandler(taskData());
  const overview = overviewHandler(...overviews);
  server.use(task.handler, overview.handler);
  const client = createQueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    () => ({ shown: useTaskOverview(TASK_ID), action: useOverviewAction(KEY, TASK_ID) }),
    { wrapper },
  );
  await waitFor(() => {
    expect(view.result.current.shown.status).toBe("ready");
  });
  invalidate.mockClear();
  return {
    client,
    result: view.result,
    unmount: view.unmount,
    requests: () => [task.requests(), overview.requests()],
    invalidated: () =>
      invalidate.mock.calls.map(([filters]) => String(filters?.queryKey?.[0])).sort(),
  };
}

afterEach(() => {
  prunePublishWork([]);
});

describe("the one lock", () => {
  it.each(ACTIONS)("while %s is out no action is sent, until its reads are back", async (first) => {
    const view = await setup(waitingOverview());
    const request = held();
    const others = vi.fn(() => Promise.resolve("never"));

    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = view.result.current.action.run(first, request.send);
    });
    expect(view.result.current.action.sending).toBe(first);
    for (const action of ACTIONS) {
      expect(await view.result.current.action.run(action, others)).toBeNull();
    }
    await act(async () => {
      request.finish();
      await done;
    });

    expect(others).not.toHaveBeenCalled();
    expect(view.result.current.action.sending).toBeNull();
  });

  it("holds after the page is left and until the answer, and belongs to one task", async () => {
    const view = await setup(waitingOverview());
    const request = held();
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = view.result.current.action.run("completed", request.send);
    });

    view.unmount();

    expect(getPublishWork(KEY).sending?.action).toBe("completed");
    expect(getPublishWork(settingsEditKey("tab-1", "another")).sending).toBeNull();
    request.finish();
    await done;
    expect(getPublishWork(KEY).sending).toBeNull();
  });

  it("an answer does not open the lock of a later action once its own work was given up", async () => {
    const view = await setup(waitingOverview());
    const [first, second] = [held(), held()];
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = view.result.current.action.run("completed", first.send);
      discardPublishWork(KEY);
      void view.result.current.action.run("completed", second.send);
    });

    await act(async () => {
      first.finish();
      await done;
    });

    expect(view.result.current.action.sending).toBe("completed");
  });
});

describe("what is read again", () => {
  it("after a success: the task and the overview at once, the others marked stale", async () => {
    const view = await setup(waitingOverview(), draftOverview());

    const result = await act(() =>
      view.result.current.action.run("returned_to_draft", () => Promise.resolve("answer")),
    );

    expect(result).toEqual({ ok: true, data: "answer", overview: draftOverview() });
    expect(view.requests()).toEqual([1, 2]);
    expect(view.invalidated()).toEqual(STALE);
  });

  it.each([
    [400, "TASK_CLOSURE_INVALID", { kind: "refused", errors: [] }],
    [409, "TASK_LIFECYCLE_STATE_CHANGED", { kind: "changed" }],
    [403, "PERMISSION_DENIED", { kind: "accessLoss" }],
  ])("after %i %s: the same", async (status, code, failure) => {
    const view = await setup(waitingOverview(), draftOverview());

    const result = await act(() =>
      view.result.current.action.run("completed", () => Promise.reject(http(status, code))),
    );

    expect(result).toEqual({ ok: false, failure, overview: draftOverview() });
    expect(view.invalidated()).toEqual(STALE);
  });

  it("a read that fails after an answer replaces the overview with its load error", async () => {
    const view = await setup(waitingOverview(), overviewError(500, "INTERNAL_ERROR"));

    const result = await act(() =>
      view.result.current.action.run("completed", () => Promise.resolve("answer")),
    );

    expect(result).toMatchObject({ ok: true, overview: null });
    expect(view.result.current.shown.status).toBe("failed");
  });

  it("without an answer nothing is read unless asked for", async () => {
    const view = await setup(waitingOverview());

    const result = await act(() => view.result.current.action.run("dry_run", lost));

    expect(result).toEqual({
      ok: false,
      failure: { kind: "unknown", traceId: null },
      overview: null,
    });
    expect(view.requests()).toEqual([0, 1]);
    expect(view.invalidated()).toEqual([]);
  });

  it("checks what became of it when asked to, and never sends it twice", async () => {
    const view = await setup(waitingOverview(), draftOverview());
    const send = vi.fn(lost);

    const result = await act(() =>
      view.result.current.action.run("returned_to_draft", send, { checkNoResult: true }),
    );

    expect(result).toMatchObject({ ok: false, overview: draftOverview() });
    expect(send).toHaveBeenCalledOnce();
  });

  it("keeps the old screen when that check cannot be read either", async () => {
    const view = await setup(waitingOverview(), overviewError(500, "INTERNAL_ERROR"));

    const result = await act(() =>
      view.result.current.action.run("completed", lost, { checkNoResult: true }),
    );

    expect(result).toMatchObject({ ok: false, failure: { kind: "unknown" }, overview: null });
    expect(view.requests()).toEqual([1, 2]);
    expect(view.result.current.shown).toEqual({ status: "ready", overview: waitingOverview() });
  });
});

describe("a 401", () => {
  it("asks for the session first and reads nothing for one that is over", async () => {
    const view = await setup(waitingOverview());
    view.client.setQueryData(getGetCurrentSessionQueryKey(), { kind: "signedOut" });

    const result = await act(() =>
      view.result.current.action.run("completed", () => Promise.reject(http(401, "AUTH_REQUIRED"))),
    );

    expect(result).toEqual({ ok: false, failure: { kind: "accessLoss" }, overview: null });
    expect(view.requests()).toEqual([0, 1]);
    expect(view.invalidated()).toEqual([getGetCurrentSessionQueryKey()[0]]);
  });

  it("with a session that is still valid is a failure that can be tried again", async () => {
    const view = await setup(waitingOverview());
    view.client.setQueryData(getGetCurrentSessionQueryKey(), { kind: "signedIn" });

    const result = await act(() =>
      view.result.current.action.run("completed", () => Promise.reject(http(401, "AUTH_REQUIRED"))),
    );

    expect(result).toEqual({
      ok: false,
      failure: { kind: "unknown", traceId: null },
      overview: null,
    });
    expect(view.result.current.action.sending).toBeNull();
  });
});

describe("a session that ends while an action is out", () => {
  const sessionKey = getGetCurrentSessionQueryKey();
  const ended = { ok: false, failure: { kind: "accessLoss" }, overview: null };

  it.each([
    ["done", () => Promise.resolve("answer")],
    ["refused", () => Promise.reject(http(409, "TASK_LIFECYCLE_STATE_CHANGED"))],
    ["lost", lost],
  ])("its answer (%s) reads nothing and claims nothing", async (_, answer) => {
    const view = await setup(waitingOverview());
    view.client.setQueryData(sessionKey, { kind: "signedIn", user: { id: "a" } });

    const result = await act(() =>
      view.result.current.action.run(
        "completed",
        () => {
          view.client.setQueryData(sessionKey, { kind: "signedIn", user: { id: "b" } });
          return answer();
        },
        { checkNoResult: true },
      ),
    );

    expect(result).toEqual(ended);
    expect(view.requests()).toEqual([0, 1]);
    expect(view.invalidated()).toEqual([]);
    expect(view.result.current.action.sending).toBeNull();
  });

  it("while its reads are out: the action ends without claiming success", async () => {
    const view = await setup(waitingOverview());
    view.client.setQueryData(sessionKey, { kind: "signedIn", user: { id: "a" } });
    server.use(
      route.get(`${taskUrl()}/task-overview`, () => new Promise<Response>(() => undefined)),
    );
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = view.result.current.action.run("completed", () => Promise.resolve("answer"));
    });
    await waitFor(() => {
      expect(view.invalidated()).toEqual(STALE);
    });

    act(() => {
      view.client.setQueryData(sessionKey, { kind: "signedOut" });
    });

    expect(await act(() => done)).toEqual(ended);
    expect(view.result.current.action.sending).toBeNull();
  });
});
