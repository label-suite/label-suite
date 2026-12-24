/**
 * Bounded views of a file's first records (task-new-basics design D2, revised
 * after the Codex re-review of d92b92be). The Worker builds them; the page
 * never receives a record. Each view serves one purpose and every string in
 * it is capped, so one enormous first record costs the page a few kilobytes:
 *
 * - the field-preview table's first 2 rows: per cell a display string
 *   (`CELL_TEXT_MAX`, 200) and the hover's raw JSON (`CELL_RAW_MAX`) with a
 *   `truncated` flag;
 * - the list title's first 3 rows: per column the chosen-field title (the
 *   40-character rule), the text or the size auto would use and what the first
 *   turn has in each dialogue sub-field (`TITLE_TEXT_MAX`), and the `id` text;
 * - dialogue detection's first 20 rows: per column only the structure of its
 *   turns (sub-field names and what their values are), at most
 *   `TURN_KEYS_MAX` sub-fields;
 * - step two's preview of the first record (task-new-output-settings design
 *   D4): per column a string's first `PREVIEW_TEXT_MAX` characters, any other
 *   value's indented JSON as far, and an object array's first
 *   `PREVIEW_TURNS_MAX` turns. Built per column, not per role, so changing a
 *   role in step one never reads the file again.
 */
import { textLength } from "@/components/answer-controls/text-positions";

import { boundedJson } from "./bounded-json";
import { isPlainObject, type DatasetRecord } from "./record-source";

/**
 * How many characters a table cell's display string keeps: the cell shows one
 * truncated line, and the hover takes the raw JSON (`CELL_RAW_MAX`).
 */
export const CELL_TEXT_MAX = 200;
/** How many characters a table cell's hover (raw JSON) keeps. */
export const CELL_RAW_MAX = 600;
/** How many characters an auto list title, a dialogue text or an `id` text keeps. */
export const TITLE_TEXT_MAX = 2_000;
/** How many characters a chosen field's list title keeps before the ellipsis (spec 清單標題). */
export const CHOSEN_TITLE_MAX = 40;
/** How many characters a record reference (`id`) keeps. */
export const REF_MAX = 200;
/** How many sub-fields of a column's turns are described. */
export const TURN_KEYS_MAX = 100;
/** How many characters a sub-field name may have to be described. */
export const KEY_NAME_MAX = 200;
/** How many rows each view keeps. */
export const TABLE_ROWS = 2;
export const TITLE_ROWS = 3;
export const SHAPE_ROWS = 20;
/** How many characters of a first-record value step two's preview keeps. */
export const PREVIEW_TEXT_MAX = 500;
/** How many turns of a first-record dialogue the preview keeps. */
export const PREVIEW_TURNS_MAX = 50;
/** How many characters of one turn's sub-field value the preview keeps. */
export const PREVIEW_TURN_TEXT_MAX = 500;

/** What a table cell shows: an array's length (worded by the page) or a text. */
export type CellSummary = { kind: "array"; length: number } | { kind: "text"; text: string };

/** One table cell; a column the record lacks has no cell. */
export interface PreviewCell {
  /** The display. */
  summary: CellSummary;
  /** The raw JSON for the hover, at most `CELL_RAW_MAX` characters. */
  raw: string;
  /** The raw JSON was longer than `CELL_RAW_MAX`. */
  truncated: boolean;
}

/** One table row: the cells of the columns the record has. */
export type TableRow = [string, PreviewCell][];

/** A chosen field's list title for one record. */
export type ChosenTitle = { kind: "text"; text: string } | { kind: "blank" };

/** How much a list or an object holds: "turns" when an object is in the list, which may be a dialogue. */
export interface ValueSize {
  /** What is counted. */
  kind: "turns" | "items" | "fields";
  /** How many there are, at least 1. */
  count: number;
}

/** What the first turn has in one sub-field. */
export interface FirstTurnField {
  /** Its string, number or boolean as text, else "". */
  first: string;
  /** Every turn has a string there, so it can be the dialogue's text. */
  always: boolean;
}

/** What the list title needs about one column of one record. */
export interface TitleCell {
  /** The title when this column is chosen. */
  chosen: ChosenTitle;
  /** The text auto takes from it: a non-blank string, a number or a boolean, else "". */
  text: string;
  /** The size auto takes from a list or an object; null for an empty one or another value. */
  size: ValueSize | null;
  /** For an array of objects: the first turn's sub-fields. */
  turns: [string, FirstTurnField][];
}

/** One list-title row. */
export interface TitleRow {
  /** The `id` as text; null when missing. */
  id: string | null;
  /** The columns the record has. */
  cells: [string, TitleCell][];
}

/** What one sub-field's values are over a column's turns in one record. */
export interface TurnKeyFlags {
  /** A string in every turn. */
  text: boolean;
  /** A string or number in every turn. */
  turnId: boolean;
  /** A string, number, null or absent in every turn. */
  scalar: boolean;
  /** Non-empty in some turn. */
  filled: boolean;
}

