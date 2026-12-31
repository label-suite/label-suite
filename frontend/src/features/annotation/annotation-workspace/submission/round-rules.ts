/**
 * What a result may change, without React and without requests (#1483). One rule
 * holds for all of it: what concerns the item is judged by the round the item
 * itself was read in. Who has stayed at the item is led on by the answer alone;
 * who has left it and come back only by a frame that was read after the answer and
 * is of the round that was sent. What is not known is not known: then nothing of
 * his goes, nothing is written over, and he is only told.
 */
import { sameValue } from "@/lib/same-value";

import type { WriteResult } from "./send-answer";
import {
  discardAnswer,
  getAnswer,
  isUnsaved,
  keptAnswer,
  refreshAnswer,
  roundsOfItem,
  startAnswer,
  writeUnderWay,
  type AnswerStart,
} from "./unsaved-answers";

/** The round the item in the workspace is of, next to the one that was sent. */
export type Carried = "same" | "other" | /** It is not there, or is being read. */ "unknown";

/** What a result does with the item. */
export interface ItemPlan {
  /** What is kept of the sent round goes: the item itself says that this round is over for him. */
  isOver: boolean;
  /** Which words are true: those of the result, or that it was not stored, or that nobody knows. */
  words: "own" | "notStored" | "notKnown";
  /** The notice begins with the item's name. */
  isNamed: boolean;
}

const STORED: readonly WriteResult["kind"][] = ["saved", "submitted"];

/** Whether a result says that the answer is stored. */
export function isStored({ kind }: WriteResult): boolean {
  return STORED.includes(kind);
}

/**
 * What a result does with the item.
 *
 * @param result The result.
 * @param carried The round the item in the workspace is of.
 * @param isHere It is the item on the page.
 */
export function planOf(result: WriteResult, carried: Carried, isHere: boolean): ItemPlan {
  const isOver = carried === "other";
  const isUnknown = "isUnknown" in result && result.isUnknown === true;
  let words: ItemPlan["words"] = isUnknown ? "notKnown" : "own";
  // Of a round that is over nothing can be pressed again, and nothing he wrote is there.
  if (isOver && !isStored(result) && !isUnknown)
    words = result.kind === "unsure" ? "notKnown" : "notStored";
  return { isOver, words, isNamed: !isHere || carried !== "same" };
}

/**
 * Where a submission leads.
 *
 * @param next The item it leads to; null when nothing is left.
 * @param sentIn The round it was sent in.
 * @param shown The round of a frame that was read after the answer; null when it could
 *   not be read. For who has stayed at the item it is the round he sent it in.
 * @returns The item, or the list; null when he stays.
 */
export function wayOn(
  next: string | null,
  sentIn: string,
  shown: string | null,
): { to: string } | "list" | null {
  if (shown !== sentIn) return null;
  return next === null ? "list" : { to: next };
}

/**
 * What may be said of something he changed and that has to go: it is not stored;
 * or, when what was sent of it never got an answer, that nobody knows; or both,
 * when he has changed it since.
 */
export type Loss = "notStored" | "notKnown" | "both";

/**
 * Whether he has changed an answer since he sent it last: that is another input
 * than what was sent, and it is stored nowhere, whatever became of the other.
 */
export function hasLater(key: string): boolean {
  const answer = getAnswer(key);
  if (answer === null) return false;
  return !sameValue(answer.content, answer.sent === null ? answer.base : answer.sent.content);
}

/** What may be said of answers that have to go; null when nothing of them is unsaved. */
export function lossOf(...keys: readonly string[]): Loss | null {
  const unsaved = keys.filter(isUnsaved);
  const isUnknown = unsaved.some((key) => getAnswer(key)?.sent !== null);
  const isLater = unsaved.some(hasLater);
  if (isUnknown) return isLater ? "both" : "notKnown";
  return isLater ? "notStored" : null;
}

/** An item as it was read, for its answer. */
export interface OpenedReading {
  /** The key of its answer in the round it was read in. */
  key: string;
  start: AnswerStart;
  /** Its own read has answered; a copy that stands in for it says nothing of the round of now. */
  isConfirmed: boolean;
  /** It cannot be changed any more, so what he changed has to go. */
  isGivenUp: boolean;
}

/**
 * Takes a reading of the item into its answer. What he changed in another round,
 * or for an item that is not his to change any more, goes only now that the item
 * itself says so; what is on its way is left to its own answer.
 *
 * @returns What has to be told of something he changed and that had to go; null for nothing.
 */
export function takeReading({ key, start, isConfirmed, isGivenUp }: OpenedReading): Loss | null {
  if (!isConfirmed) {
    if (!isUnsaved(key)) startAnswer(key, start);
    return null;
  }
  const others = roundsOfItem(key, true).filter((other) => writeUnderWay(other) === null);
  // One sentence for all of them, so it has to be true of each.
  let loss = lossOf(...others);
  for (const other of others) discardAnswer(other);
  const found = keptAnswer(key, start);
  if (found.kind === "outdated" || (found.kind === "kept" && isGivenUp)) {
    if (writeUnderWay(key) !== null) return loss;
    // What is stored is what he wrote: then nothing of it is lost.
    if (!sameValue(getAnswer(key)?.content, start.content)) loss = "notStored";
    discardAnswer(key);
  }
  if (getAnswer(key) === null) startAnswer(key, start);
  else refreshAnswer(key, start);
  return loss;
}
