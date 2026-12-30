/** How a mark and a relation are written as text (annotation-review-unit ui-design §原答案怎麼寫成文字). */
import { useMemo } from "react";

import type { AnswerItem } from "../answering/answer-blocks";
import type { StoredPart, StoredRelation } from "../answering/answer-values";
import { cutter, segmentOf } from "../answering/dialogue-values";

/** Writes a mark: its words from the text it is in, and where that is, as far as it is known. */
export function useMarkWords(item: AnswerItem) {
  const { texts, places, placeNames } = item;
  const cut = useMemo(() => cutter({ texts, places }), [texts, places]);
  return (mark: StoredPart): { words: string; place: string } => {
    const { text, start, end } = mark;
    const segment = segmentOf(mark, places);
    const name = segment === null ? "" : (placeNames[segment] ?? "");
    if (start === undefined || end === undefined) return { words: text, place: name };
    return {
      words: cut({ segment, start, end }) || text,
      place: [name, `(${String(start)}, ${String(end)})`].filter((part) => part !== "").join(" "),
    };
  };
}

/** Writes a relation by its words alone, where it stands in a sentence: 「左心耳→位於→心房」. */
export function useRelationName(item: AnswerItem): (triple: StoredRelation) => string {
  const write = useMarkWords(item);
  return ({ subject, relation, object }) =>
    [subject, relation, object].map((mark) => write(mark).words).join("→");
}
