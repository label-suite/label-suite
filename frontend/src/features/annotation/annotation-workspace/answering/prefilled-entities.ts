import type { TextSlot } from "@/components/answer-controls/relation-triples";

import type { AnswerTriple } from "./answer-values";

/**
 * The entities the item came with: the ends of its prefilled relations, each
 * place once, with the first text it has. One record may hold tens of thousands.
 */
export function entitiesOf(triples: readonly AnswerTriple[]): TextSlot[] {
  const found = new Map<string, TextSlot>();
  for (const { e1, e2 } of triples) {
    for (const { text, position } of [e1, e2]) {
      if (position === null) continue;
      const place = `${String(position.segment)}:${String(position.start)}:${String(position.end)}`;
      if (!found.has(place)) found.set(place, { ...position, text });
    }
  }
  return [...found.values()];
}
