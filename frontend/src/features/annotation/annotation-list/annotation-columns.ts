/** The columns, in their fixed order (spec 04-01 §標記員視圖的清單): no annotator column, no sort. */
export const COLUMNS = ["id", "status", "completedAt", "actions"] as const;

/** One of {@link COLUMNS}. */
export type Column = (typeof COLUMNS)[number];

/**
 * The width of each column, the same for the skeleton and the rows: the table lays its
 * columns out by these (`table-fixed`), so nothing moves when the data arrive.
 */
export const COLUMN_WIDTHS = {
  // At most 15rem (240px): a long ID breaks inside it, however wide the table is.
  id: "w-60",
  status: "w-36",
  completedAt: "w-44",
  actions: "",
} as const satisfies Record<Column, string>;

/** A body cell's divider, drawn on the cell as the prototype does (it merges with the row's own line). */
export const CELL_DIVIDER = "border-b border-muted group-last:border-b-0";
