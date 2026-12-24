/**
 * The ids of the next-step card's parts: what a disabled button is described
 * by, and where focus goes back to.
 */
import type { OverviewSend } from "./publish-store";

/** The card's description, the visible reason a running round's button is off. */
export const NEXT_STEP_DESCRIPTION_ID = "next-step-description";

/** The sentence under a reviewer's buttons. */
export const NEXT_STEP_HINT_ID = "next-step-hint";

/** The card's title, which takes focus after an action. */
export const NEXT_STEP_TITLE_ID = "next-step-title";

/** The id of the button that sends `action`, so focus can go back to it. */
export function actionButtonId(action: OverviewSend): string {
  return `next-step-action-${action}`;
}

/** A condition row's id. */
export function conditionRowId(name: string): string {
  return `next-step-condition-${name}`;
}
