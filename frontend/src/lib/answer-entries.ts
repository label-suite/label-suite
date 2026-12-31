/**
 * The entries of a stored answer and what makes two of them the same one (spec
 * 04-02 §差異比對). Comparing two answers and putting a ruling together both go
 * by it. Only the shape of the answer is looked at and never an output type's
 * name (Hard Rule 5).
 */

/** A piece of the text as it is stored; without a place it has its words alone. */
export interface AnswerMark {
  text: string;
  label?: string;
  start?: number;
  end?: number;
  /** Which text of a pair, from 0. */
  segment?: number;
  /** Which turn of a dialogue, from 1. */
  utterance?: number;
}

/** One relation as it is stored. */
export interface AnswerRelation {
  subject: AnswerMark;
  relation: AnswerMark;
  object: AnswerMark;
  type?: string;
}

/** The five shapes of an answer. */
export type AnswerValue =
  | { paths: string[][] }
  | { scores: { dimension: string; value: number }[] }
  | { spans: (AnswerMark & { label: string })[] }
  | { triples: AnswerRelation[] }
  | { text: string };

/** What tells where a mark is: its position, or its words when it has none. */
function placeKey({ segment, utterance, start, end, text }: AnswerMark): unknown[] {
  const where = [segment ?? null, utterance ?? null];
  return start === undefined ? [...where, text] : [...where, start, end];
}

function relationKey({ subject, relation, object, type }: AnswerRelation): unknown[] {
  return [placeKey(subject), placeKey(relation), type ?? null, placeKey(object)];
}

/** The position of a mark, as one string; null when it has none. */
export function positionKey(mark: AnswerMark): string | null {
  return mark.start === undefined ? null : JSON.stringify(placeKey(mark));
}

/**
 * The entries of an answer by what makes two of them the same one, in their
 * order. A text has none. Every key begins with `[`.
 */
export function entriesOf(value: AnswerValue | null): Map<string, unknown> {
  const keyed = (): [unknown, unknown][] => {
    if (value === null || "text" in value) return [];
    if ("paths" in value) return value.paths.map((path) => [path, path]);
    if ("scores" in value) return value.scores.map((score) => [[score.dimension], score]);
    if ("spans" in value) return value.spans.map((span) => [[placeKey(span), span.label], span]);
    return value.triples.map((triple) => [relationKey(triple), triple]);
  };
  return new Map(keyed().map(([key, entry]) => [JSON.stringify(key), entry]));
}
