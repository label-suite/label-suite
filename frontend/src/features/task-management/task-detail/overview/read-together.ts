/**
 * Reading the task and its overview after an action, as one (ui-design
 * §資料來源 「發布之後」). Both are read before either is put in the cache, so
 * the header and the overview change in the same render and never name
 * different rounds. When one cannot be read, neither is shown as new: the
 * overview goes to its load error, whose Retry reads the page again. An
 * invalidation would not do, since it resolves the same when a read fails.
 *
 * The page's own two reads go through {@link readTask} and
 * {@link readOverview}: a page opened again while both are being read waits
 * for them instead of overwriting one of the two alone. When a second reading
 * starts before the first is back, only the newer one is shown, whichever
 * arrives last, and everyone who waited gets its answers.
 */
import { notifyManager, type QueryClient } from "@tanstack/react-query";

import { classifyRejection, isAccessLoss, isAuthError } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  getGetTaskOverviewQueryKey,
  getGetTaskQueryKey,
  getTask,
  getTaskOverview,
} from "@/api/generated/label-suite";
import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";
import { getCurrentLanguage } from "@/lib/i18n";
import { isRecord } from "@/lib/type-guards";

type TaskAnswer = Awaited<ReturnType<typeof getTask>>;
type OverviewAnswer = Awaited<ReturnType<typeof getTaskOverview>>;

/** Both answers, already in the cache, or why the reads failed. */
type Pair =
  | { ok: true; task: TaskAnswer; overview: OverviewAnswer }
  | { ok: false; reasons: readonly unknown[] };

/** One reading of both. */
interface Reading {
  /** Its answers, once they are in the cache or were given up for a newer reading's. */
  pair: Promise<Pair>;
  /** Whether a failure keeps the last overview; false once any reading it replaced wanted the error. */
  keepScreen: boolean;
  /** The reading that started while this one was out, and so knows more; only the newest is shown. */
  newer: Reading | null;
}

/** The newest reading under way, by path id, for each page load's cache. */
const underWay = new WeakMap<QueryClient, Map<string, Reading>>();

/** What a query function is given. */
interface ReadContext {
  /** The cache it reads for. */
  client: QueryClient;
  /** Aborts when nobody needs the read any more. */
  signal: AbortSignal;
}

/** The answers of `reading`, or of the newest one that replaced it. */
async function newestPair(reading: Reading): Promise<Pair> {
  let last = reading;
  let pair = await last.pair;
  while (last.newer !== null) {
    last = last.newer;
    pair = await last.pair;
  }
  return pair;
}

/** The answers of the reading under way, or null when there is none or it failed. */
async function sharedPair(client: QueryClient, pathId: string) {
  const reading = underWay.get(client)?.get(pathId);
  const pair = reading === undefined ? null : await newestPair(reading);
  return pair?.ok === true ? pair : null;
}

/** The page's read of the task: the one of a reading of both under way, else its own. */
export async function readTask(pathId: string, context: ReadContext): Promise<TaskAnswer> {
  const pair = await sharedPair(context.client, pathId);
  return pair?.task ?? getTask(pathId, undefined, context.signal);
}

/** The page's read of the overview; see {@link readTask}. */
export async function readOverview(pathId: string, context: ReadContext): Promise<OverviewAnswer> {
  const pair = await sharedPair(context.client, pathId);
  return pair?.overview ?? getTaskOverview(pathId, undefined, context.signal);
}

/**
 * Asks for the session again after a `401`, as the task list does. When it is
 * over, the guards go to sign-in and everything of the account is dropped.
 *
 * @returns False once the session is known to be over: read nothing more for it.
 */
export async function recheckSession(client: QueryClient): Promise<boolean> {
  const queryKey = getGetCurrentSessionQueryKey();
  await client.invalidateQueries({ queryKey });
  const session: unknown = client.getQueryData(queryKey);
  return !(isRecord(session) && session.kind === "signedOut");
}

/** Why a settled read failed, or undefined. */
function reasonOf(read: PromiseSettledResult<unknown>): unknown {
  return read.status === "rejected" ? read.reason : undefined;
}

