import { useTranslation } from "react-i18next";

import type { ArbitrationItemData, DisputeSideData } from "@/api/generated/label-suite.schemas";

import type { AnswerItem, OutputType } from "../../answering/answer-blocks";
import { AnswerEntry, AnswerWords, type ShownAnswer } from "../answer-text";
import { DECISION_WORDS } from "../review-decisions";

/** Props of {@link SideWords}. */
export interface SideWordsProps {
  /** The output type with its settings. */
  output: OutputType;
  /** The item of the data. */
  item: AnswerItem;
  /** What one of the two has, or what holds now. */
  side: DisputeSideData;
  /** What the reviewer decided, where the side is his. */
  decision?: ArbitrationItemData["reviewerDecision"];
}

/**
 * What one side has for an item, as text (spec 04-02 §仲裁版面 第 4、5、17 條).
 * That a reviewer could not decide is his decision and no answer, so it has the
 * decision's words.
 */
export function SideWords({ output, item, side, decision }: SideWordsProps) {
  const { t } = useTranslation(["annotationWorkspace", "answerControls", "common"]);
  if (side.kind === "undecidable") {
    return decision === "bypass"
      ? t(DECISION_WORDS.bypass, { ns: "common" })
      : t("bypass.label", { ns: "answerControls" });
  }
  if (side.value === null) return t("ruling.absent", { ns: "common" });
  return <AnswerWords {...{ output, item }} value={side.value} />;
}

/** Props of {@link ItemName}. */
export interface ItemNameProps extends Pick<SideWordsProps, "output" | "item"> {
  /** Which one of the output type it is; null for the whole of it, or when that is not told. */
  entry: ShownAnswer["value"];
}

/** 「實體辨識 · 部位「心房」」; the output type alone when nothing more is to be said. */
export function ItemName({ output, item, entry }: ItemNameProps) {
  // A text is the whole of its output type, so there is nothing to tell it by.
  if (entry === null || "text" in entry) return output.name;
  return (
    <>
      {output.name}
      {" · "}
      <AnswerEntry {...{ output, item }} value={entry} />
    </>
  );
}
