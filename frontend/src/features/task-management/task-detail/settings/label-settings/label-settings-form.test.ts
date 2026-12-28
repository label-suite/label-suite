/**
 * The label settings editor's pure side (task-settings-edit design D10, D11;
 * spec task-settings 「儲存標記設定以存著的選擇檢查整份設定並保留設定檔檔名」).
 */
import { describe, expect, it } from "vitest";

import { parseConfigText } from "../../../task-new/label-config/config-document";
import { taskConfigCatalog } from "../../../task-new/label-config/validate-task-config";
import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData } from "../settings-fixtures.test-helper";
import {
  checkConfigText,
  labelConfigBody,
  labelConfigText,
  labelValuesOf,
  templateConfigText,
} from "./label-settings-form";

const DETAIL = settingsData();
const CATALOG = taskConfigCatalog(OPTIONS_ZH);
const VALUES = labelValuesOf(DETAIL, CATALOG);

describe("label-settings-form", () => {
  it("reads the stored settings and writes them back as the same document", () => {
    const text = labelConfigText(VALUES, DETAIL, CATALOG, "json");
    const parsed = parseConfigText(text, "json");

    expect("value" in parsed ? parsed.value : null).toEqual(DETAIL.config);
  });

  it("passes the stored text and hands its values back", () => {
    const check = checkConfigText(
      labelConfigText(VALUES, DETAIL, CATALOG, "yaml"),
      "yaml",
      DETAIL,
      CATALOG,
    );

    expect(check.problem).toBeNull();
    expect(check.values?.outputSettings).toEqual(VALUES.outputSettings);
  });

  describe("a text that turns off 「允許無法判定」", () => {
    const TWO = settingsData({
      categories: ["classification", "sequence"],
      outputTypes: ["single_label", "relation_identification"],
      fieldRoles: { text: "input" },
      config: {
        input_type: "single_item",
        outputs: [
          {
            type: "single_label",
            config: { label_options: [{ name: "好", color: "#10B981" }], allow_bypass: true },
          },
          {
            type: "relation_identification",
            config: { relation_types: ["causes"], allow_bypass: true },
          },
        ],
      },
    });
    const text = labelConfigText(labelValuesOf(TWO, CATALOG), TWO, CATALOG, "json");
    const off = text.replaceAll('"allow_bypass": true', '"allow_bypass": false');

    it("keeps on what the platform keeps on, names it, and turns the other off", () => {
      const check = checkConfigText(off, "json", TWO, CATALOG);

      expect(check.keptOn).toEqual(["relation_identification"]);
      expect(check.values?.outputSettings.single_label?.allow_bypass).toBe(false);
      expect(check.values?.outputSettings.relation_identification?.allow_bypass).toBe(true);
      expect(checkConfigText(text, "json", TWO, CATALOG).keptOn).toEqual([]);
    });

    it("names nothing when the text does not pass", () => {
      const check = checkConfigText(off.replace('"好"', '""'), "json", TWO, CATALOG);

      expect(check.problem).not.toBeNull();
      expect(check.keptOn).toEqual([]);
    });
  });

  it("stops a syntax error and a missing output type", () => {
    expect(checkConfigText("outputs: [", "yaml", DETAIL, CATALOG).problem?.kind).toBe("syntax");
    const missing = checkConfigText(
      JSON.stringify({
        input_type: "single_item",
        outputs: [{ type: "single_label", config: {} }],
      }),
      "json",
      DETAIL,
      CATALOG,
    );
    expect(missing.problem).toMatchObject({
      kind: "config",
      problem: { code: "selection_mismatch" },
    });
  });

  it("replaces one type's settings with its template, the rest kept", () => {
    const text = templateConfigText(VALUES, DETAIL, CATALOG, "free_text", "json");
    const parsed = parseConfigText(text, "json");
    const value = "value" in parsed ? parsed.value : null;

    expect(value).toMatchObject({
      outputs: [
        { type: "single_label", config: VALUES.outputSettings.single_label },
        { type: "free_text", config: { input_instruction: "請閱讀以下內容", max_length: 512 } },
      ],
    });
  });

  it("builds the save's body with the revision and the file name", () => {
    expect(labelConfigBody(VALUES, "r1", "labels.yaml", DETAIL, CATALOG)).toEqual({
      revision: "r1",
      config: DETAIL.config,
      configFileName: "labels.yaml",
    });
  });
});
