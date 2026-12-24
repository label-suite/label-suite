/**
 * The check of a whole answer before it is sent (spec 04-02 §作答完整性與提交阻擋;
 * annotation-submission design D7). The platform is held to the same list of
 * answers (`backend/tests/unit/task/test_answer_check.py`).
 */
import { describe, expect, it } from "vitest";

import caseList from "../../../../../../backend/tests/contracts/answer_check_cases.json";

import { answerItem, type OutputType } from "../answering/answer-blocks";
import { EIGHT, SEQUENCE, SINGLE, input } from "../answering/answering-fixtures.test-helper";
import { controlOf } from "../answering/output-controls";
import { checkSentAnswer, type AnswerError } from "./check-sent-answer";
import { linkedAnswer } from "./sent-answer";
import type { StoredOutput } from "./stored-answer";

/** One answer of the shared list. */
interface AnswerCase {
  name: string;
  task: string;
  item: string;
  outputs: readonly StoredOutput[];
  errors: Record<"draft" | "submission", readonly { field: string; code: string }[]>;
  /** What is stored, only where that is not what was sent. */
  stored?: readonly StoredOutput[];
}

interface CaseList {
  tasks: Record<string, { outputs: string[]; settings: Record<string, OutputType["settings"]> }>;
  items: Record<string, { texts: string[]; isPair: boolean; isConversation: boolean }>;
  cases: readonly AnswerCase[];
  /** Output types nobody ships: like a shipped one, but with several fields of the same kind. */
  madeUpTypes: Record<
    string,
    {
      like: string;
      fields: { key: string; kind: string }[];
      answerRules: OutputType["answerRules"];
    }
  >;
  madeUpCases: readonly AnswerCase[];
}

const { tasks, items, cases, madeUpTypes, madeUpCases }: CaseList = caseList;

/** The platform gives no output types at all when the settings are incomplete. */
const INCOMPLETE = "one label, without any label";
/**
 * The browser has only the task's output types, never the list of all of them,
 * so it cannot tell one that nobody knows from one the task does not have.
 */
const NOBODY_KNOWS = "an output type nobody knows";

const shipped = (key: string) => EIGHT.find((each) => each.key === key);

function madeUp(key: string): OutputType | undefined {
  const made = madeUpTypes[key];
  const like = shipped(made?.like ?? "");
  if (made === undefined || like === undefined) return undefined;
  const fields = made.fields.map((field) => ({
    ...field,
    kind: field.kind as OutputType["fields"][number]["kind"],
    dimensionKeys: null,
  }));
  return { ...like, key, fields, answerRules: made.answerRules };
}

/** The task's output types as `getAnnotationWorkspace` gives them. */
function outputsOf(name: string): OutputType[] {
  const task = tasks[name];
  if (task === undefined) throw new Error(`no task ${name}`);
  if (name === INCOMPLETE) return [];
  return task.outputs.map((key) => {
    const output = shipped(key) ?? madeUp(key);
    if (output === undefined) throw new Error(`no output type ${key}`);
    const settings = task.settings[key] ?? {};
    const marks = controlOf(output).marksText === true;
    return { ...output, settings, allowsBypass: marks || settings.allow_bypass === true };
  });
}

function itemOf(name: string) {
  const item = items[name];
  if (item === undefined) throw new Error(`no item ${name}`);
  return answerItem(
    item.texts.map((text, i) =>
      input(`field-${String(i)}`, text, item.isConversation ? "raw_turns" : "text"),
    ),
    item.isPair ? ["first", "second"] : [],
  );
}

const inOrder = (errors: readonly { field: string; code: string }[]) =>
  errors.map(({ field, code }) => `${field} ${code}`).sort();

describe("和平台同一份案例", () => {
  it.each(
    [...cases, ...madeUpCases].flatMap((each) => [
      ["draft", each] as const,
      ["submission", each] as const,
    ]),
  )("%s: $name", (action, { name, task, item, outputs, errors, stored }) => {
    const before = structuredClone(outputs);
    const expected = errors[action].map((error) =>
      name === NOBODY_KNOWS ? { ...error, code: "unknown_option" } : error,
    );

    const found = checkSentAnswer(outputs, outputsOf(task), itemOf(item), action);

    expect(inOrder(found)).toEqual(inOrder(expected));
    expect(outputs).toEqual(before);
    expect(JSON.stringify(found)).not.toContain("CANARY-");
    if (found.length === 0)
      expect(linkedAnswer(outputs, outputsOf(task))).toEqual(stored ?? outputs);
  });

  it("has every code of the platform that a browser can come to", () => {
    const codes = new Set(cases.flatMap(({ errors }) => errors.submission.map(({ code }) => code)));

    expect(cases.length).toBeGreaterThanOrEqual(85);
    expect(codes.size).toBe(16);
  });
});

it("more paths than the output type's own most have a wrong shape", () => {
  const value = { paths: [["positive"], ["negative"]] };
  const sent = [{ outputType: SINGLE.key, value, bypassed: false, bypassReason: "" }];

  expect(checkSentAnswer(sent, [SINGLE], answerItem([input("t", "x")], []), "draft")).toEqual([
    { field: "outputs.0.value.paths", code: "invalid_shape" },
  ]);
});

it("looks at a hundred thousand ranges one by one, not each with each", () => {
  const text = "字".repeat(200_000);
  const spans = Array.from({ length: 100_000 }, (_each, index) => {
    const start = 2 * (99_999 - index);
    return { label: "PER", text: "字", start, end: start + 1 };
  });
  const sent = [{ outputType: SEQUENCE.key, value: { spans }, bypassed: false, bypassReason: "" }];
  const begun = performance.now();
  const errors = checkSentAnswer(sent, [SEQUENCE], answerItem([input("t", text)], []), "draft");

  expect(errors).toEqual([]);
  expect(performance.now() - begun).toBeLessThan(5_000);
});

it("a value of another output type's shape is not looked at any further", () => {
  const sent = [
    { outputType: SINGLE.key, value: { text: "x" }, bypassed: false, bypassReason: "" },
  ];
  const expected: AnswerError[] = [{ field: "outputs.0.value", code: "invalid_shape" }];

  expect(checkSentAnswer(sent, [SINGLE], answerItem([input("t", "x")], []), "draft")).toEqual(
    expected,
  );
});

it("does not look again at a part that has not changed, wherever it is judged the same way", () => {
  const item = answerItem([input("t", "字字字")], []);
  let looked = 0;
  const span = { label: "PER", text: "字", start: 0, end: 1 };
  const spans = new Proxy([span], {
    get: (target, key, receiver) => {
      if (key === "0") looked += 1;
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
  const kept = { outputType: SEQUENCE.key, value: { spans }, bypassed: false, bypassReason: "" };
  const label = (name: string) => ({
    outputType: SINGLE.key,
    value: { paths: [[name]] },
    bypassed: false,
    bypassReason: "",
  });
  const outputs = [SEQUENCE, SINGLE];
  expect(checkSentAnswer([kept, label("positive")], outputs, item, "submission")).toEqual([]);
  const before = looked;

  expect(checkSentAnswer([kept, label("CANARY-x")], outputs, item, "submission")).toEqual([
    { field: "outputs.1.value.paths.0", code: "unknown_option" },
  ]);
  expect(before).toBeGreaterThan(0);
  expect(looked).toBe(before);
});
