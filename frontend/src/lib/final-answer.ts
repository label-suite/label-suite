/**
 * What the choices of a ruling end with, before anything is sent (spec 04-02
 * §仲裁版面 第 4、19、22 條; annotation-arbitration D5): which of them do not fit
 * together, which relations leave with an entity, and the answer. It is the same
 * rule as the platform's `final_answer.py`, worked out from what the platform
 * gives, and both run one list of cases
 * (`backend/tests/contracts/final_answer_cases.json`).
 *
 * - Every output type begins with the annotator's answer. His side of an item
 *   changes nothing, the reviewer's takes its place, and what is not there is
 *   taken away.
 * - Relations come last: one leaves when an entity it uses is not there any
 *   more. An entity is still there when any has its place, and while an item is
 *   open both of its places count as there. What a relation uses is told by the
 *   platform and never guessed: what a reviewer marked before he could not
 *   decide is not to be seen here.
 * - When the entities are 「無法判定」 the relations are, too.
 *
 * Only shapes and settings are looked at, never an output type's name (Hard
 * Rule 5).
 */
import {
  entriesOf,
  positionKey,
  type AnswerMark,
  type AnswerRelation,
  type AnswerValue,
} from "./answer-entries";

/** Whose side of an item is taken; neither leaves it to the project leader. */
export type RulingChoice = "annotator" | "reviewer" | "neither";

/** Which ends of one relation use an entity of the answer it is from. */
export interface RelationUse {
  /** Which relation of the value it comes with, from 0. */
  index: number;
  ends: readonly ("subject" | "object")[];
}

/** What one of the two has for an item. */
export interface DisputeSide {
  kind: "value" | "absent" | "undecidable";
  /** The item alone, or the whole answer; null unless there is a value. */
  value: AnswerValue | null;
  relationUses: readonly RelationUse[];
}

/** One item in dispute. */
export interface DisputedItem {
  outputType: string;
  /** Its values are the whole answer to the output type. */
  isWhole: boolean;
  annotator: DisputeSide;
  reviewer: DisputeSide;
}

/** Everything that is in dispute. */
export interface Disputes {
  items: readonly DisputedItem[];
  /** The relations nobody disputes that use an entity, counted in the answer. */
  agreedRelations: readonly { outputType: string; relationUses: readonly RelationUse[] }[];
}

/** What the settings ask of the answer to one output type, as far as a ruling goes by it. */
export interface RuledOutputType {
  key: string;
  /** The output type its relations take their entities from; null for none. */
  entitySource: string | null;
  /** Its ranges may share characters. */
  mayOverlap: boolean;
  /** The most entries; 0 for any number. */
  maxEntries: number;
}

/** The answer to one output type. */
export interface AnsweredOutput {
  outputType: string;
  /** Null when it is 「無法判定」. */
  value: AnswerValue | null;
  bypassed: boolean;
}

/** An item whose choice does not fit together with another. */
export interface Misfit {
  /** Which item, from 0. */
  item: number;
  /** Two ranges share characters, or there are more labels than allowed. */
  code: "overlap" | "too_many";
}

/** What the choices end with. */
export interface FinalAnswer {
  /**
   * The answer, in the settings' order; null while an item is open or the
   * choices do not fit. Why one is 「無法判定」 is not said: the platform does not
   * give the reviewer's reason for his own.
   */
  outputs: AnsweredOutput[] | null;
  misfits: Misfit[];
  /** The relations that leave with an entity, each alone in the shape of an answer. */
  leaving: { outputType: string; relation: { triples: AnswerRelation[] } }[];
  /** What becomes 「無法判定」, and the output type whose entities are. */
  undecidableWith: { outputType: string; source: string }[];
}

/** An entry that is held. */
interface Held {
  entry: unknown;
  /** Of a relation, the ends that use an entity. */
  ends: RelationUse["ends"];
  /** Which item it is of; null when nobody disputes it. */
  item: number | null;
  isOpen: boolean;
}

/** What was taken for one output type, before it follows another. */
interface Taken extends AnsweredOutput {
  held: Held[];
  /** The entries of both sides of every open item. */
  open: unknown[];
  isOpen: boolean;
  /** The whole output type is open. */
  isUnknown: boolean;
}

/** An item with its number and what was chosen. */
interface Chosen {
  number: number;
  item: DisputedItem;
  /** The side that was taken; null while the item is open. */
  side: DisputeSide | null;
}

