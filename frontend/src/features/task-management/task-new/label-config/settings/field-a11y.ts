/**
 * Where the step-two blocker points (ui-design §什麼時候才能離開第二步): the
 * control at the first problem's path gets `aria-invalid` and
 * `aria-describedby` to the blocker line. A list's own path (an empty list)
 * has no control, so its group and add button only get the description.
 */
import type { SettingsPath, SettingsProblem } from "../validate-label-config";

/** What a settings field needs to point at the blocker. */
export interface FieldProblem {
  /** The first problem of the step, when it belongs to this output type. */
  problem: SettingsProblem | null;
  /** The blocker line's id. */
  blockerId: string;
}

function samePath(a: SettingsPath, b: SettingsPath): boolean {
  return a.length === b.length && a.every((step, index) => step === b[index]);
}

/** `aria-invalid` and `aria-describedby` for the control at `path`. */
export function invalidProps(
  { problem, blockerId }: FieldProblem,
  path: SettingsPath,
): { "aria-invalid"?: true; "aria-describedby"?: string } {
  if (problem === null || !samePath(problem.path, path)) return {};
  return { "aria-invalid": true, "aria-describedby": blockerId };
}

/** `aria-describedby` for a group whose own path (not a control's) has the problem. */
export function describedProps(
  { problem, blockerId }: FieldProblem,
  path: SettingsPath,
): { "aria-describedby"?: string } {
  if (problem === null || !samePath(problem.path, path)) return {};
  return { "aria-describedby": blockerId };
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
  /** Where the blocker points. */
  blocker: FieldProblem;
}

/** The number typed, or null for an empty box. */
export function numberOrNull(input: HTMLInputElement): number | null {
  return input.value === "" || Number.isNaN(input.valueAsNumber) ? null : input.valueAsNumber;
}
