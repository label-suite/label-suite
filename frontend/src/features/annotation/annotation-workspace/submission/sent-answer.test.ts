/**
 * The whole answer as it is sent and as it is compared with what is stored
 * (annotation-submission design D7, api-contract §一筆作答).
 */
import { describe, expect, it } from "vitest";

import { answerItem, type OutputType } from "../answering/answer-blocks";
import {
  EIGHT,
  ENTITY,
  FREE_TEXT,
  MULTI,
  RELATION,
  SCORES,
  SINGLE,
  input,
} from "../answering/answering-fixtures.test-helper";
import { prefilledAnswer, startsOf, storedAnswer } from "../answering/output-starts";
import type { OutputAnswer } from "../answering/use-item-answer";
import { checkSentAnswer } from "./check-sent-answer";
import { sentAnswer } from "./sent-answer";
import type { StoredOutput } from "./stored-answer";

const item = answerItem([input("text", "台積電董事長魏哲家")], []);
const unanswered = (outputType: string): StoredOutput => ({
  outputType,
  value: null,
  bypassed: false,
  bypassReason: "",
});
const blank = (outputs: readonly OutputType[]) => prefilledAnswer(startsOf(outputs, item, []));
/** The first output type's answer changed, the others not begun. */
function withFirst(outputs: readonly OutputType[], more: Partial<OutputAnswer>): StoredOutput[] {
  return sentAnswer(
    blank(outputs).map((each, index) => (index === 0 ? { ...each, ...more } : each)),
    outputs,
    item,
  );
}

describe("送出去的整筆作答", () => {
  it("has every output type in the settings' order, null where nothing is answered", () => {
    expect(sentAnswer(blank(EIGHT), EIGHT, item)).toEqual(EIGHT.map(({ key }) => unanswered(key)));
    expect(checkSentAnswer(sentAnswer(blank(EIGHT), EIGHT, item), EIGHT, item, "draft")).toEqual(
      [],
    );
  });

  it("leaves a score that is not given out, and keeps the others", () => {
    expect(withFirst([SCORES], { value: { kind: "scores", values: [null, 3] } })).toEqual([
      { ...unanswered(SCORES.key), value: { scores: [{ dimension: "忠實度", value: 3 }] } },
    ]);
  });

  it("gives the relations the type of the entity that is marked at an end's place", () => {
    const at = { segment: null, start: 0, end: 3 };
    const none = { text: "x", position: null };
    const answers = blank([ENTITY, RELATION]).map((each) => ({
      ...each,
      value:
        each.key === ENTITY.key
          ? { kind: "spans" as const, spans: [{ ...at, label: "ORG" }] }
          : {
              kind: "triples" as const,
              triples: [{ e1: { text: "台積電", position: at }, rel: none, e2: none, type: null }],
            },
    }));

    expect(sentAnswer(answers, [ENTITY, RELATION], item)[1]?.value).toEqual({
      triples: [
        {
          subject: { text: "台積電", label: "ORG", start: 0, end: 3 },
          relation: { text: "x" },
          object: { text: "x" },
        },
      ],
    });
  });

  it("連帶: the relations are bypassed with the entities' reason", () => {
    const [entities, relations] = blank([ENTITY, RELATION]);
    if (entities === undefined || relations === undefined) throw new Error("no answers");
    const answers = [
      { ...entities, bypassed: true, bypassReason: "沒有人名" },
      { ...relations, withheld: true },
    ];

    expect(sentAnswer(answers, [ENTITY, RELATION], item)).toEqual(
      [ENTITY, RELATION].map(({ key }) => ({
        ...unanswered(key),
        bypassed: true,
        bypassReason: "沒有人名",
      })),
    );
  });
});

describe("空的只有一種寫法", () => {
  it.each([
    [SINGLE, { paths: [] }],
    [ENTITY, { spans: [] }],
    [RELATION, { triples: [] }],
    [FREE_TEXT, { text: "" }],
  ] as [OutputType, StoredOutput["value"]][])(
    "a stored empty one of $key is not a change",
    (output, value) => {
      const stored = [{ ...unanswered(output.key), value }];
      const opened = storedAnswer([output], item, [], stored);

      expect(sentAnswer(opened, [output], item)).toEqual([unanswered(output.key)]);
    },
  );
});

