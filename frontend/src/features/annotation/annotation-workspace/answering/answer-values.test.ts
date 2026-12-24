/**
 * The values the controls hold and the five shapes of the dictionary
 * (data-table-dictionary §annotation_record 「answer_payload 的結構」): one can
 * be made of the other without a loss.
 */
import { describe, expect, it } from "vitest";

import checkList from "../../../../../../backend/tests/contracts/answer_check_cases.json";
import caseList from "../../../../../../backend/tests/contracts/answer_value_cases.json";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";

import { answerItem } from "./answer-blocks";
import {
  emptyValue,
  fromStored,
  placedSpans,
  relationKey,
  toStored,
  withPlaced,
  type AnswerContext,
  type AnswerKind,
  type AnswerValue,
  type StoredRelation,
  type StoredValue,
} from "./answer-values";

const context: AnswerContext = {
  texts: ["😀台積電今天天氣很好"],
  places: "text",
  nodes: [
    { id: "emotion", path: ["emotion"] },
    { id: "joy", path: ["emotion", "joy"] },
  ],
  dimensions: ["流暢度", "忠實度"],
  entities: [],
};
const pair: AnswerContext = { ...context, texts: ["第一段", "👍🏽第二段"], places: "segment" };
const at = (start: number, end: number, segment: number | null = null) => ({ segment, start, end });

describe("控制項的值與五種形狀互換", () => {
  const cases: [string, AnswerValue, unknown, AnswerContext?][] = [
    [
      "a label as a path of one step",
      { kind: "choice", label: "positive" },
      { paths: [["positive"]] },
    ],
    [
      "each node as its whole path, in the order chosen",
      { kind: "tree", selected: ["joy", "emotion"] },
      { paths: [["emotion", "joy"], ["emotion"]] },
    ],
    [
      "a score for each dimension that has one, as it is",
      { kind: "scores", values: [3.4, null] },
      { scores: [{ dimension: "流暢度", value: 3.4 }] },
    ],
    [
      "a span with its text, counted in characters",
      { kind: "spans", spans: [{ ...at(1, 4), label: "ORG" }] },
      { spans: [{ label: "ORG", text: "台積電", start: 1, end: 4 }] },
    ],
    [
      "a span of a pair with its segment",
      { kind: "spans", spans: [{ ...at(2, 5, 1), label: "ORG" }] },
      { spans: [{ label: "ORG", text: "第二段", start: 2, end: 5, segment: 1 }] },
      pair,
    ],
    ["a text as it was typed", { kind: "text", text: " 很好\n" }, { text: " 很好\n" }],
    [
      "a triple with its places and its type",
      {
        kind: "triples",
        triples: [
          {
            e1: { text: "台積電", position: at(1, 4) },
            rel: { text: "今天", position: null },
            e2: { text: "天氣", position: at(6, 8) },
            type: "at",
          },
        ],
      },
      {
        triples: [
          {
            subject: { text: "台積電", start: 1, end: 4 },
            relation: { text: "今天" },
            object: { text: "天氣", start: 6, end: 8 },
            type: "at",
          },
        ],
      },
    ],
  ];

  it.each(cases)("writes %s, and reads it back unchanged", (_name, value, stored, of = context) => {
    expect(toStored(value, of)).toEqual(stored);
    // What comes back says besides which words were stored.
    expect(fromStored(value.kind, toStored(value, of), of)).toMatchObject(value);
  });

  it("沒有的位置不放鍵: neither an offset, a segment nor a type that is not there", () => {
    const part = (text: string) => ({ text, position: null });
    const value: AnswerValue = {
      kind: "triples",
      triples: [{ e1: part("左心耳"), rel: part("位於"), e2: part("左心房"), type: null }],
    };

    // toStrictEqual tells a key without a value from one that is not there.
    expect(toStored(value, pair)).toStrictEqual({
      triples: [
        { subject: { text: "左心耳" }, relation: { text: "位於" }, object: { text: "左心房" } },
      ],
    });
  });

  it("copies an entity's type onto the end that is that entity, by its place and not its words", () => {
    const entities = [{ ...at(1, 4), label: "ORG" }];
    const stored = toStored(
      {
        kind: "triples",
        triples: [
          {
            e1: { text: "台積電", position: at(1, 4) },
            rel: { text: "今天", position: at(1, 4) },
            e2: { text: "台積電", position: null },
            type: null,
          },
        ],
      },
      { ...context, entities },
    );

    expect(stored).toStrictEqual({
      triples: [
        {
          subject: { text: "台積電", label: "ORG", start: 1, end: 4 },
          relation: { text: "台積電", start: 1, end: 4 },
          object: { text: "台積電" },
        },
      ],
    });
  });

  it.each(["choice", "tree", "scores", "spans", "triples", "text"] as const)(
    "has nothing to store for %s before it is answered, and starts empty from nothing",
    (kind) => {
      const empty = emptyValue(kind, context);

      expect(toStored(empty, context)).toBeNull();
      expect(fromStored(kind, null, context)).toEqual(empty);
    },
  );

  it("starts empty from a stored value of another shape", () => {
    expect(fromStored("spans", { text: "x" }, context)).toEqual({ kind: "spans", spans: [] });
  });
});

