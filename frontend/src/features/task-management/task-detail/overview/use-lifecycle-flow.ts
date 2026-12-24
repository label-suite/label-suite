/**
 * What happens between 「退回草稿」, 「標記完成」 or 「重試計算」 and its result
 * (ui-design §退回草稿, §重試計算, §標記完成, §沒有成功時; spec task-lifecycle):
 * the question before a return to draft, one send through the lock publishing
 * shares, the notice, whether the dialog stays, and where focus goes.
 *
 * What is sent names the cycle and the round on screen when the button was
 * pressed. The open dialog and its reason are in the publish store, so they
 * are still there after leaving the page; the reason goes nowhere else, since
 * it may quote answers (Hard Rule 6).
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useCreateTaskCycleClosure, useCreateTaskIaaRetry } from "@/api/generated/label-suite";
import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { currentTranslate } from "./condition-rows";
import {
  lifecycleOutcome,
  stillApplies,
  type LifecycleAttempt,
  type LifecycleOutcome,
  type ReasonProblem,
} from "./lifecycle-errors";
import { focusCard, type FocusTarget } from "./overview-focus";
import {
  getPublishWork,
  updatePublishWork,
  usePublishWork,
  type BackToDraftSteps,
  type LifecycleAction,
} from "./publish-store";
import { useOverviewAction } from "./use-overview-action";

/** The flow of the three lifecycle actions. */
export interface LifecycleFlow {
  /** The reason as typed; null while the dialog is closed. */
  reason: string | null;
  /** The reason was changed. */
  changeReason: (reason: string) => void;
  /** One of the three buttons was pressed. */
  start: (action: LifecycleAction) => void;
  /** The return to draft was confirmed; resolves with what is wrong with the reason, or null. */
  submitReason: () => Promise<ReasonProblem | null>;
  /** 「取消」 or Esc. */
  cancel: () => void;
  /** The dialog closed. */
  closed: () => void;
}

/** Sends an attempt; resolves with whether a retry was really queued, true for the others. */
function useSendAttempt(): (pathId: string, attempt: LifecycleAttempt) => Promise<boolean> {
  // Not kept once the page is gone: the request holds the reason (Hard Rule 6).
  const { mutateAsync: close } = useCreateTaskCycleClosure({ mutation: { gcTime: 0 } });
  const { mutateAsync: retry } = useCreateTaskIaaRetry({ mutation: { gcTime: 0 } });
  return async (taskId, { action, cycleNo, roundNo, reason }) => {
    if (action === "iaa_retry") {
      const answer = await retry({ taskId, data: { cycleNo, roundNo } });
      return answer.data.queued;
    }
    await close({ taskId, data: { kind: action, cycleNo, roundNo, reason } });
    return true;
  };
}

/** Closes the dialog once the overview shows that it could only fail. */
function useSettledDialog(
  key: string,
  overview: TaskOverviewData | null,
  steps: BackToDraftSteps | null,
  sending: boolean,
): void {
  const over =
    steps !== null &&
    !sending &&
    overview !== null &&
    (overview.publications === null ||
      !stillApplies({ action: "returned_to_draft", ...steps }, overview));
  useEffect(() => {
    if (over) updatePublishWork(key, (work) => ({ ...work, backToDraft: null }));
  }, [over, key]);
}

/**
 * The lifecycle actions of `taskId`.
 *
 * @param key Where the unfinished work is kept (`settingsEditKey`).
 * @param overview The overview on screen, or null while it is unread.
 * @param notify Raises the shell's notice.
 */
export function useLifecycleFlow(
  key: string,
  taskId: string,
  overview: TaskOverviewData | null,
  notify: (notice: ToastNotice) => void,
): LifecycleFlow {
  const { i18n } = useTranslation("taskDetail");
  const { sending, run } = useOverviewAction(key, taskId);
  const sendAttempt = useSendAttempt();
  const { backToDraft: steps } = usePublishWork(key);
  const [settled, setSettled] = useState<FocusTarget | null>(null);
  const target = useRef<FocusTarget>({ action: "returned_to_draft", done: false });

  // Without a dialog nothing closes, so focus moves once the result is drawn.
  useEffect(() => {
    if (settled !== null) focusCard(settled);
  }, [settled]);

  useSettledDialog(key, overview, steps, sending !== null);

  /** Closes the dialog and forgets its reason, unless another one took its place. */
  const close = (of: BackToDraftSteps) => {
    updatePublishWork(key, (work) =>
      work.backToDraft === of ? { ...work, backToDraft: null } : work,
    );
  };

  /** Sends it and raises the notice; null, with nothing sent, while another action is out. */
  const send = async (attempt: LifecycleAttempt): Promise<LifecycleOutcome | null> => {
    const result = await run(attempt.action, (pathId) => sendAttempt(pathId, attempt), {
      checkNoResult: true,
    });
    if (result === null) return null;
    const answer = result.ok ? { ok: true as const, queued: result.data } : result;
    const outcome = lifecycleOutcome(attempt, answer, currentTranslate(i18n));
    target.current = { action: attempt.action, done: outcome.done };
    if (outcome.notice !== null) notify(outcome.notice);
    return outcome;
  };

  return {
    reason: steps?.reason ?? null,
    changeReason: (reason) => {
      updatePublishWork(key, ({ backToDraft, ...work }) => ({
        ...work,
        backToDraft: backToDraft === null ? null : { ...backToDraft, reason },
      }));
    },
    start: (action) => {
      if (getPublishWork(key).sending !== null || overview === null) return;
      const { currentCycleNo: cycleNo, currentRoundNo: roundNo } = overview;
      if (cycleNo === null || roundNo === null) return;
      target.current = { action, done: false };
      if (action === "returned_to_draft") {
        updatePublishWork(key, (work) => ({
          ...work,
          backToDraft: { cycleNo, roundNo, reason: "" },
        }));
        return;
      }
      void send({ action, cycleNo, roundNo, reason: "" }).then((outcome) => {
        if (outcome !== null) setSettled({ ...target.current });
      });
    },
    submitReason: async () => {
      if (steps === null) return null;
      const attempt = { ...steps, reason: steps.reason.trim() };
      const outcome = await send({ action: "returned_to_draft", ...attempt });
      if (outcome?.closes === true) close(steps);
      return outcome?.reasonProblem ?? null;
    },
    cancel: () => {
      if (sending === null && steps !== null) close(steps);
    },
    closed: () => {
      focusCard(target.current);
    },
  };
}
