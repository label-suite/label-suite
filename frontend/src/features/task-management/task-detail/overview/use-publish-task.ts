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
 *   the task and the overview are both back, so the header and the overview
 *   never name different rounds.
 * - Without an answer nothing is read again: a failing read would replace the
 *   page, and with it the notes still to be sent.
 */
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useRef, useState } from "react";

import {
  getGetTaskMemberOverviewQueryKey,
  getGetTaskOverviewQueryKey,
  getGetTaskQueryKey,
  getGetTaskSettingsDetailQueryKey,
  getListTasksQueryKey,
  useCreateTaskPublication,
  type getTaskOverview,
} from "@/api/generated/label-suite";
import type {
  TaskOverviewData,
  TaskPublicationCreate,
  TaskPublicationData,
} from "@/api/generated/label-suite.schemas";

import { classifyPublicationError, type PublicationFailure } from "./publication-errors";

/** What is published: the kind, the latest round on screen and the revision notes. */
export type PublishRequest = TaskPublicationCreate;

/** How one send ended. */
export type PublishResult =
  | { ok: true; publication: TaskPublicationData }
  | {
      ok: false;
      failure: PublicationFailure;
      /** The overview after the reads that followed; null when none was ever read. */
      overview: TaskOverviewData | null;
    };

/** The publishing action. */
export interface PublishTask {
  /** What is being sent, until its reads are back; null when nothing is. */
  publishing: PublishRequest["kind"] | null;
  /** Sends one publication; null, with nothing sent, while another is out. */
  publish: (request: PublishRequest) => Promise<PublishResult | null>;
}

/** A send nobody knows the result of. */
interface OpenAttempt {
  /** Its `Idempotency-Key`. */
  key: string;
  /** What it sent. */
  content: string;
}

/** The publishing action for `taskId`. */
export function usePublishTask(taskId: string): PublishTask {
  const queryClient = useQueryClient();
  const { mutateAsync } = useCreateTaskPublication();
  const [publishing, setPublishing] = useState<PublishTask["publishing"]>(null);
  // A ref, set synchronously: a second press lands before React renders again.
  const locked = useRef(false);
  const open = useRef<OpenAttempt | null>(null);
  const pathId = encodeURIComponent(taskId);

  const readAgain = async () => {
    const invalidate = (queryKey: QueryKey, exact: boolean) =>
      queryClient.invalidateQueries({ queryKey, exact });
    void invalidate(getGetTaskSettingsDetailQueryKey(pathId), true);
    void invalidate(getGetTaskMemberOverviewQueryKey(pathId), false);
    void invalidate(getListTasksQueryKey(), false);
    await Promise.all([
      invalidate(getGetTaskQueryKey(pathId), true),
      invalidate(getGetTaskOverviewQueryKey(pathId), true),
    ]);
  };

  const lastOverview = (): TaskOverviewData | null =>
    queryClient.getQueryData<Awaited<ReturnType<typeof getTaskOverview>>>(
      getGetTaskOverviewQueryKey(pathId),
    )?.data ?? null;

  const send = async (request: PublishRequest): Promise<PublishResult> => {
    const content = JSON.stringify(request);
    const attempt =
      open.current?.content === content ? open.current : { key: crypto.randomUUID(), content };
    open.current = attempt;
    try {
      const answer = await mutateAsync({
        taskId: pathId,
        data: request,
        headers: { "Idempotency-Key": attempt.key },
      });
      open.current = null;
      await readAgain();
      return { ok: true, publication: answer.data };
    } catch (error) {
      const failure = classifyPublicationError(error);
      if (failure.kind !== "unknown") {
        open.current = null;
        await readAgain();
      }
      return { ok: false, failure, overview: lastOverview() };
    }
  };

  const publish = async (request: PublishRequest): Promise<PublishResult | null> => {
    if (locked.current) return null;
    locked.current = true;
    setPublishing(request.kind);
    const result = await send(request);
    locked.current = false;
    setPublishing(null);
    return result;
  };

  return { publishing, publish };
}
