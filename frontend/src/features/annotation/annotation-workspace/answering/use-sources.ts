import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { DialogueWords } from "@/components/answer-controls/dialogue-sources";
import type { SourceItem } from "@/components/answer-controls/source-text";

import { threadTurn } from "../dialogue-turns";
import { sourcesOf, type AnswerItem } from "./answer-blocks";

/** The texts of an item as the controls that mark them take them. */
export interface Sources {
  /** The texts, or the turns of a dialogue; the same array while nothing changes. */
  items: readonly SourceItem[];
  /** What the page says in a dialogue; undefined for any other item. */
  dialogue: DialogueWords | undefined;
}

/**
 * The texts to mark with the page's words. A dialogue may have tens of
 * thousands of turns, so they are made once for an item.
 */
export function useSources(item: AnswerItem): Sources {
  const { t } = useTranslation("annotationWorkspace");
  return useMemo(
    () => ({
      items: sourcesOf(item, (turn) => threadTurn(turn, t)),
      dialogue:
        item.turns === null
          ? undefined
          : {
              empty: t("question.empty"),
              crossTurn: t("dialogue.crossTurn"),
              ambiguous: t("dialogue.ambiguous"),
              view: t("dialogue.view"),
              showMarks: t("dialogue.showMarks"),
              showPlain: t("dialogue.showPlain"),
              selected: (text) => t("announce.selected", { text }),
            },
    }),
    [item, t],
  );
}
