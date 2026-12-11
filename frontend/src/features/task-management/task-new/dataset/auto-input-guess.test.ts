/**
 * Guessing Input columns from their names (spec task-creation 「自動猜測只指定輸入」;
 * spec 03-02 §自動猜測輸入欄位; clarification Q15). The cue words and limits
 * come from the creation options; here a stand-in with the same shape.
 */
import { describe, expect, it } from "vitest";

import type { TaskAutoInputGuess } from "@/api/generated/label-suite.schemas";

import type { FieldRole } from "../field-role";
import { guessInputs } from "./auto-input-guess";

const RULE: TaskAutoInputGuess = {
  cues: ["text", "content", "sentence", "passage", "document", "body", "context"],
  limitWithoutInputType: 1,
};

function roles(entries: [string, FieldRole][] = []): Map<string, FieldRole> {
  return new Map(entries);
}

function inputs(result: ReturnType<typeof guessInputs>): string[] {
  return [...result.roles].filter(([, role]) => role === "input").map(([column]) => column);
}

describe("guessInputs", () => {
  it("[03-02-S21] makes a column named text an Input with nothing clicked", () => {
    const result = guessInputs({
      columns: ["id", "text", "label"],
      roles: roles(),
      assigned: new Set(),
      rule: RULE,
      inputFieldCount: null,
    });

    expect(inputs(result)).toEqual(["text"]);
    expect(result.assigned).toEqual(new Set(["text"]));
  });

  it("[03-02-S22] never guesses gold_label, answer or gold_entities, nor any Evidence or Output", () => {
    const result = guessInputs({
      columns: ["gold_label", "answer", "gold_entities"],
      roles: roles(),
      assigned: new Set(),
      rule: RULE,
      inputFieldCount: 2,
    });

    expect(result.roles.size).toBe(0);
  });

  it("[03-02-S23] keeps a column the user made Evidence", () => {
    const result = guessInputs({
      columns: ["context", "text"],
      roles: roles([["context", "evidence"]]),
      assigned: new Set(["context"]),
      rule: RULE,
      inputFieldCount: 1,
    });

    expect(result.roles.get("context")).toBe("evidence");
    expect(inputs(result)).toEqual(["text"]);
  });

  it("[03-02-S33] guesses only the first of text and content for one input field", () => {
    const result = guessInputs({
      columns: ["text", "content"],
      roles: roles(),
      assigned: new Set(),
      rule: RULE,
      inputFieldCount: 1,
    });

    expect(inputs(result)).toEqual(["text"]);
  });

  it("[03-02-S34] guesses only one column before an input type is chosen", () => {
    const result = guessInputs({
      columns: ["content", "body"],
      roles: roles(),
      assigned: new Set(),
      rule: RULE,
      inputFieldCount: null,
    });

    expect(inputs(result)).toEqual(["content"]);
  });

  it("matches cue words inside names, ignoring case", () => {
    const result = guessInputs({
      columns: ["Raw_TEXT"],
      roles: roles(),
      assigned: new Set(),
      rule: RULE,
      inputFieldCount: null,
    });

    expect(inputs(result)).toEqual(["Raw_TEXT"]);
  });

  it("選了項目對時補猜沒指定過的欄位: adds content and keeps text", () => {
    const result = guessInputs({
      columns: ["text", "content", "meta"],
      roles: roles([["text", "input"]]),
      assigned: new Set(["text"]),
      rule: RULE,
      inputFieldCount: 2,
    });

    expect(inputs(result)).toEqual(["text", "content"]);
    expect(result.roles.get("meta")).toBeUndefined();
  });

  it("改回單一項目時不收回輸入: leaves two inputs in place for one input field", () => {
    const before = roles([
      ["text", "input"],
      ["content", "input"],
    ]);
    const result = guessInputs({
      columns: ["text", "content"],
      roles: before,
      assigned: new Set(["text", "content"]),
      rule: RULE,
      inputFieldCount: 1,
    });

    expect(inputs(result)).toEqual(["text", "content"]);
  });

  it("手動改成不使用的欄位不再被猜: a column set back to not used stays so", () => {
    const result = guessInputs({
      columns: ["text"],
      roles: roles([["text", "unused"]]),
      assigned: new Set(["text"]),
      rule: RULE,
      inputFieldCount: 1,
    });

    expect(inputs(result)).toEqual([]);
  });

  it("uses whatever cue words the options carry", () => {
    const result = guessInputs({
      columns: ["text", "utterance"],
      roles: roles(),
      assigned: new Set(),
      rule: { cues: ["utter"], limitWithoutInputType: 1 },
      inputFieldCount: null,
    });

    expect(inputs(result)).toEqual(["utterance"]);
  });
});
