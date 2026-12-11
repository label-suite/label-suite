/**
 * A column's role in the task (spec 03-02 §欄位預覽與欄位的用途 第 6 條): not
 * used, Evidence, Input or Output. Every column starts as `unused`.
 */
export const fieldRoleValues = ["unused", "evidence", "input", "output"] as const;

export type FieldRole = (typeof fieldRoleValues)[number];

/** The roles of one record source's columns; a column without an entry is `unused`. */
export type FieldRoles = ReadonlyMap<string, FieldRole>;

/** The role of `column`, `unused` when none was set. */
export function roleOf(roles: FieldRoles, column: string): FieldRole {
  return roles.get(column) ?? "unused";
}

/** The columns whose role is `role`, in `columns` order. */
export function columnsWithRole(
  columns: readonly string[],
  roles: FieldRoles,
  role: FieldRole,
): string[] {
  return columns.filter((column) => roleOf(roles, column) === role);
}
