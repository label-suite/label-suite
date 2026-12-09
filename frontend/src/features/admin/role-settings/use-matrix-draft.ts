/**
 * View and edit mode and the edit draft (role-settings design D10; ui-design
 * §狀態管理). Pressing 編輯 freezes a base, the saved values and version at
 * that moment; the draft starts as a copy and `isDirty` compares the two
 * cell by cell, so a cell changed and changed back is no change (Q2). The
 * base only moves on 重新載入 and on a successful save: a newer matrix read in
 * the background never touches the draft or the base, so a save can never
 * send someone else's version as its own (S51). The table and the phone
 * segments read and write this one draft, so it survives crossing 768px.
 * Nothing here goes into the URL (F4).
 */
import { useCallback, useMemo, useState } from "react";

import type { RoleMatrixData } from "@/api/generated/label-suite.schemas";

import { valuesOf, type CellId, type CellValues } from "./matrix-cells";

/** The frozen base of one editing session. */
interface Base {
  version: number;
  values: CellValues;
}

/** The draft's state. */
interface DraftState {
  mode: "view" | "edit";
  base: Base | null;
  draft: ReadonlyMap<CellId, boolean>;
  conflict: boolean;
  invalid: ReadonlySet<CellId>;
}

const NOTHING: ReadonlySet<CellId> = new Set();

const VIEW: DraftState = {
  mode: "view",
  base: null,
  draft: new Map(),
  conflict: false,
  invalid: NOTHING,
};

/** A fresh editing session on `matrix`. */
function editingOn(matrix: RoleMatrixData): DraftState {
  const values = valuesOf(matrix);
  return {
    mode: "edit",
    base: { version: matrix.version, values },
    draft: values,
    conflict: false,
    invalid: NOTHING,
  };
}

/** What {@link useMatrixDraft} gives back. */
export interface MatrixDraft {
  /** View or edit mode. */
  mode: "view" | "edit";
  /** The values on screen: the draft while editing, the saved ones otherwise; null before the matrix is read. */
  values: CellValues | null;
  /** The version frozen when editing started; null in view mode. */
  baseVersion: number | null;
  /** Some cell differs from the base. */
  isDirty: boolean;
  /** The last save met a newer version; 儲存 stays off until 重新載入. */
  conflict: boolean;
  /** The cells the last refused save named. */
  invalid: ReadonlySet<CellId>;
  /** Freezes the base on the saved matrix and enters edit mode. */
  enterEdit: () => void;
  /** Changes one cell of the draft. */
  setCell: (id: CellId, allowed: boolean) => void;
  /** Puts the draft back to the base and leaves edit mode (取消, 放棄變更). */
  discard: () => void;
  /** Leaves edit mode, dropping the draft (a successful save, a saved matrix gone bad, lost access). */
  leave: () => void;
  /** Marks the version conflict. */
  markConflict: () => void;
  /** Marks the cells a refused save named. */
  markInvalid: (ids: ReadonlySet<CellId>) => void;
  /** Takes `matrix` as the new base and draft, still editing (重新載入, Q17). */
  reload: (matrix: RoleMatrixData) => void;
}

/** Holds the mode and the draft over `saved`, the matrix last read. */
export function useMatrixDraft(saved: RoleMatrixData | null): MatrixDraft {
  const [state, setState] = useState<DraftState>(VIEW);
  const savedValues = useMemo(() => (saved === null ? null : valuesOf(saved)), [saved]);

  const isDirty = useMemo(() => {
    const { base, draft } = state;
    if (base === null) return false;
    for (const [id, allowed] of draft) if (base.values.get(id) !== allowed) return true;
    return false;
  }, [state]);

  const enterEdit = useCallback(() => {
    if (saved !== null) setState(editingOn(saved));
  }, [saved]);
  const setCell = useCallback((id: CellId, allowed: boolean) => {
    setState((current) => {
      if (current.mode !== "edit") return current;
      const draft = new Map(current.draft);
      draft.set(id, allowed);
      return { ...current, draft };
    });
  }, []);
  const leave = useCallback(() => {
    setState(VIEW);
  }, []);
  const markConflict = useCallback(() => {
    setState((current) => ({ ...current, conflict: true }));
  }, []);
  const markInvalid = useCallback((ids: ReadonlySet<CellId>) => {
    setState((current) => ({ ...current, invalid: ids }));
  }, []);
  const reload = useCallback((matrix: RoleMatrixData) => {
    setState(editingOn(matrix));
  }, []);

  return {
    mode: state.mode,
    values: state.mode === "edit" ? state.draft : savedValues,
    baseVersion: state.base?.version ?? null,
    isDirty,
    conflict: state.conflict,
    invalid: state.invalid,
    enterEdit,
    setCell,
    discard: leave,
    leave,
    markConflict,
    markInvalid,
    reload,
  };
}
