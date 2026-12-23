/**
 * Sending any of the next-step card's actions (task-lifecycle design D9;
 * ui-design §資料來源 「送出之後」): publishing, sending back to draft, marking
 * complete and the retry.
 *
 * - One at a time: the lock is the publish store's `sending`, read from the
 *   store and not from a render, because a second press lands before React
 *   renders again. It holds until the reads are back and outlives the page.
 * - After an answer, a refusal included, everything the action or someone
 *   else's change can have moved is read again. The task and the overview are
 *   shown together ({@link readTaskAndOverview}); the rest is marked stale.
 * - A `401` asks for the session again, from here and not from the page, which
 *   may have been left by then. Nothing is read for a session that is over;
 *   with one that is still valid it counts as no answer.
 * - An answer that arrives after the session it was sent in is over claims
 *   nothing and reads nothing: it ends as lost access, which is the guards'.
 * - Nothing is ever sent again by itself.
 */
import { useQueryClient, type QueryKey } from "@tanstack/react-query";

import { isAuthError, traceIdOf } from "@/api/api-error";
import {
  getGetTaskMemberOverviewQueryKey,
  getGetTaskSettingsDetailQueryKey,
  getListTasksQueryKey,
} from "@/api/generated/label-suite";
import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";
import { sessionSignal } from "@/lib/session-signal";

import { classifyActionFailure, type ActionFailure } from "./action-failure";
import {
  getPublishWork,
  updatePublishWork,
  usePublishWork,
  type OverviewSend,
  type PublishWork,
} from "./publish-store";
import { readTaskAndOverview, recheckSession } from "./read-together";

/** How one send ended, with the overview read again after it. */
export type ActionResult<T> =
  /** Done; the overview is null when it could not be read again. */
  | { ok: true; data: T; overview: TaskOverviewData | null }
  /** Not done, or nobody knows; the overview is null when it was not or could not be read again. */
  | { ok: false; failure: ActionFailure; overview: TaskOverviewData | null };

/** How a send ends whose session is over. */
const SESSION_OVER = { ok: false, failure: { kind: "accessLoss" }, overview: null } as const;

/** What one kind of action does differently. */
export interface ActionOptions<T> {
  /**
   * Reads both again without an answer too, to see what became of it, and
   * keeps the screen when they cannot be read. Left out, nothing is read then.
   */
  checkNoResult?: boolean;
  /** Changes the rest of the work as the lock opens. */
  settle?: (work: PublishWork, result: ActionResult<T>) => PublishWork;
}

/** The one way to send an action. */
export interface OverviewActionRunner {
  /** What is being sent, until its reads are back; null when nothing is. */
  sending: OverviewSend | null;
  /** Sends one action to the task's path id; null, with nothing sent, while another is out. */
  run: <T>(
    action: OverviewSend,
    send: (pathId: string) => Promise<T>,
    options?: ActionOptions<T>,
  ) => Promise<ActionResult<T> | null>;
}

/** The actions of `taskId`, whose lock is in the work under `key`. */
export function useOverviewAction(key: string, taskId: string): OverviewActionRunner {
  const queryClient = useQueryClient();
  const { sending } = usePublishWork(key);
  const pathId = encodeURIComponent(taskId);

  const readAgain = (keepScreen: boolean) => {
    const invalidate = (queryKey: QueryKey, exact: boolean) =>
      queryClient.invalidateQueries({ queryKey, exact });
    void invalidate(getGetTaskSettingsDetailQueryKey(pathId), true);
    void invalidate(getGetTaskMemberOverviewQueryKey(pathId), false);
    void invalidate(getListTasksQueryKey(), false);
    return readTaskAndOverview(queryClient, pathId, { keepScreen });
  };

  const answered = async <T>(
    send: (pathId: string) => Promise<T>,
    checkNoResult: boolean,
    session: AbortSignal,
  ): Promise<ActionResult<T>> => {
    let data: T;
    try {
      data = await send(pathId);
    } catch (error) {
      let failure = classifyActionFailure(error);
      if (isAuthError(error)) {
        if (!(await recheckSession(queryClient))) return SESSION_OVER;
        // Still signed in: access is not lost, so it can be pressed again with all that was typed.
        failure = { kind: "unknown", traceId: traceIdOf(error) };
      }
      if (session.aborted) return SESSION_OVER;
      const unknown = failure.kind === "unknown";
      const overview = unknown && !checkNoResult ? null : await readAgain(unknown);
      return { ok: false, failure, overview };
    }
    if (session.aborted) return SESSION_OVER;
    return { ok: true, data, overview: await readAgain(false) };
  };

  const settled = async <T>(send: (pathId: string) => Promise<T>, checkNoResult: boolean) => {
    const session = sessionSignal(queryClient);
    const result = await answered(send, checkNoResult, session);
    // It can also have ended during the reads.
    return session.aborted ? SESSION_OVER : result;
  };

  const run = async <T>(
    action: OverviewSend,
    send: (pathId: string) => Promise<T>,
    { checkNoResult = false, settle }: ActionOptions<T> = {},
  ): Promise<ActionResult<T> | null> => {
    if (getPublishWork(key).sending !== null) return null;
    const lock = { action };
    updatePublishWork(key, (work) => ({ ...work, sending: lock }));
    const result = await settled(send, checkNoResult);
    // Discarded meanwhile, or taken again: the lock under the key is not this one's any more.
    updatePublishWork(key, (work) =>
      work.sending === lock ? { ...(settle?.(work, result) ?? work), sending: null } : work,
    );
    return result;
  };

  return { sending: sending?.action ?? null, run };
}
