/**
 * Sending a publication (trial-rounds design D7; ui-design §狀態管理, §資料來源
 * 「發布之後」; spec task-publication 「送出中只送一次並說明結果」, 「發布被擋下時
 * 說明原因並更新畫面」): one send at a time, when the `Idempotency-Key` is kept,
 * and what is read again. MSW answers.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getGetCurrentSessionQueryKey,
  getGetTaskMemberOverviewQueryKey,
  getGetTaskSettingsDetailQueryKey,
  getListTasksQueryKey,
  useGetTask,
} from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";
import { SESSION_REFRESH_URL, sessionCreatedResponse } from "@/test/session-fixtures";

import { settingsEditKey } from "../settings/settings-edit-store";
import {
  TASK_ID,
  getTaskHandler,
  taskBody,
  taskData,
  taskUrl,
} from "../task-detail-fixtures.test-helper";
import {
  draftOverview,
  overviewError,
  overviewHandler,
  publicationData,
  publicationHandler,
  refusal,
  runningOverview,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { prunePublishWork } from "./publish-store";
import { usePublishTask, type PublishRequest } from "./use-publish-task";
import { useTaskOverview } from "./use-task-overview";

const KEY = settingsEditKey("tab-1", TASK_ID);
const R1: PublishRequest = {
  kind: "dry_run",
  cycleNo: null,
  latestRoundNo: null,
  revisionNotes: null,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** R2 with `priorRoundFindings`. */
function r2(priorRoundFindings: string): PublishRequest {
  return {
    kind: "dry_run",
    cycleNo: 1,
    latestRoundNo: 1,
    revisionNotes: {
      priorRoundFindings,
      guidelineChangeSummary: "測試用的指引異動",
      noChangeReason: null,
    },
  };
}

type PublicationAnswer = Parameters<typeof publicationHandler>[number];

/** Told the status of each reading on every render. */
type OnRender = (task: string | undefined, overview: string | undefined) => void;

/** The hook beside the two reads the page holds, once both were read. */
async function setup(...given: (PublicationAnswer | OnRender)[]) {
  const answers = given.filter((each): each is PublicationAnswer => typeof each !== "function");
  const onRender = given.find((each): each is OnRender => typeof each === "function");
  const publication = publicationHandler(...answers);
  server.use(publication.handler);
  const client = createQueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    () => {
      const task = useGetTask(TASK_ID);
      const overview = useTaskOverview(TASK_ID);
      onRender?.(task.data?.data.status, overview.overview?.status);
      return { task, overview, publish: usePublishTask(KEY, TASK_ID) };
    },
    { wrapper },
  );
  await waitFor(() => {
    expect(view.result.current.task.data).toBeDefined();
    expect(view.result.current.overview.status).toBe("ready");
  });
  const send = (request: PublishRequest) =>
    act(async () => view.result.current.publish.publish(request));
  const invalidated = () =>
    invalidate.mock.calls.map(([filters]) => String(filters?.queryKey?.[0])).sort();
  return { ...view, client, sent: publication.sent, send, invalidated };
}

/** Answers both of the page's reads. */
function answerReads(...overviews: Parameters<typeof overviewHandler>) {
  const task = getTaskHandler(taskData());
  const overview = overviewHandler(...overviews);
  server.use(task.handler, overview.handler);
  return { task: task.requests, overview: overview.requests };
}

/** What is only marked stale; the task and the overview are read at once instead. */
const STALE = [
  getGetTaskSettingsDetailQueryKey(TASK_ID),
  getGetTaskMemberOverviewQueryKey(TASK_ID),
  getListTasksQueryKey(),
]
  .map(([address]) => address)
  .sort();

afterEach(() => {
  prunePublishWork([]);
});

