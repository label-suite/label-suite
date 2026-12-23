/**
 * The label settings editor's pure side (task-settings-edit design D10, D11;
 * spec 03-03 §標記設定 第 14–29 條): the stored settings as editable values,
 * the config text they read as, the check of a typed or loaded text against
 * the stored choices (a missing output type is a problem, S147), a template's
 * text, and the save's body. It reuses New Task's document, checker and text
 * formats; only the declarations decide which keys exist (Hard Rule 5).
 */
import type {
  TaskLabelConfigUpdate,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import {
  fromConfigDocument,
  keptOnTypes,
  normalizeConfigDocument,
  parseConfigText,
  serializeConfig,
  toConfigDocument,
  type ConfigDraft,
  type ConfigFormat,
  type ConfigValues,
} from "../../../task-new/label-config/config-document";
import type { EditorProblem } from "../../../task-new/label-config/config-editor";
import { defaultSettings } from "../../../task-new/label-config/output-config";
import {
  validateTaskConfig,
  type TaskConfigCatalog,
} from "../../../task-new/label-config/validate-task-config";
import type { LabelSettingsValues } from "../settings-edit-store";

/** The stored label settings as editable values. */
export function labelValuesOf(
  detail: TaskSettingsDetailData,
  catalog: TaskConfigCatalog,
): LabelSettingsValues {
  return fromConfigDocument(detail.config, catalog);
}

/** The document draft of `values` under the stored choices. */
function draftOf(values: LabelSettingsValues, detail: TaskSettingsDetailData): ConfigDraft {
  return {
    inputTypeKey: detail.inputType === "" ? null : detail.inputType,
    outputTypeKeys: detail.outputTypes,
    outputSettings: values.outputSettings,
    itemNames: values.itemNames,
  };
}

/** The whole configuration of `values` as text in `format`. */
export function labelConfigText(
  values: LabelSettingsValues,
  detail: TaskSettingsDetailData,
  catalog: TaskConfigCatalog,
  format: ConfigFormat,
): string {
  return serializeConfig(toConfigDocument(draftOf(values, detail), catalog), format);
}

/**
 * A text's check: its first problem, or the values it applies. `keptOn` names
 * the output types whose switch the text turned off and the platform keeps on,
 * in the task's order; none when the text does not pass.
 */
export type ConfigCheck = { keptOn: string[] } & (
  { problem: EditorProblem; values: null } | { problem: null; values: ConfigValues }
);

/**
 * Checks `text` as a whole configuration against the stored choices: parsed,
 * read-in settings cleaned (S153), then the shared checker. Nothing is changed.
 */
export function checkConfigText(
  text: string,
  format: ConfigFormat,
  detail: TaskSettingsDetailData,
  catalog: TaskConfigCatalog,
): ConfigCheck {
  const parsed = parseConfigText(text, format);
  if (!("value" in parsed)) {
    return { problem: { kind: "syntax", error: parsed.syntaxError }, values: null, keptOn: [] };
  }
  const document = normalizeConfigDocument(parsed.value, catalog);
  const selection = { inputType: detail.inputType, outputTypes: detail.outputTypes };
  const [problem] = validateTaskConfig(document, selection, catalog);
  if (problem !== undefined) {
    return { problem: { kind: "config", problem }, values: null, keptOn: [] };
  }
  return {
    problem: null,
    values: fromConfigDocument(document, catalog),
    keptOn: keptOnTypes(parsed.value, detail.outputTypes, catalog),
  };
}

/**
 * The whole configuration with one type's settings replaced by its template
 * (its defaults when it declares none), in `format`; the rest stays.
 */
export function templateConfigText(
  values: LabelSettingsValues,
  detail: TaskSettingsDetailData,
  catalog: TaskConfigCatalog,
  key: string,
  format: ConfigFormat,
): string {
  const declaration = Object.hasOwn(catalog.declarations, key)
    ? catalog.declarations[key]
    : undefined;
  const template =
    declaration === undefined ? {} : (declaration.template ?? defaultSettings(declaration));
  const replaced = { ...values, outputSettings: { ...values.outputSettings, [key]: template } };
  return labelConfigText(replaced, detail, catalog, format);
}

/** The save's body: the whole configuration and the file name an applied upload brings. */
export function labelConfigBody(
  values: LabelSettingsValues,
  revision: string,
  fileName: string | null,
  detail: TaskSettingsDetailData,
  catalog: TaskConfigCatalog,
): TaskLabelConfigUpdate {
  return {
    revision,
    config: { ...toConfigDocument(draftOf(values, detail), catalog) },
    configFileName: fileName,
  };
}
