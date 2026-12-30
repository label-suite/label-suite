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
import { lockLostNotice, type ReviewLock } from "./answer-lock";
import { applyResult, type WritePorts } from "./apply-result";
import type { AnswerError } from "./check-sent-answer";
import { land, nextByNow, takeOff } from "./late-next";
import { sendAnswer, type WriteOrder } from "./send-answer";
import {
  answerKey,
  beginWrite,
  discardAnswer,
  endWrite,
  isUnsaved,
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
}

/** Saving and submitting; the same object while nothing changes. */
export interface AnswerWrites {
  /** The key of what is kept of an item. */
  keyOf: (datasetItemId: string) => string;
  /**
   * The round was found to be over when this item was written. It holds for the
   * version that was written alone: a new round gives the item another one.
   */
  isClosed: (datasetItemId: string, revision: string) => boolean;
  /**
   * Writes the answer; does nothing while the item is being written.
   *
   * @returns What the platform found wrong with it; null in every other case.
   */
  write: (press: WritePress) => Promise<readonly AnswerError[] | null>;
  /** Tells that what he had filled in is not stored, and which lock of a review took it. */
  tellLost: (lock?: ReviewLock | null) => void;
  /** Shows a notice about the item on the page. */
  notify: NotifyWorkspace;
}

/** What a result needs of the page that shows its workspace. */
interface ShownWorkspace extends Pick<AnswerWrites, "keyOf"> {
  ports: WritePorts;
  /** Remembers that the round of an item is over. */
  close: (key: string, revision: string) => void;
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
  /** The version of each item whose round was found to be over. */
  const [closed, setClosed] = useState<ReadonlyMap<string, string>>(new Map());
  const { taskId, runType } = scope;
  const keyOf = useCallback(
    (itemId: string) => answerKey({ tabId, taskId, runType, itemId }),
    [tabId, taskId, runType],
  );
  const close = useCallback((key: string, revision: string) => {
    setClosed((now) => new Map(now).set(key, revision));
  }, []);
  const latest = useRef<ShownWorkspace>({ keyOf, ports, close, t });
  latest.current = { keyOf, ports, close, t };
  const workspace = keyOf("");
  useShown(workspace, latest);

  const write = useCallback(
    async ({ position, ...press }: WritePress) => {
      const { reading } = press;
      const key = keyOf(reading.data.datasetItemId);
      /** The page that shows the workspace now; the one that asked may be gone. */
      const now = () => shownNow(workspace);
      if (!beginWrite(key, press.action)) return null;
      const flight = takeOff(workspace);
      try {
        const answered = await sendAnswer(client, { ...press, scope, key });
        const result =
          answered.kind === "submitted"
            ? {
                ...answered,
                next: nextByNow(workspace, flight, reading.data.datasetItemId, answered.next),
              }
            : answered;
        await applyResult(result, {
          client,
          scope,
          key,
          reading,
          position,
          notify,
          page: () => now()?.ports ?? null,
          isHere: () => {
            const page = now();
            return page !== null && page.keyOf(page.ports.sampleNow()) === key;
          },
          t: () => (now() ?? latest.current).t,
          close: (revision) => {
            now()?.close(key, revision);
          },
        });
        return result.kind === "invalid" ? result.errors : null;
      } finally {
        land(workspace, flight);
        endWrite(key);
      }
    },
    [client, scope, keyOf, workspace, notify],
  );

  return useMemo(
    () => ({
      keyOf,
      isClosed: (itemId, revision) => closed.get(keyOf(itemId)) === revision,
      write,
      tellLost: (lock = null) => {
        const { t: words } = latest.current;
        notify(
          lock === null
            ? { variant: "warning", message: words("notice.notStored") }
            : lockLostNotice(lock, words),
        );
      },
      notify,
    }),
    [keyOf, closed, write, notify],
  );
}

/**
 * An item turned out not to be his any more while he was not writing it: what
 * he had not saved of it goes, and he is told. A write under way finds that out
 * for itself.
 */
export function forgetTaken(key: string, { tellLost }: Pick<AnswerWrites, "tellLost">): void {
  if (writeUnderWay(key) !== null) return;
  if (isUnsaved(key)) tellLost();
  discardAnswer(key);
}
