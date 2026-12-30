/**
 * What the choices of a ruling end with, by the list of cases the platform runs
 * too (spec final-answer 「兩邊跑同一份最後答案的案例」; annotation-arbitration
 * D5). The browser is given what the platform gives it and nothing else: what is
 * in dispute, the annotator's answer and the choices. The reviewer's own answer
 * in a case is never read here.
 */
import { describe, expect, it } from "vitest";

import checkCases from "../../../backend/tests/contracts/answer_check_cases.json";
import caseList from "../../../backend/tests/contracts/final_answer_cases.json";
import {
  connector,
  finalAnswer,
  type AnsweredOutput,
  type Disputes,
  type FinalAnswer,
  type ItemChoice,
  type RuledOutputType,
  type RulingChoice,
} from "./final-answer";

interface Selection {
  choices: (RulingChoice | null)[];
  errors: FinalAnswer["misfits"];
  final: (AnsweredOutput & { bypassReason: string })[] | null;
  leaving: FinalAnswer["leaving"];
  undecidableWith: FinalAnswer["undecidableWith"];
}
interface Case {
  name: string;
  task: string;
  answer: AnsweredOutput[];
  arbitration: Disputes;
  selections: Selection[];
}
interface Task {
  outputs: string[];
  settings: Record<string, Record<string, unknown>>;
}

const CASES = (caseList.cases as unknown as Case[]).map(
  ({ name, task, answer, arbitration, selections }): Case => ({
    ...{ name, task, answer, arbitration, selections },
  }),
);
const TASKS = { ...checkCases.tasks, ...caseList.tasks } as unknown as Record<string, Task>;

/** Which setting says what, as the catalog registers it. */
const REGISTERED: Record<string, { overlap?: string; most?: string; source?: string }> = {
  entity_recognition: { overlap: "allow_overlapping" },
  relation_identification: { source: "entity_recognition" },
  multi_label: { most: "max_selections" },
  made_up_marks: { overlap: "may_overlap" },
};

function outputTypesOf(name: string): RuledOutputType[] {
  const task = TASKS[name];
  if (task === undefined) throw new Error(`no task ${name}`);
  return task.outputs.map((key) => {
    const { overlap = "", most = "", source = null } = REGISTERED[key] ?? {};
    const settings = task.settings[key] ?? {};
    return {
      key,
      entitySource: source,
      mayOverlap: settings[overlap] === true,
      maxEntries: Number(settings[most] ?? 0),
    };
  });
}

const settle = (each: Case, choices: Selection["choices"]) =>
  finalAnswer(each.answer, each.arbitration, choices, outputTypesOf(each.task));
const byName = (name: string): Case => {
  const found = CASES.find((each) => each.name === name);
  if (found === undefined) throw new Error(`no case ${name}`);
  return found;
};
const withoutReasons = (final: Selection["final"]) =>
  final?.map(({ outputType, value, bypassed }) => ({ outputType, value, bypassed })) ?? null;

/** What the cases are about, of everything both sides have to agree on. */
function coveredBy(cases: readonly Case[]): Set<string> {
  const found = new Set<string>();
  for (const { arbitration, selections } of cases) {
    if (arbitration.agreedRelations.length > 0) found.add("agreed relations");
    for (const { outputType, isWhole, annotator, reviewer } of arbitration.items) {
      const kind = isWhole ? "whole" : "entry";
      for (const { value } of [annotator, reviewer])
        for (const shape of Object.keys(value ?? {})) found.add(`${shape}, ${kind}`);
      found.add(outputType);
    }
    for (const { errors, leaving, undecidableWith } of selections) {
      for (const { code } of errors) found.add(code);
      if (leaving.length > 0) found.add("leaving");
      if (undecidableWith.length > 0) found.add("undecidable with");
    }
  }
  return found;
}
const WANTED = [
  ...["paths, whole", "paths, entry", "scores, whole", "scores, entry", "text, whole"],
  ...["spans, whole", "spans, entry", "triples, whole", "triples, entry"],
  ...["agreed relations", "overlap", "too_many", "leaving", "undecidable with"],
];