/** One output of a stored answer, as the platform's case list has it. */
interface StoredOutput {
  kind: string;
  value: StoredValue | null;
}

/** The kind of value each output type of the list holds. */
const KINDS: Readonly<Record<string, AnswerKind>> = {
  single_label: "choice",
  multi_label: "tree",
  single_dimension: "scores",
  multi_dimension: "scores",
  sequence_tagging: "spans",
  entity_recognition: "spans",
  relation_identification: "triples",
  free_text: "text",
};

/** Every value of the platform's legal answers. */
const LEGAL = caseList.payloads
  .filter(({ problems }) => problems.length === 0)
  .flatMap(({ name, payload }) =>
    (payload as unknown as { outputs: StoredOutput[] }).outputs.map(
      ({ kind, value }) => [`${name}: ${kind}`, kind, value] as const,
    ),
  );

/** The settings order the scores, which are told apart by their dimension. */
function inAnyOrder(stored: StoredValue | null): StoredValue | null {
  if (stored === null || !("scores" in stored)) return stored;
  const byName = [...stored.scores].sort((a, b) => a.dimension.localeCompare(b.dimension));
  return { scores: byName };
}

describe("存下的答案讀進來再存回去", () => {
  it("has the platform's legal answers of every output type to compare", () => {
    expect(LEGAL.length).toBeGreaterThan(30);
    expect(new Set(LEGAL.map(([, kind]) => kind))).toEqual(new Set(Object.keys(KINDS)));
  });

  it.each(LEGAL)("%s loses nothing", (_name, output, stored) => {
    const kind = KINDS[output];
    if (kind === undefined) throw new Error(`no kind for ${output}`);
    const paths = stored !== null && "paths" in stored ? stored.paths : [];
    const scores = stored !== null && "scores" in stored ? stored.scores : [];
    // The settings of the run the answer belongs to; the list has no source text.
    const of: AnswerContext = {
      texts: [],
      places: "text",
      nodes: paths.map((path) => ({ id: path.at(-1) ?? "", path })),
      dimensions: scores.map(({ dimension }) => dimension),
      entities: [],
    };

    const back = toStored(fromStored(kind, stored, of), of);

    expect(inAnyOrder(back)).toStrictEqual(inAnyOrder(stored));
  });

  it("goes by the place and not by the stored words when the two differ", () => {
    const value = fromStored(
      "spans",
      { spans: [{ label: "ORG", text: "別的字", start: 1, end: 4 }] },
      context,
    );

    expect(toStored(value, context)).toEqual({
      spans: [{ label: "ORG", text: "台積電", start: 1, end: 4 }],
    });
  });

  it("keeps an entity without a place beside the ones that can be drawn", () => {
    const value = fromStored(
      "spans",
      {
        spans: [
          { label: "a", text: "x" },
          { label: "ORG", text: "台積電", start: 1, end: 4 },
        ],
      },
      context,
    );
    if (value.kind !== "spans") throw new Error("no spans");

    expect(placedSpans(value)).toMatchObject([{ label: "ORG", start: 1, end: 4 }]);
    const changed = withPlaced(value, []);
    expect(toStored(changed, context)).toEqual({ spans: [{ label: "a", text: "x" }] });
  });
});

