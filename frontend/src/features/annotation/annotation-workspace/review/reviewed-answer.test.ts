/**
 * The answer under review as what the correction starts from (spec
 * review-decisions 「修正用標記員的同一組控制項」).
 */
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { answerItem } from "../answering/answer-blocks";
import {
  ENTITY,
  FREE_TEXT,
  MULTI,
  RELATION,
  SCORES,
  SINGLE,
  dialogue,
  input,
} from "../answering/answering-fixtures.test-helper";
import { useItemAnswer, type OutputAnswer } from "../answering/use-item-answer";
import { sentAnswer } from "../submission/sent-answer";
import { formOf, isSameAnswer } from "./answer-diff";
import { mergedCorrection, startOfCorrection } from "./reviewed-answer";
import { reviewed } from "./review-unit-data.test-helper";

const ITEM = answerItem([input("text", "台積電在台北設廠")], []);
const ORG = { label: "ORG", text: "台積電", start: 0, end: 3 };
const TRIPLE = {
  subject: { text: "台積電", start: 0, end: 3, label: "ORG" },
  relation: { text: "在", start: 3, end: 4 },
  object: { text: "台北" },
  type: "causes",
};

const kindOf = (answers: readonly OutputAnswer[], key: string) =>
  answers.find((each) => each.key === key);

describe("起始值", () => {
  it("every shape starts with what was submitted, and sent again it is the same answer", () => {
    const outputs = [SINGLE, MULTI, SCORES, ENTITY, RELATION, FREE_TEXT];
    const given = [
      reviewed(SINGLE, { paths: [["negative"]] }),
      reviewed(MULTI, { paths: [["emotion", "joy"]] }),
      reviewed(SCORES, {
        scores: [
          { dimension: "流暢度", value: 4 },
          { dimension: "忠實度", value: 3 },
        ],
      }),
      reviewed(ENTITY, { spans: [ORG, { label: "PER", text: "魏哲家" }] }),
      reviewed(RELATION, { triples: [TRIPLE] }),
      reviewed(FREE_TEXT, { text: "一段\n兩行" }),
    ];
    const started = startOfCorrection(outputs, ITEM, given);
    const sent = sentAnswer(started, outputs, ITEM);

    outputs.forEach((output, index) => {
      const [before, after] = [given[index], sent[index]];
      if (before === undefined || after === undefined) throw new Error("one answer per output");
      expect(isSameAnswer(before, after, formOf(output))).toBe(true);
    });
    expect(started.every(({ prefilled }) => !prefilled)).toBe(true);
  });

  it("in a dialogue the turn stays with each entity, also with one that has no place", () => {
    const item = answerItem([dialogue("chat", ["甲說台積電", "乙說台積電"])], []);
    const given = reviewed(ENTITY, {
      spans: [
        { label: "ORG", text: "台積電", start: 2, end: 5, utterance: 2 },
        { label: "ORG", text: "火星", utterance: 1 },
      ],
    });
    const [sent] = sentAnswer(startOfCorrection([ENTITY], item, [given]), [ENTITY], item);

    expect(sent?.value).toEqual(given.value);
  });
});

describe("取消無法判定回到受審的答案", () => {
  function correction(given: ReturnType<typeof reviewed>) {
    return renderHook(() => {
      const [held, setHeld] = useState<readonly OutputAnswer[]>(() =>
        startOfCorrection([SINGLE], ITEM, [given]),
      );
      return useItemAnswer(held, setHeld);
    });
  }

  it("the annotator's own label comes back, not the prefill", () => {
    const { result } = correction(reviewed(SINGLE, { paths: [["negative"]] }));
    act(() => {
      result.current.bypass(SINGLE.key, true);
    });
    expect(kindOf(result.current.outputs, SINGLE.key)?.value).toEqual({
      kind: "choice",
      label: null,
    });
    act(() => {
      result.current.bypass(SINGLE.key, false);
    });
    expect(kindOf(result.current.outputs, SINGLE.key)?.value).toEqual({
      kind: "choice",
      label: "negative",
    });
  });

  it("one that was submitted as bypassed begins with nothing", () => {
    const { result } = correction(reviewed(SINGLE, null, { bypassed: true, bypassReason: "太短" }));
    expect(kindOf(result.current.outputs, SINGLE.key)).toMatchObject({
      bypassed: true,
      bypassReason: "太短",
    });
    act(() => {
      result.current.bypass(SINGLE.key, false);
    });
    expect(kindOf(result.current.outputs, SINGLE.key)).toMatchObject({
      bypassed: false,
      value: { kind: "choice", label: null },
    });
  });
});

describe("換回來時留下哪些修正", () => {
  const outputs = [ENTITY, RELATION, SINGLE];
  const start = (label: string, spans = [ORG]) =>
    startOfCorrection(outputs, ITEM, [
      reviewed(ENTITY, { spans }),
      reviewed(RELATION, { triples: [TRIPLE] }),
      reviewed(SINGLE, { paths: [[label]] }),
    ]);

  it("keeps the ones whose answer is the same and takes the new answer for the others", () => {
    const kept = start("negative").map((each) =>
      each.key === ENTITY.key ? each : { ...each, bypassReason: "改過" },
    );
    const merged = mergedCorrection(outputs, kept, start("positive"), new Set([SINGLE.key]));

    expect(merged.outputs.map(({ bypassReason }) => bypassReason)).toEqual(["", "改過", ""]);
    expect(merged.outputs[2]?.value).toEqual({ kind: "choice", label: "positive" });
    expect(merged.dropped).toEqual(new Set([SINGLE.key]));
  });

  it("relations that were withheld with the entities start over when the entities do", () => {
    const kept = start("negative").map((each) => {
      if (each.key === ENTITY.key) return { ...each, bypassed: true };
      return each.key === RELATION.key ? { ...each, withheld: true } : each;
    });
    const merged = mergedCorrection(outputs, kept, start("negative", []), new Set([ENTITY.key]));

    expect(merged.outputs[1]).toMatchObject({ withheld: false });
    expect(merged.dropped).toEqual(new Set([ENTITY.key, RELATION.key]));
  });

  it("relations stay withheld while the entities they come from stay bypassed", () => {
    const kept = start("negative").map((each) => {
      if (each.key === ENTITY.key) return { ...each, bypassed: true };
      return each.key === RELATION.key ? { ...each, withheld: true } : each;
    });
    const merged = mergedCorrection(outputs, kept, start("negative"), new Set([RELATION.key]));

    expect(merged.outputs[1]).toMatchObject({ withheld: true });
    expect(merged.dropped).toEqual(new Set([RELATION.key]));
  });
});
