/** The open exception as the page draws it; what is kept is outside the page. */
import { useSyncExternalStore } from "react";

import {
  getException,
  isSendingException,
  subscribeUnsavedExceptions,
  type KeptException,
} from "./unsaved-exceptions";

/** What is kept of an exception; null while nothing is. */
export function useException(key: string): KeptException | null {
  return useSyncExternalStore(subscribeUnsavedExceptions, () => getException(key));
}

/** Whether the decision on an exception is on its way. */
export function useIsSendingException(key: string): boolean {
  return useSyncExternalStore(subscribeUnsavedExceptions, () => isSendingException(key));
}
