/**
 * What a prefill of marks becomes in a dialogue (spec 04-02 §對話串資料的整合預覽
 * 第 12–14 條, §預填 第 17 條; dialogue-answering design D3, D8). The platform
 * is held to take every answer of the same list
 * (`backend/tests/unit/task/test_answer_check.py`).
 */
import { describe, expect, it } from "vitest";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";

import caseList from "../../../../../../backend/tests/contracts/dialogue_prefill_cases.json";

import { itemWith, outputsOf } from "./answer-cases.test-helper";
import { toStored, type StoredValue } from "./answer-values";
import { namedTurn, placesFoundOnce, wordFinder } from "./dialogue-prefill";
import { controlOf } from "./output-controls";
import { contextOf, rulesOf } from "./output-rules";
import { startsOf, storedAnswer } from "./output-starts";
import { readPrefill, type PrefillValueData, type SkippedPrefill } from "./read-prefill";

interface PrefillCase {
  name: string;
  task: string;
  item: string;
  prefill: PrefillValueData;
  answer: StoredValue | null;
  skipped: readonly {
    reason: SkippedPrefill["reason"];
    turn: number | null;
    start: number;
    end: number;
  }[];
  mismatched: number;
}

const { cases, items } = caseList as unknown as {
  cases: readonly PrefillCase[];
  items: Record<string, { fields: ItemFieldData[] }>;
};

function opened({ task, item: name }: PrefillCase) {
  const [output] = outputsOf(task);
  if (output === undefined) throw new Error(`no output type in ${task}`);
  return { output, item: itemWith(items[name]?.fields ?? []) };
}

describe("和平台同一份案例", () => {
  it.each(cases.filter((each) => !each.name.startsWith("objects:")))("$name", (given) => {
    const { output, item } = opened(given);

    const start = readPrefill(controlOf(output).kind, given.prefill, rulesOf(output, item));

    expect(toStored(start.value, contextOf(output, item, []))).toStrictEqual(given.answer);
    expect(start.mismatched).toBe(given.mismatched);
    expect(start.skipped).toEqual(
      given.skipped.map(({ turn, ...rest }) => ({
        ...rest,
        segment: turn === null ? null : turn - 1,
      })),
    );
    expect(JSON.stringify(start)).not.toContain("CANARY-");
  });

  it.each(cases.filter((each) => each.name.startsWith("objects:")))(
    "$name, also when 「無法判定」 is taken back",
    (given) => {
      const { output, item } = opened(given);
      const prefills = [{ outputType: output.key, value: given.prefill }];
      const bypassed = { outputType: output.key, value: null, bypassed: true, bypassReason: "x" };

      const [fresh] = startsOf([output], item, prefills);
      const [stored] = storedAnswer([output], item, prefills, [bypassed]);

      for (const start of [fresh?.start, stored?.start]) {
        expect(start).toMatchObject({ skipped: [], mismatched: 0 });
        expect(start && toStored(start.value, contextOf(output, item, []))).toBeNull();
      }
    },
  );
});

describe("placesFoundOnce", () => {
  it("walks a long dialogue once, however many words it looks for", () => {
    const words = Array.from({ length: 5_000 }, (_each, index) => `字${String(index)}號`);
    const long = Array.from(
      { length: 5_000 },
      (_each, index) => `${"長".repeat(58)}${words[index] ?? ""}`,
    );
    let read = 0;
    const texts = new Proxy(long, {
      get: (target, key, receiver) => {
        if (typeof key === "string" && /^\d+$/.test(key)) read += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });

    const found = placesFoundOnce(texts, words);

    expect(long.join("").length).toBeGreaterThan(300_000);
    expect(found.size).toBe(5_000);
    expect(found.get("字4999號")).toEqual({ segment: 4_999, start: 58, end: 64 });
    expect(read).toBe(5_000);
  });

  it("does not look at the texts when there is nothing to look for", () => {
    const texts = new Proxy<string[]>([], {
      get: () => {
        throw new Error("read");
      },
    });

    expect(placesFoundOnce(texts, [""]).size).toBe(0);
  });
});

it("keeps the turn the data names only where there is such a turn", () => {
  const talk = { texts: ["一", "二"], places: "utterance" as const };

  expect(namedTurn(2, talk)).toEqual({ utterance: 2 });
  expect(namedTurn(3, talk)).toEqual({});
  expect(namedTurn(null, talk)).toEqual({});
  expect(namedTurn(1, { ...talk, places: "text" })).toEqual({});
});

it("does not look for an entity whose type the settings do not have", () => {
  const entity = { text: "一", segment: null, utterance: null, start: null, end: null };
  const talk = { texts: ["一二"], places: "utterance" as const };

  const find = wordFinder(
    [
      { ...entity, label: "CANARY-type" },
      { ...entity, label: "ORG", text: "二" },
    ],
    new Set(["ORG"]),
    talk,
  );

  expect(find("二")).toEqual({ segment: 0, start: 1, end: 2 });
  expect(find("一")).toBeUndefined();
});
