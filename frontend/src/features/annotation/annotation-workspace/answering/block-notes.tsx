import { useTranslation } from "react-i18next";

import { MarkNotes } from "@/components/answer-controls/mark-notes";
import { PrefillErrorList } from "@/components/answer-controls/prefill-error-list";

import { countText } from "../numbers";
import type { AnswerItem } from "./answer-blocks";
import { skippedText } from "./prefill-notes";
import { undrawnMarks } from "./undrawn-marks";
import type { OutputAnswer } from "./use-item-answer";

/** Props of {@link BlockNotes}. */
export interface BlockNotesProps {
  /** The answers of the block's output types. */
  answers: readonly OutputAnswer[];
  /** The item. */
  item: AnswerItem;
}

/**
 * What is said under the text of a block (dialogue-answering ui-design
 * §帶不進去或畫不出來的): how many marks of the answer are not drawn, from the
 * answer as it is now, and then the pre-annotations left out for their places.
 */
export function BlockNotes({ answers, item }: BlockNotesProps) {
  const { t } = useTranslation("annotationWorkspace");
  const undrawn = answers.flatMap(({ value }) =>
    value.kind === "spans" ? [undrawnMarks(value.spans, item)] : [],
  );
  const overlapping = undrawn.reduce((sum, each) => sum + each.overlapping, 0);
  const unplaced = undrawn.reduce((sum, each) => sum + each.unplaced, 0);
  const skipped = answers.flatMap(({ prefilled, start }) => (prefilled ? start.skipped : []));
  return (
    <>
      <MarkNotes
        sentences={[
          ...(overlapping === 0 ? [] : [t("dialogue.overlapping", { n: countText(overlapping) })]),
          ...(unplaced === 0 ? [] : [t("dialogue.unplaced", { n: countText(unplaced) })]),
        ]}
      />
      <PrefillErrorList sentences={skipped.map((each) => skippedText(each, item.placeNames, t))} />
    </>
  );
}
