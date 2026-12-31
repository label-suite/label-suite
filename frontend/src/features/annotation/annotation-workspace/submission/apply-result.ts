/**
 * What each result of a write does (annotation-submission ui-design
 * §寫入的結果): what is told, what is read again, and where the annotator goes.
 * He may have left the item, or the page, before the answer came; then the
 * result changes its own item only, and names it.
 */
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";

import { dropAnnotationListReads } from "../../annotation-list/annotation-list-cache";
import { NEVER_GIVEN_UP } from "../../guarded-read";
import {
  newestReading,
  putItem,
  startItemOver,
  type ItemReading,
  type WorkspaceScope,
} from "../annotation-workspace-cache";
import type { NotifyWorkspace, WorkspaceNotice } from "../workspace-notice";
import { readItem } from "../workspace-reads";
import { roundOf } from "../workspace-rules";
import { lockLostNotice } from "./answer-lock";
import { hasLater, isStored, planOf, wayOn } from "./round-rules";
import { carriedBy, type WriteResult } from "./send-answer";
import { discardAnswer } from "./unsaved-answers";

/** What the frame says after an item was refused. */
export interface Share {
  /** The task may still be seen; when not, the page says so itself. */
  isSeen: boolean;
  /** The frame was read; when not, nothing is known of his share. */
  isRead: boolean;
  /** The item the frame opens; null when none of the stage is his. */
  opened: string | null;
}

/** What a result may do with the workspace. */
export interface WritePorts {
  /** The item on the page by now. */
  sampleNow: () => string;
  /** Goes on to another item. */
  goOn: (datasetItemId: string) => void;
  /** All of his items are submitted: goes back to the list. */
  finish: () => void;
  /** Reads the frame again and gives its round; null when it cannot be read. */
  askRound: () => Promise<string | null>;
  /** His share has changed: reads the frame again, and goes where it says. */
  askShare: () => Promise<Share>;
  /** Nothing of the task may be shown any more. */
  deny: () => void;
}

/** A write that has its result. */
export interface WrittenItem {
  client: QueryClient;
  scope: WorkspaceScope;
  /** The key of what is kept of the item in the round he sent it in. */
  key: string;
  /** The item as it was when he pressed. */
  reading: ItemReading;
  /** Its place in his own list; null when it was not known. */
  position: number | null;
  /** The workspace now; null once its page is gone. */
  page: () => WritePorts | null;
  /** Whether the item is the one on the page. */
  isHere: () => boolean;
  /** Whether it has been there ever since he pressed. */
  isStillOpen: () => boolean;
  /** Where a submission leads by now, from what the platform said. */
  nextNow: (next: string | null) => string | null;
  /** The words of now. */
  t: () => TFunction<"annotationWorkspace">;
  notify: NotifyWorkspace;
  /** Remembers that the round he sent it in is over for the item. */
  close: () => void;
}

/** What is told of a result by a page that has its own line for some of them. */
type Told = WriteResult | { kind: "notKnown" };

/** The kinds that say in general what became of what he sent. */
const TOLD = { notStored: "taken", notKnown: "notKnown" } as const;

/** What is told of a result; null for one the page shows by itself. */
function noticeOf(
  result: WriteResult,
  here: boolean,
  t: TFunction<"annotationWorkspace">,
): WorkspaceNotice | null {
  switch (result.kind) {
    case "saved":
      return { variant: "success", message: t("notice.saved") };
    case "submitted":
      return { variant: "success", message: t("notice.submitted") };
    case "conflict":
      return { variant: "error", message: t("notice.conflict") };
    case "tooLarge":
      return { variant: "error", message: t("notice.tooLarge") };
    case "final":
    case "taken":
      return { variant: "warning", message: t("notice.notStored") };
    case "alreadySubmitted":
      return { variant: "warning", message: t("notice.alreadySubmitted") };
    case "locked":
      return lockLostNotice(result.lock, t);
    // The line above the buttons says it while the item is on the page.
    case "closed":
      return here ? null : { variant: "warning", message: t("notice.closed") };
    case "invalid":
      return { variant: "warning", message: t("notice.invalid") };
    case "unsure":
      return { variant: "error", message: t("notice.unsure"), traceId: result.traceId };
    case "denied":
    case "ended":
      return null;
  }
}

/**
 * Shows the notice; one that is not of what he sees begins with the item's name.
 *
 * @param hasLost What he changed after he had sent it went, too: that is another
 *   input than the one the result is about, so it is said beside it.
 */
function tell(
  result: Told,
  isNamed: boolean,
  hasLost: boolean,
  { position, notify, t }: WrittenItem,
): void {
  const notice: WorkspaceNotice | null =
    result.kind === "notKnown"
      ? { variant: "warning", message: t()("notice.notKnown") }
      : noticeOf(result, !isNamed, t());
  if (notice === null) return;
  const { message } = notice;
  const named = isNamed && position !== null;
  const told = { ...notice, message: named ? t()("notice.of", { position, message }) : message };
  notify(hasLost ? { ...told, variant: "warning", description: t()("notice.notStored") } : told);
}

