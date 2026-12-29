/**
 * Saves the decisions of the units of one tab, task and stage by itself
 * (annotation-review-unit ui-design §決策草稿; api-contract §自動再試). It watches
 * what is kept (`unsaved-reviews.ts`) and needs to be told nothing:
 *
 * - A decision is saved at once, a reason half a second after the last key.
 * - A unit has one request at a time, also when the page was left and entered
 *   again meanwhile; what is changed until its answer comes is saved after it.
 * - While the review itself is on its way nothing is saved: a draft that came
 *   after it would be refused, as if someone had taken the unit from him.
 * - One without an answer is sent again, the very same, after 5, 15 and 30
 *   seconds and then every 60, and at once when the browser is online again.
 */
import { sameValue } from "@/lib/same-value";

import { bodyOf, isWaiting, type KeptReview, type SentDraft } from "./review-snapshot";
import {
  getReview,
  isSendingReview,
  rememberDraft,
  subscribeUnsavedReviews,
  unsavedDraftKeys,
  type ReviewPlace,
} from "./unsaved-reviews";

/** How long after the last key a reason is saved, in milliseconds. */
const REASON_DELAY = 500;
/** How long until each time it is tried again, in milliseconds; the last one goes on. */
const RETRIES = [5_000, 15_000, 30_000, 60_000] as const;

/** Sends one save and settles what became of it in the store; it never rejects. */
export type SendDraft = (key: string, unitId: string, sent: SentDraft) => Promise<void>;

/** The units a request is under way for, of every saver: the page may have been mounted anew. */
const underWay = new Set<string>();

/** What is waited for: a reason that is being written, or the next try. */
interface Waiting {
  kind: "reason" | "retry";
  timer: ReturnType<typeof setTimeout>;
  /** The decisions the timer was started for. */
  body: ReturnType<typeof bodyOf>;
}

/** Whether only what is written as a reason has changed since the last save. */
function isOnlyReasons(review: KeptReview): boolean {
  const bare = (body: ReturnType<typeof bodyOf>) => body.map((each) => ({ ...each, reason: "" }));
  return sameValue(bare(bodyOf(review)), bare(review.saved));
}

/** Watches and saves until it is stopped. */
export class DraftSaver {
  private readonly waiting = new Map<string, Waiting>();
  private readonly tries = new Map<string, number>();
  private readonly unsubscribe: () => void;

  constructor(
    private readonly scope: Omit<ReviewPlace, "unitId">,
    private readonly send: SendDraft,
  ) {
    this.unsubscribe = subscribeUnsavedReviews(this.look);
    window.addEventListener("online", this.retryNow);
    // What was not saved while no page was there is tried at once.
    this.retryNow();
    this.look();
  }

  /** Saves the reasons that are being written, at once. */
  flush(): void {
    for (const [key, { kind }] of [...this.waiting]) if (kind === "reason") this.start(key);
  }

  /** Ends it; a reason that is being written is still saved. */
  stop(): void {
    this.unsubscribe();
    window.removeEventListener("online", this.retryNow);
    this.flush();
    for (const key of [...this.waiting.keys()]) this.forget(key);
  }

  private readonly look = (): void => {
    const keys = new Set([...unsavedDraftKeys(this.scope), ...this.waiting.keys()]);
    for (const key of keys) this.plan(key);
  };

  private readonly retryNow = (): void => {
    for (const key of unsavedDraftKeys(this.scope)) {
      if (getReview(key)?.trouble === "failed") this.start(key);
    }
  };

  private plan(key: string): void {
    const review = getReview(key);
    if (review === null || isSendingReview(key) || !isWaiting(review)) {
      this.forget(key);
      this.tries.delete(key);
      return;
    }
    if (underWay.has(key)) return;
    if (review.trouble === "failed") {
      this.waitToRetry(key, review);
      return;
    }
    this.tries.delete(key);
    if (isOnlyReasons(review)) this.waitForReason(key, review);
    else this.start(key);
  }

  private waitToRetry(key: string, review: KeptReview): void {
    if (this.waiting.get(key)?.kind === "retry") return;
    const count = this.tries.get(key) ?? 0;
    this.tries.set(key, count + 1);
    this.wait(key, "retry", review, RETRIES[Math.min(count, RETRIES.length - 1)] ?? 0);
  }

  private waitForReason(key: string, review: KeptReview): void {
    const now = this.waiting.get(key);
    // Something else of the store has changed: the clock goes on.
    if (now?.kind === "reason" && sameValue(now.body, bodyOf(review))) return;
    this.wait(key, "reason", review, REASON_DELAY);
  }

  private wait(key: string, kind: Waiting["kind"], review: KeptReview, ms: number): void {
    this.forget(key);
    const timer = setTimeout(() => {
      this.start(key);
    }, ms);
    this.waiting.set(key, { kind, timer, body: bodyOf(review) });
  }

  private forget(key: string): void {
    clearTimeout(this.waiting.get(key)?.timer);
    this.waiting.delete(key);
  }

  private start(key: string): void {
    this.forget(key);
    if (underWay.has(key)) return;
    const review = getReview(key);
    if (review === null || !isWaiting(review)) return;
    // Before it is remembered: that is a change of the store, and is looked at.
    underWay.add(key);
    const sent = rememberDraft(key);
    if (sent === null) {
      underWay.delete(key);
      return;
    }
    void this.send(key, review.unit.unitId, sent);
  }
}

/** A request of the unit has its answer; called before the answer is put into the store. */
export function endDraftRequest(key: string): void {
  underWay.delete(key);
}
