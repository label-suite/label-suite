/**
 * Small type guards shared by the validation of Worker messages
 * (worker-messages.ts, first-record-check.ts, title-row-check.ts): exact object shapes, capped
 * strings and lists, counts.
 */
import { isPlainObject } from "./record-source";

/** How many columns a summary may describe; a wider dataset is unreadable. */
export const MAX_COLUMNS = 1_000;
/** How many characters a column name or a path step may have. */
export const MAX_NAME = 1_000;

/** A plain object with exactly `keys`. */
export function exact(
  value: unknown,
  keys: readonly string[],
): value is Readonly<Record<string, unknown>> {
  if (!isPlainObject(value)) return false;
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/** A string of at most `max` characters; a cut text adds its ellipsis. */
export function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max + 1;
}

/** A safe non-negative integer. */
export function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** A finite number. */
export function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** An array of at most `max` items, each passing `item`. */
export function list<T>(
  value: unknown,
  max: number,
  item: (entry: unknown) => entry is T,
): value is T[] {
  return Array.isArray(value) && value.length <= max && value.every(item);
}

/** A `[name, value]` pair. */
export function pair<T>(
  value: unknown,
  nameMax: number,
  item: (entry: unknown) => entry is T,
): value is [string, T] {
  return Array.isArray(value) && value.length === 2 && text(value[0], nameMax) && item(value[1]);
}
