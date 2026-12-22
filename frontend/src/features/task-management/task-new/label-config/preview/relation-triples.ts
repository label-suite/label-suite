/** The relation previews' triples and slots, and what they read from the settings and the prefill. */
import type { PrefillValue } from "../../dataset/prefill-scan";
import type { SpanRange } from "../span-rules";
import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledRange } from "./prefill-values";

/** A piece of the text: what it says and where. */
export interface TextSlot extends SpanRange {
  /** The text. */
  text: string;
}

/** One relation triple. */
export interface Triple {
  /** The first argument. */
  e1: TextSlot;
  /** The relation trigger; a prefilled one has its text only. */
  rel: { text: string };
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
    rel: { text: triple.rel.text },
    e2: { ...prefilledRange(triple.e2), text: triple.e2.text },
    type: triple.relationType,
  }));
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
 * with the same text (the prototype's `findEntitySlot`); null for none.
 */
export function entityAt(entities: readonly TextSlot[], selection: TextSlot): TextSlot | null {
  const same = (entity: SpanRange) =>
    entity.start === selection.start && entity.end === selection.end;
  return entities.find(same) ?? entities.find((entity) => entity.text === selection.text) ?? null;
}