describe("兩邊跑同一份最後答案的案例", () => {
  it.each(CASES.map((each) => [each.name, each] as const))("%s", (_name, each) => {
    for (const { choices, errors, final, leaving, undecidableWith } of each.selections) {
      expect(settle(each, choices), JSON.stringify(choices)).toEqual({
        outputs: withoutReasons(final),
        misfits: errors,
        leaving,
        undecidableWith,
      });
    }
  });

  it("no shape is left out, and one that is taken out is noticed", () => {
    expect(WANTED.filter((each) => !coveredBy(CASES).has(each))).toEqual([]);
    for (const shape of ["paths", "scores", "text", "spans", "triples"]) {
      const left = CASES.filter(
        ({ arbitration }) => !JSON.stringify(arbitration).includes(`"${shape}"`),
      );
      expect(WANTED.filter((each) => !coveredBy(left).has(each))).not.toEqual([]);
    }
  });
});

describe("預覽用真的回應算也相同", () => {
  it.each([
    "a relation of the reviewer {} an entity he marked before he could not decide",
    "one of two relations of a whole output type, {} the entity it uses",
  ])("%s", (name) => {
    const [used, unused] = ["with", "without"].map((each) => byName(name.replace("{}", each)));
    if (used === undefined || unused === undefined) throw new Error("no pair");
    const choices: RulingChoice[] = ["annotator", "reviewer"];

    expect(settle(used, choices).leaving).toHaveLength(1);
    expect(settle(unused, choices).leaving).toEqual([]);
    // The two differ in the ends of that relation alone, so nothing else could tell.
    const text = (each: Case) => JSON.stringify(each.arbitration);
    expect(text(unused).replace('["subject"]', '["subject","object"]')).toBe(text(used));
  });

  it("實體整個類型選兩者皆非時不列出關係", () => {
    const each = byName(
      "a relation of the reviewer with an entity he marked before he could not decide",
    );

    expect(settle(each, ["neither", "reviewer"])).toMatchObject({
      outputs: null,
      misfits: [],
      leaving: [],
      undecidableWith: [],
    });
  });
});

describe("answers it was not given", () => {
  it("an output type without an answer is left out, and nothing is chosen for an item without a choice", () => {
    const each = byName("one label corrected");

    expect(settle(each, []).outputs).toBeNull();
    expect(settle({ ...each, answer: [] }, ["annotator"]).outputs).toEqual([]);
  });

  it("ranges that only touch do not overlap", () => {
    const span = (start: number) => ({ label: "place", text: "台北", start, end: start + 2 });
    const absent = { kind: "absent", value: null, relationUses: [] } as const;
    const sideOf = (start: number) => ({
      ...{ kind: "value" as const, relationUses: [] },
      value: { spans: [span(start)] },
    });
    const settled = finalAnswer(
      [{ outputType: "e", value: { spans: [span(0)] }, bypassed: false }],
      {
        items: [
          { outputType: "e", isWhole: false, annotator: sideOf(0), reviewer: absent },
          { outputType: "e", isWhole: false, annotator: absent, reviewer: sideOf(2) },
        ],
        agreedRelations: [],
      },
      ["annotator", "reviewer"],
      [{ key: "e", entitySource: null, mayOverlap: false, maxEntries: 0 }],
    );

    expect(settled.misfits).toEqual([]);
    expect(settled.outputs?.[0]?.value).toEqual({ spans: [span(0), span(2)] });
  });

  it("relations nobody has decided on yet are said to follow entities that are 無法判定", () => {
    const each = byName("the annotator could not determine the entities and the reviewer did");

    expect(settle(each, ["annotator", null]).undecidableWith).toEqual([
      { outputType: "relation_identification", source: "entity_recognition" },
    ]);
  });

  it("the largest answer is worked out at once", () => {
    const spans = Array.from({ length: 5000 }, (_, at) => ({
      label: "place",
      text: "字",
      start: at * 2,
      end: at * 2 + 1,
    }));
    const triples = spans.slice(1).map((object, at) => ({
      subject: spans[at] ?? object,
      relation: { text: "在" },
      object,
    }));
    const nothing = { kind: "absent", value: null, relationUses: [] } as const;
    const began = performance.now();
    const { leaving } = finalAnswer(
      [
        { outputType: "e", value: { spans }, bypassed: false },
        { outputType: "r", value: { triples }, bypassed: false },
      ],
      {
        items: spans.slice(0, 500).map((span) => ({
          outputType: "e",
          isWhole: false,
          annotator: { kind: "value", value: { spans: [span] }, relationUses: [] },
          reviewer: nothing,
        })),
        agreedRelations: [
          {
            outputType: "r",
            relationUses: triples.map((_, index) => ({ index, ends: ["subject", "object"] })),
          },
        ],
      },
      Array.from({ length: 500 }, () => "reviewer" as const),
      [
        { key: "e", entitySource: null, mayOverlap: false, maxEntries: 0 },
        { key: "r", entitySource: "e", mayOverlap: false, maxEntries: 0 },
      ],
    );

    expect(leaving).toHaveLength(500);
    expect(performance.now() - began).toBeLessThan(1000);
  });
});

