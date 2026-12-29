/** The columns, in their fixed order (spec 04-01 §標記員視圖的清單): no annotator column, no sort. */
export const COLUMNS = ["id", "status", "completedAt", "summary", "activity", "actions"] as const;

/** One of {@link COLUMNS}. */
export type Column = (typeof COLUMNS)[number];

/**
 * The width of each column, the same for the skeleton and the rows: the table lays its
 * columns out by these (`table-fixed`), so nothing moves when the data arrive. The summary
 * takes what the others leave.
 */
export const COLUMN_WIDTHS = {
  // A long ID breaks inside its 10rem, however wide the table is.
  id: "w-40",
  status: "w-32",
  completedAt: "w-44",
  summary: "",
  activity: "w-44",
  actions: "w-28",
} as const satisfies Record<Column, string>;

/** The five widths above and 15rem for the summary: 200px of text beside the cell's padding. */
export const TABLE_MIN_WIDTH = "min-w-250";

/**
 * A body cell: its divider is drawn on the cell as the prototype does (it merges with the row's
 * own line), and on a phone it starts at the top, so no short cell sinks beside a long summary.
 */
export const CELL = "border-b border-muted group-last:border-b-0 max-md:align-top";

/** One column of a table: its key, the key of its head's words and its classes. */
export interface TableColumn {
  /** The column. */
  key: string;
  /** The key of its head in `annotationList`. */
  head: string;
  /** The width, and the padding when it is not the table's own. */
  className: string;
}

/** The columns one role's list has. */
export interface TableLayout {
  /** The columns, in their order. */
  columns: readonly TableColumn[];
  /** The class of the table's least width. */
  minWidth: string;
}

/** The annotator's six columns. */
export const ANNOTATOR_LAYOUT: TableLayout = {
  columns: COLUMNS.map((key) => ({
    key,
    head: `table.columns.${key}`,
    className: COLUMN_WIDTHS[key],
  })),
  minWidth: TABLE_MIN_WIDTH,
};
