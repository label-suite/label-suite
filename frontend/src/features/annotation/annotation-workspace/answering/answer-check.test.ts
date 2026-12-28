/**
 * Whether an output type is answered and what is wrong with it (spec 04-02
 * §作答完整性與提交阻擋; annotation-answering 「每一塊說得出有沒有作答與哪裡不對」).
 */
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage, i18n } from "@/lib/i18n";

import { checkOutput, problemText, type CheckedOutput } from "./answer-check";
import type { AnswerSpan, AnswerValue } from "./answer-values";

const UNANSWERED = "這一項還沒作答，完成後才能送出";
const none = { text: "a", position: null };
const triple = { e1: none, rel: none, e2: none, type: null };
const mark = (start: number, end: number, more: Partial<AnswerSpan> = {}): AnswerSpan => ({
  segment: null,
  start,
  end,
  label: "人名",
  ...more,
});

function check(value: AnswerValue, more: Partial<CheckedOutput> = {}) {
  return checkOutput({
    value,
    bypassed: false,
    refusedScores: [],
    dimensions: [{ name: "流暢度", min: 1, max: 5 }],
    texts: ["一二三四五"],
    places: "text",
    ...more,
  });
}

function sentences(value: AnswerValue, more: Partial<CheckedOutput> = {}, names: string[] = []) {
  const t = i18n.getFixedT(null, "annotationWorkspace");
  return check(value, more).problems.map((problem) => problemText(problem, names, t));
}

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("每一種怎樣算已作答", () => {
  const empty: [string, AnswerValue][] = [
    ["choice", { kind: "choice", label: null }],
    ["tree", { kind: "tree", selected: [] }],
    ["scores", { kind: "scores", values: [null] }],
    ["one of two scores", { kind: "scores", values: [3, null] }],
    ["spans", { kind: "spans", spans: [] }],
    ["triples", { kind: "triples", triples: [] }],
    ["text", { kind: "text", text: "" }],
    ["a text of blanks", { kind: "text", text: " \n　" }],
  ];
  const full: [string, AnswerValue][] = [
    ["choice", { kind: "choice", label: "positive" }],
    ["tree", { kind: "tree", selected: ["joy"] }],
    ["scores", { kind: "scores", values: [3] }],
    ["a score of 0", { kind: "scores", values: [0] }],
    ["spans", { kind: "spans", spans: [mark(0, 2)] }],
    ["triples", { kind: "triples", triples: [triple] }],
    ["text", { kind: "text", text: " 好 " }],
  ];

  it.each(empty)("%s without an answer is not answered; bypassed it is", (_name, value) => {
    expect(check(value)).toEqual({ answered: false, problems: [{ kind: "unanswered" }] });
    expect(check(value, { bypassed: true })).toEqual({ answered: true, problems: [] });
  });

  it.each(full)("%s with an answer is answered", (_name, value) => {
    expect(check(value)).toEqual({ answered: true, problems: [] });
  });
});

describe("沒標任何範圍要擋", () => {
  it.each([
    [
      { kind: "spans", spans: [] },
      { kind: "spans", spans: [mark(0, 2)] },
    ],
    [
      { kind: "triples", triples: [] },
      { kind: "triples", triples: [triple] },
    ],
  ] as [AnswerValue, AnswerValue][])("says so until there is one", (before, after) => {
    expect(sentences(before)).toEqual([UNANSWERED]);
    expect(sentences(after)).toEqual([]);
  });
});

describe("範圍起訖不合法要擋", () => {
  const good = mark(0, 2, { label: "地名" });
  const second = (bad: AnswerSpan): AnswerValue => ({ kind: "spans", spans: [good, bad] });
  const outside = "第 2 筆〈人名〉的位置超出原始文本，請刪除後重標";

  it.each([
    ["past the end", mark(3, 6)],
    ["an end before its start", mark(3, 1)],
    ["a start below 0", mark(-1, 2)],
  ])("names the second one for %s", (_name, bad) => {
    expect(check(second(bad)).answered).toBe(true);
    expect(sentences(second(bad))).toEqual([outside]);
  });

  it("names the text of a pair, or says that there is no such text", () => {
    const pair = { texts: ["一二三四五", "一二"], places: "segment" as const };
    const of = (bad: AnswerSpan) =>
      sentences({ kind: "spans", spans: [mark(0, 5, { segment: 0 }), bad] }, pair, [
        "前提",
        "假設",
      ]);

    expect(of(mark(0, 5, { segment: 1 }))).toEqual([
      "第 2 筆〈人名〉的位置超出〈假設〉的文字範圍，請刪除後重標",
    ]);
    expect(of(mark(0, 1, { segment: 2 }))).toEqual(["第 2 筆〈人名〉記的段落不存在，請刪除後重標"]);
  });

  it("對話串: says that there is no such turn, also where there is one turn only", () => {
    const talk = { texts: ["一二三"], places: "utterance" as const };
    const of = (segment: number | null) =>
      check({ kind: "spans", spans: [mark(0, 1, { segment })] }, talk).problems;

    expect(of(0)).toEqual([]);
    for (const segment of [null, -1, 1])
      expect(of(segment)).toMatchObject([{ kind: "spanWithoutTurn", item: 1 }]);
    expect(
      check({ kind: "spans", spans: [mark(2, 4, { segment: 0 })] }, talk).problems,
    ).toMatchObject([{ kind: "spanOutside", segment: 0 }]);
  });

  it("says them in English, too", async () => {
    await changeInterfaceLanguage("en");

    expect(sentences(second(mark(3, 6)))).toEqual([
      "Item 2 “人名” falls outside the text. Delete it and mark it again.",
    ]);
    expect(sentences({ kind: "text", text: "" })).toEqual(["Answer this item before submitting"]);
  });
});

describe("預填的分數超出範圍", () => {
  it("is not answered and names the score and the range until it is scored again", () => {
    const refused = { refusedScores: [9] };

    expect(sentences({ kind: "scores", values: [null] }, refused)).toEqual([
      "預填的分數 9 不在 1–5 內，請重新評分",
    ]);
    expect(check({ kind: "scores", values: [null] }, refused).answered).toBe(false);
    expect(check({ kind: "scores", values: [4] }, refused)).toEqual({
      answered: true,
      problems: [],
    });
    expect(
      check({ kind: "scores", values: [null] }, { ...refused, bypassed: true }).problems,
    ).toEqual([]);
  });
});