describe("對話串的作答", () => {
  const talk: AnswerContext = {
    ...context,
    texts: ["今天天氣很好", "😀台積電", ""],
    places: "utterance",
  };
  const stored = {
    spans: [
      { label: "ORG", text: "台積電", start: 1, end: 4, utterance: 2 },
      { label: "LOC", text: "台北", utterance: 3 },
      { label: "LOC", text: "高雄" },
      { label: "TIME", text: "今天", start: 0, end: 2, utterance: 1 },
    ],
  };
  const read = () => {
    const value = fromStored("spans", stored, talk);
    if (value.kind !== "spans") throw new Error("no spans");
    return value;
  };

  it("takes a turn for a text of its own, from 0, and writes it back from 1", () => {
    const value = read();

    expect(placedSpans(value)).toMatchObject([at(1, 4, 1), at(0, 2, 0)]);
    expect(placedSpans(value).every((span) => span.utterance === undefined)).toBe(true);
    expect(toStored(value, talk)).toStrictEqual(stored);
  });

  it("writes what is marked here with the words of its own turn", () => {
    const value: AnswerValue = { kind: "spans", spans: [{ ...at(1, 4, 1), label: "ORG" }] };

    expect(toStored(value, talk)).toStrictEqual({
      spans: [{ label: "ORG", text: "台積電", start: 1, end: 4, utterance: 2 }],
    });
  });

  it("goes by the place in the turn and not by the stored words", () => {
    const other = { spans: [{ label: "ORG", text: "別的字", start: 1, end: 4, utterance: 2 }] };

    expect(toStored(fromStored("spans", other, talk), talk)).toEqual({
      spans: [{ label: "ORG", text: "台積電", start: 1, end: 4, utterance: 2 }],
    });
  });

  it("標了又刪掉不算有變更: what has no place stays where it was in the list", () => {
    const value = read();
    const marks = placedSpans(value);
    const marked = withPlaced(value, [...marks, { ...at(2, 4, 0), label: "LOC" }]);
    if (marked.kind !== "spans") throw new Error("no spans");

    expect(toStored(withPlaced(marked, marks), talk)).toStrictEqual(stored);
    expect(toStored(withPlaced(value, marks.slice(1)), talk)).toStrictEqual({
      spans: stored.spans.slice(1),
    });
    expect(toStored(withPlaced(value, marks.slice(0, 1)), talk)).toStrictEqual({
      spans: stored.spans.slice(0, 3),
    });
  });

  it("keeps every part of a relation in its own turn, with or without a place", () => {
    const relation = {
      triples: [
        {
          subject: { text: "台積電", label: "ORG", start: 1, end: 4, utterance: 2 },
          relation: { text: "天氣", start: 2, end: 4, utterance: 1 },
          object: { text: "台北", utterance: 3 },
        },
      ],
    };

    expect(toStored(fromStored("triples", relation, talk), talk)).toStrictEqual(relation);
  });

  it("keeps the turn of an answer to a dialogue that has no text any more to mark", () => {
    const none: AnswerContext = { ...talk, texts: [] };

    expect(toStored(fromStored("spans", stored, none), none)).toStrictEqual(stored);
  });

  const items = checkList.dialogueItems as Record<string, { fields: ItemFieldData[] }>;
  const answers = checkList.dialogueCases
    .filter(({ errors }) => errors.submission.length === 0)
    .flatMap(({ name, item, outputs }) =>
      (outputs as unknown as { outputType: string; value: StoredValue | null }[]).map(
        ({ outputType, value }) => ({
          name: `${name}: ${outputType}`,
          item: answerItem(items[item]?.fields ?? [], item.includes("pair") ? ["", ""] : []),
          value,
        }),
      ),
    );

  it.each(answers)("$name reads back and is stored the same", ({ item, value }) => {
    const texts = item.texts;
    const of: AnswerContext = { ...context, texts, places: item.places };
    const kind: AnswerKind =
      value !== null && "triples" in value
        ? "triples"
        : value !== null && "paths" in value
          ? "choice"
          : "spans";

    expect(toStored(fromStored(kind, value, of), of)).toStrictEqual(value);
  });

  it("has such answers", () => {
    expect(answers.length).toBeGreaterThan(10);
  });

  it.each(caseList.sameEntry.filter(({ presentation }) => presentation === "relations"))(
    "$name: the same one or not",
    ({ first, second, same }) => {
      const keyOf = (relation: unknown) => {
        const value = fromStored("triples", { triples: [relation as StoredRelation] }, talk);
        const [triple] = value.kind === "triples" ? value.triples : [];
        return triple && relationKey(triple);
      };

      expect(keyOf(first) === keyOf(second)).toBe(same);
    },
  );
});

describe("兩筆三元組是不是同一筆", () => {
  const part = (text: string, position: ReturnType<typeof at> | null = null) => ({
    text,
    position,
  });
  const base = { e1: part("a", at(0, 1)), rel: part("r"), e2: part("c", at(5, 6)), type: null };

  it("tells the same words of two utterances apart", () => {
    const said = (utterance: number) => ({ ...base, e1: { ...part("a"), utterance } });

    expect(relationKey(said(1))).not.toBe(relationKey(said(2)));
  });

  it("compares the places, or the words where there is no place, and the type", () => {
    expect(relationKey({ ...base, e1: part("其他字", at(0, 1)) })).toBe(relationKey(base));
    expect(relationKey({ ...base, rel: part("s") })).not.toBe(relationKey(base));
    expect(relationKey({ ...base, e1: part("a") })).not.toBe(relationKey(base));
    expect(relationKey({ ...base, e1: part("a", at(0, 1, 1)) })).not.toBe(relationKey(base));
    expect(relationKey({ ...base, type: "t" })).not.toBe(relationKey(base));
    expect(relationKey({ ...base, e1: base.e2, e2: base.e1 })).not.toBe(relationKey(base));
  });
});
