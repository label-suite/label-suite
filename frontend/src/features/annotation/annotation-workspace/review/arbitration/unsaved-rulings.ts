/**
 * What an arbiter has chosen of a unit and has not sent (spec 04-02 §仲裁版面
 * 第 20 條; annotation-arbitration ui-design §仲裁版面). It is a part of the one
 * snapshot that is kept of the unit (`review-snapshot.ts`, `unsaved-reviews.ts`):
 * the items he sees, the mark of the review they are from and his choices are
 * kept, asked about and let go of together. In memory only; nothing of it is
 * sent before he presses 「送出仲裁」.
 */
import type { Misfit, RulingChoice } from "@/lib/final-answer";

/** What he has for one item. */
export interface MadeRuling {
  /** Null while nothing is chosen. */
  choice: RulingChoice | null;
  /** Why; empty without a reason. */
  reason: string;
}

/** What he has for the unit. */
export interface Rulings {
  /** By the number of the item; one he has not touched may be missing. */
  made: readonly (MadeRuling | undefined)[];
  /** The items whose choices did not fit together when he last pressed 「送出仲裁」. */
  misfits: readonly Misfit[];
  /** They were sent and no answer came: a ruling that stands may be his own. */
  isUnsure: boolean;
}

const UNTOUCHED: MadeRuling = { choice: null, reason: "" };

/** Nothing chosen yet. */
export const NO_RULINGS: Rulings = { made: [], misfits: [], isUnsure: false };

/** What he has for an item. */
export function rulingOf({ made }: Rulings, item: number): MadeRuling {
  return made[item] ?? UNTOUCHED;
}

/** Whether something would be lost with it. */
export function hasRulings({ made }: Rulings): boolean {
  return made.some(
    (each) => each !== undefined && (each.choice !== null || each.reason.trim() !== ""),
  );
}

function withRuling(rulings: Rulings, item: number, next: MadeRuling): Rulings["made"] {
  const made = [...rulings.made];
  made[item] = next;
  return made;
}

/** With a choice for an item. What was said about the choices before is not true any more. */
export function chosen(rulings: Rulings, item: number, choice: RulingChoice): Rulings {
  const now = rulingOf(rulings, item);
  if (now.choice === choice) return rulings;
  return { ...rulings, made: withRuling(rulings, item, { ...now, choice }), misfits: [] };
}

/** With a reason for an item. */
export function reasoned(rulings: Rulings, item: number, reason: string): Rulings {
  const now = rulingOf(rulings, item);
  return { ...rulings, made: withRuling(rulings, item, { ...now, reason }) };
}

/** Once they were sent and nobody knows whether they stand. */
export function unsure(rulings: Rulings): Rulings {
  return { ...rulings, isUnsure: true };
}

/** With the items whose choices do not fit together. */
export function misfitting(rulings: Rulings, misfits: readonly Misfit[]): Rulings {
  return { ...rulings, misfits };
}
