/**
 * The validation of the list title's rows in a Worker's summary
 * (worker-messages.ts): exact objects, every list and string within its cap.
 */
import { MAX_COLUMNS, MAX_NAME, count, exact, list, pair, text } from "./message-guards";
import {
  CHOSEN_TITLE_MAX,
  KEY_NAME_MAX,
  TITLE_TEXT_MAX,
  TURN_KEYS_MAX,
  type ChosenTitle,
  type FirstTurnField,
  type TitleCell,
  type TitleRow,
  type ValueSize,
} from "./record-views";

function isChosen(value: unknown): value is ChosenTitle {
  if (exact(value, ["kind"])) return value.kind === "blank";
  return (
    exact(value, ["kind", "text"]) &&
    value.kind === "text" &&
    text(value.text, CHOSEN_TITLE_MAX * 2)
  );
}

function isTitleText(value: unknown): value is string {
  return text(value, TITLE_TEXT_MAX);
}

function isSize(value: unknown): value is ValueSize {
  return (
    exact(value, ["kind", "count"]) &&
    (value.kind === "turns" || value.kind === "items" || value.kind === "fields") &&
    count(value.count) &&
    value.count >= 1
  );
}

function isTurnField(value: unknown): value is FirstTurnField {
  return (
    exact(value, ["first", "always"]) &&
    isTitleText(value.first) &&
    typeof value.always === "boolean"
  );
}

function isTitleCell(value: unknown): value is TitleCell {
  return (
    exact(value, ["chosen", "text", "size", "turns"]) &&
    isChosen(value.chosen) &&
    isTitleText(value.text) &&
    (value.size === null || isSize(value.size)) &&
    list(value.turns, TURN_KEYS_MAX, (entry): entry is [string, FirstTurnField] =>
      pair(entry, KEY_NAME_MAX, isTurnField),
    )
  );
}

/** One row of the list title: exact, with every list and string within its cap. */
export function isTitleRow(value: unknown): value is TitleRow {
  return (
    exact(value, ["id", "cells"]) &&
    (value.id === null || isTitleText(value.id)) &&
    list(value.cells, MAX_COLUMNS, (entry): entry is [string, TitleCell] =>
      pair(entry, MAX_NAME, isTitleCell),
    )
  );
}
