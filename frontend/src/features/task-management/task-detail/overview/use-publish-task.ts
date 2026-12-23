/**
 * Publishing a trial round or starting the official run (trial-rounds design
 * D7; ui-design §狀態管理, §資料來源 「發布之後」): one send at a time
 * ({@link useOverviewAction}) and its `Idempotency-Key`.
 *
 * - The key is kept only while nobody knows the result (no connection, a
 *   `500`) and the content is the same, so pressing again cannot publish
 *   twice. The content sent is what is compared, not whether a dialog closed.
 * - It is kept in the publish store, so leaving the page and coming back finds
 *   the key to send again with.
 * - Without an answer nothing is read again: a failing read would replace the
 *   page, and with it the notes still to be sent.
 */
import { useCreateTaskPublication } from "@/api/generated/label-suite";
import type {
  TaskOverviewData,
  TaskPublicationCreate,
  TaskPublicationData,
} from "@/api/generated/label-suite.schemas";

import { sameValue } from "../settings/settings-edit-store";
import { publicationFailure, type PublicationFailure } from "./publication-errors";
import { getPublishWork, updatePublishWork } from "./publish-store";
import { useOverviewAction } from "./use-overview-action";

/**
 * How long a publication is waited for: 5 minutes instead of the usual 15
 * seconds (dataset-classify design D15). Drawing a round from a dataset near
 * its limits takes the platform longer than that, and succeeds.
 */
export const PUBLICATION_TIMEOUT_MS = 300_000;

/** What is published: the kind, the cycle and the latest round on screen and the revision notes. */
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
  /** What is being published, until its reads are back; null when nothing is. */
  publishing: PublishRequest["kind"] | null;
  /** Sends one publication; null, with nothing sent, while another action is out. */
  publish: (request: PublishRequest) => Promise<PublishResult | null>;
}

/** The publishing action for `taskId`, whose state is the work under `key`. */
export function usePublishTask(key: string, taskId: string): PublishTask {
  // Not kept once the page is gone: the request holds the revision notes (Hard Rule 6).
  const { mutateAsync } = useCreateTaskPublication({
    mutation: { gcTime: 0 },
    request: { timeoutMs: PUBLICATION_TIMEOUT_MS },
  });
  const { sending, run } = useOverviewAction(key, taskId);

  const send = (pathId: string, request: PublishRequest) => {
    const { attempt: last } = getPublishWork(key);
    const attempt =
      last !== null && sameValue(last.request, request)
        ? last
        : { key: crypto.randomUUID(), request };
    updatePublishWork(key, (work) => ({ ...work, attempt, unanswered: false }));
    return mutateAsync({
      taskId: pathId,
      data: request,
      headers: { "Idempotency-Key": attempt.key },
    });
  };

  const publish = async (request: PublishRequest): Promise<PublishResult | null> => {
    const result = await run(request.kind, (pathId) => send(pathId, request), {
      settle: (work, answer) => {
        const unanswered = !answer.ok && answer.failure.kind === "unknown";
        return { ...work, attempt: unanswered ? work.attempt : null, unanswered };
      },
    });
    if (result === null) return null;
    if (result.ok) return { ok: true, publication: result.data.data };
    const { failure, overview } = result;
    return { ok: false, failure: publicationFailure(failure), overview };
  };

  return {
    publishing: sending === "dry_run" || sending === "official_run" ? sending : null,
    publish,
  };
}
