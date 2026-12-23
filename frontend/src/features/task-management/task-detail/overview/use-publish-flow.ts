/**
 * What happens between a publishing button and its result (ui-design §發布的
 * 步驟, §發布被拒絕; spec task-publication): confirm without an arbiter, then
 * ask for revision notes, then send; the notice; which dialog stays; and
 * where focus goes. {@link usePublishTask} does the sending itself.
 *
 * The latest round is taken when the button is pressed and kept while a
 * dialog is open, so pressing again after no result sends the same request
 * and so the same `Idempotency-Key`. The open dialog and the typed notes are
 * in the publish store, so they are still there after leaving the page.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type {
  TaskOverviewData,
  TaskPublicationOptionData,
  TaskRevisionNotes,
} from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { TASK_DETAIL_PANEL_ID } from "../visible-tabs";
import { publicationOption, type Translate } from "./next-step-conditions";
import { NEXT_STEP_TITLE_ID, publishButtonId } from "./overview-model";
import {
  keepsRevisionNotes,
  publicationNotice,
  type MissingAnswers,
  type NoteError,
} from "./publication-errors";
import type { ConfirmedPublication } from "./publish-confirm-dialog";
import {
  discardPublishWork,
  getPublishWork,
  updatePublishWork,
  usePublishWork,
  type PublishAttempt,
  type PublishSteps,
  type PublishWork,
} from "./publish-store";
import { EMPTY_REVISION, type RevisionDraft } from "./revision-notes";
import { usePublishTask, type PublishResult } from "./use-publish-task";

/** Where focus goes once a publication is over or given up. */
interface FocusTarget {
  /** The button it was started from. */
  kind: ConfirmedPublication["kind"];
  /** True after a success, which leaves that button behind. */
  published: boolean;
}

/**
 * Back to the button, or to the card's title when it is gone or disabled, or
 * to the load error's Retry when the card itself is gone.
 */
function focusCard({ kind, published }: FocusTarget): void {
  const button = document.getElementById(publishButtonId(kind));
  const usable = button instanceof HTMLButtonElement && !button.disabled && !published;
  const title = document.getElementById(NEXT_STEP_TITLE_ID);
  const retry = document.getElementById(TASK_DETAIL_PANEL_ID)?.querySelector("button");
  (usable ? button : (title ?? retry))?.focus();
}

/** Whether the overview still offers what `attempt` was to publish, from the same round. */
function stillOffered(attempt: PublishAttempt | null, overview: TaskOverviewData): boolean {
  return (
    attempt !== null &&
    publicationOption(overview, attempt.request.kind) !== null &&
    overview.currentRoundNo === attempt.request.latestRoundNo
  );
}

/**
 * Forgets the work the overview has answered for: publishing is no longer
 * this person's, or a direct publication without a result can be seen to be over.
 */
function useSettledPublication(
  key: string,
  overview: TaskOverviewData | null,
  { steps, sending, unanswered, attempt }: PublishWork,
): void {
  const over =
    overview !== null &&
    sending === null &&
    (overview.publications === null
      ? steps !== null || unanswered
      : steps === null && unanswered && !stillOffered(attempt, overview));
  useEffect(() => {
    if (over) discardPublishWork(key);
  }, [over, key]);
}

/** Moves focus once a result is drawn, since without a dialog nothing closes. */
function useSettledFocus(): (target: FocusTarget | null) => void {
  const [settled, setSettled] = useState<FocusTarget | null>(null);
  useEffect(() => {
    if (settled !== null) focusCard(settled);
  }, [settled]);
  return setSettled;
}

/** What a send's result does to the screen. */
interface Outcome {
  /** The notice to raise, or null. */
  notice: ToastNotice | null;
  /** Whether an open dialog closes. */
  closes: boolean;
  /** The errors to show at the notes' fields. */
  errors: readonly NoteError[];
  /** What the card says about the test set's missing answers. */
  missingAnswers: MissingAnswers | null;
}

/** The notes stay open over the card, so its first sentence is raised as well. */
function hiddenCardNotice({ total }: MissingAnswers, t: Translate): ToastNotice {
  const n = new Intl.NumberFormat("en").format(total);
  const message = t("overview.publish.missingAnswers.title", { count: total, n });
  return { variant: "error", message, placement: "bottom-end" };
}

function outcomeOf(
  result: PublishResult,
  { kind, latestRoundNo, notesRequired }: Omit<PublishSteps, "step" | "roundNo">,
  t: Translate,
): Outcome {
  if (result.ok) {
    const message = t(`overview.publish.succeeded.${kind}`);
    return {
      notice: { variant: "success", message, placement: "bottom-end" },
      closes: true,
      errors: [],
      missingAnswers: null,
    };
  }
  const { failure, overview } = result;
  // The confirmation holds nothing to lose, so it stays only to send the same again.
  const stays = notesRequired
    ? keepsRevisionNotes(failure, latestRoundNo, overview)
    : failure.kind === "unknown";
  const missingAnswers = failure.kind === "refused" ? (failure.missingAnswers ?? null) : null;
  return {
    notice:
      publicationNotice(failure, kind, overview, t) ??
      (missingAnswers !== null && stays ? hiddenCardNotice(missingAnswers, t) : null),
    closes: !stays,
    errors: failure.kind === "refused" ? failure.notes : [],
    missingAnswers,
  };
}