describe("存著的作答打開後沒有動就不算改過", () => {
  it("is sent as it was stored", () => {
    const outputs = [ENTITY, RELATION, SINGLE, MULTI, SCORES, FREE_TEXT];
    const place = { text: "台積電", label: "ORG", start: 0, end: 3 };
    const stored: StoredOutput[] = [
      { ...unanswered(ENTITY.key), value: { spans: [place, { text: "別處", label: "PER" }] } },
      {
        ...unanswered(RELATION.key),
        value: {
          triples: [
            { subject: place, relation: { text: "雇用" }, object: { text: "他" }, type: "causes" },
          ],
        },
      },
      { ...unanswered(SINGLE.key), bypassed: true, bypassReason: "看不出來" },
      { ...unanswered(MULTI.key), value: { paths: [["emotion", "joy"]] } },
      { ...unanswered(SCORES.key), value: { scores: [{ dimension: "忠實度", value: 3.4 }] } },
      unanswered(FREE_TEXT.key),
    ];

    expect(sentAnswer(storedAnswer(outputs, item, [], stored), outputs, item)).toEqual(stored);
  });
});

it("writes tens of thousands of relations at once", () => {
  const text = "字".repeat(60_000);
  const long = answerItem([input("text", text)], []);
  const at = (start: number) => ({ segment: null, start, end: start + 1 });
  const word = (start: number) => ({ text: "字", position: at(start) });
  const [entities, relations] = blank([ENTITY, RELATION]);
  if (entities === undefined || relations === undefined) throw new Error("no answers");
  const count = 25_000;
  const each = Array.from({ length: count }, (_value, index) => 2 * index);
  const answers: OutputAnswer[] = [
    { ...entities, value: { kind: "spans", spans: each.map((i) => ({ ...at(i), label: "ORG" })) } },
    {
      ...relations,
      value: {
        kind: "triples",
        triples: each.map((i) => ({
          e1: word(i),
          rel: { text: "r", position: null },
          e2: word(2 * count - 2 - i),
          type: null,
        })),
      },
    },
  ];
  const begun = performance.now();
  const value = sentAnswer(answers, [ENTITY, RELATION], long)[1]?.value;

  expect(value).toMatchObject({ triples: { length: count } });
  expect(performance.now() - begun).toBeLessThan(2_000);
});

describe("一種改了，別種不重做", () => {
  const outputs = [ENTITY, RELATION, FREE_TEXT];
  const at = { segment: null, start: 0, end: 3 };
  const place = { text: "台積電", position: at };

  /** An answer with a relation of an entity, and what its text is by now. */
  function answersWith(text: string, base: readonly OutputAnswer[], label = "ORG"): OutputAnswer[] {
    return base.map((each): OutputAnswer => {
      if (each.key === FREE_TEXT.key) return { ...each, value: { kind: "text", text } };
      if (each.key !== ENTITY.key || label === "ORG") return each;
      return { ...each, value: { kind: "spans", spans: [{ ...at, label }] } };
    });
  }
  const base = blank(outputs).map((each): OutputAnswer => {
    if (each.key === ENTITY.key)
      return { ...each, value: { kind: "spans", spans: [{ ...at, label: "ORG" }] } };
    if (each.key !== RELATION.key) return each;
    return {
      ...each,
      value: { kind: "triples", triples: [{ e1: place, rel: place, e2: place, type: null }] },
    };
  });

  it("gives back the very same part for what was not changed", () => {
    const [entities, relations, text] = sentAnswer(answersWith("a", base), outputs, item);
    const after = sentAnswer(answersWith("b", base), outputs, item);

    expect(after[0]).toBe(entities);
    expect(after[1]).toBe(relations);
    expect(after[2]).not.toBe(text);
    expect(after[2]?.value).toEqual({ text: "b" });
  });

  it("writes the relations again when the entities they speak of have changed", () => {
    sentAnswer(answersWith("a", base), outputs, item);
    const after = sentAnswer(answersWith("a", base, "PER"), outputs, item);

    expect(after[1]?.value).toMatchObject({ triples: [{ subject: { label: "PER" } }] });
  });
});
