/**
 * The basics editor's pure side (task-settings-edit design D11; ui-design
 * §畫面狀態 表單驗證; spec 03-03 §基本資料 第 4–13 條): the editable values of
 * the stored settings, the checks 「儲存」 runs before sending, the request
 * bodies, and where a platform `400` lands. Only the stored columns can be
 * given a role; nothing here reads a record.
 */
import type {
  TaskBasicInfoDraft,
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import type { FieldRole } from "../../../task-new/field-role";
import type { BasicInfoValues } from "../settings-edit-store";
import type { SaveFieldError } from "../use-task-settings";

/** One field's message after a check: the locale key and its values. */
export interface FieldMessage {
  /** The `taskDetail` key. */
  key: string;
  /** The key's values. */
  values?: Record<string, string | number>;
}

/** The fields a basics check can mark, in the editor's order. */
export const BASIC_FIELDS = ["name", "roles", "selection"] as const;

/** One of those fields. */
export type BasicField = (typeof BASIC_FIELDS)[number];

/** Each marked field's message. */
export type BasicErrors = Partial<Record<BasicField, FieldMessage>>;

/** The ids a check moves focus to, one per field. */
export const BASIC_FIELD_IDS: Readonly<Record<BasicField, string>> = {
  name: "settings-basic-name",
  roles: "settings-basic-roles",
  selection: "settings-basic-selection",
};

/** Moves focus into `field`: the name, the first role select, or the first choice. */
export function focusBasicField(field: BasicField): void {
  const element = document.getElementById(BASIC_FIELD_IDS[field]);
  const target =
    field === "selection"
      ? element?.querySelector<HTMLElement>("[role='checkbox'], [role='radio']")
      : element;
  target?.focus();
}

/** The stored basics as editable values. */
export function basicValuesOf(detail: TaskSettingsDetailData): BasicInfoValues {
  return {
    name: detail.name,
    categoryKeys: [...detail.categories],
    inputTypeKey: detail.inputType === "" ? null : detail.inputType,
    outputTypeKeys: [...detail.outputTypes],
    fieldRoles: { ...detail.fieldRoles },
    threadEnabled: detail.threadFields !== null,
  };
}

/**
 * The impact check's body: the draft with the revision read when the edit
 * started. The list title cannot be edited here yet, so the stored one goes back.
 */
export function basicDraftBody(
  draft: BasicInfoValues,
  revision: string,
  detail: TaskSettingsDetailData,
): TaskBasicInfoDraft {
  return {
    revision,
    name: draft.name,
    categories: [...draft.categoryKeys],
    inputType: draft.inputTypeKey ?? "",
    outputTypes: [...draft.outputTypeKeys],
    fieldRoles: { ...draft.fieldRoles },
    listTitle: detail.listTitle,
    threadFields: draft.threadEnabled ? detail.threadFields : null,
  };
}

function inputCount(roles: Readonly<Record<string, FieldRole>>): number {
  return Object.values(roles).filter((role) => role === "input").length;
}

/** The roles field's message, if any: the input count, then the list title's column. */
function rolesMessage(
  draft: BasicInfoValues,
  detail: TaskSettingsDetailData,
  options: TaskCreationOptionsData,
): FieldMessage | undefined {
  const input = options.inputTypes.find((type) => type.key === draft.inputTypeKey);
  if (input !== undefined && inputCount(draft.fieldRoles) !== input.inputFieldCount) {
    return {
      key: "settings.basic.errors.inputCount",
      values: { name: input.name, count: input.inputFieldCount },
    };
  }
  const title = detail.listTitle;
  const role = title === null ? undefined : draft.fieldRoles[title];
  if (title !== null && (role === "output" || role === "unused")) {
    return { key: "settings.basic.errors.listTitleColumn", values: { column: title } };
  }
  return undefined;
}

/** The checks 「儲存」 runs before sending, by field; empty when everything passes. */
export function checkBasicInfo(
  draft: BasicInfoValues,
  detail: TaskSettingsDetailData,
  options: TaskCreationOptionsData,
): BasicErrors {
  const errors: BasicErrors = {};
  if (draft.name.trim() === "") errors.name = { key: "settings.basic.errors.nameRequired" };
  const roles = rolesMessage(draft, detail, options);
  if (roles !== undefined) errors.roles = roles;
  const chosen =
    draft.categoryKeys.length > 0 && draft.inputTypeKey !== null && draft.outputTypeKeys.length > 0;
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
  draft: BasicInfoValues,
  detail: TaskSettingsDetailData,
  options: TaskCreationOptionsData,
): [BasicField, FieldMessage] | null {
  if (item.field === "name") return ["name", { key: "settings.basic.errors.nameRequired" }];
  if (SELECTION_FIELDS.has(item.field)) {
    return ["selection", { key: "settings.basic.errors.selectionIncomplete" }];
  }
  if (item.field === "fieldRoles") {
    const message = rolesMessage(draft, detail, options);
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
  draft: BasicInfoValues,
  detail: TaskSettingsDetailData,
  options: TaskCreationOptionsData,
): { errors: BasicErrors; unplaced: boolean } {
  const errors: BasicErrors = {};
  let unplaced = items.length === 0;
  for (const item of items) {
    const placed = serverField(item, draft, detail, options);
    if (placed === null) unplaced = true;
    else errors[placed[0]] = placed[1];
  }
  return { errors, unplaced };
}
