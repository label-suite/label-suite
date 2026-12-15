/**
 * Builds prefill summaries for the page-side prefill tests the way the Worker
 * does (dataset/prefill-scan.ts), from records held in memory; no data file
 * is read.
 */
import {
  PREFILL_ERRORS_MAX,
  scanPrefill,
  type PrefillFileSummary,
  type PrefillLimits,
} from "../../dataset/prefill-scan";

/** The shipped limits the page sends with a prefill job. */
export const PREFILL_LIMITS: PrefillLimits = {
  maxDepth: 8,
  maxNodes: 500,
  maxTextLength: 100,
  distinctValuesMax: 500,
  errorsMax: PREFILL_ERRORS_MAX,
};

/** One file's summary of `records` for the output columns `columns`. */
export function fileOf(
  records: readonly Record<string, unknown>[],
  columns: readonly string[],
  limits: PrefillLimits = PREFILL_LIMITS,
): PrefillFileSummary {
  return scanPrefill(records, { sourcePath: [], outputColumns: columns, limits });
}

/** `count` records whose `column` holds `value`. */
export function rows(count: number, column: string, value: unknown): Record<string, unknown>[] {
  return Array.from({ length: count }, () => ({ [column]: value }));
}
