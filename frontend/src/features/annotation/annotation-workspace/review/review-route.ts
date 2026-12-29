/** Which way a unit went until it was settled (spec 04-02 §審核狀態軌). */

/**
 * `direct` was approved at once. The others went through a dispute: `revised`
 * was approved after all by the one who had disputed it, and arbitration or the
 * exception pool ended the rest.
 */
const ROUTES = ["direct", "revised", "arbitration", "exception"] as const;

/** Which way a unit went. */
export type ReviewRoute = (typeof ROUTES)[number];

/** The road, or null for one this version does not know: then none is marked and nothing is said. */
export function knownRoute(route: string | null): ReviewRoute | null {
  return ROUTES.find((known) => known === route) ?? null;
}
