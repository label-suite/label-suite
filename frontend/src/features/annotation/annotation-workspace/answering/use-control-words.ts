import { useTranslation } from "react-i18next";

import type { Announce, Announcement } from "@/components/answer-controls/announcement";
import type { OverlapMessage } from "@/components/answer-controls/overlap-refusal";

import { countText } from "../numbers";

/** What the workspace says in the shared controls; New Task gives them none of it. */
export interface ControlWords {
  /** Refuses a range that crosses others, and names them. */
  overlapMessage: OverlapMessage;
  /** Said when the browser cannot find the words a selection should snap to. */
  snapNotice: string;
  /** How to select with the keyboard. */
  keyboardSelect: string;
  /** Refuses a triple that is there already. */
  duplicateMessage: string;
  /** Says how many triples went with an entity. */
  cascadeMessage: (count: number) => string;
  /** Hears what a control did, and tells it in words. */
  onAnnounce: Announce;
}

/**
 * The workspace's own words for the shared controls (annotation-answering
 * ui-design §字面 N6 to N10).
 *
 * @param announce Takes a sentence for the status line.
 */
export function useControlWords(announce: (sentence: string) => void): ControlWords {
  const { t } = useTranslation("annotationWorkspace");
  const cascadeMessage = (count: number) => t("answer.cascade", { n: countText(count) });
  const wordsFor = (event: Announcement): string => {
    switch (event.kind) {
      case "selected":
        return t("announce.selected", { text: event.text });
      case "added":
      case "deleted": {
        const { label, text, count, triples } = event;
        const said = t(`announce.${event.kind}`, { label, text, n: countText(count) });
        if (triples === undefined) return said;
        return t("announce.both", { first: said, second: cascadeMessage(triples) });
      }
      case "tripleAdded":
      case "tripleDeleted":
        return t(`announce.${event.kind}`, { n: countText(event.count) });
    }
  };
  return {
    overlapMessage: (marks) =>
      t("answer.overlap", {
        list: marks
          .map((mark) => t("answer.overlapItem", { label: mark.label, text: mark.text }))
          .join(t("answer.separator")),
      }),
    snapNotice: t("answer.snapNotice"),
    keyboardSelect: t("answer.keyboardHelp"),
    duplicateMessage: t("answer.duplicate"),
    cascadeMessage,
    onAnnounce: (event) => {
      announce(wordsFor(event));
    },
  };
}
