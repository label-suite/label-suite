/**
 * Where a submission leads once its answer comes late. The platform found the
 * next item out when it stored the answer; what was submitted and answered while
 * that one was on its way is not left any more.
 */

/** A submission from its press until it was seen where it leads. */
export interface Flight {
  /** Its answer is there: tells the others that are on their way where it led. */
  landed: (itemId: string, next: string | null) => void;
  /**
   * Where it leads by now.
   *
   * The next of an item is the first after it that is left, from the start again
   * after the last. When that one was submitted meanwhile, the first left after it
   * is the one its own answer named, and so on; back at one that was passed
   * already, nothing is left.
   *
   * @param itemId Its item.
   * @param next Where the platform said it leads.
   * @returns The item; null when nothing is left.
   */
  nextNow: (itemId: string, next: string | null) => string | null;
  /** It is over: nothing is noted for it any more. */
  end: () => void;
}

/** Where the submissions led that were answered since each was sent, by the round they are of. */
const flights = new Map<string, Set<Map<string, string | null>>>();

/** A submission of a round goes out; its `end` has to follow, whatever comes of it. */
export function takeOff(round: string): Flight {
  const led = new Map<string, string | null>();
  const all = flights.get(round) ?? new Set();
  flights.set(round, all.add(led));
  return {
    landed: (itemId, next) => {
      for (const other of all) if (other !== led) other.set(itemId, next);
    },
    nextNow: (itemId, next) => {
      const passed = new Set([itemId]);
      let at = next;
      while (at !== null && !passed.has(at) && led.has(at)) {
        passed.add(at);
        at = led.get(at) ?? null;
      }
      return at !== null && passed.has(at) ? null : at;
    },
    end: () => {
      all.delete(led);
      if (all.size === 0) flights.delete(round);
    },
  };
}
