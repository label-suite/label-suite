/**
 * What happens between a publishing button and its result (ui-design §發布的
 * 步驟, §發布被拒絕; spec task-publication): confirm without an arbiter, then
 * ask for revision notes, then send; the notice; which dialog stays; and
 * where focus goes. {@link usePublishTask} does the sending itself.
 *
 * The latest round is taken when the button is pressed and kept while a
 * dialog is open, so pressing again after no result sends the same request
 * and so the same `Idempotency-Key`.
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
import { NEXT_STEP_TITLE_ID, publishButtonId } from "./overview-model";
import { keepsRevisionNotes, publicationNotice, type NoteError } from "./publication-errors";
import type { ConfirmedPublication } from "./publish-confirm-dialog";
import { usePublishTask } from "./use-publish-task";

/** One publication on its way, from the press on. */
interface Flow extends ConfirmedPublication {
  /** The dialog open now. */
  step: "confirm" | "notes";
  /** Whether it needs revision notes. */
  notesRequired: boolean;
  /** The latest round when the button was pressed. */
  latestRoundNo: number | null;
}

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

/** The publishing flow of the overview. */
export interface PublishFlow {
  /** What is being sent, or null. */
  publishing: ConfirmedPublication["kind"] | null;
  /** What the confirmation asks about, or null while it is closed. */
  confirming: ConfirmedPublication | null;
  /** The round the revision notes are for, or null while they are closed. */
  notesRoundNo: number | null;
  /** A publishing button was pressed. */
  start: (option: TaskPublicationOptionData, overview: TaskOverviewData) => void;
  /** The confirmation was accepted. */
  confirm: () => void;
  /** The notes were filled in; resolves with the errors to show at the fields. */
  submitNotes: (notes: TaskRevisionNotes) => Promise<readonly NoteError[]>;
  /** 「取消」 or Esc in either dialog. */
  cancel: () => void;
  /** A dialog closed. */
  closed: () => void;
}

/** The publishing flow of `taskId`, raising its notices through `notify`. */
export function usePublishFlow(taskId: string, notify: (notice: ToastNotice) => void): PublishFlow {
  const { t } = useTranslation("taskDetail");
  const { publishing, publish } = usePublishTask(taskId);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [settled, setSettled] = useState<FocusTarget | null>(null);
  const target = useRef<FocusTarget | null>(null);

  // Without a dialog nothing closes, so focus moves once the result is drawn.
  useEffect(() => {
    if (settled !== null) focusCard(settled);
  }, [settled]);

  const send = async (
    { kind, latestRoundNo, notesRequired }: Omit<Flow, "step">,
    revisionNotes: TaskRevisionNotes | null,
  ): Promise<{ closes: boolean; errors: readonly NoteError[] }> => {
    const result = await publish({ kind, latestRoundNo, revisionNotes });
    if (result === null) return { closes: false, errors: [] };
    if (result.ok) {
      target.current = { kind, published: true };
      notify({
        variant: "success",
        message: t(`overview.publish.succeeded.${kind}`),
        placement: "bottom-end",
      });
      return { closes: true, errors: [] };
    }
    const { failure, overview } = result;
    const notice = publicationNotice(failure, kind, overview, (key, options) =>
      t(key, options ?? {}),
    );
    if (notice !== null) notify(notice);
    // The confirmation holds nothing to lose, so it stays only to send the same again.
    const stays = notesRequired
      ? keepsRevisionNotes(failure, latestRoundNo, overview)
      : failure.kind === "unknown";
    return { closes: !stays, errors: failure.kind === "refused" ? failure.notes : [] };
  };

  const sendFrom = async (from: Flow, notes: TaskRevisionNotes | null) => {
    const { closes, errors } = await send(from, notes);
    if (closes) setFlow(null);
    return errors;
  };

  return {
    publishing,
    confirming: flow?.step === "confirm" ? flow : null,
    notesRoundNo: flow?.step === "notes" ? flow.roundNo : null,
    start: (option, overview) => {
      if (publishing !== null) return;
      const { kind, arbiterMissing, revisionNotesRequired: notesRequired } = option;
      target.current = { kind, published: false };
      const roundNo = kind === "dry_run" ? overview.nextRoundNo : null;
      const next = { kind, roundNo, notesRequired, latestRoundNo: overview.currentRoundNo };
      if (arbiterMissing) setFlow({ ...next, step: "confirm" });
      else if (notesRequired) setFlow({ ...next, step: "notes" });
      else {
        void send(next, null).then(() => {
          setSettled(target.current === null ? null : { ...target.current });
        });
      }
    },
    confirm: () => {
      if (flow === null) return;
      if (flow.notesRequired) setFlow({ ...flow, step: "notes" });
      else void sendFrom(flow, null);
    },
    submitNotes: async (notes) => (flow === null ? [] : sendFrom(flow, notes)),
    cancel: () => {
      if (publishing === null) setFlow(null);
    },
    closed: () => {
      // The confirmation also closes when the notes take its place; focus is theirs then.
      if (flow === null && target.current !== null) focusCard(target.current);
    },
  };
}
