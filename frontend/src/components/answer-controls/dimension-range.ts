/**
 * The numbers of a dimension: whether its step fits its range, how the page
 * writes the range, and where its preview slider stops. The comparison is the
 * backend's `_range_problem` (system-design 規則定義): the three numbers become
 * integers of one scale, so 0.3 minus 0.1 is exactly 0.2.
 */

/** The most decimal places compared exactly; the backend has the same limit. */
const EXACT_PLACES = 20;
/** The digits a double holds; more than these are noise. */
const DOUBLE_DIGITS = 15;
/** The most decimals `toFixed` takes. */
const FIXED_MAX = 100;
/** How far a division of two doubles may be off a whole number of steps. */
const STEP_NOISE = 1e-9;

/** What is wrong with a range. */
export type RangeProblem = "min_not_below_max" | "step_exceeds_range";

/** A dimension's usable numbers: `min` below `max`, `step` above 0. */
export interface DimensionRange {
  /** The lower bound. */
  min: number;
  /** The upper bound. */
  max: number;
  /** The distance of two stops. */
  step: number;
}

/** The range of three settings when a slider can be drawn for it; null for one set wrong. */
export function usableRange(settings: {
  min: unknown;
  max: unknown;
  step: unknown;
}): DimensionRange | null {
  const { min, max, step } = settings;
  if (typeof min !== "number" || typeof max !== "number" || typeof step !== "number") return null;
  if (![min, max, step].every(Number.isFinite)) return null;
  return min < max && step > 0 ? { min, max, step } : null;
}

/** A number's shortest decimal text, as digits and how many of them are decimals. */
function decimalOf(value: number): { digits: bigint; places: number } {
  if (!Number.isFinite(value)) return { digits: 0n, places: 0 };
  const [mantissa = "", exponent = "0"] = String(value).split("e");
  const [whole = "", fraction = ""] = mantissa.split(".");
  return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
}

/** `values` as integers of one scale, and its decimal places; null past `EXACT_PLACES`. */
function scaled(values: readonly number[]): { integers: bigint[]; places: number } | null {
  if (!values.every(Number.isFinite)) return null;
  const decimals = values.map(decimalOf);
  const places = Math.max(0, ...decimals.map((decimal) => decimal.places));
  if (places > EXACT_PLACES) return null;
  const integers = decimals.map(({ digits, places: own }) => digits * 10n ** BigInt(places - own));
  return { integers, places };
}

/** What is wrong with a range, at most one problem; a step of 0 only compares the bounds. */
export function rangeProblem(min: number, max: number, step: number): RangeProblem | null {
  const [low, high, by] = scaled([min, max, step])?.integers ?? [];
  if (low === undefined || high === undefined || by === undefined) {
    if (min >= max) return "min_not_below_max";
    return step > max - min ? "step_exceeds_range" : null;
  }
  if (low >= high) return "min_not_below_max";
  return by > high - low ? "step_exceeds_range" : null;
}

/** `max` less `min` as the page writes it, for `min` not above `max`; "" when one is not finite. */
export function rangeText(min: number, max: number): string {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return "";
  const exact = scaled([min, max]);
  const [low, high] = exact?.integers ?? [];
  if (exact === null || low === undefined || high === undefined) {
    return String(Number((max - min).toPrecision(DOUBLE_DIGITS)));
  }
  const digits = String(high - low).padStart(exact.places + 1, "0");
  const whole = digits.slice(0, digits.length - exact.places);
  const fraction = digits.slice(digits.length - exact.places).replace(/0+$/, "");
  return fraction === "" ? whole : `${whole}.${fraction}`;
}

/** The stop after `count` steps: the minimum plus the steps, the last one always the maximum. */
function stopAt(count: number, { min, max, step }: DimensionRange): number {
  if (count <= 0) return min;
  if (count >= Math.ceil((max - min) / step - STEP_NOISE)) return max;
  const places = Math.max(decimalOf(min).places, decimalOf(step).places, 0);
  return Number((min + count * step).toFixed(Math.min(places, FIXED_MAX)));
}

/** The next stop above (`1`) or below (`-1`) `value`; an end stays where it is. */
export function neighbourStop(value: number, direction: 1 | -1, range: DimensionRange): number {
  const steps = (value - range.min) / range.step;
  const count =
    direction === 1 ? Math.floor(steps + STEP_NOISE) + 1 : Math.ceil(steps - STEP_NOISE) - 1;
  return stopAt(count, range);
}

/** The stop closest to `value`, the upper one halfway between two. */
export function nearestStop(value: number, range: DimensionRange): number {
  const below = stopAt(Math.floor((value - range.min) / range.step + STEP_NOISE), range);
  const above = neighbourStop(value, 1, range);
  return value - below < above - value ? below : above;
}
