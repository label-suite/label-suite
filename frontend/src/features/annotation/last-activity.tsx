import type { ReactNode } from "react";

import { formatLocalDateTime } from "@/lib/date";

import { HistoryActionPill } from "./history-action-pill";

/** Props of {@link LastActivity}. */
export interface LastActivityProps {
  /** The last action the viewer may see, or null when there is none. */
  action: string | null;
  /** When it was, an ISO 8601 UTC instant; null together with `action`. */
  at: string | null;
  /** A third line, for whoever may see more than the two. */
  children?: ReactNode;
}

/**
 * The cell 「處理狀況」 (spec 04-01 §處理狀況 第 44, 53 條): the last action and,
 * under it, its time to the minute in the device's zone. Without an action the
 * cell is empty: no dash and no zero.
 */
export function LastActivity({ action, at, children }: LastActivityProps) {
  if (action === null || at === null) return null;

  return (
    <div className="flex flex-col items-start gap-0.5">
      <HistoryActionPill action={action} />
      <span
        data-testid="list-summary-last-activity"
        className="font-mono text-(length:--text-label) text-muted-foreground"
      >
        {formatLocalDateTime(at)}
      </span>
      {children}
    </div>
  );
}