/** After a success: the list is new when he goes back, and a submission leads on. */
async function goOn(result: WriteResult, hasStayed: boolean, written: WrittenItem): Promise<void> {
  const { client, scope, reading, page, isHere, nextNow } = written;
  dropAnnotationListReads(client, scope.taskId);
  const sentIn = roundOf(reading.data);
  /** Goes where it leads, when he is still at the item. */
  const lead = (shown: string | null) => {
    if (result.kind !== "submitted" || !isHere()) return null;
    const way = wayOn(nextNow(result.next), sentIn, shown);
    if (way === "list") page()?.finish();
    else if (way !== null) page()?.goOn(way.to);
    return way;
  };
  // He goes to the list, and nothing of the workspace is read for that.
  if (hasStayed && lead(sentIn) === "list") return;
  // How far he is, and where he goes when he had left the item, is told by a newer frame.
  const shown = (await page()?.askRound()) ?? null;
  if (!hasStayed) lead(shown);
}

/**
 * What is kept of the item goes, with what is told of the result.
 *
 * @returns Whether something he changed after he had sent it goes unsaid by that:
 *   「not stored」 is said of all of it, the other words only of what he sent.
 */
function dropAnswer(told: Told, key: string): boolean {
  const hasLost = told.kind !== "taken" && hasLater(key);
  discardAnswer(key);
  return hasLost;
}

/** The item is not his any more, or was given out anew: what he holds of it goes. */
async function leaveTaken(result: Told, written: WrittenItem): Promise<void> {
  const { client, scope, key, reading, page, isHere } = written;
  const here = isHere();
  const share = (await page()?.askShare()) ?? null;
  if (share?.isRead === false) {
    // Where he should be is not known, so what he filled in stays to be read.
    if (share.isSeen) tell(result, !here, false, written);
    return;
  }
  const hasLost = dropAnswer(result, key);
  const { datasetItemId } = reading.data;
  if (here && share?.opened === datasetItemId) await startItemOver(client, scope, datasetItemId);
  tell(result, !here, hasLost, written);
}

/**
 * The item is submitted already. That and why it cannot be changed are known at
 * once; what else the platform has of it is read again, and nothing depends on
 * whether that goes well.
 *
 * @param known What the refusal says of the answer; when that is nothing, what he holds stays.
 */
async function readSubmitted(
  known: Partial<Pick<ItemReading["data"]["answer"], "changeableAfterSubmission" | "lock">> | null,
  written: WrittenItem,
): Promise<void> {
  const { client, scope, key } = written;
  // Looking for an earlier write may have read the item since he pressed.
  const reading = newestReading(client, scope, written.reading);
  const { data } = reading;
  const answer = { ...data.answer, status: "submitted" as const, ...known };
  await putItem(client, scope, { ...reading, data: { ...data, answer } }, () => {
    if (known !== null) discardAnswer(key);
  });
  try {
    await putItem(client, scope, await readItem(client, scope, data.datasetItemId, NEVER_GIVEN_UP));
  } catch {
    // The next opening reads it again.
  }
}

/** What each refusal of a submitted item says of its answer; null for nothing. */
function knownOf(result: WriteResult): Parameters<typeof readSubmitted>[0] | undefined {
  if (result.kind === "final") return { changeableAfterSubmission: false };
  if (result.kind === "locked") return { lock: result.lock };
  return result.kind === "alreadySubmitted" ? null : undefined;
}

/** Does what a result asks for, by the rules of `round-rules`. */
export async function applyResult(result: WriteResult, written: WrittenItem): Promise<void> {
  const { client, scope, key, reading, isHere, page, close } = written;
  if (result.kind === "ended") return;
  if (result.kind === "denied") {
    page()?.deny();
    return;
  }
  const carried = carriedBy(client, scope, reading);
  // Before anything is drawn anew: afterwards he may be at another item.
  const hasStayed = isHere() && written.isStillOpen() && carried === "same";
  const plan = planOf(result, carried, isHere());
  const told: Told = plan.words === "own" ? result : { kind: TOLD[plan.words] };
  if (result.kind === "taken" && !plan.isOver) {
    await leaveTaken(told, written);
    return;
  }
  const hasLost = plan.isOver && dropAnswer(told, key);
  if (result.kind === "closed") close();
  tell(told, plan.isNamed, hasLost, written);
  const known = knownOf(result);
  if (known !== undefined && carried === "same") await readSubmitted(known, written);
  if (isStored(result)) await goOn(result, hasStayed, written);
}
