/**
 * Runtime guards for values that arrive untyped (frontend-agent-rules F2:
 * external data is held as `unknown` and narrowed, never cast).
 */

/**
 * Narrows a value to a plain keyed object.
 *
 * @param value Anything, typically parsed JSON or a route `handle`.
 * @returns True for a non-null object that is not an array.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
