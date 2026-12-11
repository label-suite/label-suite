/**
 * Proposing dialogue fields for an Input column (spec 03-02 §對話串欄位 第
 * 1–11 條). An Input column whose values in the first records are non-empty
 * arrays of objects, with at least one sub-field that is a string in every
 * element, is proposed. Text, speaker and turn id are prefilled; reply-to
 * never is. Declining the proposal (unticking) stops any later prefill until
 * the user ticks it again.
 *
 * The section only applies to an input type that takes one Input field; that
 * is read from the chosen input type's `inputFieldCount`, never from its key.
 *
 * Sub-field names only decide what is prefilled, never whether to propose
 * (第 5 條). The hint words below are those of the prototype's dialogue
 * detection (`task-config.engine.js` DIALOGUE_FIELD_NAME_HINTS).
 */
import { isPlainObject, type DatasetRecord } from "../dataset/record-source";
import { roleOf, type FieldRoles } from "../field-role";

/** How many leading records decide whether a column is a dialogue (「前幾筆」). */
const DETECTION_SAMPLE = 20;

const TEXT_HINTS = ["text", "utterance", "content", "message", "sentence"];
const SPEAKER_HINTS = ["speaker", "role", "author", "user", "name"];
const TURN_ID_NAMES = ["utt_id", "utterance_id", "turn_id", "id", "idx", "index"];

/** What detection found for one column. */
export interface DialogueDetection {
  /** The Input column holding the turns. */
  column: string;
  /** Sub-fields that are strings in every turn: text and speaker candidates. */
  textKeys: string[];
  /** Sub-fields that are strings or numbers in every turn: turn id candidates. */
  turnIdKeys: string[];
  /** Sub-fields that are strings, numbers, null or absent in every turn, non-empty in one. */
  replyKeys: string[];
}

/** The four mappings; null is none chosen. */
export interface DialogueMapping {
  /** The turn text (required to confirm). */
  text: string | null;
  /** The speaker. */
  speaker: string | null;
  /** The turn id; none means array order from 1. */
  turnId: string | null;
  /** The field naming the turn it replies to; never prefilled. */
  replyTo: string | null;
}

/** The dialogue section's state. */
export interface DialogueState {
  /** The proposed column; null when nothing is proposed. */
  column: string | null;
  /** True once the user unticked the proposal; never cleared by removing files. */
  declined: boolean;
  /** The mappings shown. */
  mapping: DialogueMapping;
}

const NO_MAPPING: DialogueMapping = { text: null, speaker: null, turnId: null, replyTo: null };

/** No proposal, not declined. */
export const EMPTY_DIALOGUE: DialogueState = { column: null, declined: false, mapping: NO_MAPPING };

function turnsOf(value: unknown): DatasetRecord[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const turns = value.filter(isPlainObject);
  return turns.length === value.length ? turns : null;
}

function subFields(turns: readonly DatasetRecord[]): string[] {
  const keys = new Set<string>();
  for (const turn of turns) for (const key of Object.keys(turn)) keys.add(key);
  return [...keys];
}

function isScalarOrEmpty(value: unknown): boolean {
  return (
    value === undefined || value === null || typeof value === "string" || typeof value === "number"
  );
}

function detectColumn(records: readonly DatasetRecord[], column: string): DialogueDetection | null {
  const values = records
    .slice(0, DETECTION_SAMPLE)
    .map((record) => record[column])
    .filter((value) => value !== undefined && value !== null);
  const lists = values.map(turnsOf);
  if (lists.length === 0 || lists.some((list) => list === null)) return null;
  const turns = lists.flatMap((list) => list ?? []);
  const keys = subFields(turns);
  const textKeys = keys.filter((key) => turns.every((turn) => typeof turn[key] === "string"));
  if (textKeys.length === 0) return null;
  const turnIdKeys = keys.filter((key) =>
    turns.every((turn) => typeof turn[key] === "string" || typeof turn[key] === "number"),
  );
  const replyKeys = keys.filter(
    (key) =>
      turns.every((turn) => isScalarOrEmpty(turn[key])) &&
      turns.some((turn) => turn[key] !== undefined && turn[key] !== null && turn[key] !== ""),
  );
  return { column, textKeys, turnIdKeys, replyKeys };
}

/**
 * The first Input column that qualifies, in column order; null when none
 * does, or when the chosen input type takes more than one Input field.
 */
