/**
 * Guessing Input columns from their names (spec 03-02 §自動猜測輸入欄位;
 * clarification Q15; task-new-basics design D4). The cue words and the limit
 * before an input type is chosen come from the creation options, never from
 * this file. Only Input is guessed: Evidence and Output are always the
 * creator's call, so a name such as `gold_label` is never touched.
 *
 * A guess only fills columns never assigned (guessed or chosen) and only up to
 * the input type's field count, counting the inputs already there; it never
 * takes an input back. When to guess is the draft store's call (design D4).
 */
import type { TaskAutoInputGuess } from "@/api/generated/label-suite.schemas";

import { columnsWithRole, type FieldRole, type FieldRoles } from "../field-role";

/** What one guess runs on. */
export interface GuessInput {
  /** The current source's columns, in table order. */
  columns: readonly string[];
  /** Their roles now. */
  roles: FieldRoles;
  /** Columns assigned before, by a guess or by hand; a guess skips them. */
  assigned: ReadonlySet<string>;
  /** The creation options' cue words and limit. */
  rule: TaskAutoInputGuess;
  /** The chosen input type's `inputFieldCount`; null before one is chosen. */
  inputFieldCount: number | null;
}

/** The roles and assigned columns after the guess. */
export interface GuessResult {
  /** The roles, with any guessed Input added. */
  roles: Map<string, FieldRole>;
  /** The assigned columns, with any guessed column added. */
  assigned: Set<string>;
}

/** True when the column name contains a cue word, ignoring case. */
function matchesCue(column: string, cues: readonly string[]): boolean {
  const name = column.toLowerCase();
  return cues.some((cue) => cue !== "" && name.includes(cue.toLowerCase()));
}

/** Guesses Input columns, in column order, up to the limit. */
export function guessInputs({
  columns,
  roles,
  assigned,
  rule,
  inputFieldCount,
}: GuessInput): GuessResult {
  const nextRoles = new Map(roles);
  const nextAssigned = new Set(assigned);
  const limit = inputFieldCount ?? rule.limitWithoutInputType;
  let count = columnsWithRole(columns, roles, "input").length;
  for (const column of columns) {
    if (count >= limit) break;
    if (nextAssigned.has(column) || !matchesCue(column, rule.cues)) continue;
    nextRoles.set(column, "input");
    nextAssigned.add(column);
    count += 1;
  }
  return { roles: nextRoles, assigned: nextAssigned };
}