const NO_ENDS: RelationUse["ends"] = [];
const endsOf = (uses: readonly RelationUse[]) =>
  new Map(uses.map(({ index, ends }) => [index, ends]));

/** The value of the same shape with these entries. */
function valueWith(like: AnswerValue, entries: readonly unknown[]): AnswerValue {
  const [shape = "text"] = Object.keys(like);
  // The entries are those of values of this very shape.
  return { [shape]: [...entries] } as unknown as AnswerValue;
}

function wholeOf(submitted: AnsweredOutput, { number, side }: Chosen): Taken {
  const nothing = { ...submitted, held: [], open: [] };
  if (side === null) return { ...nothing, isOpen: true, isUnknown: true };
  const ends = endsOf(side.relationUses);
  const held = [...entriesOf(side.value).values()].map((entry, index) => ({
    entry,
    ends: ends.get(index) ?? NO_ENDS,
    item: number,
    isOpen: false,
  }));
  const bypassed = side.kind === "undecidable";
  return { ...nothing, value: side.value, bypassed, held, isOpen: false, isUnknown: false };
}

/** The one entry a side has, under its key; null when it has none. */
function entryOf(side: DisputeSide, number: number, isOpen: boolean): [string, Held] | null {
  const [found] = entriesOf(side.value);
  if (found === undefined) return null;
  const ends = endsOf(side.relationUses).get(0) ?? NO_ENDS;
  return [found[0], { entry: found[1], ends, item: number, isOpen }];
}

function entriesTaken(
  submitted: AnsweredOutput,
  agreed: readonly RelationUse[],
  chosen: readonly Chosen[],
): Taken {
  const ends = endsOf(agreed);
  const left = new Map(
    [...entriesOf(submitted.value)].map(([key, entry], index): [string, Held] => [
      key,
      { entry, ends: ends.get(index) ?? NO_ENDS, item: null, isOpen: false },
    ]),
  );
  const open: unknown[] = [];
  for (const { number, item, side } of chosen) {
    const isOpen = side === null;
    const annotators = entryOf(item.annotator, number, isOpen);
    const reviewers = entryOf(item.reviewer, number, isOpen);
    // Until somebody decides the answer is what it was.
    const taken = side === item.reviewer ? reviewers : annotators;
    if (taken !== null) left.set(...taken);
    else if (reviewers !== null) left.delete(reviewers[0]);
    else if (annotators !== null) left.delete(annotators[0]);
    if (isOpen) open.push(...[annotators, reviewers].flatMap((each) => each?.[1].entry ?? []));
  }
  const held = [...left.values()];
  const like =
    submitted.value ?? chosen.find(({ item }) => item.reviewer.value)?.item.reviewer.value;
  const value =
    chosen.length === 0 || like == null
      ? submitted.value
      : valueWith(
          like,
          held.map(({ entry }) => entry),
        );
  const isOpen = chosen.some(({ side }) => side === null);
  return { ...submitted, value, held, open, isOpen, isUnknown: false };
}

/** The items of an output type that share characters with another range. */
function overlapping(held: readonly Held[]): (number | null)[] {
  const spans = held.flatMap(({ entry, item }) => {
    const { start, end, segment, utterance } = entry as AnswerMark;
    return start === undefined || end === undefined
      ? []
      : [{ where: utterance ?? segment ?? 0, start, end, item }];
  });
  spans.sort((a, b) => a.where - b.where || a.start - b.start);
  const found: (number | null)[] = [];
  let furthest = spans[0];
  for (const span of spans.slice(1)) {
    if (furthest === undefined || span.where !== furthest.where) {
      furthest = span;
      continue;
    }
    if (span.start < furthest.end) found.push(furthest.item, span.item);
    if (span.end > furthest.end) furthest = span;
  }
  return found;
}

function misfitsOf({ value, held, isUnknown }: Taken, rules: RuledOutputType): Misfit[] {
  const settled = held.filter(({ isOpen }) => !isOpen);
  const items = settled.flatMap(({ item }) => item ?? []);
  if (isUnknown || items.length === 0) return [];
  const found: Misfit[] = [];
  if (value !== null && "spans" in value && !rules.mayOverlap) {
    const both = new Set(overlapping(settled).flatMap((item) => item ?? []));
    found.push(...[...both].map((item): Misfit => ({ item, code: "overlap" })));
  }
  if (rules.maxEntries > 0 && settled.length > rules.maxEntries) {
    found.push(...items.map((item): Misfit => ({ item, code: "too_many" })));
  }
  return found;
}

