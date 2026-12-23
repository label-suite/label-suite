/**
 * Reading the task and its overview as one, while other readings of the same
 * task are out (ui-design §資料來源 「送出之後」, §畫面什麼時候更新): the newest
 * reading wins whatever arrives last, and an answer in a language nobody
 * reads any more is never shown. MSW answers when a test says so.
 */
import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import {
  getGetCurrentSessionQueryKey,
  getGetTaskOverviewQueryKey,
  getGetTaskQueryKey,
} from "@/api/generated/label-suite";
import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";
import {
  SAMPLE_ADMIN,
  SAMPLE_MEMBER,
  SESSION_REFRESH_URL,
  accountErrorResponse,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { TASK_ID, taskBody, taskData, taskUrl } from "../task-detail-fixtures.test-helper";
import {
  computedRound,
  draftOverview,
  outputData,
  overviewError,
  overviewResponse,
  runningOverview,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { readOverview, readTask, readTaskAndOverview } from "./read-together";

/** One request waiting for its answer. */
interface Waiting {
  language: string | null;
  answer: (response: Response) => void;
}

/** Holds every overview request; each test answers them in the order it likes. */
function holdOverviews(): Waiting[] {
  const waiting: Waiting[] = [];
  server.use(
    http.get(taskUrl(), () => HttpResponse.json(taskBody(taskData()))),
    http.get(
      `${taskUrl()}/task-overview`,
      ({ request }) =>
        new Promise<Response>((resolve) => {
          waiting.push({ language: request.headers.get("Accept-Language"), answer: resolve });
        }),
    ),
  );
  return waiting;
}

const failure = () => overviewError(500, "INTERNAL_ERROR");

function answer(waiting: Waiting[], index: number, response: Response): void {
  const request = waiting[index];
  if (request === undefined) throw new Error(`no request ${String(index)}`);
  request.answer(response);
}

const arrived = (waiting: Waiting[], count: number) =>
  waitFor(() => {
    expect(waiting).toHaveLength(count);
  });

/** The overview in the cache. */
function shown(client: QueryClient) {
  const state = client.getQueryState<{ data: TaskOverviewData }>(
    getGetTaskOverviewQueryKey(TASK_ID),
  );
  return { status: state?.status, overview: state?.data?.data };
}

/** A cache that already shows a waiting task. */
function client(): QueryClient {
  const made = createQueryClient();
  made.setQueryData(getGetTaskQueryKey(TASK_ID), taskBody());
  made.setQueryData(getGetTaskOverviewQueryKey(TASK_ID), { data: waitingOverview() });
  return made;
}

afterEach(() => changeInterfaceLanguage("zh-TW"));

describe("two readings of one task", () => {
  it("the older one arriving last changes nothing, and both callers get the newer", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const older = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    const newer = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 2);

    answer(waiting, 1, overviewResponse(runningOverview()));
    expect(await newer).toEqual(runningOverview());
    answer(waiting, 0, overviewResponse(draftOverview()));

    expect(await older).toEqual(runningOverview());
    expect(shown(cache)).toEqual({ status: "success", overview: runningOverview() });
  });

  it("the older one arriving first waits for the newer", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const older = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    const newer = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 2);

    answer(waiting, 0, overviewResponse(draftOverview()));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(shown(cache).overview).toEqual(waitingOverview());
    answer(waiting, 1, overviewResponse(runningOverview()));

    expect(await Promise.all([older, newer])).toEqual([runningOverview(), runningOverview()]);
    expect(shown(cache).overview).toEqual(runningOverview());
  });

  it("a late failure of the older one shows no load error", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const older = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    const newer = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 2);

    answer(waiting, 1, overviewResponse(runningOverview()));
    await newer;
    answer(waiting, 0, failure());

    expect(await older).toEqual(runningOverview());
    expect(shown(cache)).toEqual({ status: "success", overview: runningOverview() });
  });

  it("an older one that never answers holds nobody back", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const older = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    const newer = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 2);

    answer(waiting, 1, overviewResponse(runningOverview()));

    expect(await Promise.all([older, newer])).toEqual([runningOverview(), runningOverview()]);
  });

  it("three that cross: everyone waiting follows the third, whatever arrives before it", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const readings = [];
    for (const count of [1, 2, 3]) {
      readings.push(readTaskAndOverview(cache, TASK_ID));
      await arrived(waiting, count);
    }

    answer(waiting, 1, overviewResponse(draftOverview()));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(shown(cache).overview).toEqual(waitingOverview());
    answer(waiting, 2, overviewResponse(runningOverview()));

    expect(await Promise.all(readings)).toEqual(Array(3).fill(runningOverview()));
    answer(waiting, 0, failure());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(shown(cache)).toEqual({ status: "success", overview: runningOverview() });
  });

  it("a third that starts once the second is done is not disturbed by the first", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const first = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    const second = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 2);
    answer(waiting, 1, overviewResponse(draftOverview()));
    expect(await Promise.all([first, second])).toEqual([draftOverview(), draftOverview()]);

    const third = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 3);
    answer(waiting, 0, overviewResponse(waitingOverview()));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(shown(cache).overview).toEqual(draftOverview());
    answer(waiting, 2, overviewResponse(runningOverview()));

    expect(await third).toEqual(runningOverview());
    expect(shown(cache).overview).toEqual(runningOverview());
  });

  it("a page's read that joined the older one gets the newer", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const older = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    const joined = readOverview(TASK_ID, { client: cache, signal: new AbortController().signal });
    const newer = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 2);

    answer(waiting, 0, overviewResponse(draftOverview()));
    answer(waiting, 1, overviewResponse(runningOverview()));

    expect((await joined).data).toEqual(runningOverview());
    await Promise.all([older, newer]);
    expect(waiting).toHaveLength(2);
  });

  it("shows the load error when the newest fails, if any of them wanted it shown", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const older = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    const newer = readTaskAndOverview(cache, TASK_ID, { keepScreen: true });
    await arrived(waiting, 2);

    answer(waiting, 0, overviewResponse(runningOverview()));
    answer(waiting, 1, failure());

    expect(await Promise.all([older, newer])).toEqual([null, null]);
    expect(shown(cache)).toEqual({ status: "error", overview: undefined });
  });
});

