/**
 * How the marks of a prefill get their place in a dialogue (dialogue-answering
 * D3; system-design §預填). A turn the data names is taken as it is; only an
 * entity without a place is looked for by its words, and only when they are in
 * the whole item exactly once. Nothing is guessed.
 */
import type { PrefillSpanData } from "@/api/generated/label-suite.schemas";
import type { SpanRange } from "@/components/answer-controls/span-rules";

import { whereOf, type PlacedTexts } from "./dialogue-values";

/** How many units of a word are looked up first. */
const HEAD = 3;

/** The words that begin alike, by their length. */
type Alike = Map<number, Set<string>>;

/** The words by their first units, and the lengths such a beginning may have. */
function byHead(words: Iterable<string>): { heads: Map<string, Alike>; sizes: readonly number[] } {
  const heads = new Map<string, Alike>();
  const sizes = new Set<number>();
  for (const word of words) {
    if (word === "") continue;
    const head = word.slice(0, HEAD);
    sizes.add(head.length);
    const alike = heads.get(head) ?? new Map<number, Set<string>>();
    const same = alike.get(word.length) ?? new Set<string>();
    heads.set(head, alike.set(word.length, same.add(word)));
  }
  return { heads, sizes: [...sizes] };
}

/** The words that begin at `index` of `text`. */
function* wordsFrom(
  text: string,
  index: number,
  { heads, sizes }: ReturnType<typeof byHead>,
): Generator<string> {
  for (const size of sizes) {
    const head = text.slice(index, index + size);
    if (head.length < size) continue;
    for (const [length, same] of heads.get(head) ?? []) {
      const word = text.slice(index, index + length);
      if (same.has(word)) yield word;
    }
  }
}

/**
 * The place of every word that is in the texts exactly once; two that overlap
 * are two, and one that goes on in the next text is none. All words are looked
 * for in one walk, because one walk for each takes seconds in a long dialogue.
 *
 * @param texts The item's texts; the segment of a place is the index.
 * @param words What to look for.
 */
export function placesFoundOnce(
  texts: readonly string[],
  words: Iterable<string>,
): Map<string, SpanRange> {
  const found = new Map<string, SpanRange>();
  const wanted = byHead(words);
  if (wanted.sizes.length === 0) return found;
  const twice = new Set<string>();
  texts.forEach((text, segment) => {
    let start = 0;
    let index = 0;
    for (const character of text) {
      for (const word of wordsFrom(text, index, wanted)) {
        if (found.delete(word)) twice.add(word);
        else if (!twice.has(word))
          found.set(word, { segment, start, end: start + Array.from(word).length });
      }
      start += 1;
      index += character.length;
    }
  });
  return found;
}

/**
 * The turn that something without a place is kept with, when the data names one
 * that is there. Any other item has no turns, whatever the data says.
 */
export function namedTurn(
  utterance: number | null,
  { texts, places }: PlacedTexts,
): { utterance?: number } {
  if (utterance === null || places !== "utterance" || texts[utterance - 1] === undefined) return {};
  return whereOf(utterance - 1, places);
}

/** Whether the data says where a mark is. */
export function hasPlace(
  span: PrefillSpanData,
): span is PrefillSpanData & { start: number; end: number } {
  return span.start !== null && span.end !== null;
}

/**
 * Finds the entities without a place, all at once; one whose type the settings
 * do not have is not looked for.
 *
 * @param given The prefilled entities.
 * @param labels The types there are.
 * @param item The texts to look in.
 * @returns The place of such an entity's words; undefined unless they are there exactly once.
 */
export function wordFinder(
  given: readonly PrefillSpanData[],
  labels: ReadonlySet<string>,
  { texts, places }: PlacedTexts,
): (words: string) => SpanRange | undefined {
  const unplaced = given.filter((span) => !hasPlace(span) && labels.has(span.label));
  const found = placesFoundOnce(
    texts,
    unplaced.map(({ text }) => text ?? ""),
  );
  return (words) => {
    const range = found.get(words);
    // One text needs no name.
    return range !== undefined && places === "text" ? { ...range, segment: null } : range;
  };
}
