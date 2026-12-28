/**
 * Reads the frame again because something of the task was not found
 * (annotation-workspace-instructions design D2). Only the frame says whether
 * the task is still his.
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";

import { failureOf, type ReadFailure } from "../read-failure";
import { frameKey, type WorkspaceScope } from "./annotation-workspace-cache";
import type { Rechecked } from "./workspace-model";
import type { FrameAnswer } from "./workspace-rules";

/** What the last read of the frame says: why it failed, or the answer. */
export function lastFrame(
  client: QueryClient,
  scope: WorkspaceScope,
  language: string,
): { failure: ReadFailure | null; answer: FrameAnswer | undefined; isSeen: boolean } {
  const state = client.getQueryState<FrameAnswer>(frameKey(scope, language));
  const failure = state?.error == null ? null : failureOf(state.error);
  const isSeen = failure !== "notFound" && failure !== "denied";
  return { failure, answer: state?.data, isSeen };
}

/**
 * Reads the frame again; whoever asks meanwhile gets the same answer.
 *
 * @returns Resolves to what the frame says now.
 */
export function useRecheck(
  scope: WorkspaceScope,
  language: string,
  askFrame: () => Promise<unknown>,
): () => Promise<Rechecked> {
  const client = useQueryClient();
  const running = useRef<Promise<Rechecked> | null>(null);
  return useCallback(() => {
    running.current ??= askFrame()
      .then(() => {
        const { failure, isSeen, answer } = lastFrame(client, scope, language);
        return { isRead: failure === null, isSeen, guidelineId: answer?.frame.guidelineId ?? null };
      })
      .finally(() => {
        running.current = null;
      });
    return running.current;
  }, [client, scope, language, askFrame]);
}
