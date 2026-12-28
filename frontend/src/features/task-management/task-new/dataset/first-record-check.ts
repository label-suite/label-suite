/**
 * The validation of step two's first-record view in a Worker's summary
 * (task-new-output-settings design D4): null, or exactly one cell per column,
 * every string within its cap and the whole within `FIRST_RECORD_BUDGET`.
 */
import { textLength } from "@/components/answer-controls/text-positions";

import { MAX_COLUMNS, count, exact, list, text } from "./message-guards";
import {
  KEY_NAME_MAX,
  PREVIEW_TEXT_MAX,
  PREVIEW_TURNS_MAX,
  PREVIEW_TURN_TEXT_MAX,
  TURN_KEYS_MAX,
  type FirstRecordCell,
  type FirstRecordTurns,
  type FirstRecordView,
} from "./record-views";
import { FIRST_RECORD_BUDGET, payloadWeight } from "./summary-budget";

function isTurnEntry(value: unknown): value is [string, string | null] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    text(value[0], KEY_NAME_MAX) &&
    (value[1] === null ||
      (typeof value[1] === "string" && value[1].length <= PREVIEW_TURN_TEXT_MAX))
  );
}

function isTurn(value: unknown): value is [string, string | null][] {
  return list(value, TURN_KEYS_MAX, isTurnEntry);
}

function isTurns(value: unknown): value is FirstRecordTurns | null {
  if (value === null) return true;
  return (
    exact(value, ["count", "turns", "truncated"]) &&
    count(value.count) &&
    list(value.turns, PREVIEW_TURNS_MAX, isTurn) &&
    value.turns.length <= value.count &&
    typeof value.truncated === "boolean"
  );
}

/** A preview string: at most `PREVIEW_TEXT_MAX` long, of a value of `length` characters. */
function isPreviewText(value: unknown, length: unknown, truncated: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length <= PREVIEW_TEXT_MAX &&
    count(length) &&
    textLength(value) <= length &&
    typeof truncated === "boolean"
  );
}

function isFirstRecordCell(value: unknown): value is FirstRecordCell {
  if (exact(value, ["kind"])) return value.kind === "empty" || value.kind === "omitted";
  if (exact(value, ["kind", "text", "length", "truncated"])) {
    return value.kind === "text" && isPreviewText(value.text, value.length, value.truncated);
  }
  return (
    exact(value, ["kind", "json", "length", "truncated", "turns"]) &&
    value.kind === "raw" &&
    isPreviewText(value.json, value.length, value.truncated) &&
    isTurns(value.turns)
  );
}

/** Step two's first-record view: null, or one cell per column within its budget. */
export function isFirstRecord(value: unknown, columns: number): value is FirstRecordView | null {
  if (value === null) return true;
  return (
    exact(value, ["cells"]) &&
    list(value.cells, MAX_COLUMNS, isFirstRecordCell) &&
    value.cells.length === columns &&
    payloadWeight(value) <= FIRST_RECORD_BUDGET
  );
}