const positionsOf = (marks: readonly unknown[]) =>
  marks.flatMap((mark) => positionKey(mark as AnswerMark) ?? []);

/** An output type after it followed the one its entities come from. */
interface Followed {
  output: AnsweredOutput;
  left: AnswerRelation[];
  /** It is 「無法判定」 because its entities are. */
  isBypassed: boolean;
}

function follow(own: Taken, entities: Taken | undefined): Followed {
  const { outputType, value, bypassed } = own;
  const asItIs = { output: { outputType, value, bypassed }, left: [], isBypassed: false };
  if (entities === undefined || entities.isUnknown) return asItIs;
  if (entities.bypassed) {
    const output = { outputType, value: null, bypassed: true };
    return { output, left: [], isBypassed: own.isUnknown || !bypassed };
  }
  if (own.isUnknown || value === null) return asItIs;
  const there = new Set(
    positionsOf([...entities.held.map(({ entry }) => entry), ...entities.open]),
  );
  const isGone = ({ entry, ends, isOpen }: Held) => {
    const relation = entry as AnswerRelation;
    return !isOpen && positionsOf(ends.map((end) => relation[end])).some((at) => !there.has(at));
  };
  const gone = new Set(own.held.filter(isGone));
  if (gone.size === 0) return asItIs;
  const kept = own.held.filter((held) => !gone.has(held)).map(({ entry }) => entry);
  return {
    output: { outputType, value: valueWith(value, kept), bypassed },
    left: [...gone].map(({ entry }) => entry as AnswerRelation),
    isBypassed: false,
  };
}

/**
 * What the choices end with, and what leaves because of them. What leaves is
 * told for whatever is chosen so far.
 *
 * @param answer What the annotator submitted, every output type of the task.
 * @param disputes What is in dispute.
 * @param choices What was chosen for each item, in their order; null while nothing is.
 * @param outputTypes What the settings ask, in the task's order.
 */
export function finalAnswer(
  answer: readonly AnsweredOutput[],
  disputes: Disputes,
  choices: readonly (RulingChoice | null)[],
  outputTypes: readonly RuledOutputType[],
): FinalAnswer {
  const chosen = disputes.items.map((item, number): Chosen => {
    const choice = choices[number] ?? "neither";
    return { number, item, side: choice === "neither" ? null : item[choice] };
  });
  const taken = new Map<string, Taken>();
  for (const { key } of outputTypes) {
    const found = answer.find(({ outputType }) => outputType === key);
    if (found === undefined) continue;
    const { value, bypassed } = found;
    const submitted = { outputType: key, value, bypassed };
    const own = chosen.filter(({ item }) => item.outputType === key);
    const agreed = disputes.agreedRelations.find(({ outputType }) => outputType === key);
    const whole = own.find(({ item }) => item.isWhole);
    taken.set(
      key,
      whole === undefined
        ? entriesTaken(submitted, agreed?.relationUses ?? [], own)
        : wholeOf(submitted, whole),
    );
  }
  const followed = outputTypes.flatMap(({ key, entitySource }) => {
    const own = taken.get(key);
    if (own === undefined) return [];
    return [{ source: entitySource, ...follow(own, taken.get(entitySource ?? "")) }];
  });
  const wholes = new Set(disputes.items.flatMap((each) => (each.isWhole ? each.outputType : [])));
  const misfits = outputTypes
    .flatMap((rules) => {
      const own = taken.get(rules.key);
      return own === undefined || wholes.has(rules.key) ? [] : misfitsOf(own, rules);
    })
    .sort((a, b) => a.item - b.item);
  const isOpen = [...taken.values()].some((each) => each.isOpen);
  return {
    outputs: isOpen || misfits.length > 0 ? null : followed.map(({ output }) => output),
    misfits,
    leaving: followed.flatMap(({ output: { outputType }, left }) =>
      left.map((relation) => ({ outputType, relation: { triples: [relation] } })),
    ),
    undecidableWith: followed.flatMap(({ output: { outputType }, source, isBypassed }) =>
      isBypassed && source !== null ? [{ outputType, source }] : [],
    ),
  };
}
