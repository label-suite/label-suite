/**
 * What the step-two preview shows of the dataset (design D4; ui-design
 * §預覽的共通規則; spec task-label-config 「預覽的文字只取輸入欄位」). It reads
 * only the first record's view the Worker built, column by column, and puts
 * the step-one roles on it here, so a role change never reads the file again.
 *
 * - The input blocks take only Input columns: a value that is not there is
 *   empty, never a background or output column's value, never the sample
 *   text (S154; Hard Rule 6). The sample stands only for "no dataset yet".
 * - A string is cut at 500 characters, 300 for each block of an item pair.
 * - A confirmed dialogue column is shown turn by turn; any other value that is
 *   not a string (an unconfirmed object array, an object, a number) is its
 *   JSON text, never a string picked out of it.
 * - A value the summary had no room for is `omitted`: shown as "cannot be
 *   previewed", never as empty and never as the sample.
 */
import type { DatasetFirstRecord } from "../draft-dataset";
import { PREVIEW_TURN_TEXT_MAX, headOf, type FirstRecordCell } from "../dataset/record-views";
import type { DialogueState } from "../field-preview/dialogue-detect";
import { columnsWithRole, type FieldRoles } from "../field-role";

/** How many characters one input block shows. */
export const PREVIEW_BLOCK_MAX = 500;
/** How many characters each of an item pair's two blocks shows. */
export const PREVIEW_PAIR_BLOCK_MAX = 300;

/** One turn of a confirmed dialogue. */
export interface PreviewTurn {
  /** The turn id: the mapped sub-field's value, else its place from 1. */
  id: string;
  /** The speaker, when a speaker sub-field is mapped. */
  speaker: string | null;
  /** The turn's text; "" when the turn has none. */
  text: string;
  /** The text was cut. */
  truncated: boolean;
  /** No reply-to value: a root turn, not indented. */
  root: boolean;
}

/** What one preview block shows. */
export type PreviewContent =
  | { kind: "sample" }
  | { kind: "text"; text: string; truncated: boolean }
  | { kind: "empty" }
  | { kind: "omitted" }
  | { kind: "dialogue"; turns: PreviewTurn[]; hidden: number };

/** One block, with the column it shows (null for the sample). */
export interface PreviewBlock {
  /** The column's original name, the block's small title in an item pair. */
  column: string | null;
  /** What the block shows. */
  content: PreviewContent;
}

/** The dataset as the preview reads it; null for "no dataset yet". */
export interface PreviewRecord {
  /** The first record's view and the columns its cells follow. */
  firstRecord: DatasetFirstRecord;
  /** The current source's columns, in order. */
  columns: readonly string[];
  /** The current source's roles. */
  roles: FieldRoles;
  /** The dialogue proposal of step one. */
  dialogue: DialogueState;
}

/** The first record's cell for `column`: missing from the file is empty; no view is omitted. */
function cellOf(first: DatasetFirstRecord, column: string): FirstRecordCell {
  if (first.view === null) return { kind: "omitted" };
  const index = first.columns.indexOf(column);
  return index < 0 ? { kind: "empty" } : (first.view.cells[index] ?? { kind: "empty" });
}

function cut(text: string, wasCut: boolean, max: number): PreviewContent {
  const head = headOf(text, max);
  return { kind: "text", text: head, truncated: wasCut || head.length < text.length };
}

function valueOf(entries: readonly [string, string | null][], key: string | null): string | null {
  if (key === null) return null;
  return entries.find(([name]) => name === key)?.[1] ?? null;
}

function dialogueContent(
  turns: NonNullable<Extract<FirstRecordCell, { kind: "raw" }>["turns"]>,
  dialogue: DialogueState,
): PreviewContent {
  const { mapping } = dialogue;
  return {
    kind: "dialogue",
    turns: turns.turns.map((entries, index) => {
      const text = valueOf(entries, mapping.text) ?? "";
      const reply = valueOf(entries, mapping.replyTo);
      return {
        id: valueOf(entries, mapping.turnId) ?? String(index + 1),
        speaker: valueOf(entries, mapping.speaker),
        text,
        truncated: turns.truncated && text.length >= PREVIEW_TURN_TEXT_MAX,
        root: reply === null || reply.trim() === "",
      };
    }),
    hidden: turns.count - turns.turns.length,
  };
}

function isConfirmedDialogue(dialogue: DialogueState, column: string): boolean {
  return dialogue.column === column && !dialogue.declined && dialogue.mapping.text !== null;
}

/** What one column's first value shows within `max` characters. */
function contentOf(record: PreviewRecord, column: string, max: number): PreviewContent {
  const cell = cellOf(record.firstRecord, column);
  switch (cell.kind) {
    case "empty":
    case "omitted":
      return { kind: cell.kind };
    case "text":
      return cut(cell.text, cell.truncated, max);
    case "raw":
      if (!isConfirmedDialogue(record.dialogue, column)) return cut(cell.json, cell.truncated, max);
      // A dialogue whose turns did not fit cannot be shown turn by turn.
      return cell.turns === null
        ? { kind: "omitted" }
        : dialogueContent(cell.turns, record.dialogue);
  }
}

/**
 * The generic input blocks: the sample without a dataset, else one block per
 * Input column (300 characters each for a pair, 500 for one).
 */
export function inputBlocks(record: PreviewRecord | null): PreviewBlock[] {
  if (record === null) return [{ column: null, content: { kind: "sample" } }];
  const inputs = columnsWithRole(record.columns, record.roles, "input");
  if (inputs.length === 0) return [{ column: null, content: { kind: "empty" } }];
  const max = inputs.length > 1 ? PREVIEW_PAIR_BLOCK_MAX : PREVIEW_BLOCK_MAX;
  return inputs.map((column) => ({ column, content: contentOf(record, column, max) }));
}

/** The background blocks, one per Evidence column; none without a dataset or such a column. */
export function evidenceBlocks(record: PreviewRecord | null): PreviewBlock[] {
  if (record === null) return [];
  return columnsWithRole(record.columns, record.roles, "evidence").map((column) => ({
    column,
    content: contentOf(record, column, PREVIEW_BLOCK_MAX),
  }));
}

/**
 * The free-text answer box's prefill: the first value of `column`, the Output
 * column the dataset prefill matched to free text (S120, Q11); `none`
 * without a dataset, without a matched column, or when `column` is not an
 * Output column. Only Output columns are read.
 */
export function outputPrefill(
  record: PreviewRecord | null,
  column: string | null,
): PreviewContent | { kind: "none" } {
  if (record === null || column === null) return { kind: "none" };
  if (!columnsWithRole(record.columns, record.roles, "output").includes(column)) {
    return { kind: "none" };
  }
  const cell = cellOf(record.firstRecord, column);
  if (cell.kind === "text") return { kind: "text", text: cell.text, truncated: cell.truncated };
  if (cell.kind === "raw") return { kind: "text", text: cell.json, truncated: cell.truncated };
  return { kind: cell.kind };
}
