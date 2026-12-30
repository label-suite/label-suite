/**
 * What the result of a write may do with the annotator's workspace
 * (annotation-submission ui-design §寫入的結果).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { dropWorkspace, type WorkspaceScope } from "./annotation-workspace-cache";
import type { WritePorts } from "./submission/apply-result";
import { hasUnsavedAnswers } from "./submission/unsaved-answers";
import { lastFrame } from "./use-recheck";
import type { ChangeStage, Stage } from "./use-workspace-stage";
import { cachedSerial } from "./workspace-reads";
import { roundOf } from "./workspace-rules";

/** What a submission led to: another item, or the end of his share. */
export interface Led {
  /** The stage it happened in. */
  stage: string;
  to: string | null;
}

/** What the result of a write may do with the workspace. */
export function useWritePorts(
  tabId: string,
  scope: WorkspaceScope,
  language: string,
  stage: Stage,
  change: ChangeStage,
  askFrame: () => Promise<unknown>,
  replace: (datasetItemId: string) => void,
): { ports: WritePorts; led: Led | null } {
  const client = useQueryClient();
  const [led, setLed] = useState<Led | null>(null);
  const { course, id } = stage;
  const ports = useMemo<WritePorts>(
    () => ({
      sampleNow: () => course.sample,
      goOn: (datasetItemId) => {
        course.onMoved(datasetItemId, 1);
        setLed({ stage: id, to: datasetItemId });
        replace(datasetItemId);
      },
      finish: () => {
        // The tab goes with the page, and what he changed in another item would go with it.
        if (hasUnsavedAnswers(tabId)) void askFrame();
        else setLed({ stage: id, to: null });
      },
      askRound: async () => {
        const before = cachedSerial(client, scope);
        await askFrame();
        const { failure, answer } = lastFrame(client, scope, language);
        const isNew = failure === null && answer !== undefined && answer.serial > before;
        return isNew ? roundOf(answer.frame) : null;
      },
      askShare: async () => {
        course.dropOnNextFrame();
        await askFrame();
        const { failure, answer, isSeen } = lastFrame(client, scope, language);
        const opened = answer?.frame.currentItem?.datasetItemId ?? null;
        return { isSeen, isRead: failure === null, opened };
      },
      deny: () => {
        change(() => ({ refusal: "denied" }));
        dropWorkspace(client, scope);
      },
    }),
    [tabId, client, scope, language, course, id, change, askFrame, replace],
  );
  return { ports, led: led?.stage === id ? led : null };
}
