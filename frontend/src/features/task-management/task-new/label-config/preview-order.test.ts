/**
 * The previews' fixed order (design D3; spec task-label-config 「預覽的先後與標題固定」):
 * by `previewOrder`, never by the order the output types were ticked.
 */
import { describe, expect, it } from "vitest";

import type { TaskCreationOutputType } from "@/api/generated/label-suite.schemas";

import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { orderPreviews } from "./preview-order";

const TYPES = new Map<string, TaskCreationOutputType>(
  OPTIONS_ZH.categories.flatMap((category) =>
    category.outputTypes.map((type) => [type.key, type] as const),
  ),
);

function chosen(...keys: string[]): TaskCreationOutputType[] {
  return keys.map((key) => {
    const type = TYPES.get(key);
    if (type === undefined) throw new Error(`no output type ${key}`);
    return type;
  });
}

const keysOf = (types: readonly TaskCreationOutputType[]) => types.map((type) => type.key);

describe("orderPreviews", () => {
  it("[03-02-S173] (order half) puts single label before free text however they were ticked", () => {
    expect(keysOf(orderPreviews(chosen("free_text", "single_label")))).toEqual([
      "single_label",
      "free_text",
    ]);
  });

  it("orders all eight as the declarations say, whatever the tick order", () => {
    const all = chosen(
      "free_text",
      "multi_dimension",
      "single_label",
      "relation_identification",
      "sequence_tagging",
      "single_dimension",
      "entity_recognition",
      "multi_label",
    );

    expect(keysOf(orderPreviews(all))).toEqual([
      "sequence_tagging",
      "entity_recognition",
      "relation_identification",
      "single_label",
      "multi_label",
      "single_dimension",
      "multi_dimension",
      "free_text",
    ]);
  });

  it("orders only the chosen ones, and leaves its input alone", () => {
    const input = chosen("free_text", "entity_recognition", "relation_identification");

    expect(keysOf(orderPreviews(input))).toEqual([
      "entity_recognition",
      "relation_identification",
      "free_text",
    ]);
    expect(keysOf(input)).toEqual(["free_text", "entity_recognition", "relation_identification"]);
  });
});
