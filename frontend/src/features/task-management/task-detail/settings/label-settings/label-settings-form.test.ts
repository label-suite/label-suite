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
