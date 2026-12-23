/**
 * How a file row writes its name and size, shared by the added files' row and
 * the imported ones' (dataset-classify ui-design §寬度、深色、長字與大量欄位).
 */

/** `1.5 KB`, `12.0 MB`, as the prototype formats sizes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The line with the name and what follows it: one row, or two on a phone. */
export const FILE_LINE =
  "flex-col items-start gap-x-(--space-sm) gap-y-0 md:flex-row md:justify-between";

/** A name that is whole on a phone and cut with an ellipsis on a wider screen. */
export const FULL_NAME_ON_PHONE = "[overflow-wrap:anywhere] md:truncate";