export function detectDialogue(
  records: readonly DatasetRecord[],
  columns: readonly string[],
  roles: FieldRoles,
  inputFieldCount: number | null,
): DialogueDetection | null {
  if (inputFieldCount !== null && inputFieldCount !== 1) return null;
  for (const column of columns) {
    if (roleOf(roles, column) !== "input") continue;
    const found = detectColumn(records, column);
    if (found !== null) return found;
  }
  return null;
}

function nameHit(key: string, hints: readonly string[]): boolean {
  const name = key.toLowerCase();
  return hints.some((hint) => name.includes(hint));
}

function prefill(detection: DialogueDetection): DialogueMapping {
  const text = detection.textKeys.find((key) => nameHit(key, TEXT_HINTS)) ?? detection.textKeys[0];
  const speaker = detection.textKeys.find((key) => key !== text && nameHit(key, SPEAKER_HINTS));
  const turnId = detection.turnIdKeys.find(
    (key) => key !== text && TURN_ID_NAMES.includes(key.toLowerCase()),
  );
  return { text: text ?? null, speaker: speaker ?? null, turnId: turnId ?? null, replyTo: null };
}

/** The reply-to candidates: every qualifying sub-field except the chosen text field. */
export function replyCandidates(detection: DialogueDetection, mapping: DialogueMapping): string[] {
  return detection.replyKeys.filter((key) => key !== mapping.text);
}

function validText(mapping: DialogueMapping, detection: DialogueDetection): boolean {
  return mapping.text !== null && detection.textKeys.includes(mapping.text);
}

function validSpeaker(mapping: DialogueMapping, detection: DialogueDetection): boolean {
  return (
    mapping.speaker === null ||
    (mapping.speaker !== mapping.text && detection.textKeys.includes(mapping.speaker))
  );
}

function validTurnId(mapping: DialogueMapping, detection: DialogueDetection): boolean {
  return (
    mapping.turnId === null ||
    (mapping.turnId !== mapping.text && detection.turnIdKeys.includes(mapping.turnId))
  );
}

function validReply(mapping: DialogueMapping, detection: DialogueDetection): boolean {
  return mapping.replyTo === null || replyCandidates(detection, mapping).includes(mapping.replyTo);
}

/** A declined section keeps the values that are still valid, and prefills nothing. */
function keepValid(mapping: DialogueMapping, detection: DialogueDetection): DialogueMapping {
  const text = validText(mapping, detection) ? mapping.text : null;
  const kept = { ...mapping, text };
  return {
    text,
    speaker: validSpeaker(kept, detection) ? mapping.speaker : null,
    turnId: validTurnId(kept, detection) ? mapping.turnId : null,
    replyTo: validReply(kept, detection) ? mapping.replyTo : null,
  };
}

/**
 * The state after the data, the roles or the input type changed. A proposal
 * whose text, speaker or turn id is no longer valid is detected and prefilled
 * again (第 6 條); an invalid reply-to alone is just cleared (第 11 條).
 */
export function reconcileDialogue(
  state: DialogueState,
  detection: DialogueDetection | null,
): DialogueState {
  if (detection === null) return { column: null, declined: state.declined, mapping: NO_MAPPING };
  if (state.declined) {
    return {
      column: detection.column,
      declined: true,
      mapping: keepValid(state.mapping, detection),
    };
  }
  const { mapping } = state;
  const sameColumn = state.column === detection.column;
  if (
    !sameColumn ||
    !validText(mapping, detection) ||
    !validSpeaker(mapping, detection) ||
    !validTurnId(mapping, detection)
  ) {
    return { column: detection.column, declined: false, mapping: prefill(detection) };
  }
  return validReply(mapping, detection)
    ? state
    : { ...state, mapping: { ...mapping, replyTo: null } };
}

/** Unticking: the proposal is declined; the values stay shown, disabled. */
export function declineDialogue(state: DialogueState): DialogueState {
  return { ...state, declined: true };
}

/** Ticking again: detect and prefill afresh (第 3 條). */
export function restartDialogue(
  state: DialogueState,
  detection: DialogueDetection | null,
): DialogueState {
  return reconcileDialogue({ ...state, declined: false, column: null }, detection);
}

/** One mapping changed by hand. */
export function setDialogueMapping(
  state: DialogueState,
  part: keyof DialogueMapping,
  value: string | null,
): DialogueState {
  return { ...state, mapping: { ...state.mapping, [part]: value } };
}
