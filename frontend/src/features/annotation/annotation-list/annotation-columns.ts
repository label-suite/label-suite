/** The columns, in their fixed order (spec 04-01 §標記員視圖的清單): no annotator column, no sort. */
export const COLUMNS = ["id", "status", "completedAt", "actions"] as const;

/** One of {@link COLUMNS}. */
export type Column = (typeof COLUMNS)[number];
