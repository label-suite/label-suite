/**
 * The settings editor's error line (ui-design §設定檔工具卡 錯誤列; clarification
 * Q8, Q28): a syntax error by line and column, a structure error by output
 * type and field path, with fields by label and tree nodes by id.
 */
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { OPTIONS_ZH } from "../../task-new-fixtures.test-helper";
import type { EditorProblem } from "../config-editor";
import { taskConfigCatalog, type ConfigProblem } from "../validate-task-config";
import { useConfigErrorText } from "./config-error-text";

const CATALOG = taskConfigCatalog(OPTIONS_ZH);
const TYPES = [
  { key: "multi_label", name: "多標籤" },
  { key: "sequence_tagging", name: "序列標註" },
  { key: "multi_dimension", name: "多維度" },
];

const TREE = [
  {
    id: "emotion",
    name: "Emotion",
    color: null,
    children: [{ id: "joy", name: "Joy", color: "#10B981", children: "joy" }],
  },
];

const DOCUMENT = {
  input_type: "single_item",
  outputs: [
    { type: "multi_label", config: { label_options: TREE, max_selections: "two" } },
    { type: "sequence_tagging", config: { allow_overlapping: false } },
    { type: "multi_dimension", config: { dimensions: [{ name: "valence", min: 5, max: 1 }] } },
  ],
};

function config(problem: ConfigProblem): EditorProblem {
  return { kind: "config", problem };
}

function word(problem: EditorProblem, document: unknown = DOCUMENT): string {
  const { result } = renderHook(() => useConfigErrorText());
  return result.current(problem, { catalog: CATALOG, types: TYPES, document });
}

const label = ["outputs", 0, "config", "label_options"];

afterEach(async () => {
  await i18n.changeLanguage("zh-TW");
});

describe("useConfigErrorText", () => {
  it("words a syntax error by line and column", async () => {
    const problem: EditorProblem = { kind: "syntax", error: { line: 3, col: 7, kind: "syntax" } };

    expect(word(problem)).toBe("第 3 行第 7 字：格式錯誤");
    expect(word({ kind: "syntax", error: { line: 2, col: 1, kind: "duplicate_key" } })).toBe(
      "第 2 行第 1 字：重複的鍵",
    );
    await i18n.changeLanguage("en");
    expect(word(problem)).toBe("Line 3, column 7: invalid syntax");
  });

  it("names a field by its label and a wrong value by its reason", () => {
    const problem = config({
      path: ["outputs", 0, "config", "max_selections"],
      code: "wrong_type",
      outputType: "multi_label",
    });

    expect(word(problem)).toBe("多標籤 › 最多可選數量（0 = 不限）：型別不正確");
  });

  it("names tree nodes by id, with the key after the node", () => {
    const color = config({
      path: [...label, 0, "children", 0, "color"],
      code: "branch_color",
      outputType: "multi_label",
    });
    const children = config({
      path: [...label, 0, "children", 0, "children"],
      code: "wrong_type",
      outputType: "multi_label",
    });
    const id = config({
      path: [...label, 0, "children", 0, "id"],
      code: "duplicate_id",
      outputType: "multi_label",
    });
    const deep = config({
      path: [...label, 0, "children", 0],
      code: "too_deep",
      outputType: "multi_label",
    });
    const empty = config({ path: label, code: "required", outputType: "multi_label" });

    expect(word(color)).toBe("多標籤 › 標籤選項 › emotion › joy › color：只有葉節點可以設定顏色。");
    expect(word(children)).toBe(
      "多標籤 › 標籤選項 › emotion › joy › children：子節點必須是節點清單。",
    );
    expect(word(id)).toBe("多標籤 › 標籤選項 › emotion › joy：節點 ID 必須在整棵樹中唯一。");
    expect(word(deep)).toBe("多標籤 › 標籤選項 › emotion › joy：標籤樹深度不可超過 8 層。");
    expect(word(empty)).toBe("多標籤 › 標籤選項：請至少新增一個標籤。");
  });

  it("names a node without an id by its place", () => {
    const problem = config({
      path: [...label, 0, "children", 0, "id"],
      code: "blank_item",
      outputType: "multi_label",
    });
    const document = {
      outputs: [{ type: "multi_label", config: { label_options: [{ children: [{ id: " " }] }] } }],
    };

    expect(word(problem, document)).toBe(
      "多標籤 › 標籤選項 › 1 › 1：每個節點都需要 ID 與顯示名稱。",
    );
  });

  it("[03-02-S150] words a rejected key with its declaration's message", () => {
    const problem = config({
      path: ["outputs", 1, "config", "allow_overlapping"],
      code: "rejected_key",
      outputType: "sequence_tagging",
    });

    expect(word(problem)).toBe(
      "序列標註 › allow_overlapping：序列標註永遠不重疊，不接受「允許重疊標記」，請移除這個設定。",
    );
  });

  it("names a dimension by its name, reusing the blocker's sentence", () => {
    const problem = config({
      path: ["outputs", 2, "config", "dimensions", 0, "min"],
      code: "min_not_below_max",
      outputType: "multi_dimension",
    });

    expect(word(problem)).toMatch(
      /^多維度 › 維度設定 › valence › min：「valence」的最小值要小於最大值$/,
    );
  });

  it.each([
    [
      "a list item",
      ["outputs", 2, "config", "dimensions", 0, "step"],
      "multi_dimension",
      { dimensions: [{ name: "流暢度", min: 0.1, max: 0.3, step: 0.21 }] },
      "多維度 › 維度設定 › 流暢度 › step",
      "0.2",
    ],
    [
      "the single dimension",
      ["outputs", 2, "config", "step"],
      "single_dimension",
      { dimension_name: "流暢度", min: 1, max: 6, step: 7 },
      "single_dimension › step",
      "5",
    ],
  ])(
    "says how large the range of %s is when the step is larger, in both languages",
    async (_name, path, outputType, settings, place, range) => {
      const problem = config({ path, code: "step_exceeds_range", outputType });
      const document = { outputs: [{}, {}, { type: outputType, config: settings }] };

      expect(word(problem, document)).toBe(
        `${place}：「流暢度」的間距不能大於最大值與最小值的差（${range}）`,
      );
      await i18n.changeLanguage("en");
      expect(word(problem, document)).toMatch(
        `The step of "流暢度" cannot be greater than the difference between its maximum and minimum (${range}).`,
      );
    },
  );

  it("words root problems by their path alone, counting from 1", () => {
    expect(
      word(config({ path: ["input_type"], code: "selection_mismatch", outputType: null })),
    ).toBe("input_type：輸入類型與輸出類型要和第一步一致");
    expect(
      word(config({ path: ["item_names", 0], code: "item_names_invalid", outputType: null })),
    ).toBe("item_names › 1：項目對名稱要是兩個不超過 100 字的文字");
    expect(
      word(config({ path: ["outputs", 1, "type"], code: "duplicate_output", outputType: null })),
    ).toBe("outputs › 2 › type：同一種輸出類型出現兩次");
    expect(word(config({ path: [], code: "wrong_type", outputType: null }))).toBe("型別不正確");
  });

  it("names where the choice lives as the caller says (task-settings-edit design D10)", () => {
    const { result } = renderHook(() => useConfigErrorText());
    const problem = config({ path: ["outputs"], code: "selection_mismatch", outputType: null });

    expect(
      result.current(problem, {
        catalog: CATALOG,
        types: TYPES,
        document: DOCUMENT,
        place: "基本資料",
      }),
    ).toBe("outputs：輸入類型與輸出類型要和基本資料一致");
  });
});

