/**
 * Made-up files for the classification's tests: seven columns of every type,
 * and a state in which a file is complete.
 */
import type { FieldRole, FieldRoles } from "../task-new/field-role";
import {
  setColumnKind,
  setReviewBasis,
  setReviewOutcome,
  type ClassificationState,
  type ColumnKind,
} from "./classification-state";
import type { ClassificationColumn, ClassificationFile } from "./classification-files";

/** A file with string columns named `columns`, whose first record is made up. */
export function fileOf(id: string, name: string, columns: readonly string[]): ClassificationFile {
  return {
    id,
    name,
    columns: columns.map((column): ClassificationColumn => {
      const text = `CANARY-${column}`;
      return {
        name: column,
        type: "string",
        first: { summary: { kind: "text", text }, raw: text, truncated: false },
      };
    }),
  };
}

/** The roles, by column. */
export function rolesOf(roles: Readonly<Record<string, FieldRole>>): FieldRoles {
  return new Map(Object.entries(roles));
}

/** Classifies `kinds` in a file. */
export function classified(
  state: ClassificationState,
  fileId: string,
  kinds: Readonly<Record<string, ColumnKind>>,
): ClassificationState {
  return Object.entries(kinds).reduce(
    (current, [column, kind]) => setColumnKind(current, fileId, column, kind),
    state,
  );
}

/** Fills a file's review in. */
export function reviewed(state: ClassificationState, fileId: string): ClassificationState {
  return setReviewBasis(
    setReviewOutcome(state, fileId, "deidentified_before_upload"),
    fileId,
    "依 2026-11 的去識別化程序檢查過",
  );
}
