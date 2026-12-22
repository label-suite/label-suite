/** Where focus goes once one of the next-step card's actions is over or given up (ui-design §焦點). */
import { TASK_DETAIL_PANEL_ID } from "../visible-tabs";
import { NEXT_STEP_TITLE_ID, actionButtonId } from "./next-step-ids";
import type { OverviewSend } from "./publish-store";

/** What decides where focus goes. */
export interface FocusTarget {
  /** The action it was started for. */
  action: OverviewSend;
  /** True after a success, which leaves its button behind. */
  done: boolean;
}

/**
 * Back to the button, or to the card's title when it is gone or disabled, or
 * to the load error's Retry when the card itself is gone.
 */
export function focusCard({ action, done }: FocusTarget): void {
  const button = document.getElementById(actionButtonId(action));
  const usable = button instanceof HTMLButtonElement && !button.disabled && !done;
  const title = document.getElementById(NEXT_STEP_TITLE_ID);
  const retry = document.getElementById(TASK_DETAIL_PANEL_ID)?.querySelector("button");
  (usable ? button : (title ?? retry))?.focus();
}
