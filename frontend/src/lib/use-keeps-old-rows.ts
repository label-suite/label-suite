/**
 * Whether a list may leave the answer of earlier conditions on screen while it
 * reads new ones (list-page-stays-mounted system-design §換條件時的載入中).
 * The query library hands over the last answer it had, whatever that was: an
 * empty one would say "nothing here" about conditions nobody has answered
 * yet, and after a failure it would be rows from before the failure.
 */
import { useState } from "react";

/** What {@link useKeepsOldRows} reads of a list's read. */
export interface OldRowsRead {
  /** The answer belongs to earlier conditions. */
  isPlaceholderData: boolean;
  /** The read of the current conditions failed. */
  isError: boolean;
  /** Rows in the answer at hand; 0 when there is none. */
  rowCount: number;
}

/** False when the placeholder has to give way to loading; true for every answer of the conditions themselves. */
export function useKeepsOldRows({ isPlaceholderData, isError, rowCount }: OldRowsRead): boolean {
  const [failed, setFailed] = useState(isError);
  // Only a result of the conditions themselves says how the last read ended.
  if (!isPlaceholderData && failed !== isError) setFailed(isError);
  return !isPlaceholderData || (rowCount > 0 && !failed);
}