/** One column's value in one record: null when it is not a non-empty array of objects. */
export type TurnShape = { keys: [string, TurnKeyFlags][] } | null;

/** One detection row: the columns whose value is neither absent nor null. */
export type ShapeRow = [string, TurnShape][];

/** A dialogue column's turns in the first record. */
export interface FirstRecordTurns {
  /** How many turns the column has. */
  count: number;
  /** The first turns, each its string, number (as text) and null sub-fields. */
  turns: [string, string | null][][];
  /** Some turn lost a sub-field or characters, or the budget dropped turns. */
  truncated: boolean;
}

/**
 * One column's value in the first record: a string (`text`), any other value
 * as indented JSON (`raw`, with `turns` for an object array), `empty` when the
 * record lacks it or holds null, or `omitted` when the summary had no room for
 * it (summary-budget.ts). `omitted` is not empty: the value is only not here.
 */
export type FirstRecordCell =
  | { kind: "text"; text: string; length: number; truncated: boolean }
  | {
      kind: "raw";
      json: string;
      length: number;
      truncated: boolean;
      turns: FirstRecordTurns | null;
    }
  | { kind: "empty" }
  | { kind: "omitted" };

/** The first record for step two's preview: one cell per `SourceSummary.columns` entry. */
export interface FirstRecordView {
  /** The cells, in the columns' order; the names are not repeated. */
  cells: FirstRecordCell[];
}

/** `text` cut at `max` characters with an ellipsis, never splitting a surrogate pair. */
export function capText(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = /[\uD800-\uDBFF]/.test(text.charAt(max - 1)) ? max - 1 : max;
  return `${text.slice(0, end)}…`;
}

function rawText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function isObjectArray(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0 && isPlainObject(value[0]);
}

function isMissing(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  if (isPlainObject(value)) return Object.keys(value).length === 0;
  return false;
}

function cellSummary(value: unknown): CellSummary {
  if (value === null) return { kind: "text", text: "" };
  if (Array.isArray(value)) return { kind: "array", length: value.length };
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    const named = keys.slice(0, 3).join(", ");
    return {
      kind: "text",
      text: capText(`{${named}${keys.length > 3 ? ", …" : ""}}`, CELL_TEXT_MAX),
    };
  }
  return { kind: "text", text: capText(rawText(value), CELL_TEXT_MAX) };
}

/** The table row of one record. */
export function tableRow(record: DatasetRecord): TableRow {
  return Object.entries(record).map(([column, value]) => {
    const raw = rawText(value);
    return [
      column,
      {
        summary: cellSummary(value),
        raw: raw.slice(0, CELL_RAW_MAX),
        truncated: raw.length > CELL_RAW_MAX,
      },
    ];
  });
}

/** A record's `id` (or any value) as text, as the list title and references show it. */
export function asText(value: unknown, max: number): string {
  if (typeof value === "string") return capText(value, max);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return capText(JSON.stringify(value), max);
}

/** A chosen object-array column's text: the first item's `text`, else its first string. */
function firstItemText(items: readonly unknown[]): unknown {
  const first = items[0];
  if (!isPlainObject(first)) return undefined;
  if (typeof first.text === "string") return first.text;
  return Object.values(first).find((value) => typeof value === "string");
}

function chosenTitle(raw: unknown): ChosenTitle {
  const value = isObjectArray(raw) ? firstItemText(raw) : raw;
  if (isMissing(value)) return { kind: "blank" };
  // 82 code units hold at least 41 characters: enough to know whether to cut.
  const head = Array.from(rawText(value).slice(0, CHOSEN_TITLE_MAX * 2 + 2));
  return head.length > CHOSEN_TITLE_MAX
    ? { kind: "text", text: `${head.slice(0, CHOSEN_TITLE_MAX).join("")}…` }
    : { kind: "text", text: head.join("") };
}

function turnKeys(turns: readonly unknown[]): string[] {
  const keys = new Set<string>();
  for (const turn of turns) {
    if (!isPlainObject(turn)) continue;
    for (const key of Object.keys(turn)) {
      if (keys.size >= TURN_KEYS_MAX) return [...keys];
      if (key.length <= KEY_NAME_MAX) keys.add(key);
    }
  }
  return [...keys];
}

/** A string, a number or a boolean as text; null for anything else. */
function scalarText(value: unknown): string | null {
  if (typeof value === "string") return value;
  return typeof value === "number" || typeof value === "boolean" ? String(value) : null;
}

function valueSize(value: unknown): ValueSize | null {
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    return { kind: value.some(isPlainObject) ? "turns" : "items", count: value.length };
  }
  const count = isPlainObject(value) ? Object.keys(value).length : 0;
  return count === 0 ? null : { kind: "fields", count };
}

