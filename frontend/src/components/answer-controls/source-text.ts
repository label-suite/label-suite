/**
 * The texts a span control marks up and how a place in them reads: one unnamed
 * text for a single item, one named text per input column for an item pair.
 * The order is the segments' order.
 */
import type { ThreadTurn } from "@/components/sample-content/dialogue-thread";

import type { SpanRange } from "./span-rules";
import { indexesOf, positionToIndex } from "./text-positions";

/** One input text's place and name. */
export interface SourceItemName {
  /** Which input column's text it is, from 0; null for a single item's one text. */
  segment: number | null;
  /** Its name, shown above it and beside its positions; null for a single item. */
  name: string | null;
}

/** What a span preview marks up. */
export type SourceText = { kind: "text"; text: string } | { kind: "omitted" };

/** Who says a turn of a dialogue, what number it has and to whom it replies. */
export type SourceTurn = Omit<ThreadTurn, "text">;

/** One input text to mark up. */
export interface SourceItem extends SourceItemName {
  /** Its text, or that it could not be brought back. */
  source: SourceText;
  /** Which turn of a dialogue it is; absent for any other text. */
  turn?: SourceTurn;
}

/** Where each segment stands in a list of items, looked up once for the list. */
const indexes = new WeakMap<readonly SourceItemName[], ReadonlyMap<number | null, number>>();

/**
 * `segment`'s item. A dialogue has one for every turn and is asked for each of
 * its marks, so going through the items each time takes seconds (design D5).
 */
function itemOf<Item extends SourceItemName>(
  items: readonly Item[],
  segment: number | null,
): Item | undefined {
  let places = indexes.get(items);
  if (places === undefined) {
    places = new Map(items.map((item, index) => [item.segment, index]));
    indexes.set(items, places);
  }
  const index = places.get(segment);
  return index === undefined ? undefined : items[index];
}

/** The characters of `range` in its own text; empty when that text was omitted. */
export function textAt(items: readonly SourceItem[], range: SpanRange): string {
  const text = textOf(items, range.segment);
  return text.slice(positionToIndex(text, range.start), positionToIndex(text, range.end));
}

/** {@link textAt} of many ranges, each text walked once. */
export function textsAt(items: readonly SourceItem[], ranges: readonly SpanRange[]): string[] {
  const places = new Map<number | null, SpanRange[]>();
  for (const range of ranges) {
    const { segment } = range;
    const others = places.get(segment);
    if (others === undefined) places.set(segment, [range]);
    else others.push(range);
  }
  const texts = new Map(
    Array.from(places, ([segment, own]) => {
      const text = textOf(items, segment);
      const at = indexesOf(
        text,
        own.flatMap(({ start, end }) => [start, end]),
      );
      return [segment, { text, at }];
    }),
  );
  return ranges.map(({ segment, start, end }) => {
    const source = texts.get(segment);
    return source?.text.slice(source.at(start), source.at(end)) ?? "";
  });
}

/** The name of `segment`'s text; null for a single item. */
export function nameOf(items: readonly SourceItemName[], segment: number | null): string | null {
  return itemOf(items, segment)?.name ?? null;
}

/** The whole text of `segment`; empty when it was omitted. */
export function textOf(items: readonly SourceItem[], segment: number | null): string {
  const source = itemOf(items, segment)?.source;
  return source?.kind === "text" ? source.text : "";
}

/** The items as the turns a dialogue is drawn with. */
export function threadTurns(items: readonly SourceItem[]): ThreadTurn[] {
  return items.map(({ segment, turn, source }) => ({
    ...(turn ?? { number: String((segment ?? 0) + 1), speaker: null, indented: false }),
    text: source.kind === "text" ? source.text : "",
  }));
}

/** The numbers of a dialogue's turns, in order; undefined for any other texts. */
export function turnNumbersOf(items: readonly SourceItem[]): readonly string[] | undefined {
  if (items[0]?.turn === undefined) return undefined;
  return items.map(({ turn }) => turn?.number ?? "");
}
