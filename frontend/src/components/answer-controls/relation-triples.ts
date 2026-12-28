/** A relation control's triples and slots. */
import { sameRange, type SpanRange } from "./span-rules";

/** A piece of the text: what it says and where. */
export interface TextSlot extends SpanRange {
  /** The text. */
  text: string;
}

/** A piece of text that may not say where it is, as a prefilled relation may not. */
export interface PlacedText {
  /** The text. */
  text: string;
  /** Where it is; null when the dataset does not say. */
  position: SpanRange | null;
  /** Without a place, which turn of a dialogue it is in, from 1, as it is stored; absent when not known. */
  utterance?: number;
}

/** One relation triple; each part may have its text only, as a prefilled one may. */
export interface Triple {
  /** The first argument. */
  e1: PlacedText;
  /** The relation trigger. */
  rel: PlacedText;
  /** The second argument. */
  e2: PlacedText;
  /** Its semantic type; null when none is chosen. */
  type: string | null;
}

/** A slot's text with its place apart. */
export function placed({ text, segment, start, end }: TextSlot): PlacedText {
  return { text, position: { segment, start, end } };
}

/**
 * What makes two triples the same one in an answer: the places of the three
 * parts, a text where there is no place, and the type (the data dictionary's
 * merge key of an answer).
 */
export function tripleKey({ e1, rel, e2, type }: Triple): string {
  const part = ({ text, position }: PlacedText) =>
    position === null ? [text] : [position.segment, position.start, position.end];
  return JSON.stringify([part(e1), part(rel), part(e2), type]);
}

/** Whether an end of `triple` is that place; one without a place never is, whatever it says. */
export function usesPlace({ e1, e2 }: Triple, place: SpanRange): boolean {
  return [e1, e2].some(({ position }) => position !== null && sameRange(position, place));
}

/** What a control calls the texts its triples are in. */
export interface TextNames {
  /** The input texts' names in segment order; null for a single item's. */
  itemNames: readonly (string | null)[];
  /** The numbers of a dialogue's turns, in order; absent for no dialogue. */
  turnNumbers?: readonly string[];
}

/** The number of the dialogue's turn a text is in; null for no dialogue, or when it is not known. */
export function turnNumberOf(
  { position, utterance }: Omit<PlacedText, "text">,
  turnNumbers: readonly string[] | undefined,
): string | null {
  const turn = position === null ? (utterance ?? 0) - 1 : position.segment;
  return turn === null ? null : (turnNumbers?.[turn] ?? null);
}

/**
 * How a place is written after a text (clarification Q5, Q7): the name of the
 * item pair's text it is in, then `(0,3)`, without a space as the prototype
 * writes it here. Without a place there is neither, never empty brackets.
 */
export function placeOf(
  { position }: PlacedText,
  itemNames: readonly (string | null)[],
): { name: string | null; offsets: string | null } {
  if (position === null) return { name: null, offsets: null };
  const { segment, start, end } = position;
  return {
    name: segment === null ? null : (itemNames[segment] ?? null),
    offsets: `(${String(start)},${String(end)})`,
  };
}

/** A slot as one line: its text, its text's name in an item pair, and its offsets. */
export function slotLabel(slot: TextSlot, itemNames: readonly (string | null)[]): string {
  const { name, offsets } = placeOf(placed(slot), itemNames);
  return [slot.text, name, offsets].filter((part) => part !== null).join(" ");
}

/** How an argument slot takes the selection: the entity it names, or null when it names none. */
export type ResolveEntity = (selection: TextSlot) => TextSlot | null;

/**
 * The entity a selection names: the one at the same place, else the first
 * with the same text (the prototype's `findEntitySlot`); null for none. Only
 * the entities of the text the selection is in are looked at, so an argument
 * never takes the place of the same words in an item pair's other text
 * (pair-segment-positions clarification Q3).
 */
export function entityAt(entities: readonly TextSlot[], selection: TextSlot): TextSlot | null {
  const near = entities.filter((entity) => entity.segment === selection.segment);
  return (
    near.find((entity) => sameRange(entity, selection)) ??
    near.find((entity) => entity.text === selection.text) ??
    null
  );
}
