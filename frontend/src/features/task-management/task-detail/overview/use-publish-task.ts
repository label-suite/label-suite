/**
 * Publishing a trial round or starting the official run (trial-rounds design
 * D7; ui-design §狀態管理, §資料來源 「發布之後」): one send at a time, its
 * `Idempotency-Key`, and what is read again.
 *
 * - The key is kept only while nobody knows the result (no connection, a
 *   `500`) and the content is the same, so pressing again cannot publish
 *   twice. The content sent is what is compared, not whether a dialog closed.
 * - After an answer, a refusal included, everything a publication or someone
 *   else's change can have moved is read again. It counts as sending until
 *   the task and the overview are both back, and they are shown together
 *   ({@link readTaskAndOverview}).
 * - All of it is kept in the publish store, so leaving the page and coming
 *   back finds a send still out, or the key to send again with.
 * - A `401` asks for the session again, from here and not from the page, which
 *   may have been left by then.
 * - Without an answer nothing is read again: a failing read would replace the
 *   page, and with it the notes still to be sent.
 */
import { useQueryClient, type QueryKey } from "@tanstack/react-query";

import { isAuthError } from "@/api/api-error";
import {
  getGetTaskMemberOverviewQueryKey,
  getGetTaskSettingsDetailQueryKey,
  getListTasksQueryKey,
  useCreateTaskPublication,
} from "@/api/generated/label-suite";
import type {
  TaskOverviewData,
  TaskPublicationCreate,
  TaskPublicationData,
} from "@/api/generated/label-suite.schemas";

import { sameValue } from "../settings/settings-edit-store";
import { classifyPublicationError, type PublicationFailure } from "./publication-errors";
import {
  getPublishWork,
  updatePublishWork,
  usePublishWork,
  type PublishAttempt,
} from "./publish-store";
import { readTaskAndOverview, recheckSession } from "./read-together";

/**
 * How long a publication is waited for: 5 minutes instead of the usual 15
 * seconds (dataset-classify design D15). Drawing a round from a dataset near
 * its limits takes the platform longer than that, and succeeds.
 */
export const PUBLICATION_TIMEOUT_MS = 300_000;

/** What is published: the kind, the latest round on screen and the revision notes. */
export type PublishRequest = TaskPublicationCreate;

/** How one send ended. */
export type PublishResult =
  | { ok: true; publication: TaskPublicationData }
  | {
      ok: false;
      failure: PublicationFailure;
      /** The overview read again after the answer; null without an answer or when that read failed. */
      overview: TaskOverviewData | null;
    };

/** The publishing action. */
export interface PublishTask {
  /** What is being sent, until its reads are back; null when nothing is. */
  publishing: PublishRequest["kind"] | null;
  /** Sends one publication; null, with nothing sent, while another is out. */
  publish: (request: PublishRequest) => Promise<PublishResult | null>;
}

/** The publishing action for `taskId`, whose state is the work under `key`. */
export function usePublishTask(key: string, taskId: string): PublishTask {
  const queryClient = useQueryClient();
  // Not kept once the page is gone: the request holds the revision notes (Hard Rule 6).
  const { mutateAsync } = useCreateTaskPublication({
    mutation: { gcTime: 0 },
    request: { timeoutMs: PUBLICATION_TIMEOUT_MS },
  });
  const { sending } = usePublishWork(key);
  const pathId = encodeURIComponent(taskId);

  const readAgain = () => {
    const invalidate = (queryKey: QueryKey, exact: boolean) =>
      queryClient.invalidateQueries({ queryKey, exact });
    void invalidate(getGetTaskSettingsDetailQueryKey(pathId), true);
    void invalidate(getGetTaskMemberOverviewQueryKey(pathId), false);
    void invalidate(getListTasksQueryKey(), false);
    return readTaskAndOverview(queryClient, pathId);
  };

  const send = async ({ key: attemptKey, request }: PublishAttempt): Promise<PublishResult> => {
    try {
      const answer = await mutateAsync({
        taskId: pathId,
        data: request,
        headers: { "Idempotency-Key": attemptKey },
      });
      await readAgain();
      return { ok: true, publication: answer.data };
    } catch (error) {
      const failure = classifyPublicationError(error);
      if (isAuthError(error) && !(await recheckSession(queryClient))) {
        return { ok: false, failure, overview: null };
      }
      const overview = failure.kind === "unknown" ? null : await readAgain();
      return { ok: false, failure, overview };
    }
  };

  const publish = async (request: PublishRequest): Promise<PublishResult | null> => {
    // Read from the store, not from a render: a second press lands before React renders again.
    const work = getPublishWork(key);
    if (work.sending !== null) return null;
    const attempt =
      work.attempt !== null && sameValue(work.attempt.request, request)
        ? work.attempt
        : { key: crypto.randomUUID(), request };
    updatePublishWork(key, (current) => ({
      ...current,
      sending: request.kind,
      attempt,
      unanswered: false,
    }));
    const result = await send(attempt);
    const unanswered = !result.ok && result.failure.kind === "unknown";
    // Discarded meanwhile, or replaced: the work under the key is not this one's any more.
    updatePublishWork(key, (current) =>
      current.attempt === attempt
        ? { ...current, sending: null, attempt: unanswered ? attempt : null, unanswered }
        : current,
    );
    return result;
  };

  return { publishing: sending, publish };
}
