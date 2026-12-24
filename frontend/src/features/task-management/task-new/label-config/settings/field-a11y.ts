/**
 * How a settings field tells its own problem (spec 03-02 Q34; ui-design
 * §欄位與訊息): the control at a problem's path gets `aria-invalid`, and
 * `aria-describedby` to the sentence below it, never to the line below the
 * panels, so a reason is read once. A list's own path (an empty list) has no
 * control, so its group and add button only get the description.
 */
import type { SettingsPath, SettingsProblem } from "../validate-label-config";

/** The settings' problems, as the hosts pass them to the panels. */
export interface PanelProblems {
  /** The problem the line below the panels tells; its panel's title points at that line. */
  first: SettingsProblem | null;
  /** Every problem; each is told under its own field. */
  all: readonly SettingsProblem[];
  /** The id of the line below the panels. */
  blockerId: string;
}

/** The sentence of the first problem at a path of one output type's settings; null without one. */
export type MessageAt = (path: SettingsPath) => string | null;

/** The data-testid of every field's own message. */
export const FIELD_ERROR_TEST_ID = "settings-field-error";

/** True for the same steps in the same order. */
export function samePath(a: SettingsPath, b: SettingsPath): boolean {
  return a.length === b.length && a.every((step, index) => step === b[index]);
}

/** The id of the message below the control `id`. */
export function errorIdOf(id: string): string {
  return `${id}-error`;
}

/** `aria-describedby` for the control or group `id`: its `other` description, then its message. */
export function describedProps(
  id: string,
  message: string | null,
  other: string | null = null,
): { "aria-describedby"?: string } {
  const ids = [other, message === null ? null : errorIdOf(id)].filter((each) => each !== null);
  return ids.length === 0 ? {} : { "aria-describedby": ids.join(" ") };
}

/** `describedProps`, and `aria-invalid` when the control has a message. */
export function invalidProps(
  id: string,
  message: string | null,
  other: string | null = null,
): { "aria-invalid"?: true; "aria-describedby"?: string } {
  const described = describedProps(id, message, other);
  return message === null ? described : { "aria-invalid": true, ...described };
}

/** Props every settings field editor takes (design D2). */
export interface FieldEditorProps<Field> {
  /** The declared field. */
  field: Field;
  /** The output type's key; prefixes the controls' ids. */
  outputType: string;
  /** The output type's settings value. */
  settings: Readonly<Record<string, unknown>>;
  /** Sets one key of the settings. */
  onChange: (key: string, value: unknown) => void;
  /** What is wrong with each part of the field. */
  messageAt: MessageAt;
}

/** The number typed, or null for an empty box. */
export function numberOrNull(input: HTMLInputElement): number | null {
  return input.value === "" || Number.isNaN(input.valueAsNumber) ? null : input.valueAsNumber;
}
