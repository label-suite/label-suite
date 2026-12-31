/** What is kept of a unit, as the page draws it. */
import { useSyncExternalStore } from "react";

import {
  getRuling,
  isSendingRuling,
  subscribeUnsavedLeaderRulings,
  type KeptRuling,
} from "./unsaved-leader-rulings";

/** What is kept of a unit, and whether its ruling is on its way. */
export function useKept(key: string): { kept: KeptRuling | null; isSending: boolean } {
  const kept = useSyncExternalStore(subscribeUnsavedLeaderRulings, () => getRuling(key));
  const isSending = useSyncExternalStore(subscribeUnsavedLeaderRulings, () => isSendingRuling(key));
  return { kept, isSending };
}