/** Options of {@link readTaskAndOverview}. */
export interface ReadTogetherOptions {
  /** Keeps the last overview when the reads fail, instead of its load error; lost access still shows. */
  keepScreen?: boolean;
}

/**
 * Reads both for the task's path id.
 *
 * @returns The new overview, now in the cache with the task; null when either read failed.
 */
export async function readTaskAndOverview(
  client: QueryClient,
  pathId: string,
  { keepScreen = false }: ReadTogetherOptions = {},
): Promise<TaskOverviewData | null> {
  const readings = underWay.get(client) ?? new Map<string, Reading>();
  underWay.set(client, readings);
  const replaced = readings.get(pathId);
  const reading: Reading = {
    pair: Promise.resolve({ ok: false, reasons: [] }),
    keepScreen: keepScreen && (replaced?.keepScreen ?? true),
    newer: null,
  };
  reading.pair = readBoth(client, pathId, reading);
  if (replaced !== undefined) replaced.newer = reading;
  readings.set(pathId, reading);
  const pair = await newestPair(reading);
  // Before anything below reads again: the page's reads wait for whatever is under way.
  if (readings.get(pathId) === reading) readings.delete(pathId);
  if (pair.ok) return pair.overview.data;
  if (!isReplaced(reading)) await showFailure(client, pathId, pair.reasons, reading.keepScreen);
  return null;
}

/** Whether a newer reading started meanwhile. */
function isReplaced(reading: Reading): boolean {
  return reading.newer !== null;
}

/**
 * Reads both, and puts them in the cache together once both arrived, unless a
 * newer reading started. The backend words part of the overview, so answers in
 * a language that was changed meanwhile are read again before they are shown.
 */
async function readBoth(client: QueryClient, pathId: string, reading: Reading): Promise<Pair> {
  const taskKey = getGetTaskQueryKey(pathId);
  const overviewKey = getGetTaskOverviewQueryKey(pathId);
  // An older read still out must not land on top of these.
  await Promise.all([
    client.cancelQueries({ queryKey: taskKey, exact: true }),
    client.cancelQueries({ queryKey: overviewKey, exact: true }),
  ]);
  let language = getCurrentLanguage();
  let [task, overview] = await requestBoth(pathId);
  while (language !== getCurrentLanguage() && !isReplaced(reading)) {
    language = getCurrentLanguage();
    [task, overview] = await requestBoth(pathId);
  }
  if (task.status === "fulfilled" && overview.status === "fulfilled") {
    const pair: Pair = { ok: true, task: task.value, overview: overview.value };
    if (!isReplaced(reading)) {
      notifyManager.batch(() => {
        client.setQueryData(taskKey, pair.task);
        client.setQueryData(overviewKey, pair.overview);
      });
    }
    return pair;
  }
  return { ok: false, reasons: [reasonOf(task), reasonOf(overview)] };
}

function requestBoth(pathId: string) {
  return Promise.allSettled([getTask(pathId), getTaskOverview(pathId)]);
}

/** Hands a failed reading to the session guards, to the page, or to the overview's load error. */
async function showFailure(
  client: QueryClient,
  pathId: string,
  reasons: readonly unknown[],
  keepScreen: boolean,
): Promise<void> {
  const taskKey = getGetTaskQueryKey(pathId);
  const overviewKey = getGetTaskOverviewQueryKey(pathId);
  if (reasons.some(isAuthError) && !(await recheckSession(client))) return;
  // A 401 with a session that is still valid says nothing about access to this task.
  const others = reasons.filter((each) => !isAuthError(each));
  if (others.some((each) => isAccessLoss(each) || classifyRejection(each) === "notFound")) {
    // The page handles lost access from its own reads.
    await Promise.all([
      client.invalidateQueries({ queryKey: taskKey, exact: true }),
      client.invalidateQueries({ queryKey: overviewKey, exact: true }),
    ]);
    return;
  }
  if (keepScreen) return;
  const error = others.find((each) => each instanceof Error) ?? new Error("The read failed.");
  client.getQueryCache().find({ queryKey: overviewKey, exact: true })?.setState({
    data: undefined,
    error,
    status: "error",
    fetchStatus: "idle",
  });
}
