/**
 * Where a submission leads once its answer comes late. The platform found the
 * next item out when it stored the answer; what was submitted and answered while
 * that one was on its way is not left any more.
 */

/** A submission that is on its way. */
export interface Flight {
  /** Where the submissions led that were answered since it was sent, by their items. */
  readonly led: Map<string, string | null>;
}

/** The submissions on their way, by the workspace they are of. */
const flights = new Map<string, Set<Flight>>();

/** A submission of a workspace goes out; {@link land} has to follow, whatever comes of it. */
export function takeOff(workspace: string): Flight {
  const flight: Flight = { led: new Map() };
  const all = flights.get(workspace) ?? new Set();
  flights.set(workspace, all.add(flight));
  return flight;
}

/** It is over: nothing is noted for it any more. */
export function land(workspace: string, flight: Flight): void {
  const all = flights.get(workspace);
  all?.delete(flight);
  if (all?.size === 0) flights.delete(workspace);
}

/**
 * Takes the answer of a submission and tells the others that are on their way.
 *
 * The next of an item is the first after it that is left, from the start again
 * after the last. When that one was submitted meanwhile, the first left after it
 * is the one its own answer named, and so on; back at one that was passed already,
 * nothing is left.
 *
 * @param workspace The workspace.
 * @param flight The submission.
 * @param itemId Its item.
 * @param next Where the platform said it leads.
 * @returns Where it leads by now; null when nothing is left.
 */
export function nextByNow(
  workspace: string,
  flight: Flight,
  itemId: string,
  next: string | null,
): string | null {
  for (const other of flights.get(workspace) ?? [])
    if (other !== flight) other.led.set(itemId, next);
  const passed = new Set([itemId]);
  let at = next;
  while (at !== null && flight.led.has(at)) {
    if (passed.has(at)) return null;
    passed.add(at);
    at = flight.led.get(at) ?? null;
  }
  return at === itemId ? null : at;
}
