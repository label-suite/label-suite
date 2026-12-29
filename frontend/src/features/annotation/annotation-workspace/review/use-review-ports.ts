/**
 * What the result of sending a review may do with the workspace
 * (annotation-review-submission ui-design §寫入的結果): stay with the unit, go on,
 * or go to the list.
 */
import { useState } from "react";

import type { ReviewOutcomes } from "./review-model";
import { hasLosableReviews } from "./unsaved-reviews";
import type { NextUnit, ReviewPorts } from "./use-review-submit";

/** Where a review led to; another object each time, also for the same unit. */
export interface LedTo {
  unitId: string;
}

/** What {@link useReviewPorts} needs. */
export interface ReviewPortsOptions {
  /** The workspace tab. */
  tabId: string;
  outcomes: ReviewOutcomes;
  /** Puts another unit in the address. */
  lead: (next: NextUnit) => void;
}

/** The ports, and where the last review led to. */
export function useReviewPorts({ tabId, outcomes, lead }: ReviewPortsOptions): {
  ports: ReviewPorts;
  ledTo: LedTo | null;
} {
  const [ledTo, setLedTo] = useState<LedTo | null>(null);
  const stay = (unitId: string) => {
    setLedTo({ unitId });
  };
  const ports: ReviewPorts = {
    ...outcomes,
    stay,
    goOn: (next) => {
      lead(next);
      stay(next.unitId);
    },
    finish: (unitId, hasBlocked) => {
      // The tab goes with the page, and what he changed in another unit would go with it.
      if (hasLosableReviews(tabId)) stay(unitId);
      else if (hasBlocked) outcomes.owed();
      else outcomes.finished();
    },
  };
  return { ports, ledTo };
}
