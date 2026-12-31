/**
 * Saving and submitting, for the items of one workspace (annotation-submission
 * ui-design §寫入的結果). A write belongs to its item, not to the page: the
 * annotator may go on to another one, or to another tab and back, before its
 * answer comes (apply-result).
 */
import { useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { WorkspaceScope } from "../annotation-workspace-cache";
import { shownPages } from "../shown-page";
import type { NotifyWorkspace } from "../workspace-notice";
import { roundOf } from "../workspace-rules";
import { lockLostNotice, type ReviewLock } from "./answer-lock";
import { applyResult, type WritePorts } from "./apply-result";
import type { AnswerError } from "./check-sent-answer";
import { takeOff } from "./late-next";
import { lossOf, type Loss } from "./round-rules";
import { sendAnswer, type WriteOrder, type WriteResult } from "./send-answer";
import {
  answerKey,
  beginWrite,
  discardAnswer,
  endWrite,
  roundsOfItem,
  writeUnderWay,
} from "./unsaved-answers";

/** What the page around the workspace gives it. */
export interface WorkspacePage {
  /** The workspace tab; what is not saved is kept for it. */
  tabId: string;
  /** Shows a notice. */
  notify: NotifyWorkspace;
}

/** A press of one of the two buttons. */
export interface WritePress extends Omit<WriteOrder, "scope" | "key"> {
  /** The item's place in his own list; null while it is not known. */
  position: number | null;
  /** Whether what he pressed is still on the page: he has not left the item since. */
  isStillOpen: () => boolean;
}

/** Saving and submitting; the same object while nothing changes. */
export interface AnswerWrites {
  /** The key of what is kept of an item in a round. */
  keyOf: (datasetItemId: string, round: string) => string;
  /**
   * The round was found to be over when this item was written. A later round of
   * the same item is another one.
   */
  isClosed: (datasetItemId: string, round: string) => boolean;
  /**
   * Writes the answer; does nothing while the item is being written.
   *
   * @returns What the platform found wrong with it; null in every other case.
   */
  write: (press: WritePress) => Promise<readonly AnswerError[] | null>;
  /** Tells what is known of something he had filled in and that had to go, and which lock of a review took it. */
  tellLost: (loss: Loss, lock?: ReviewLock | null) => void;
  /** Shows a notice about the item on the page. */
  notify: NotifyWorkspace;
}

/** What a result needs of the page that shows its workspace. */
interface ShownWorkspace {
  ports: WritePorts;
  /** Remembers that the round of an item is over, by its key. */
  close: (key: string) => void;
  t: TFunction<"annotationWorkspace">;
}

const { useShown, shownNow } = shownPages<ShownWorkspace>();

/** The two writes of the workspace. */
export function useAnswerWrites(
  scope: WorkspaceScope,
  { tabId, notify }: WorkspacePage,
  ports: WritePorts,
): AnswerWrites {
  const client = useQueryClient();
  const { t } = useTranslation("annotationWorkspace");
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const { taskId, runType } = scope;
  const keyOf = useCallback(
    (itemId: string, round: string) => answerKey({ tabId, taskId, runType, itemId, round }),
    [tabId, taskId, runType],
  );
  const close = useCallback((key: string) => {
    setClosed((now) => new Set(now).add(key));
  }, []);
  const latest = useRef<ShownWorkspace>({ ports, close, t });
  latest.current = { ports, close, t };
  const workspace = keyOf("", "");
  useShown(workspace, latest);

  const write = useCallback(
    async ({ position, isStillOpen, ...press }: WritePress) => {
      const { reading } = press;
      const { datasetItemId } = reading.data;
      const round = roundOf(reading.data);
      const key = keyOf(datasetItemId, round);
      if (!beginWrite(key, press.action)) return null;
      const flight = takeOff(keyOf("", round));
      let result: WriteResult;
      try {
        result = await sendAnswer(client, { ...press, scope, key });
      } finally {
        // The request is over; what its answer leads to keeps nobody from going on.
        endWrite(key);
      }
      if (result.kind === "submitted") flight.landed(datasetItemId, result.next);
      /** The page that shows the workspace now; the one that asked may be gone. */
      const now = () => shownNow(workspace);
      try {
        await applyResult(result, {
          ...{ client, scope, key, reading, position, notify, isStillOpen },
          page: () => now()?.ports ?? null,
          // Sent once more meanwhile, that one leads on.
          isHere: () => now()?.ports.sampleNow() === datasetItemId && writeUnderWay(key) === null,
          nextNow: (next) => flight.nextNow(datasetItemId, next),
          t: () => (now() ?? latest.current).t,
          close: () => now()?.close(key),
        });
      } finally {
        flight.end();
      }
      return result.kind === "invalid" ? result.errors : null;
    },
    [client, scope, keyOf, workspace, notify],
  );

  return useMemo(
    () => ({
      keyOf,
      isClosed: (itemId, round) => closed.has(keyOf(itemId, round)),
      write,
      tellLost: (loss, lock = null) => {
        const { t: words } = latest.current;
        // The words of a lock claim that nothing is stored, which is not known of the others.
        if (lock !== null && loss === "notStored") {
          notify(lockLostNotice(lock, words));
          return;
        }
        const message = words(loss === "notStored" ? "notice.notStored" : "notice.notKnown");
        const also = loss === "both" ? { description: words("notice.notStored") } : {};
        notify({ variant: "warning", message, ...also });
      },
      notify,
    }),
    [keyOf, closed, write, notify],
  );
}

/**
 * An item turned out not to be his any more while he was not writing it: what
 * he had not saved of it goes, whichever round it is of, and he is told. A write
 * under way finds that out for itself.
 */
export function forgetTaken(key: string, { tellLost }: Pick<AnswerWrites, "tellLost">): void {
  const rounds = roundsOfItem(key).filter((each) => writeUnderWay(each) === null);
  const loss = lossOf(...rounds);
  if (loss !== null) tellLost(loss);
  for (const each of rounds) discardAnswer(each);
}