describe("useConfigErrorText edges", () => {
  const at = (path: (string | number)[], code: ConfigProblem["code"], outputType: string | null) =>
    config({ path, code, outputType });

  it("names the output type alone when the problem is the whole config", () => {
    expect(word(at(["outputs", 0, "config"], "required", "multi_label"))).toBe(
      "多標籤：缺少必填項目",
    );
  });

  it("falls back to the generic sentence where the tree has none", () => {
    expect(word(at([...label], "wrong_type", "multi_label"))).toBe("多標籤 › 標籤選項：型別不正確");
    expect(word(at([...label, 0, "name"], "not_an_option", "multi_label"))).toBe(
      "多標籤 › 標籤選項 › emotion › name：不是可選的值",
    );
    expect(word(at([...label, 0, "name"], "unknown_key", "multi_label"))).toMatch(/^多標籤 › /);
  });

  it("names a key the declaration does not have by the key itself", () => {
    expect(word(at(["outputs", 0, "config", "mystery", 2], "unknown_key", "multi_label"))).toBe(
      "多標籤 › mystery › 3：不認得的設定鍵",
    );
  });

  it("names an output type outside the chosen ones by its key and a missing one as a root problem", () => {
    expect(
      word(at(["outputs", 0, "config", "max_length"], "wrong_type", "free_text"), {
        outputs: [{ type: "free_text", config: { max_length: "x" } }],
      }),
    ).toMatch(/^free_text › /);
    expect(word(at(["outputs", 0, "type"], "unknown_output_type", "no_such_type"))).toBe(
      "outputs › 1 › type：不認得的輸出類型",
    );
  });

  it("reuses the blocker's sentence for a text over its limit and an invalid colour", () => {
    const text = word(at(["outputs", 0, "config", "input_instruction"], "too_long", "free_text"), {
      outputs: [{ type: "free_text", config: { input_instruction: "x" } }],
    });
    expect(text).toContain("輸入區說明");
    expect(word(at([...label, 0, "color"], "invalid_color", "multi_label"))).toContain("emotion");
  });

  it("names a single dimension by its name, or by nothing when it has none", () => {
    const step = at(["outputs", 0, "config", "step"], "step_not_positive", "single_dimension");

    expect(
      word(step, { outputs: [{ type: "single_dimension", config: { dimension_name: "score" } }] }),
    ).toContain("score");
    expect(word(step, { outputs: [{ type: "single_dimension", config: {} }] })).toContain("「」");
  });

  it("names a dimension list item by its place when it has no name", () => {
    const problem = at(
      ["outputs", 2, "config", "dimensions", 1, "step"],
      "step_not_positive",
      "multi_dimension",
    );

    expect(word(problem)).toContain("多維度 › 維度設定 › 2 › step");
    expect(
      word(at(["outputs", 2, "config", "dimensions", 0], "too_few_items", "multi_dimension")),
    ).toContain("多維度");
  });
});
