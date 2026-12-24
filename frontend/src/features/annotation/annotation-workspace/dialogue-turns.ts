/** The turns of a dialogue as the page draws them (dialogue-answering ui-design §一則發言). */
import type { TFunction } from "i18next";

import type { ItemTurnData } from "@/api/generated/label-suite.schemas";
import type { ThreadTurn } from "@/components/sample-content/dialogue-thread";

/**
 * A turn with the page's words. Whether it answers another one, and what that
 * one is called, was decided by the platform and is not worked out again here.
 */
export function threadTurn(
  { number, speaker, text, replyTo }: ItemTurnData,
  t: TFunction<"annotationWorkspace">,
): ThreadTurn {
  return {
    number,
    speaker,
    text,
    indented: replyTo !== null,
    ...(replyTo === null ? {} : { reply: t("dialogue.reply", { n: replyTo }) }),
  };
}
