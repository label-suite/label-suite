import type { TableLayout } from "../annotation-columns";

/** The columns of a reviewer's list, in their fixed order (spec 04-01 §審核員視圖的清單): no sort. */
export const REVIEW_COLUMNS = [
  "id",
  "annotator",
  "state",
  "completedAt",
  "summary",
  "result",
  "distribution",
  "activity",
  "actions",
] as const;

/** One of {@link REVIEW_COLUMNS}. */
export type ReviewColumn = (typeof REVIEW_COLUMNS)[number];

/**
 * The width of each column in pixels (reviewer-list-rows ui-design §九欄): the
 * same for the skeleton and the rows, so nothing moves when the data arrive.
 * The summary takes what the others leave.
 */
const WIDTHS = {
  id: "w-25", // 100
  annotator: "w-26", // 104
  state: "w-28", // 112
  completedAt: "w-34.5", // 138
  summary: "",
  result: "w-32", // 128
  distribution: "w-37", // 148
  activity: "w-33", // 132
  actions: "w-32", // 128
} as const satisfies Record<ReviewColumn, string>;

/** Which words a column's head has: four are the annotator's list's own. */
const HEADS = {
  id: "table.columns.id",
  annotator: "review.columns.annotator",
  state: "review.columns.state",
  completedAt: "table.columns.completedAt",
  summary: "table.columns.summary",
  result: "review.columns.result",
  distribution: "review.columns.distribution",
  activity: "table.columns.activity",
  actions: "table.columns.actions",
} as const satisfies Record<ReviewColumn, string>;

/** The nine columns; 1150px with 160px for the summary, which is what a 1440px window has room for. */
export const REVIEW_LAYOUT: TableLayout = {
  columns: REVIEW_COLUMNS.map((key) => ({
    key,
    head: HEADS[key],
    className: `px-2 whitespace-normal ${WIDTHS[key]}`,
  })),
  minWidth: "min-w-287.5",
};

/** A body cell: 8px at the sides, and on a phone at the top, so no short cell sinks beside a long one. */
export const REVIEW_CELL = "px-2 py-3.5 whitespace-normal max-md:align-top";
