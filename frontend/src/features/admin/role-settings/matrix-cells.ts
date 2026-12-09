/**
 * How the page names one cell of the matrix and holds a set of cell values
 * (role-settings ui-design §狀態管理). A cell is one role column of one
 * permission key; the table and the phone segments read and write the same
 * values through these ids, so a change survives crossing 768px.
 */
import type { RoleMatrixCellData, RoleMatrixData } from "@/api/generated/label-suite.schemas";

/** One cell's id: `<roleKey>|<permissionKey>`. */
export type CellId = string;

/** The value of every applicable cell, by id. */
export type CellValues = ReadonlyMap<CellId, boolean>;

/** The id of the cell `roleKey × permissionKey`. */
export function cellId(roleKey: string, permissionKey: string): CellId {
  return `${roleKey}|${permissionKey}`;
}

/** The values of `matrix`, by cell id. */
export function valuesOf(matrix: RoleMatrixData): CellValues {
  return new Map(
    matrix.cells.map((cell) => [cellId(cell.roleKey, cell.permissionKey), cell.allowed]),
  );
}

/** The applicable cells of `matrix`, by cell id. */
export function cellsOf(matrix: RoleMatrixData): ReadonlyMap<CellId, RoleMatrixCellData> {
  return new Map(matrix.cells.map((cell) => [cellId(cell.roleKey, cell.permissionKey), cell]));
}

/** The key whose 「（唯讀）」 note is drawn (spec 06-02 §適用格 第 7 條). */
const DETAIL_VIEW = "task.detail.view";
/** The key whose being off makes the view read-only. */
const DETAIL_EDIT = "task.detail.edit";

/**
 * Whether `roleKey × permissionKey` shows 「（唯讀）」: the cell is the role's
 * 檢視任務詳情, which is on while its 編輯任務設定 is off, by the values on screen.
 */
export function isReadOnlyNote(
  values: CellValues,
  roleKey: string,
  permissionKey: string,
): boolean {
  return (
    permissionKey === DETAIL_VIEW &&
    values.get(cellId(roleKey, DETAIL_VIEW)) === true &&
    values.get(cellId(roleKey, DETAIL_EDIT)) === false
  );
}
