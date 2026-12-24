/**
 * The one table from interactions to controls, and what follows from it
 * (annotation-answering design D6; ui-design §中欄由上而下).
 */
import { describe, expect, it } from "vitest";

import { AnnotationWorkspaceOutputTypeDataPreview } from "@/api/generated/label-suite.schemas";

import { answerItem } from "./answer-blocks";
import {
  ENTITY,
  FREE_TEXT,
  RELATION,
  SINGLE,
  dialogue,
  input,
  rules,
} from "./answering-fixtures.test-helper";
import { OUTPUT_CONTROLS, canAnswer, questionParts } from "./output-controls";
import { rulesOf } from "./output-rules";
import { startsOf } from "./output-starts";

const single = answerItem([input("text", "CANARY-text")], []);
const talk = answerItem([dialogue("turns", ["嗨"])], []);
const raw = answerItem([input("turns", '[{"text": "嗨"}]', "raw_turns")], []);

it("has a control for every interaction of the contract, and no other", () => {
  expect(Object.keys(OUTPUT_CONTROLS).sort()).toEqual(
    Object.values(AnnotationWorkspaceOutputTypeDataPreview).sort(),
  );
});

describe("questionParts", () => {
  it("leaves to a control what it shows itself", () => {
    expect(questionParts([SINGLE], single)).toEqual({ showsInput: true, showsEvidence: true });
    expect(questionParts([SINGLE, ENTITY], single)).toEqual({
      showsInput: false,
      showsEvidence: true,
    });
    expect(questionParts([SINGLE, FREE_TEXT], single)).toEqual({
      showsInput: false,
      showsEvidence: false,
    });
  });

  it("keeps the conversation on the card while the controls that mark it cannot show it", () => {
    expect(questionParts([SINGLE, ENTITY], talk).showsInput).toBe(true);
    expect(questionParts([ENTITY, FREE_TEXT], talk).showsInput).toBe(false);
  });
});

describe("canAnswer", () => {
  it("is false only when everything is to be marked in a conversation; a list nobody can read has its 「無法判定」", () => {
    expect(canAnswer([ENTITY, RELATION], single)).toBe(true);
    expect(canAnswer([SINGLE, ENTITY], talk)).toBe(true);
    expect(canAnswer([ENTITY, RELATION], talk)).toBe(false);
    expect(canAnswer([ENTITY, RELATION], raw)).toBe(true);
    expect(canAnswer([ENTITY], answerItem([input("list", '[["嗨"]]', "json")], []))).toBe(true);
  });
});

describe("rulesOf", () => {
  it("reads only the registered field where several are of the same kind", () => {
    const made = {
      ...ENTITY,
      answerRules: rules({ labelSetting: "used", overlapSetting: "may" }),
      fields: [
        { key: "other", kind: "label_list" as const, dimensionKeys: null },
        { key: "used", kind: "label_list" as const, dimensionKeys: null },
        { key: "shows", kind: "boolean" as const, dimensionKeys: null },
        { key: "may", kind: "boolean" as const, dimensionKeys: null },
      ],
      settings: { other: [{ name: "x" }], used: [{ name: "y" }], shows: true, may: false },
    };

    expect(rulesOf(made, single)).toMatchObject({ labels: ["y"], allowsOverlap: false });
    const spans = [{ segment: null, start: 0, end: 2, label: "x", text: null, utterance: null }];
    const [start] = startsOf([made], single, [
      { outputType: made.key, value: { shape: "spans", value: spans } },
    ]);
    expect(start?.start).toMatchObject({ value: { spans: [] }, mismatched: 1 });
  });
});