interface Resolution {
  name: string;
  /** The case or the unit it is about. */
  of: string;
  choices: (ItemChoice | null)[];
  custom: AnsweredOutput[];
  errors: FinalAnswer["misfits"];
  final: Selection["final"];
  leaving: FinalAnswer["leaving"];
  undecidableWith: FinalAnswer["undecidableWith"];
}

const RESOLUTIONS = caseList.resolutions as unknown as Resolution[];
const UNITS = [...CASES, ...(caseList.units as unknown as Omit<Case, "selections">[])];

/** What a project leader's decisions end with, given what the platform gives and nothing else. */
function resolve({ of, choices, custom }: Pick<Resolution, "of" | "choices" | "custom">) {
  const unit = UNITS.find(({ name }) => name === of);
  if (unit === undefined) throw new Error(`no unit ${of}`);
  const { answer, arbitration, task } = unit;
  return finalAnswer(answer, arbitration, choices, outputTypesOf(task), custom);
}

describe("例外的預覽和平台相同", () => {
  it.each(RESOLUTIONS.map((each) => [each.name, each] as const))("%s", (_name, each) => {
    expect(resolve(each)).toEqual({
      outputs: withoutReasons(each.final),
      misfits: each.errors,
      leaving: each.leaving,
      undecidableWith: each.undecidableWith,
    });
  });

  it("every shape is left out once and answered once, and so are relations that go by an entity's words", () => {
    const shapes = (values: readonly unknown[]) =>
      ["paths", "scores", "text", "spans", "triples"].filter((shape) =>
        JSON.stringify(values).includes(`"${shape}"`),
      );
    const left = RESOLUTIONS.filter(({ choices }) => choices.includes("exclude"));

    expect(shapes(RESOLUTIONS.map(({ custom }) => custom))).toHaveLength(5);
    expect(
      shapes(left.map(({ of }) => UNITS.find(({ name }) => name === of)?.arbitration)),
    ).toHaveLength(5);
    expect(RESOLUTIONS.some(({ of }) => of.includes("without a place"))).toBe(true);
  });

  it("a relation he wrote is given back itself, so its own row can say that it leaves", () => {
    const each = RESOLUTIONS.find(
      ({ name }) => name === "a relation of his own leaves with the entity it uses",
    );
    if (each === undefined) throw new Error("no such case");
    const value = each.custom[0]?.value;
    if (value == null || !("triples" in value)) throw new Error("no relations");

    expect(resolve(each).leaving[0]?.relation.triples[0]).toBe(value.triples[1]);
  });
});

describe("connector", () => {
  const person = { text: "Bob", start: 0, end: 3, label: "person" };

  it("tells the types an end connects to, by its place or by the words of an entity without one", () => {
    const { typesOf } = connector([person, { text: "Ann", label: "place" }, { text: "Eve" }]);

    expect([...typesOf({ text: "other", start: 0, end: 3 })]).toEqual(["person"]);
    expect([...typesOf({ text: "Ann", start: 9, end: 12 })]).toEqual(["place"]);
    expect([...typesOf({ text: "Eve", start: 9, end: 12 })]).toEqual([null]);
    expect(typesOf({ text: "Bob", start: 5, end: 8 }).size).toBe(0);
  });
});
