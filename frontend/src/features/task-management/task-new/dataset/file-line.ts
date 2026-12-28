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

/**
 * The line with the name and what follows it: two rows, or one from 640px of
 * the list's own width (its `@container`), where the classification table
 * stops being one block per column too. The viewport would not do: at 768 the
 * open sidebar and the settings navigation leave a name one letter wide.
 */
export const FILE_LINE =
  "flex-col items-start gap-x-(--space-sm) gap-y-0 @min-[640px]:flex-row @min-[640px]:justify-between";

/** A name that is whole on its own row and cut with an ellipsis beside the size. */
export const FULL_NAME_WHEN_STACKED = "[overflow-wrap:anywhere] @min-[640px]:truncate";