describe("usePublishTask", () => {
  it("sends the publication with a new UUID key and returns what it created", async () => {
    answerReads(draftOverview(), runningOverview());
    const view = await setup(publicationData());

    const result = await view.send(R1);

    expect(result).toEqual({ ok: true, publication: publicationData() });
    expect(view.sent()).toEqual([{ key: expect.stringMatching(UUID) as string, body: R1 }]);
  });

  it("連按兩次只送一次: a second press while the first is out does nothing", async () => {
    answerReads(draftOverview());
    const view = await setup(publicationData());

    let first: Promise<unknown> = Promise.resolve();
    let second: Promise<unknown> = Promise.resolve();
    await act(async () => {
      first = view.result.current.publish.publish(R1);
      second = view.result.current.publish.publish(R1);
      await second;
    });

    expect(view.result.current.publish.publishing).toBe("dry_run");
    expect(await second).toBeNull();
    await act(async () => {
      await first;
    });
    expect(view.sent()).toHaveLength(1);
    expect(view.result.current.publish.publishing).toBeNull();
  });

  it("成功後五份資料都重讀, and nothing new is shown until the task and the overview are both back", async () => {
    const reads = answerReads(draftOverview(), runningOverview());
    const view = await setup(publicationData());
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(taskUrl(), async () => {
        await held;
        return HttpResponse.json(taskBody(taskData({ status: "dry_run_in_progress" })));
      }),
    );

    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = view.result.current.publish.publish(R1);
    });
    await waitFor(() => {
      expect(reads.overview()).toBe(2);
    });
    await delay(20);
    expect(view.result.current.overview.overview).toEqual(draftOverview());
    expect(view.result.current.task.data?.data.status).toBe("draft");
    expect(view.result.current.publish.publishing).toBe("dry_run");

    await act(async () => {
      release();
      await done;
    });

    expect(view.result.current.publish.publishing).toBeNull();
    expect(view.result.current.task.data?.data.status).toBe("dry_run_in_progress");
    expect(view.result.current.overview.overview).toEqual(runningOverview());
    expect(view.invalidated()).toEqual(STALE);
  });

  it.each([
    [400, "TASK_PUBLICATION_INVALID", "refused"],
    [409, "TASK_PUBLICATION_STATE_CHANGED", "changed"],
    [403, "PERMISSION_DENIED", "accessLoss"],
  ])("被拒絕也重讀: %i %s, returned with the overview read again", async (status, code, kind) => {
    answerReads(waitingOverview(), runningOverview());
    const view = await setup(overviewError(status, code, [refusal("annotators_short")]));

    const result = await view.send(r2("測試用的前一輪發現"));

    expect(result).toMatchObject({ ok: false, failure: { kind }, overview: runningOverview() });
    expect(JSON.stringify(result)).not.toContain("CANARY");
    expect(view.invalidated()).toEqual(STALE);
  });

  it("shows both new readings in the same render, never one of them alone", async () => {
    answerReads(draftOverview(), runningOverview());
    server.use(
      getTaskHandler([taskData(), taskData({ status: "dry_run_in_progress", currentRoundNo: 1 })])
        .handler,
    );
    const shown: string[] = [];
    const view = await setup(publicationData(), (task, overview) => {
      shown.push(`${task ?? "-"} ${overview ?? "-"}`);
    });

    await view.send(R1);

    const after = shown.slice(shown.lastIndexOf("draft draft"));
    expect(new Set(after)).toEqual(
      new Set(["draft draft", "dry_run_in_progress dry_run_in_progress"]),
    );
  });

  it.each([
    ["the overview", taskData({ status: "dry_run_in_progress" }), "failing"],
    ["the task", "INTERNAL_ERROR", "answering"],
  ] as const)(
    "when %s cannot be read again, neither is shown as new and the overview says it failed",
    async (_name, secondTask, overviewIs) => {
      for (const answer of [
        publicationData(),
        overviewError(409, "TASK_PUBLICATION_STATE_CHANGED"),
      ]) {
        server.use(
          getTaskHandler([taskData(), secondTask]).handler,
          overviewHandler(
            draftOverview(),
            overviewIs === "failing" ? overviewError(500, "INTERNAL_ERROR") : runningOverview(),
          ).handler,
        );
        const view = await setup(answer);

        const result = await view.send(R1);

        expect(result?.ok === false ? result.overview : null).toBeNull();
        expect(view.result.current.task.data?.data.status).toBe("draft");
        expect(view.result.current.overview).toEqual({ status: "failed", overview: null });
        view.unmount();
        prunePublishWork([]);
      }
    },
  );

  it("沒有收到發布的結果: the same content keeps its key, and nothing is read again", async () => {
    answerReads(waitingOverview());
    const view = await setup(
      HttpResponse.error(),
      overviewError(500, "INTERNAL_ERROR"),
      publicationData({ roundNo: 2 }),
    );

    const lost = await view.send(r2("測試用的前一輪發現"));
    expect(lost).toMatchObject({ ok: false, failure: { kind: "unknown" } });
    expect(view.invalidated()).toEqual([]);
    await view.send(r2("測試用的前一輪發現"));
    await view.send(r2("測試用的前一輪發現"));

    const keys = view.sent().map((request) => request.key);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
  });

  it("changed content gets a new key, even after no result", async () => {
    answerReads(waitingOverview());
    const view = await setup(overviewError(500, "INTERNAL_ERROR"));

    await view.send(r2("測試用的前一輪發現"));
    await view.send(r2("改過的測試內容"));

    const [first, second] = view.sent().map((request) => request.key);
    expect(second).not.toBe(first);
  });

  it.each([
    ["a success", publicationData()],
    ["a 400", overviewError(400, "TASK_PUBLICATION_INVALID", [refusal("annotators_short")])],
    ["a 409", overviewError(409, "TASK_PUBLICATION_CONFLICT")],
  ])("%s ends the key: the same content next gets a new one", async (_name, answer) => {
    answerReads(waitingOverview());
    const view = await setup(answer);

    await view.send(r2("測試用的前一輪發現"));
    await view.send(r2("測試用的前一輪發現"));

    const [first, second] = view.sent().map((request) => request.key);
    expect(second).not.toBe(first);
  });

  it("a 401 while the session is still valid keeps the key, as no result does", async () => {
    answerReads(waitingOverview());
    vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=sample");
    server.use(http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse()));
    const refused = () => overviewError(401, "AUTH_REQUIRED");
    const view = await setup(refused(), refused(), publicationData({ roundNo: 2 }));
    view.client.setQueryData(getGetCurrentSessionQueryKey(), { kind: "signedIn" });

    const result = await view.send(r2("測試用的前一輪發現"));
    expect(result).toMatchObject({ ok: false, failure: { kind: "unknown" } });
    await view.send(r2("測試用的前一輪發現"));

    const keys = view.sent().map((request) => request.key);
    // The client sends the refused one twice, once before and once after extending the session.
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    vi.restoreAllMocks();
  });
});

describe("how long a publication is waited for", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each<[string, PublishRequest]>([
    ["the first dry run", R1],
    ["a further round", r2("第一輪的發現")],
    ["the official run", { ...R1, kind: "official_run", latestRoundNo: 1 }],
  ])("%s waits 300 seconds, busy, and a second press sends nothing", async (_, request) => {
    answerReads(draftOverview(), runningOverview());
    const view = await setup(publicationData());
    let calls = 0;
    server.use(
      http.post(`${taskUrl(TASK_ID)}/task-publications`, () => {
        calls += 1;
        return new Promise<never>(() => undefined);
      }),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let first: Promise<unknown> = Promise.resolve();
    act(() => {
      first = view.result.current.publish.publish(request);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(299_000);
    });

    expect(view.result.current.publish.publishing).toBe(request.kind);
    await act(async () => {
      expect(await view.result.current.publish.publish(request)).toBeNull();
    });
    expect(calls).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    vi.useRealTimers();
    await act(async () => {
      expect(await first).toMatchObject({ ok: false, failure: { kind: "unknown" } });
    });
  });
});