/** The publishing flow of the overview. */
export interface PublishFlow {
  /** What is being sent, or null. */
  publishing: ConfirmedPublication["kind"] | null;
  /** Why the last publication was refused, when the test set lacks answers; null otherwise. */
  missingAnswers: MissingAnswers | null;
  /** What the confirmation asks about, or null while it is closed. */
  confirming: ConfirmedPublication | null;
  /** The round the revision notes are for, or null while they are closed. */
  notesRoundNo: number | null;
  /** The revision notes as typed. */
  notes: RevisionDraft;
  /** The notes were changed. */
  changeNotes: (change: (notes: RevisionDraft) => RevisionDraft) => void;
  /** A publishing button was pressed. */
  start: (option: TaskPublicationOptionData) => void;
  /** The confirmation was accepted. */
  confirm: () => void;
  /** The notes were filled in; resolves with the errors to show at the fields. */
  submitNotes: (notes: TaskRevisionNotes) => Promise<readonly NoteError[]>;
  /** 「取消」 or Esc in either dialog. */
  cancel: () => void;
  /** A dialog closed. */
  closed: () => void;
}

/**
 * The publishing flow of `taskId`.
 *
 * @param key Where its unfinished work is kept (`settingsEditKey`).
 * @param overview The overview on screen, or null while it is unread.
 * @param notify Raises the shell's notice.
 */
export function usePublishFlow(
  key: string,
  taskId: string,
  overview: TaskOverviewData | null,
  notify: (notice: ToastNotice) => void,
): PublishFlow {
  const { t } = useTranslation("taskDetail");
  const { publishing, publish } = usePublishTask(key, taskId);
  const work = usePublishWork(key);
  const { steps } = work;
  // Here and nowhere else: leaving the overview forgets which records they are.
  const [missingAnswers, setMissingAnswers] = useState<MissingAnswers | null>(null);
  const setSettled = useSettledFocus();
  const target = useRef<FocusTarget | null>(null);

  useSettledPublication(key, overview, work);

  const setSteps = (next: PublishSteps) => {
    updatePublishWork(key, (current) => ({ ...current, steps: next }));
  };
  /** Closes the dialogs and clears the notes, unless another publication took their place. */
  const close = (of: PublishSteps) => {
    updatePublishWork(key, (current) =>
      current.steps === of
        ? { ...current, steps: null, notes: EMPTY_REVISION, unanswered: false }
        : current,
    );
  };

  const send = async (
    { kind, latestRoundNo, notesRequired }: Omit<PublishSteps, "step">,
    revisionNotes: TaskRevisionNotes | null,
  ): Promise<Pick<Outcome, "closes" | "errors">> => {
    setMissingAnswers(null);
    const result = await publish({ kind, latestRoundNo, revisionNotes });
    if (result === null) return { closes: false, errors: [] };
    if (result.ok) target.current = { kind, published: true };
    const words: Translate = (name, options) => t(name, options ?? {});
    const outcome = outcomeOf(result, { kind, latestRoundNo, notesRequired }, words);
    setMissingAnswers(outcome.missingAnswers);
    if (outcome.notice !== null) notify(outcome.notice);
    return outcome;
  };

  const sendFrom = async (from: PublishSteps, notes: TaskRevisionNotes | null) => {
    const { closes, errors } = await send(from, notes);
    if (closes) close(from);
    return errors;
  };

  return {
    publishing,
    missingAnswers,
    confirming: steps?.step === "confirm" ? steps : null,
    notesRoundNo: steps?.step === "notes" ? steps.roundNo : null,
    notes: work.notes,
    changeNotes: (change) => {
      updatePublishWork(key, (current) => ({ ...current, notes: change(current.notes) }));
    },
    start: (option) => {
      if (publishing !== null || overview === null) return;
      const { kind, arbiterMissing, revisionNotesRequired: notesRequired } = option;
      target.current = { kind, published: false };
      const roundNo = kind === "dry_run" ? overview.nextRoundNo : null;
      const next = { kind, roundNo, notesRequired, latestRoundNo: overview.currentRoundNo };
      if (arbiterMissing) setSteps({ ...next, step: "confirm" });
      else if (notesRequired) setSteps({ ...next, step: "notes" });
      else {
        void send(next, null).then(() => {
          setSettled(target.current === null ? null : { ...target.current });
        });
      }
    },
    confirm: () => {
      if (steps === null) return;
      if (steps.notesRequired) setSteps({ ...steps, step: "notes" });
      else void sendFrom(steps, null);
    },
    submitNotes: async (notes) => (steps === null ? [] : sendFrom(steps, notes)),
    cancel: () => {
      if (publishing === null && steps !== null) close(steps);
    },
    closed: () => {
      // The confirmation also closes when the notes take its place; focus is theirs then.
      if (getPublishWork(key).steps === null && target.current !== null) focusCard(target.current);
    },
  };
}
