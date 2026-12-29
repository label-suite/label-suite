import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Props of {@link TaskSummaryLayout}. */
export interface TaskSummaryLayoutProps {
  /** The task's name, the card's heading. */
  title: ReactNode;
  /** The progress words under the name; nothing leaves the row out. */
  summary: ReactNode;
  /** The output type tags. */
  tags: ReactNode;
  /** The stage and status (or role) badges. */
  badges: ReactNode;
  /** The card's one action. */
  action: ReactNode;
  /**
   * What is left to say under the action; nothing leaves the row out. Side by side it
   * stands under the summary, on the left.
   */
  note?: ReactNode;
  /** The progress bar along the bottom; nothing leaves the row and its space out. */
  progress: ReactNode;
}

/** The class a card gives itself so {@link TaskSummaryLayout} looks at the card's width, not the window's. */
export const TASK_SUMMARY_CARD = "@container min-w-0 gap-0 rounded-md p-(--space-md) shadow-none";

/**
 * The layout the task information card and the pickable task card share
 * (annotation-list-shell ui-design §元件樹 TaskSummaryLayout): the name with
 * its summary on one side, the tags, badges and action on the other, the bar
 * along the bottom. It sits inside a Card carrying {@link TASK_SUMMARY_CARD},
 * so it follows the card's width: side by side from 896px; below that the tags
 * are on the left and the badges on the right of one row that wraps, and the action
 * stands alone on the next row, at the left (the sidebar takes 240px of a window).
 *
 * A note comes after the action, so that its many links never push the action out
 * of sight (reviewer-list-summary design D10). It is the same document at every
 * width: side by side a grid puts it under the summary and lets the right side
 * span both rows. No `order`, so Tab goes from the action to the note at every width.
 */
export function TaskSummaryLayout({
  title,
  summary,
  tags,
  badges,
  action,
  note = null,
  progress,
}: TaskSummaryLayoutProps) {
  return (
    <>
      <div
        className={cn(
          "flex min-w-0 flex-col gap-(--space-sm) @4xl:items-center",
          note === null
            ? "@4xl:flex-row @4xl:justify-between"
            : "@4xl:grid @4xl:grid-cols-[minmax(0,1fr)_fit-content(50%)] @4xl:gap-y-1",
        )}
      >
        <div className="flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere]">
          {title}
          {summary}
        </div>
        <div
          className={cn(
            "flex min-w-0 flex-wrap items-center gap-(--space-sm) @4xl:flex-nowrap @4xl:justify-end",
            note === null ? null : "@4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1",
          )}
        >
          {tags}
          <div className="ml-auto @4xl:ml-0">{badges}</div>
          <div className="basis-full @4xl:basis-auto">{action}</div>
        </div>
        {note === null ? null : (
          <div className="min-w-0 @4xl:col-start-1 @4xl:row-start-2">{note}</div>
        )}
      </div>
      {progress === null ? null : <div className="mt-2.5">{progress}</div>}
    </>
  );
}

/** The least width of the card's one button, as in the prototype (`.btn-primary`, 138px). */
export const TASK_ACTION_WIDTH = "min-w-34.5";