/** What the first turn has in each of its sub-fields; nothing when it is no object. */
function firstTurn(value: readonly unknown[]): [string, FirstTurnField][] {
  const first = value[0];
  if (!isPlainObject(first)) return [];
  return turnKeys([first]).map((key) => [
    key,
    {
      first: capText(scalarText(ownField(first, key)) ?? "", TITLE_TEXT_MAX),
      always: value.every((turn) => isPlainObject(turn) && typeof ownField(turn, key) === "string"),
    },
  ]);
}

/** The list-title row of one record. */
export function titleRow(record: DatasetRecord): TitleRow {
  return {
    id: isMissing(record.id) ? null : asText(record.id, TITLE_TEXT_MAX),
    cells: Object.entries(record).map(([column, value]) => {
      const text = scalarText(value) ?? "";
      return [
        column,
        {
          chosen: chosenTitle(value),
          text: text.trim() === "" ? "" : capText(text, TITLE_TEXT_MAX),
          size: valueSize(value),
          turns: Array.isArray(value) ? firstTurn(value) : [],
        },
      ];
    }),
  };
}

function isScalarOrEmpty(value: unknown): boolean {
  return (
    value === undefined || value === null || typeof value === "string" || typeof value === "number"
  );
}

/** The turn's own sub-field; `turn["constructor"]` would read the built-in of a turn without it. */
function ownField(turn: DatasetRecord, key: string): unknown {
  return Object.hasOwn(turn, key) ? turn[key] : undefined;
}

function turnShape(value: unknown): TurnShape {
  if (!Array.isArray(value) || value.length === 0) return null;
  const turns = value.filter(isPlainObject);
  if (turns.length !== value.length) return null;
  return {
    keys: turnKeys(turns).map((key) => {
      const values = turns.map((turn) => ownField(turn, key));
      return [
        key,
        {
          text: values.every((item) => typeof item === "string"),
          turnId: values.every((item) => typeof item === "string" || typeof item === "number"),
          scalar: values.every(isScalarOrEmpty),
          filled: values.some((item) => item !== undefined && item !== null && item !== ""),
        },
      ];
    }),
  };
}

/** The detection row of one record. */
export function shapeRow(record: DatasetRecord): ShapeRow {
  return Object.entries(record)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([column, value]) => [column, turnShape(value)]);
}

/** `text`'s first `max` UTF-16 units, never ending inside a surrogate pair. */
export function headOf(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = /[\uD800-\uDBFF]/.test(text.charAt(max - 1)) ? max - 1 : max;
  return text.slice(0, end);
}

/** One turn's string, number and null sub-fields; whether any was dropped or cut. */
function previewTurn(turn: unknown): { entries: [string, string | null][]; cut: boolean } {
  if (!isPlainObject(turn)) return { entries: [], cut: true };
  const entries: [string, string | null][] = [];
  let cut = false;
  for (const [key, value] of Object.entries(turn)) {
    if (entries.length >= TURN_KEYS_MAX || key.length > KEY_NAME_MAX) {
      cut = true;
      continue;
    }
    if (value === null) entries.push([key, null]);
    else if (typeof value === "string" || typeof value === "number") {
      const text = String(value);
      const kept = headOf(text, PREVIEW_TURN_TEXT_MAX);
      if (kept.length < text.length) cut = true;
      entries.push([key, kept]);
    }
  }
  return { entries, cut };
}

function previewTurns(items: readonly unknown[]): FirstRecordTurns {
  const kept = items.slice(0, PREVIEW_TURNS_MAX).map(previewTurn);
  return {
    count: items.length,
    turns: kept.map((turn) => turn.entries),
    truncated: kept.some((turn) => turn.cut),
  };
}

function firstRecordCell(value: unknown): FirstRecordCell {
  if (value === undefined || value === null) return { kind: "empty" };
  if (typeof value === "string") {
    const text = headOf(value, PREVIEW_TEXT_MAX);
    // In characters, as the dataset's positions are, and over the whole text.
    const length = textLength(value);
    return { kind: "text", text, length, truncated: text.length < value.length };
  }
  // Never the whole JSON: a huge nested value would cost the Worker its memory.
  const { text, truncated } = boundedJson(value, PREVIEW_TEXT_MAX);
  const json = headOf(text, PREVIEW_TEXT_MAX);
  return {
    kind: "raw",
    json,
    // Exact when the whole JSON fit; when cut, at least the characters read (design D4).
    length: text.length,
    truncated,
    turns: isObjectArray(value) ? previewTurns(value) : null,
  };
}

/** Step two's view of a source's first record, one cell per column of `columns`. */
export function firstRecordView(
  record: DatasetRecord,
  columns: readonly string[],
): FirstRecordView {
  return {
    cells: columns.map((column) =>
      firstRecordCell(Object.hasOwn(record, column) ? record[column] : undefined),
    ),
  };
}
