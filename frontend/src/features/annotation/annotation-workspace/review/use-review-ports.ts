/**
 * What the result of sending a review may do with the workspace
 * (annotation-review-submission ui-design §寫入的結果): put what is there now in
 * the place of what was sent, go on, or go to the list.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { unitKey, type WorkspaceScope } from "../annotation-workspace-cache";
import type { ReviewOutcomes } from "./review-model";
import type { ReviewReads, UnitReading } from "./review-reads";
import { hasLosableReviews } from "./unsaved-reviews";
import type { NextUnit, ReviewPorts } from "./use-review-submit";

/** Where a review led to; another object each time, also for the same unit. */
export interface LedTo {
  unitId: string;
}

/** What {@link useReviewPorts} needs. */
export interface ReviewPortsOptions {
  /** The task, the role and the stage. */
  scope: WorkspaceScope;
  /** The workspace tab. */
  tabId: string;
  reads: ReviewReads;
  outcomes: ReviewOutcomes;
  /** Puts another unit in the address. */
  lead: (next: NextUnit) => void;
}

/** The ports, and where the last review led to. */
export function useReviewPorts({ scope, tabId, reads, outcomes, lead }: ReviewPortsOptions): {
  ports: ReviewPorts;
  ledTo: LedTo | null;
} {
  const client = useQueryClient();
  const [ledTo, setLedTo] = useState<LedTo | null>(null);
  const reread = () => {
    void reads.frame.refetch();
    for (const page of reads.pages) void page.refetch();
  };
  const replace = (unitId: string, reading: UnitReading | null) => {
    const queryKey = unitKey(scope, unitId);
    // Until it was read again nothing is drawn of it: what was read before could be changed.
    if (reading === null) void client.resetQueries({ queryKey, exact: true });
    else client.setQueryData<UnitReading>(queryKey, reading);
    setLedTo({ unitId });
    reread();
  };
  const ports: ReviewPorts = {
    ...outcomes,
    replace,
    reread,
    goOn: (next) => {
      lead(next);
      setLedTo({ unitId: next.unitId });
      reread();
    },
    finish: (unitId, hasBlocked) => {
      // The tab goes with the page, and what he changed in another unit would go with it.
      if (hasLosableReviews(tabId)) replace(unitId, null);
      else if (hasBlocked) outcomes.owed();
      else outcomes.finished();
    },
  };
  return { ports, ledTo };
}
