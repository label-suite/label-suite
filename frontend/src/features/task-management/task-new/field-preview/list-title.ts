/**
 * The list title (spec 03-02 §清單標題 第 1–11 條; clarification Q1, Q16):
 * which field titles each item in the labeling list, the options offered, the
 * fall-back to auto when the chosen field stops being valid, and the first
 * three titles of the preview, from the Worker's bounded title rows
 * (record-views.ts; auto's texts and ids are capped there). Pure; the words
 * come from the caller's translation.
 */
import type { TFunction } from "i18next";

import { CHOSEN_TITLE_MAX, type TitleCell, type TitleRow } from "../dataset/record-views";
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

/**
 * One preview line. "said" is who speaks and the text, `cut` when the chosen
 * field's limit applies to the two together; "items" and "fields" say how much
 * a list or an object holds.
 */
export type ListTitleLine =
  | { kind: "text"; text: string }
  | { kind: "said"; speaker: string; text: string; cut?: boolean }
  | { kind: "items" | "fields"; count: number }
  | { kind: "blank" }
  | { kind: "row"; row: number };

/** The confirmed dialogue column and its fields, when there is one. */
export interface ListTitleDialogue {
  /** The dialogue's Input column. */
  column: string;
  /** The sub-field holding each turn's text. */
  text: string;
  /** The sub-field holding who speaks; null when none is confirmed. */
  speaker: string | null;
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

/**
 * The first turn as a title: null when a turn has no text of its own, so the
 * column is no dialogue in this record, and blank when the first text is.
 */
function firstTurnLine(cell: TitleCell, dialogue: ListTitleDialogue): ListTitleLine | null {
  const fields = new Map(cell.turns);
  const text = fields.get(dialogue.text);
  if (text?.always !== true) return null;
  if (text.first.trim() === "") return { kind: "blank" };
  const speaker = dialogue.speaker === null ? "" : (fields.get(dialogue.speaker)?.first ?? "");
  return speaker.trim() === ""
    ? { kind: "text", text: text.first }
    : { kind: "said", speaker, text: text.first };
}

/** What one Input gives in auto; blank when it gives nothing and the next one is asked. */
function inputLine(cell: TitleCell, dialogue: ListTitleDialogue | null): ListTitleLine {
  const { text, size } = cell;
  if (text !== "") return { kind: "text", text };
  if (size === null || (dialogue !== null && size.kind !== "turns")) return { kind: "blank" };
  const turn = dialogue === null ? null : firstTurnLine(cell, dialogue);
  return turn ?? { kind: size.kind === "fields" ? "fields" : "items", count: size.count };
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
    const cell = cells.get(column);
    if (cell === undefined || roleOf(roles, column) !== "input") continue;
    const line = inputLine(cell, dialogue?.column === column ? dialogue : null);
    if (line.kind !== "blank") return line;
  }
  if (columns.includes("id") && roleOf(roles, "id") !== "output" && row.id !== null) {
    return { kind: "text", text: row.id };
  }
  return { kind: "row", row: number };
}

/** `text` with at most the chosen field's characters, then 「…」. */
function cutChosen(text: string): string {
  const characters = Array.from(text);
  return characters.length > CHOSEN_TITLE_MAX
    ? `${characters.slice(0, CHOSEN_TITLE_MAX).join("")}…`
    : text;
}

function chosenLine(
  row: TitleRow,
  field: string,
  dialogue: ListTitleDialogue | null,
): ListTitleLine {
  const cell = row.cells.find(([column]) => column === field)?.[1];
  if (cell === undefined) return { kind: "blank" };
  const turn = dialogue?.column === field ? firstTurnLine(cell, dialogue) : null;
  if (turn?.kind === "said") return { ...turn, cut: true };
  if (turn?.kind === "text") return { kind: "text", text: cutChosen(turn.text) };
  return turn ?? cell.chosen;
}

/**
 * The first three titles. Auto is the labeling list's own rule: the first
 * Input that gives a text or a size, uncut; then `id` unless it is Output;
 * then the row number. A chosen field is cut at 40 characters and shows blank
 * when empty.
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
      field === null
        ? autoLine(row, index + 1, columns, roles, dialogue)
        : chosenLine(row, field, dialogue),
    );
}

/**
 * The words of one line. The platform writes the same ones for the labeling
 * list; `backend/tests/contracts/list_title_cases.json` holds the two together.
 *
 * @param line The line.
 * @param t The `taskNew` words in the interface language.
 */
export function listTitleText(line: ListTitleLine, t: TFunction<"taskNew">): string {
  switch (line.kind) {
    case "text":
      return line.text;
    case "said": {
      const said = `${line.speaker}${t("fieldPreview.listTitle.colon")}${line.text}`;
      return line.cut === true ? cutChosen(said) : said;
    }
    case "items":
    case "fields": {
      const key = line.count === 1 ? `${line.kind}One` : line.kind;
      return t(`fieldPreview.listTitle.${key}`, { count: line.count });
    }
    case "blank":
      return t("fieldPreview.listTitle.blank");
    case "row":
      return String(line.row);
  }
}
