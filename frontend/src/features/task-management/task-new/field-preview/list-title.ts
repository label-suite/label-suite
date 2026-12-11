/**
 * The list title (spec 03-02 §清單標題 第 1–11 條; clarification Q1, Q16):
 * which field titles each item in the labeling list, the options offered, the
 * fall-back to auto when the chosen field stops being valid, and the first
 * three titles of the preview. Pure; the words 「（空白）」 and the row label
 * are the view's.
 */
import { isMissingValue } from "../dataset/field-profile";
import { isPlainObject, type DatasetRecord } from "../dataset/record-source";
import { roleOf, type FieldRoles } from "../field-role";

/** How many titles the preview lists. */
const PREVIEW_COUNT = 3;
/** How many characters a chosen field's title keeps before the ellipsis. */
const TITLE_MAX_CHARACTERS = 40;

/** The chosen list title field and whether the fall-back notice shows. */
export interface ListTitleState {
  /** The chosen column; null is auto. */
  field: string | null;
  /** True after a chosen field fell back to auto, until the user picks again or removes every file. */
  stale: boolean;
}

/** The list title before any choice. */
export const AUTO_LIST_TITLE: ListTitleState = { field: null, stale: false };

/** One option besides auto. */
export interface ListTitleOption {
  /** The column. */
  column: string;
  /** True for an object-array column, titled by its first item's text. */
  firstItemText: boolean;
}

/** One preview line. */
export type ListTitleLine =
  { kind: "text"; text: string } | { kind: "blank" } | { kind: "row"; row: number };

/** The confirmed dialogue column and its text field, when there is one. */
export interface ListTitleDialogue {
  /** The dialogue's Input column. */
  column: string;
  /** The sub-field holding each turn's text. */
  text: string;
}

/** True when `column` may be the list title: Input, Evidence, or an `id` that is not Output. */
export function isListTitleCandidate(column: string, roles: FieldRoles): boolean {
  const role = roleOf(roles, column);
  return role === "input" || role === "evidence" || (column === "id" && role !== "output");
}

function isObjectArray(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0 && isPlainObject(value[0]);
}

/**
 * The options besides auto, in column order; Output columns never appear.
 * `objectArrayColumns` are the columns holding an array of objects in some
 * record (from the files' summaries), titled by their first item's text.
 */
export function listTitleOptions(
  objectArrayColumns: readonly string[],
  columns: readonly string[],
  roles: FieldRoles,
): ListTitleOption[] {
  return columns
    .filter((column) => isListTitleCandidate(column, roles))
    .map((column) => ({ column, firstItemText: objectArrayColumns.includes(column) }));
}

/**
 * The state after columns or roles changed: a chosen field that is no longer
 * a valid option falls back to auto and raises the notice; the notice itself
 * stays until the user picks again.
 */
export function reconcileListTitle(
  state: ListTitleState,
  columns: readonly string[],
  roles: FieldRoles,
): ListTitleState {
  if (state.field === null) return state;
  const valid = columns.includes(state.field) && isListTitleCandidate(state.field, roles);
  return valid ? state : { field: null, stale: true };
}

/** A chosen object-array column's text: the first item's `text`, else its first string. */
function firstItemText(items: readonly unknown[]): unknown {
  const first = items[0];
  if (!isPlainObject(first)) return undefined;
  if (typeof first.text === "string") return first.text;
  return Object.values(first).find((value) => typeof value === "string");
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function chosenLine(record: DatasetRecord, field: string): ListTitleLine {
  const raw = record[field];
  const value = isObjectArray(raw) ? firstItemText(raw) : raw;
  if (isMissingValue(value)) return { kind: "blank" };
  const characters = Array.from(asText(value));
  return characters.length > TITLE_MAX_CHARACTERS
    ? { kind: "text", text: `${characters.slice(0, TITLE_MAX_CHARACTERS).join("")}…` }
    : { kind: "text", text: characters.join("") };
}

/** A dialogue column's text: its turns' text joined; never an object forced into text. */
function dialogueText(value: unknown, textField: string): string {
  if (!Array.isArray(value)) return "";
  return value
    .map((turn) => (isPlainObject(turn) ? turn[textField] : undefined))
    .filter((text): text is string => typeof text === "string" && text.trim() !== "")
    .join(" ");
}

function autoLine(
  record: DatasetRecord,
  row: number,
  columns: readonly string[],
  roles: FieldRoles,
  dialogue: ListTitleDialogue | null,
): ListTitleLine {
  for (const column of columns) {
    if (roleOf(roles, column) !== "input") continue;
    const value = record[column];
    const text =
      dialogue?.column === column
        ? dialogueText(value, dialogue.text)
        : typeof value === "string"
          ? value
          : "";
    if (text.trim() !== "") return { kind: "text", text };
  }
  const id = record.id;
  if (columns.includes("id") && roleOf(roles, "id") !== "output" && !isMissingValue(id)) {
    return { kind: "text", text: asText(id) };
  }
  return { kind: "row", row };
}

/**
 * The first three titles. Auto is the labeling list's own rule: the first
 * Input that gives text, uncut; then `id` unless it is Output; then the row
 * number. A chosen field is cut at 40 characters and shows blank when empty.
 */
export function listTitlePreview(
  records: readonly DatasetRecord[],
  field: string | null,
  columns: readonly string[],
  roles: FieldRoles,
  dialogue: ListTitleDialogue | null,
): ListTitleLine[] {
  return records
    .slice(0, PREVIEW_COUNT)
    .map((record, index) =>
      field === null
        ? autoLine(record, index + 1, columns, roles, dialogue)
        : chosenLine(record, field),
    );
}
