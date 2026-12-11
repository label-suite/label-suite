/**
 * The list title (spec 03-02 §清單標題 第 1–11 條; clarification Q1, Q16):
 * which field titles each item in the labeling list, the options offered, the
 * fall-back to auto when the chosen field stops being valid, and the first
 * three titles of the preview, from the Worker's bounded title rows
 * (record-views.ts; auto's texts and ids are capped there). Pure; the words 「（空白）」 and the row label
 * are the view's.
 */
import type { TitleRow } from "../dataset/record-views";
import { roleOf, type FieldRoles } from "../field-role";

/** How many titles the preview lists. */
const PREVIEW_COUNT = 3;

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

function autoLine(
  row: TitleRow,
  number: number,
  columns: readonly string[],
  roles: FieldRoles,
  dialogue: ListTitleDialogue | null,
): ListTitleLine {
  const cells = new Map(row.cells);
  for (const column of columns) {
    if (roleOf(roles, column) !== "input") continue;
    const cell = cells.get(column);
    const text =
      dialogue?.column === column
        ? (cell?.turns.find(([key]) => key === dialogue.text)?.[1] ?? "")
        : (cell?.text ?? "");
    if (text.trim() !== "") return { kind: "text", text };
  }
  if (columns.includes("id") && roleOf(roles, "id") !== "output" && row.id !== null) {
    return { kind: "text", text: row.id };
  }
  return { kind: "row", row: number };
}

function chosenLine(row: TitleRow, field: string): ListTitleLine {
  return row.cells.find(([column]) => column === field)?.[1].chosen ?? { kind: "blank" };
}

/**
 * The first three titles. Auto is the labeling list's own rule: the first
 * Input that gives text, uncut; then `id` unless it is Output; then the row
 * number. A chosen field is cut at 40 characters and shows blank when empty.
 */
export function listTitlePreview(
  rows: readonly TitleRow[],
  field: string | null,
  columns: readonly string[],
  roles: FieldRoles,
  dialogue: ListTitleDialogue | null,
): ListTitleLine[] {
  return rows
    .slice(0, PREVIEW_COUNT)
    .map((row, index) =>
      field === null ? autoLine(row, index + 1, columns, roles, dialogue) : chosenLine(row, field),
    );
}
