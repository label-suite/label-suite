import type { MouseEvent } from "react";

/** A click that asks the browser for a new tab, a new window or a download. */
export function asksTheBrowser(event: MouseEvent): boolean {
  return event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
}