describe("a change of language while both are read", () => {
  const named = (name: string) =>
    waitingOverview({ rounds: [computedRound([outputData({ name })])] });

  it("does not wait for the answer in the old one once the page asks in the new", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const reading = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    await changeInterfaceLanguage("en");

    const joined = readOverview(TASK_ID, { client: cache, signal: new AbortController().signal });
    await arrived(waiting, 2);
    answer(waiting, 1, overviewResponse(named("Single label")));

    expect((await joined).data).toEqual(named("Single label"));
    expect(await reading).toEqual(named("Single label"));
  });

  it("asks again by itself when nobody else does", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const reading = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    await changeInterfaceLanguage("en");

    answer(waiting, 0, overviewResponse(named("單一標籤")));
    await arrived(waiting, 2);
    answer(waiting, 1, overviewResponse(named("Single label")));

    expect(await reading).toEqual(named("Single label"));
    expect(waiting.map(({ language }) => language)).toEqual(["zh-TW", "en"]);
  });

  it("reads again in the new one before anything is shown, for the page's read too", async () => {
    const waiting = holdOverviews();
    const cache = client();
    const reading = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    await changeInterfaceLanguage("en");
    const joined = readOverview(TASK_ID, { client: cache, signal: new AbortController().signal });

    answer(waiting, 0, overviewResponse(named("單一標籤")));
    await arrived(waiting, 2);
    expect(shown(cache).overview).toEqual(waitingOverview());
    answer(waiting, 1, overviewResponse(named("Single label")));

    expect(await reading).toEqual(named("Single label"));
    expect((await joined).data).toEqual(named("Single label"));
    expect(shown(cache).overview).toEqual(named("Single label"));
    expect(waiting.map(({ language }) => language)).toEqual(["zh-TW", "en"]);
  });
});

it("a 401 with a session that is still valid shows the load error, not stale figures", async () => {
  server.use(
    http.get(taskUrl(), () => overviewError(401, "AUTH_REQUIRED")),
    http.get(`${taskUrl()}/task-overview`, () => overviewError(401, "AUTH_REQUIRED")),
    http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse()),
  );
  const cache = client();
  cache.setQueryData(getGetCurrentSessionQueryKey(), { kind: "signedIn" });
  const observer = new QueryObserver(cache, {
    queryKey: getGetTaskOverviewQueryKey(TASK_ID),
    enabled: false,
  });
  const stop = observer.subscribe(() => undefined);

  expect(await readTaskAndOverview(cache, TASK_ID)).toBeNull();

  expect(shown(cache).status).toBe("error");
  stop();
});

