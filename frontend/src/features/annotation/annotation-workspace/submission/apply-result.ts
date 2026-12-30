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
import { lockLostNotice } from "./answer-lock";
import type { WriteResult } from "./send-answer";
import { discardAnswer, getAnswer } from "./unsaved-answers";

/** What the frame says after an item was refused. */
export interface Share {
  /** The task may still be seen; when not, the page says so itself. */
  isSeen: boolean;
  /** The item the frame opens; null when none of the stage is his, or the frame could not be read. */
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
  /** Reads the frame again, for the item on the page by now. */
  refresh: () => void;
  /** His share has changed: reads the frame again, and goes where it says. */
  askShare: () => Promise<Share>;
  /** Nothing of the task may be shown any more. */
  deny: () => void;
}

/** A write that has its result. */
export interface WrittenItem {
  client: QueryClient;
  scope: WorkspaceScope;
  /** The key of what is kept of the item. */
  key: string;
  /** The item as it was when he pressed. */
  reading: ItemReading;
  /** Its place in his own list; null when it was not known. */
  position: number | null;
  /** The workspace now; null once its page is gone. */
  page: () => WritePorts | null;
  /** Whether the item is still the one on the page. */
  isHere: () => boolean;
  /** The words of now. */
  t: () => TFunction<"annotationWorkspace">;
  notify: NotifyWorkspace;
  /** Remembers that the round is over in which the item had this version. */
  close: (revision: string) => void;
}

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

/** Shows the notice; one of an item he has left begins with its name. */
function tell(result: WriteResult, here: boolean, { position, notify, t }: WrittenItem): void {
  const notice = noticeOf(result, here, t());
  if (notice === null) return;
  const { message } = notice;
  const isNamed = !here && position !== null;
  notify({ ...notice, message: isNamed ? t()("notice.of", { position, message }) : message });
}

/** After a success: the list is new when he goes back, and a submission leads on. */
function goOn(next: string | null | undefined, written: WrittenItem): void {
  const { client, scope, page, isHere } = written;
  dropAnnotationListReads(client, scope.taskId);
  const workspace = page();
  if (workspace === null) return;
  if (next !== undefined && isHere()) {
    if (next === null) {
      workspace.finish();
      return;
    }
    workspace.goOn(next);
  }
  workspace.refresh();
}

/**
 * Whether the item was given out anew since he pressed, as far as it was read: in
 * one round an item nobody saved has the same version at every reading.
 */
function isGivenAnew({ data: { answer: now } }: ItemReading, before: ItemReading): boolean {
  return now.status === "pending" && now.revision !== before.data.answer.revision;
}

/** The item is not his any more, or was given out anew: what he holds of it goes. */
async function leaveTaken(result: WriteResult, written: WrittenItem): Promise<void> {
  const { client, scope, key, reading, page, isHere } = written;
  const here = isHere();
  const now = newestReading(client, scope, reading);
  if (isGivenAnew(now, reading) && getAnswer(key)?.revision === now.data.answer.revision) {
    // He has begun on it in the new round already, and that stays.
    tell(result, here, written);
    return;
  }
  const workspace = page();
  const share = workspace === null ? null : await workspace.askShare();
  discardAnswer(key);
  if (share?.isSeen === false) return;
  const { datasetItemId } = reading.data;
  if (here && share?.opened === datasetItemId) await startItemOver(client, scope, datasetItemId);
  tell(result, here, written);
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

/** Does what a result asks for. */
export async function applyResult(result: WriteResult, written: WrittenItem): Promise<void> {
  const { isHere, page, close } = written;
  switch (result.kind) {
    case "saved":
      tell(result, isHere(), written);
      goOn(undefined, written);
      return;
    case "submitted":
      tell(result, isHere(), written);
      goOn(result.next, written);
      return;
    case "taken":
      await leaveTaken(result, written);
      return;
    case "final":
      tell(result, isHere(), written);
      await readSubmitted({ changeableAfterSubmission: false }, written);
      return;
    case "locked":
      tell(result, isHere(), written);
      await readSubmitted({ lock: result.lock }, written);
      return;
    case "alreadySubmitted":
      tell(result, isHere(), written);
      await readSubmitted(null, written);
      return;
    case "closed": {
      const now = newestReading(written.client, written.scope, written.reading);
      if (isGivenAnew(now, written.reading)) {
        // It is the round he sent it in that has ended, not the one he is in.
        await leaveTaken({ kind: "taken" }, written);
        return;
      }
      close(now.data.answer.revision);
      tell(result, isHere(), written);
      return;
    }
    case "denied":
      page()?.deny();
      return;
    default:
      tell(result, isHere(), written);
  }
}
