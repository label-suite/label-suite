/**
 * What a project leader has not confirmed, for the question before its workspace
 * tab is closed (spec 03-03 §負責人裁定 第 16 條).
 */
import { useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { personName } from "../annotation-workspace/exception/exception-rules";
import { countText } from "../annotation-workspace/numbers";
import type { UnsavedItem } from "../annotation-workspace/submission/unsaved-answers";
import type { UnsavedWords } from "../annotation-workspace/submission/unsaved-dialog";
import { unsavedNames } from "../annotation-workspace/submission/unsaved-names";
import {
  heldRulings,
  rulingsSnapshot,
  subscribeUnsavedLeaderRulings,
} from "./unsaved-leader-rulings";

/** The units of a tab with something he has not confirmed. */
export interface UnsavedRulings {
  /** Each by its name, in the order he chose for them; it changes as results come. */
  items: readonly UnsavedItem[];
  /** The words of the question when there is nothing else. */
  words: UnsavedWords;
  /**
   * The sentence when there is something else besides.
   *
   * @param other What else there is: edits of the settings, or something of the task not finished.
   */
  describeWith: (other: "settings" | "work") => string;
}

/** The units of `tabId` that hold something, and how they are asked about. */
export function useUnsavedRulings(tabId: string): UnsavedRulings {
  const { t } = useTranslation("annotationWorkspace");
  const kept = useSyncExternalStore(subscribeUnsavedLeaderRulings, rulingsSnapshot);
  const items = useMemo(
    () =>
      kept.size === 0
        ? []
        : heldRulings(tabId).map(({ unitId, sampleId: sample, annotator, order }) => ({
            ...{ itemId: unitId, position: order },
            name: t("review.unit", { sample, annotator: personName(annotator, t) }),
          })),
    [kept, tabId, t],
  );
  return {
    items,
    words: {
      title: t("review.unsaved.title"),
      describe: (n, list) => t("review.unsaved.description", { n, list }),
    },
    describeWith: (other) =>
      t("leader.rulings.unsaved.both", {
        first: t(`leader.rulings.unsaved.${other}`),
        n: countText(items.length),
        units: unsavedNames(items, t),
      }),
  };
}
