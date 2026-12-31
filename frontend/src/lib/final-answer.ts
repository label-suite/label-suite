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
 * - What a project leader makes of an item nobody took a side of is two more
 *   choices (final-exceptions E2): an item that is left out is on neither side,
 *   and an answer he wrote takes the place of the whole output type. A relation
 *   he wrote uses an entity with both ends, by its place or, of an entity
 *   without one, by its words. An output type that was left out as a whole has
 *   no answer and follows nothing.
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

/** The same, or what else a project leader makes of an item. */
export type ItemChoice = RulingChoice | "custom" | "exclude";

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
  /** The project leader wrote it. */
  isCustom?: boolean;
  /** It was left out as a whole. */
  isLeftOut?: boolean;
}

/** An item with its number and what was chosen. */
interface Chosen {
  number: number;
  item: DisputedItem;
  /** The side that was taken; null while the item is open, and of one that was left out. */
  side: DisputeSide | null;
  isExcluded: boolean;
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

function wholeOf(submitted: AnsweredOutput, { number, side, isExcluded }: Chosen): Taken {
  const nothing = { ...submitted, held: [], open: [] };
  if (isExcluded) {
    const none = { value: null, bypassed: false, isOpen: false, isUnknown: false };
    return { ...nothing, ...none, isLeftOut: true };
  }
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

/** What the project leader wrote; nobody disputes any of it. */
function customOf(written: AnsweredOutput): Taken {
  const held = [...entriesOf(written.value).values()].map((entry) => ({
    ...{ entry, ends: NO_ENDS, item: null, isOpen: false },
  }));
  return { ...written, held, open: [], isOpen: false, isUnknown: false, isCustom: true };
}

/** The one entry a side has, under its key; null when it has none. */
function entryOf(side: DisputeSide, number: number, isOpen: boolean): [string, Held] | null {
  const [found] = entriesOf(side.value);
  if (found === undefined) return null;
  const ends = endsOf(side.relationUses).get(0) ?? NO_ENDS;
  return [found[0], { entry: found[1], ends, item: number, isOpen }];
}

/** The value those entries make; null when it has to have one and there is none. */
function valueOf(submitted: AnswerValue | null, chosen: readonly Chosen[], held: readonly Held[]) {
  const like =
    submitted ?? chosen.find(({ item }) => item.reviewer.value)?.item.reviewer.value ?? null;
  if (chosen.length === 0 || like === null) return submitted;
  // Scores are at least one: without any dimension left there is no answer.
  if ("scores" in like && held.length === 0) return null;
  return valueWith(
    like,
    held.map(({ entry }) => entry),
  );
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
  let hasOpen = false;
  for (const { number, item, side, isExcluded } of chosen) {
    const isOpen = side === null && !isExcluded;
    const annotators = entryOf(item.annotator, number, isOpen);
    const reviewers = entryOf(item.reviewer, number, isOpen);
    const both = [annotators, reviewers].filter((each) => each !== null);
    // Until somebody decides the answer is what it was.
    const taken = isExcluded ? null : side === item.reviewer ? reviewers : annotators;
    if (taken !== null) left.set(...taken);
    else for (const [key] of both) left.delete(key);
    if (isOpen) open.push(...both.map(([, { entry }]) => entry));
    hasOpen ||= isOpen;
  }
  const held = [...left.values()];
  const value = valueOf(submitted.value, chosen, held);
  return { ...submitted, value, held, open, isOpen: hasOpen, isUnknown: false };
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

/** Tells which entities an end of a relation connects to. */
export interface Connector {
  /** The types of those entities, null for one without a type; none when it connects to nothing. */
  typesOf: (end: AnswerMark) => ReadonlySet<string | null>;
}

const wordsKey = (text: string, utterance?: number) => JSON.stringify([text, utterance ?? null]);

/**
 * Some entities, for the relations of a whole answer. An end connects to one
 * that has its place; one without a place is known by its words, and by its turn
 * when it names one (`Connectable` in the platform's `custom_answer.py`).
 */
export function connector(entities: readonly AnswerMark[]): Connector {
  const known = new Map<string, Set<string | null>>();
  for (const each of entities) {
    const key = positionKey(each) ?? wordsKey(each.text, each.utterance);
    known.set(key, (known.get(key) ?? new Set()).add(each.label ?? null));
  }
  return {
    typesOf: (end) => {
      const at = [positionKey(end), wordsKey(end.text), wordsKey(end.text, end.utterance)];
      return new Set(at.flatMap((key) => (key === null ? [] : [...(known.get(key) ?? [])])));
    },
  };
}

/** Says of a relation whether an entity it uses is not there any more. */
function goneFrom(entities: Taken, isCustom: boolean): (held: Held) => boolean {
  const marks = [...entities.held.map(({ entry }) => entry), ...entities.open];
  if (isCustom) {
    const { typesOf } = connector(marks as AnswerMark[]);
    return ({ entry }) => {
      const { subject, object } = entry as AnswerRelation;
      return [subject, object].some((end) => typesOf(end).size === 0);
    };
  }
  const there = new Set(positionsOf(marks));
  return ({ entry, ends, isOpen }) => {
    const relation = entry as AnswerRelation;
    return !isOpen && positionsOf(ends.map((end) => relation[end])).some((at) => !there.has(at));
  };
}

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
  if (entities === undefined || entities.isUnknown || own.isLeftOut === true) return asItIs;
  if (entities.bypassed) {
    const output = { outputType, value: null, bypassed: true };
    return { output, left: [], isBypassed: own.isUnknown || !bypassed };
  }
  if (own.isUnknown || value === null) return asItIs;
  const gone = new Set(own.held.filter(goneFrom(entities, own.isCustom === true)));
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
 * @param custom The answers a project leader wrote; every item of such an output
 *   type has the choice `custom`.
 */
export function finalAnswer(
  answer: readonly AnsweredOutput[],
  disputes: Disputes,
  choices: readonly (ItemChoice | null)[],
  outputTypes: readonly RuledOutputType[],
  custom: readonly AnsweredOutput[] = [],
): FinalAnswer {
  const chosen = disputes.items.map((item, number): Chosen => {
    const choice = choices[number] ?? "neither";
    const side = choice === "annotator" || choice === "reviewer" ? item[choice] : null;
    return { number, item, side, isExcluded: choice === "exclude" };
  });
  const taken = new Map<string, Taken>();
  for (const { key } of outputTypes) {
    const found = answer.find(({ outputType }) => outputType === key);
    if (found === undefined) continue;
    const { value, bypassed } = found;
    const submitted = { outputType: key, value, bypassed };
    const written = custom.find(({ outputType }) => outputType === key);
    if (written !== undefined) {
      taken.set(key, customOf(written));
      continue;
    }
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
