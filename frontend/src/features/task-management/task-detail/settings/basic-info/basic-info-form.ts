/**
 * The basics editor's pure side (task-settings-edit design D11; ui-design
 * §畫面狀態 表單驗證; spec 03-03 §基本資料 第 4–13 條): the editable values of
 * the stored settings, the checks 「儲存」 runs before sending, the request
 * bodies, and where a platform `400` lands.
 */
import type {
  TaskBasicInfoDraft,
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import { fieldRolesOf, threadFieldsOf } from "../../../task-new/create/create-task-payload";
import { currentRoles } from "../../../task-new/dataset-draft";
import {
  evaluateStepOne,
  type DataCondition,
  type StepOneConditions,
} from "../../../task-new/step-one-conditions";
import type { BasicInfoValues } from "../settings-edit-store";
import type { SaveFieldError } from "../use-task-settings";
import { storedDataset, type BasicDatasetDraft } from "./basic-dataset";

/** One field's message after a check: a locale key with its values, or a condition of the data. */
export type FieldMessage =
  | {
      /** The `taskDetail` key. */
      key: string;
      /** The key's values. */
      values?: Record<string, string | number>;
    }
  | {
      /** New Task's condition, worded as there. */
      condition: DataCondition;
    };

/** The fields a basics check can mark, in the editor's order. */
export const BASIC_FIELDS = ["name", "dataset", "roles", "selection"] as const;

/** One of those fields. */
export type BasicField = (typeof BASIC_FIELDS)[number];

/** Each marked field's message. */
export type BasicErrors = Partial<Record<BasicField, FieldMessage>>;

/** The ids a check moves focus to, one per field. */
export const BASIC_FIELD_IDS: Readonly<Record<BasicField, string>> = {
  name: "settings-basic-name",
  dataset: "settings-basic-dataset",
  roles: "settings-basic-roles",
  selection: "settings-basic-selection",
};

/** Moves focus into `field`: the name, the upload area, the first role select, or the first choice. */
export function focusBasicField(field: BasicField): void {
  const element = document.getElementById(BASIC_FIELD_IDS[field]);
  const target =
    field === "selection"
      ? element?.querySelector<HTMLElement>("[role='checkbox'], [role='radio']")
      : element;
  target?.focus();
}

/** The stored basics as editable values, before the imported files are read. */
export function basicValuesOf(detail: TaskSettingsDetailData): BasicInfoValues {
  return {
    name: detail.name,
    categoryKeys: [...detail.categories],
    inputTypeKey: detail.inputType === "" ? null : detail.inputType,
    outputTypeKeys: [...detail.outputTypes],
    data: storedDataset(detail),
  };
}

/** The dataset part as New Task's own functions take it. */
export function datasetDraftOf({ data, inputTypeKey }: BasicInfoValues): BasicDatasetDraft {
  return { ...data, inputTypeKey };
}

/** The settings themselves, the same in every request of the basics. */
export function basicFields(values: BasicInfoValues): Omit<TaskBasicInfoDraft, "revision"> {
  const draft = datasetDraftOf(values);
  return {
    name: values.name,
    categories: [...values.categoryKeys],
    inputType: values.inputTypeKey ?? "",
    outputTypes: [...values.outputTypeKeys],
    fieldRoles: fieldRolesOf(draft),
    listTitle: draft.listTitle.field,
    threadFields: threadFieldsOf(draft),
  };
}

/** The impact check's body: the values with the revision read when the edit started. */
export function basicDraftBody(values: BasicInfoValues, revision: string): TaskBasicInfoDraft {
  return { revision, ...basicFields(values) };
}

/** New Task's conditions of the data, over the imported files that stay and the new ones. */
export function dataConditions(
  values: BasicInfoValues,
  options: TaskCreationOptionsData,
): StepOneConditions {
  const { data } = values;
  const ready = data.files.filter((file) => file.status === "ready").length;
  return evaluateStepOne({
    taskName: values.name,
    outputTypeKeys: values.outputTypeKeys,
    inputType: options.inputTypes.find((type) => type.key === values.inputTypeKey) ?? null,
    files: { ready: ready + data.kept.length, reading: data.files.length - ready },
    hasSource: data.sourcePath !== null,
    profile: data.dataset.profile,
    filesWithoutRecords: data.dataset.filesWithoutRecords,
    roles: currentRoles(datasetDraftOf(values)).roles,
    minRecords: options.limits.datasetMinRecords,
  });
}

/** The files' message, if any: none at all, no records, too few, or a file without records. */
function datasetMessage(
  { data }: BasicInfoValues,
  conditions: StepOneConditions,
): FieldMessage | undefined {
  if (!data.read) return undefined;
  if (data.kept.length + data.files.length === 0) {
    return { key: "settings.basic.errors.datasetRequired" };
  }
  if (conditions.fields.recordSource !== null) return { condition: conditions.fields.recordSource };
  const [name] = data.dataset.filesWithoutRecords;
  return name === undefined
    ? undefined
    : {
        condition: {
          kind: "fileWithoutRecords",
          key: "conditions.fileWithoutRecords",
          params: { name },
        },
      };
}

/** The roles' message, if any: how many inputs the input type takes, then a missing value. */
function rolesMessage(
  values: BasicInfoValues,
  options: TaskCreationOptionsData,
  conditions: StepOneConditions,
): FieldMessage | undefined {
  const { roles } = currentRoles(datasetDraftOf(values));
  const input = options.inputTypes.find((type) => type.key === values.inputTypeKey);
  const count = [...roles.values()].filter((role) => role === "input").length;
  if (input !== undefined && count !== input.inputFieldCount) {
    return {
      key: "settings.basic.errors.inputCount",
      values: { name: input.name, count: input.inputFieldCount },
    };
  }
  const [missing] = conditions.fields.missing;
  return missing === undefined ? undefined : { condition: missing };
}

/** The checks 「儲存」 runs before sending, by field; empty when everything passes. */
export function checkBasicInfo(
  values: BasicInfoValues,
  options: TaskCreationOptionsData,
): BasicErrors {
  const errors: BasicErrors = {};
  const conditions = dataConditions(values, options);
  if (values.name.trim() === "") errors.name = { key: "settings.basic.errors.nameRequired" };
  const dataset = datasetMessage(values, conditions);
  if (dataset !== undefined) errors.dataset = dataset;
  // Without a dataset there is no table to give a role in.
  const roles = dataset === undefined ? rolesMessage(values, options, conditions) : undefined;
  if (roles !== undefined) errors.roles = roles;
  const chosen =
    values.categoryKeys.length > 0 &&
    values.inputTypeKey !== null &&
    values.outputTypeKeys.length > 0;
  if (!chosen) errors.selection = { key: "settings.basic.errors.selectionIncomplete" };
  return errors;
}

/** The first marked field in the editor's order, or null. */
export function firstError(errors: BasicErrors): BasicField | null {
  return BASIC_FIELDS.find((field) => errors[field] !== undefined) ?? null;
}

const SELECTION_FIELDS: ReadonlySet<string> = new Set(["categories", "inputType", "outputTypes"]);

/** Where one `400` item lands, or null when no field shows it. */
function serverField(
  item: SaveFieldError,
  values: BasicInfoValues,
  options: TaskCreationOptionsData,
): [BasicField, FieldMessage] | null {
  if (item.field === "name") return ["name", { key: "settings.basic.errors.nameRequired" }];
  if (SELECTION_FIELDS.has(item.field)) {
    return ["selection", { key: "settings.basic.errors.selectionIncomplete" }];
  }
  if (item.field.startsWith("fieldRoles")) {
    const message = rolesMessage(values, options, dataConditions(values, options));
    return message === undefined ? null : ["roles", message];
  }
  return null;
}

/**
 * The fields a platform `400` marks, worded as the editor's own checks; an
 * item no field shows leaves `unplaced` true for the card's foot.
 */
export function placeServerErrors(
  items: readonly SaveFieldError[],
  values: BasicInfoValues,
  options: TaskCreationOptionsData,
): { errors: BasicErrors; unplaced: boolean } {
  const errors: BasicErrors = {};
  let unplaced = items.length === 0;
  for (const item of items) {
    const placed = serverField(item, values, options);
    if (placed === null) unplaced = true;
    else errors[placed[0]] = placed[1];
  }
  return { errors, unplaced };
}
