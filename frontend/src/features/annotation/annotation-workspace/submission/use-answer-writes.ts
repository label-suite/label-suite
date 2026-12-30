/**
 * Saving and submitting, for the items of one workspace (annotation-submission
 * ui-design §寫入的結果). A write belongs to its item, not to the page: the
 * annotator may go on to another one, or to another tab and back, before its
 * answer comes (apply-result).
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { itemKey, type ItemReading, type WorkspaceScope } from "../annotation-workspace-cache";
import { shownPages } from "../shown-page";
import type { NotifyWorkspace } from "../workspace-notice";
import { cachedRound } from "../workspace-reads";
import { roundOf } from "../workspace-rules";
import { lockLostNotice, type ReviewLock } from "./answer-lock";
import { applyResult, type WritePorts } from "./apply-result";
import type { AnswerError } from "./check-sent-answer";
import { land, nextByNow, takeOff, type Flight } from "./late-next";
import { sendAnswer, type WriteOrder, type WriteResult } from "./send-answer";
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
export interface WritePress extends Omit<WriteOrder, "scope" | "key" | "isOfRound"> {
  /** The item's place in his own list; null while it is not known. */
  position: number | null;
}

/** Saving and submitting; the same object while nothing changes. */
export interface AnswerWrites {
  /** The key of what is kept of an item. */
  keyOf: (datasetItemId: string) => string;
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
  /** Tells that what he had filled in is not stored, and which lock of a review took it. */
  tellLost: (lock?: ReviewLock | null) => void;
  /** Shows a notice about the item on the page. */
  notify: NotifyWorkspace;
}

/** What a result needs of the page that shows its workspace. */
interface ShownWorkspace extends Pick<AnswerWrites, "keyOf"> {
  ports: WritePorts;
  /** Remembers that the round of an item is over. */
  close: (key: string, round: string) => void;
  t: TFunction<"annotationWorkspace">;
}

const { useShown, shownNow, visitOf } = shownPages<ShownWorkspace>();

/**
 * The round an item was open in as he pressed, and whether that is still the one
 * the workspace shows once the answer comes. A page he stayed at knows its round.
 * When he came back to it, or to the item, what he sees was read again or still
 * is, and the frame may be older than that: it is asked first.
 */
function roundOfWrite(
  client: QueryClient,
  scope: WorkspaceScope,
  workspace: string,
  { data }: ItemReading,
) {
  const sentIn = roundOf(data);
  const visit = visitOf(workspace);
  const itemState = () => client.getQueryState(itemKey(scope, data.datasetItemId));
  const readAt = itemState()?.dataUpdatedAt;
  const isReadAgain = () => {
    const now = itemState();
    return now !== undefined && (now.fetchStatus !== "idle" || now.dataUpdatedAt !== readAt);
  };
  let answer: Promise<boolean> | null = null;
  const look = async () => {
    if (visitOf(workspace) !== visit || isReadAgain()) await shownNow(workspace)?.ports.refresh();
    return (cachedRound(client, scope) ?? sentIn) === sentIn;
  };
  return {
    /** Names the round among those of every workspace. */
    round: JSON.stringify([workspace, sentIn]),
    /** Asked once: everything of one result goes by the same answer. */
    isOfRound: () => (answer ??= look()),
  };
}

/** The result, with where a submission leads by now. */
function ledByNow(result: WriteResult, itemId: string, round: string, flight: Flight): WriteResult {
  if (result.kind !== "submitted") return result;
  return { ...result, next: nextByNow(round, flight, itemId, result.next) };
}

/** The two writes of the workspace. */
export function useAnswerWrites(
  scope: WorkspaceScope,
  { tabId, notify }: WorkspacePage,
  ports: WritePorts,
): AnswerWrites {
  const client = useQueryClient();
  const { t } = useTranslation("annotationWorkspace");
  /** The round of each item that was found to be over. */
  const [closed, setClosed] = useState<ReadonlyMap<string, string>>(new Map());
  const { taskId, runType } = scope;
  const keyOf = useCallback(
    (itemId: string) => answerKey({ tabId, taskId, runType, itemId }),
    [tabId, taskId, runType],
  );
  const close = useCallback((key: string, round: string) => {
    setClosed((now) => new Map(now).set(key, round));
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
      const { round, isOfRound } = roundOfWrite(client, scope, workspace, reading);
      const flight = takeOff(round);
      try {
        const answered = await sendAnswer(client, { ...press, scope, key, isOfRound });
        const result = ledByNow(answered, reading.data.datasetItemId, round, flight);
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
          close: (ended) => {
            now()?.close(key, ended);
          },
          isOfRound,
        });
        return result.kind === "invalid" ? result.errors : null;
      } finally {
        land(round, flight);
        endWrite(key);
      }
    },
    [client, scope, keyOf, workspace, notify],
  );

  return useMemo(
    () => ({
      keyOf,
      isClosed: (itemId, round) => closed.get(keyOf(itemId)) === round,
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
