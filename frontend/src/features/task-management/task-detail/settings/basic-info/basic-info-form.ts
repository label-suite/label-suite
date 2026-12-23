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

import {
  classificationFile,
  type ClassificationFile,
} from "../../../dataset-classification/classification-files";
import {
  checkClassification,
  type ClassificationCheck,
} from "../../../dataset-classification/classification-problems";
import {
  datasetErrorLines,
  type DatasetErrorContext,
  type DatasetErrorT,
  type DatasetProblem,
} from "../../../dataset-classification/dataset-error-text";
import { fieldRolesOf, threadFieldsOf } from "../../../task-new/create/create-task-payload";
import { currentRoles } from "../../../task-new/dataset-draft";
import { sourceKey } from "../../../task-new/dataset/record-source";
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
    }
  | {
      /** The new file whose classification or review is not complete. */
      fileId: string;
    }
  | {
      /** What the platform refused, worded in the interface language when drawn. */
      refused: readonly DatasetProblem[];
      /** What the positions are turned back into names with. */
      context: DatasetErrorContext;
    };

/** The fields a basics check can mark, in the editor's order. */
export const BASIC_FIELDS = ["name", "dataset", "roles", "classification", "selection"] as const;

/** One of those fields. */
export type BasicField = (typeof BASIC_FIELDS)[number];

/** Each marked field's message. */
export type BasicErrors = Partial<Record<BasicField, FieldMessage>>;

/** The ids a check moves focus to, one per field. */
export const BASIC_FIELD_IDS: Readonly<Record<BasicField, string>> = {
  name: "settings-basic-name",
  dataset: "settings-basic-dataset",
  roles: "settings-basic-roles",
  classification: "settings-basic-classification",
  selection: "settings-basic-selection",
};

/** What takes the focus inside a field that is a group: its first choice, or its first problem. */
const FOCUS_INSIDE: Partial<Record<BasicField, string>> = {
  classification:
    "select[aria-invalid='true'], fieldset[aria-describedby] input, textarea[aria-invalid='true']",
  selection: "[role='checkbox'], [role='radio']",
};

/** Moves focus into `field`: the control itself, or the right one inside a group. */
export function focusBasicField(field: BasicField): void {
  const element = document.getElementById(BASIC_FIELD_IDS[field]);
  const inside = FOCUS_INSIDE[field];
  const target = inside === undefined ? element : element?.querySelector<HTMLElement>(inside);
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

/** The files added in this edit, and what is still missing in them (design D9). */
export function newFilesClassification(
  values: BasicInfoValues,
  options: TaskCreationOptionsData,
): { files: ClassificationFile[]; check: ClassificationCheck } {
  const { data } = values;
  const key = data.sourcePath === null ? null : sourceKey(data.sourcePath);
  const files = data.files.flatMap((file) => {
    const summary = key === null ? null : file.summaries.get(key);
    return summary == null || summary.count === 0
      ? []
      : [classificationFile(file.id, file.name, summary)];
  });
  const check = checkClassification({
    files,
    state: data.classification,
    roles: currentRoles(datasetDraftOf(values)).roles,
    basisMaxLength: options.limits.reviewBasisMaxLength,
  });
  return { files, check };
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
  const { files, check } = newFilesClassification(values, options);
  const stopped = check.files.find((file) => !file.complete);
  // What is missing is said in the classification itself; this only names the file to show.
  if (files.length > 0 && stopped !== undefined) errors.classification = { fileId: stopped.id };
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

/** The codes of a list title the platform takes no more: it goes back to auto, and says so there. */
const LOST_LIST_TITLE: ReadonlySet<string> = new Set(["role_not_allowed", "list_title_column"]);

/**
 * The position as a save with files gives it: the endpoints that take JSON
 * leave the `payload.` out.
 */
function withPayload({ field, code }: SaveFieldError): DatasetProblem {
  const whole = /^(payload|datasetFiles|reviewEvidence|dataset\.files)\b/.test(field);
  return { field: whole ? field : `payload.${field}`, code };
}

/** The field one of the platform's problems is said under; null when none shows it. */
function fieldOf({ field, code }: DatasetProblem): BasicField | null {
  const name = field.replace(/^payload\./, "");
  if (name === "name") return "name";
  if (code === "input_count_mismatch") return "roles";
  if (SELECTION_FIELDS.has(name)) return "selection";
  if (/^(payload\.(fieldRoles|listTitle|threadFields)|dataset\.files)\b/.test(field))
    return "roles";
  if (/^(payload\.dataset\.files|reviewEvidence)\./.test(field)) return "classification";
  if (/^(datasetFiles|payload\.dataset|payload\.rowSource)\b/.test(field)) return "dataset";
  return null;
}

/** What a platform `400` does to the editor. */
export interface PlacedErrors {
  /** Each marked field's message. */
  errors: BasicErrors;
  /** The line at the card's foot; null when every problem has its place. */
  outcome: "failed" | "filesChanged" | null;
  /** The list title goes back to auto. */
  revertTitle: boolean;
}

/**
 * Where a platform `400` lands (ui-design §錯誤碼對到畫面上的字): the name and the
 * task type in the editor's own words, the rest in the dataset's sentences,
 * under the field each is about; the foot says that nothing was saved when a
 * problem has no sentence.
 */
export function placeServerErrors(
  items: readonly SaveFieldError[],
  context: DatasetErrorContext,
  t: DatasetErrorT,
): PlacedErrors {
  const refused = items.map(withPayload);
  if (refused.some(({ code }) => code === "unknown_source")) {
    return { errors: {}, outcome: "filesChanged", revertTitle: false };
  }
  const titleLost = refused.some(({ code }) => LOST_LIST_TITLE.has(code));
  const groups = new Map<BasicField, DatasetProblem[]>();
  let unplaced = items.length === 0;
  for (const item of refused) {
    if (LOST_LIST_TITLE.has(item.code)) continue;
    const field = fieldOf(item);
    if (field === null) unplaced = true;
    else groups.set(field, [...(groups.get(field) ?? []), item]);
  }
  const errors: BasicErrors = {};
  for (const [field, problems] of groups) {
    if (field === "name") errors.name = { key: "settings.basic.errors.nameRequired" };
    else if (field === "selection") {
      errors.selection = { key: "settings.basic.errors.selectionIncomplete" };
    } else {
      // The language only matters for the words, which are written when they are drawn.
      const { lines, unnamed } = datasetErrorLines(problems, context, t, "en");
      if (unnamed) unplaced = true;
      if (lines.length > 0) errors[field] = { refused: problems, context };
    }
  }
  return { errors, outcome: unplaced ? "failed" : null, revertTitle: titleLost };
}
