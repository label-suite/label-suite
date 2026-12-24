/**
 * Whether one pre-annotated position is legal among the texts it may be in
 * (spec annotation-prefill 「對不準就不帶入」; pair-segment-positions design D1,
 * D2). New Task's preview and the annotation workspace both decide with it;
 * how a whole record is walked and how a refusal is worded is theirs.
 */

/** Where a pre-annotation says it is, as the dataset writes it. */
export interface UncheckedPosition {
  /** Which text it is in, from 0; null when it does not say, `invalid` for anything but a number. */
  segment: number | null | "invalid";
  /** Where it starts, in characters. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
}

/** Why a position is refused. */
export type PositionProblem =
  /** There are several texts and it names none. */
  | "missingSegment"
  /** It names a text there is not. */
  | "unknownSegment"
  /** Not whole numbers, below 0, or a start not below the end. */
  | "invalidRange"
  /** Its end is past the end of its text. */
  | "pastEnd";

/**
 * Why `position` is refused; null when it is legal.
 *
 * @param lengths each text's length in characters, in segment order; null for
 *   one whose length is not known, which leaves only its end unchecked. With
 *   one text the segment is ignored.
 */
export function positionProblem(
  { segment, start, end }: UncheckedPosition,
  lengths: readonly (number | null)[],
): PositionProblem | null {
  let index = 0;
  if (lengths.length > 1) {
    if (segment === null) return "missingSegment";
    if (segment === "invalid" || !Number.isInteger(segment)) return "unknownSegment";
    if (segment < 0 || segment >= lengths.length) return "unknownSegment";
    index = segment;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end)) return "invalidRange";
  if (start < 0 || start >= end) return "invalidRange";
  const length = lengths[index] ?? null;
  return length === null || end <= length ? null : "pastEnd";
}
