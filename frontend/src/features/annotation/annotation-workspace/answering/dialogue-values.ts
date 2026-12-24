/**
 * How a place of an answer says which text it is in (dialogue-answering design
 * D2; system-design §兩邊同一個結果). The controls call every text by its index,
 * a turn of a dialogue like a part of a pair; only what is stored says it as
 * the platform does, a part from 0 and a turn from 1.
 */
import {
  positionProblem,
  type PositionProblem,
  type UncheckedPosition,
} from "@/components/answer-controls/prefill-position";
import type { SpanRange } from "@/components/answer-controls/span-rules";

/**
 * It does not, there is one text; by the part of a pair; by the turn of a
 * dialogue; or nothing of the item can be marked.
 */
export type Places = "text" | "segment" | "utterance" | "none";

/** The texts of an item, and how a place names one of them. */
export interface PlacedTexts {
  /** The texts, in order; none for a dialogue without any text. */
  texts: readonly string[];
  /** How a place names one of them. */
  places: Places;
}

/** The keys that say which text a stored piece is in. */
interface StoredWhere {
  segment?: number;
  utterance?: number;
}

/** The index of the text a stored place is in; null when it names none. */
export function segmentOf({ segment, utterance }: StoredWhere, places: Places): number | null {
  if (places !== "utterance") return segment ?? null;
  return utterance === undefined ? null : utterance - 1;
}

/** The key a place names its text with when it is stored; none when it names none. */
export function whereOf(segment: number | null, places: Places): StoredWhere {
  if (segment === null) return {};
  return places === "utterance" ? { utterance: segment + 1 } : { segment };
}

/**
 * Why a place may not be used; null when it may. A turn always has to be named,
 * also in a dialogue of one turn.
 *
 * @param position The place, with the index of its text.
 * @param lengths The length of each text, in characters.
 * @param places How a place names its text.
 */
export function placeProblem(
  position: UncheckedPosition,
  lengths: readonly number[],
  places: Places,
): PositionProblem | null {
  if (places !== "utterance") return positionProblem(position, lengths);
  const { segment } = position;
  if (segment === null) return "missingSegment";
  const length = segment === "invalid" ? undefined : lengths[segment];
  return length === undefined ? "unknownSegment" : positionProblem(position, [length]);
}

/**
 * Cuts ranges out of the texts; each text is taken apart once, however many
 * ranges there are. Empty where the range names no text that is there.
 */
export function cutter({ texts, places }: PlacedTexts): (range: SpanRange) => string {
  const characters = new Map<number, string[]>();
  return ({ segment, start, end }) => {
    const index = places === "text" ? 0 : (segment ?? (places === "segment" ? 0 : -1));
    const known = characters.get(index) ?? Array.from(texts[index] ?? "");
    characters.set(index, known);
    return known.slice(start, end).join("");
  };
}
