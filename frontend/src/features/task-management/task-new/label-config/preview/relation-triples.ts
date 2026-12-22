/** The relation previews' triples and slots, and what they read from the settings and the prefill. */
import type { PrefillValue } from "../../dataset/prefill-scan";
import { sameRange, type SpanRange } from "../span-rules";
import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledRange } from "./prefill-values";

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
}

/** One relation triple. */
export interface Triple {
  /** The first argument. */
  e1: TextSlot;
  /** The relation trigger; a prefilled one may have its text only. */
  rel: PlacedText;
  /** The second argument. */
  e2: TextSlot;
  /** Its semantic type; null when none is chosen. */
  type: string | null;
}

/** The triples a prefilled value brings; none for any other shape. */
export function prefilledTriples(value: PrefillValue | null | undefined): Triple[] {
  if (value?.shape !== "triples") return [];
  return value.value.map((triple) => ({
    e1: { ...prefilledRange(triple.e1), text: triple.e1.text },
    rel: {
      text: triple.rel.text,
      position: triple.rel.position === null ? null : prefilledRange(triple.rel.position),
    },
    e2: { ...prefilledRange(triple.e2), text: triple.e2.text },
    type: triple.relationType,
  }));
}

/** A slot's text with its place apart. */
export function placed({ text, segment, start, end }: TextSlot): PlacedText {
  return { text, position: { segment, start, end } };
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

/** The semantic types: the declaration's tag list field. */
export function relationTypesOf(props: OutputPreviewProps): string[] {
  const key = props.type.declaration.fields.find((field) => field.kind === "tag_list")?.key;
  const value = key === undefined ? undefined : props.type.settings[key];
  return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];
}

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
