import { StatusPill, type StatusPillTone } from "@/components/ui/status-pill";
import type { ReviewState } from "@/lib/annotation-address";

import { useReviewStateWords } from "./review-state-word";

/** Each state's tone (status-pill.md). */
const TONES: Readonly<Record<ReviewState, StatusPillTone>> = {
  pending: "muted",
  disputed: "warning",
  finalized: "success",
};

/** Props of {@link ReviewStatePill}. */
export interface ReviewStatePillProps {
  /** How far the review unit is. */
  state: ReviewState;
}

/**
 * The state of a review unit as a pill (reviewer-list-rows ui-design §九欄):
 * 「已定稿 · 已鎖定」 breaks only behind its dot, so no line holds a single
 * character. The words are inside one element, because the pill lays out its
 * own children side by side.
 */
export function ReviewStatePill({ state }: ReviewStatePillProps) {
  const { name, note } = useReviewStateWords()(state);

  return (
    <StatusPill tone={TONES[state]} data-testid="list-review-state" data-state={state}>
      <span>
        <span className="whitespace-nowrap">{note === null ? name : `${name} ·`}</span>
        {note === null ? null : (
          <>
            {" "}
            <span className="whitespace-nowrap">{note}</span>
          </>
        )}
      </span>
    </StatusPill>
  );
}
