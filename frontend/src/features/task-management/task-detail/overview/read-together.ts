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
 * for them instead of overwriting one of the two alone.
 *
 * All who wait for one task wait for the same promise. Only the newest reading
 * keeps it, whoever started it: an older one still out is ignored whenever it
 * answers, so it holds nobody back and shows nothing.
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

/** Both answers, already in the cache, or that there are none. */
type Pair = { ok: true; task: TaskAnswer; overview: OverviewAnswer } | { ok: false };

/** The readings of one task as long as anybody waits for them. */
interface Shared {
  /** The number of the newest reading; an older one's answers are ignored. */
  newest: number;
  /** The language the newest reading asks in. */
  language: string;
  /** Whether a failure keeps the last overview; false once anybody wanted the error. */
  keepScreen: boolean;
  /** What everybody waits for: the newest reading's answers, already in the cache. */
  pair: Promise<Pair>;
  /** Ends the wait. */
  finish: (pair: Pair) => void;
  /** Done once a failure is on screen. */
  shown: Promise<void>;
}

/** The open readings, by path id, for each page load's cache. */
const underWay = new WeakMap<QueryClient, Map<string, Shared>>();

/** What a query function is given. */
interface ReadContext {
  /** The cache it reads for. */
  client: QueryClient;
  /** Aborts when nobody needs the read any more. */
  signal: AbortSignal;
}

/** The answers of the reading under way, or null when there is none or it failed. */
async function sharedPair(client: QueryClient, pathId: string) {
  const shared = underWay.get(client)?.get(pathId);
  if (shared === undefined) return null;
  // The backend words part of the overview: an answer in the old language is of no use.
  if (shared.language !== getCurrentLanguage()) void readBoth(client, pathId, shared);
  const pair = await shared.pair;
  return pair.ok ? pair : null;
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
  const readings = underWay.get(client) ?? new Map<string, Shared>();
  underWay.set(client, readings);
  let shared = readings.get(pathId);
  if (shared === undefined) {
    shared = openShared();
    readings.set(pathId, shared);
    // An older read of the page still out must not land on top; later ones join this one.
    void client.cancelQueries({ queryKey: getGetTaskQueryKey(pathId), exact: true });
    void client.cancelQueries({ queryKey: getGetTaskOverviewQueryKey(pathId), exact: true });
  }
  shared.keepScreen &&= keepScreen;
  void readBoth(client, pathId, shared);
  const pair = await shared.pair;
  if (pair.ok) return pair.overview.data;
  await shared.shown;
  return null;
}

function openShared(): Shared {
  let finish: Shared["finish"] = () => undefined;
  const pair = new Promise<Pair>((resolve) => {
    finish = resolve;
  });
  return {
    newest: 0,
    language: getCurrentLanguage(),
    keepScreen: true,
    pair,
    finish,
    shown: Promise.resolve(),
  };
}

/**
 * Starts the newest reading of `shared`. If it is still the newest when it is
 * back, it puts both answers in the cache together, or shows why there are
 * none, and ends everybody's wait.
 */
async function readBoth(client: QueryClient, pathId: string, shared: Shared): Promise<void> {
  shared.newest += 1;
  shared.language = getCurrentLanguage();
  const { newest: mine, language } = shared;
  const [task, overview] = await Promise.allSettled([getTask(pathId), getTaskOverview(pathId)]);
  if (mine !== shared.newest) return;
  const reasons = [reasonOf(task), reasonOf(overview)];
  const signedOut = reasons.some(isAuthError) && !(await recheckSession(client));
  // Another one can have started while the session was asked for.
  if (mine !== shared.newest) return;
  if (!signedOut && language !== getCurrentLanguage()) {
    void readBoth(client, pathId, shared);
    return;
  }
  // Closed before anything below reads again: the page's reads wait for whatever is open.
  underWay.get(client)?.delete(pathId);
  if (task.status === "fulfilled" && overview.status === "fulfilled") {
    notifyManager.batch(() => {
      client.setQueryData(getGetTaskQueryKey(pathId), task.value);
      client.setQueryData(getGetTaskOverviewQueryKey(pathId), overview.value);
    });
    shared.finish({ ok: true, task: task.value, overview: overview.value });
    return;
  }
  shared.finish({ ok: false });
  if (!signedOut) shared.shown = showFailure(client, pathId, reasons, shared.keepScreen);
}

/** Hands a failed reading to the page, or to the overview's load error. */
async function showFailure(
  client: QueryClient,
  pathId: string,
  reasons: readonly unknown[],
  keepScreen: boolean,
): Promise<void> {
  const taskKey = getGetTaskQueryKey(pathId);
  const overviewKey = getGetTaskOverviewQueryKey(pathId);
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
