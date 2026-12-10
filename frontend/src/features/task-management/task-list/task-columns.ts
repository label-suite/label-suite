/** The task table's six columns, left to right (spec 03-01 §任務列的欄位); each names its `table.*` header. */
export const TASK_COLUMNS = [
  "name",
  "outputTypes",
  "stage",
  "status",
  "updatedAt",
  "actions",
] as const;

/** One of {@link TASK_COLUMNS}. */
export type TaskColumn = (typeof TASK_COLUMNS)[number];
