import type { MouseEvent } from "react";

/**
 * A click the browser should handle itself: a modifier key or a button other
 * than the main one opens a new browser tab, so the page does not take it
 * over (07-02 §開啟頁籤與去重 第 5 條; task-list ui-design §列上的操作).
 */
export function isBrowserClick(event: MouseEvent): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}