describe("the session the reading was started in is over", () => {
  const sessionKey = getGetCurrentSessionQueryKey();
  const member = { kind: "signedIn", user: SAMPLE_MEMBER };
  const signal = () => new AbortController().signal;

  /** A cache of a signed-in member that already shows the task. */
  function memberClient(): QueryClient {
    const made = client();
    made.setQueryData(sessionKey, member);
    return made;
  }

  /** Ends the session and drops what was read for its account, as the auth feature does. */
  function drop(cache: QueryClient): void {
    endSession(cache);
    cache.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== sessionKey[0] });
  }

  /** Drops it, then says who is there now. */
  function change(cache: QueryClient, session: unknown): void {
    drop(cache);
    cache.setQueryData(sessionKey, session);
  }

  const kept = (cache: QueryClient) =>
    cache
      .getQueryCache()
      .getAll()
      .map(({ queryKey }) => queryKey);

  /** Long enough for an answer to arrive and be dealt with. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

  it("an older one's 401 ends the newer too, whose late answer is not kept", async () => {
    const waiting = holdOverviews();
    server.use(
      http.post(SESSION_REFRESH_URL, () => accountErrorResponse("AUTH_REQUIRED", 401)),
      // Only the first task request is refused; the later one succeeds.
      http.get(taskUrl(), () => overviewError(401, "AUTH_REQUIRED"), { once: true }),
    );
    const cache = memberClient();
    let end = (): void => undefined;
    const stop = new QueryObserver(cache, {
      queryKey: sessionKey,
      staleTime: Infinity,
      queryFn: async () => {
        await new Promise<void>((resolve) => {
          end = resolve;
        });
        drop(cache);
        return { kind: "signedOut" };
      },
    }).subscribe(() => undefined);
    const older = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    answer(waiting, 0, overviewError(401, "AUTH_REQUIRED"));
    await waitFor(() => {
      expect(cache.isFetching({ queryKey: sessionKey })).toBe(1);
    });
    const newer = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 2);
    end();
    await waitFor(() => {
      expect(cache.getQueryData(sessionKey)).toEqual({ kind: "signedOut" });
    });
    answer(waiting, 1, overviewResponse(runningOverview()));
    await settle();

    expect(kept(cache)).toEqual([sessionKey]);
    expect(await Promise.all([older, newer])).toEqual([null, null]);
    stop();
  });

  it.each([
    ["signing out", [{ kind: "signedOut" }]],
    ["another account", [{ kind: "signedIn", user: SAMPLE_ADMIN }]],
    ["signing out and in again", [{ kind: "signedOut" }, member]],
  ])("%s: everyone waiting ends at once and the answer is not kept", async (_, sessions) => {
    const waiting = holdOverviews();
    const cache = memberClient();
    const reading = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    const joined = [
      readTask(TASK_ID, { client: cache, signal: signal() }),
      readOverview(TASK_ID, { client: cache, signal: signal() }),
    ];
    const ends = Promise.allSettled(joined);

    for (const session of sessions) change(cache, session);

    expect(await reading).toBeNull();
    expect((await ends).map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    answer(waiting, 0, overviewResponse(runningOverview()));
    await settle();
    expect(kept(cache)).toEqual([sessionKey]);
    expect(waiting).toHaveLength(1);
  });

  it("an answer between the drop and the change of the cached session is not kept", async () => {
    const waiting = holdOverviews();
    const cache = memberClient();
    const reading = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);

    drop(cache);
    answer(waiting, 0, overviewResponse(runningOverview()));
    await settle();

    expect(cache.getQueryData(sessionKey)).toEqual(member);
    expect(kept(cache)).toEqual([sessionKey]);
    expect(await reading).toBeNull();
  });

  it("a late failure is not shown to the next account", async () => {
    const waiting = holdOverviews();
    const cache = memberClient();
    const reading = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    change(cache, { kind: "signedIn", user: SAMPLE_ADMIN });
    cache.setQueryData(getGetTaskOverviewQueryKey(TASK_ID), { data: draftOverview() });

    answer(waiting, 0, failure());

    expect(await reading).toBeNull();
    await settle();
    expect(shown(cache)).toEqual({ status: "success", overview: draftOverview() });
  });

  it("the next account's reading is its own, and the same session asked again ends nothing", async () => {
    const waiting = holdOverviews();
    const cache = memberClient();
    const old = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 1);
    change(cache, { kind: "signedIn", user: SAMPLE_ADMIN });
    const next = readTaskAndOverview(cache, TASK_ID);
    await arrived(waiting, 2);
    cache.setQueryData(sessionKey, { kind: "signedIn", user: { ...SAMPLE_ADMIN, name: "New" } });

    answer(waiting, 0, overviewResponse(draftOverview()));
    expect(await old).toBeNull();
    answer(waiting, 1, overviewResponse(runningOverview()));

    expect(await next).toEqual(runningOverview());
    expect(shown(cache).overview).toEqual(runningOverview());
  });
});
