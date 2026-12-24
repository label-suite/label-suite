/**
 * Confirming that he has read the instructions (spec 04-02 §指引閘門 第 3、8、10 條;
 * annotation-workspace-instructions design D6). Sent twice, or from two browser
 * tabs, it is the same success; the platform keeps the first.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { traceIdOf } from "@/api/api-error";
import { updateAnnotationGuidelineConfirmation } from "@/api/generated/label-suite";

import { NEVER_GIVEN_UP, guardedRead } from "../guarded-read";
import { failureOf } from "../read-failure";
import { confirmGuidelines } from "./annotation-workspace-cache";
import type { OpenGuidelines } from "./workspace-model";

/** The only role that confirms. */
const ROLE = "annotator";

/** Why the window is still there. */
export type GateNote =
  | {
      /** The confirmation was not recorded. */
      kind: "notRecorded";
      traceId: string | null;
    }
  | {
      /** The task has another version of the instructions by now. */
      kind: "renewed";
    };

/** What the window needs. */
export interface GuidelineGate {
  /** Records the confirmation; does nothing while one is under way. */
  confirm: () => void;
  isSending: boolean;
  note: GateNote | null;
}

/**
 * Follows the window over the workspace, which stays while the version changes.
 *
 * @param guidelines What the workspace is open with.
 */
export function useGuidelineGate(guidelines: OpenGuidelines): GuidelineGate {
  const client = useQueryClient();
  const { scope, guidelineId, recheck, deny } = guidelines;
  const [isSending, setSending] = useState(false);
  const [note, setNote] = useState<GateNote | null>(null);
  const [version, setVersion] = useState(guidelineId);
  // However the page learned of it: what he read so far is not what he would confirm.
  if (version !== guidelineId) {
    setVersion(guidelineId);
    setNote({ kind: "renewed" });
  }

  const send = async (confirmed: string): Promise<void> => {
    try {
      await guardedRead(client, NEVER_GIVEN_UP, (signal) =>
        updateAnnotationGuidelineConfirmation(
          scope.taskId,
          ROLE,
          { runType: scope.runType, guidelineId: confirmed },
          undefined,
          signal,
        ),
      );
    } catch (error: unknown) {
      const failure = failureOf(error);
      if (failure === "pending") return;
      if (failure === "denied") {
        deny();
        return;
      }
      if (failure === "notFound") {
        const now = await recheck();
        // The page changes by itself: the task is gone, or the new version is there.
        if (!now.isSeen || now.guidelineId !== confirmed) return;
      }
      setNote({ kind: "notRecorded", traceId: traceIdOf(error) });
      return;
    }
    // The window goes with it: the frame no longer asks for a confirmation.
    await confirmGuidelines(client, scope, confirmed);
  };

  return {
    confirm: () => {
      if (isSending || guidelineId === null) return;
      setSending(true);
      setNote(null);
      void send(guidelineId).finally(() => {
        setSending(false);
      });
    },
    isSending,
    note,
  };
}
