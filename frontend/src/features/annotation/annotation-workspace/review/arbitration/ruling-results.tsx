import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { RulingData, RulingItemData } from "@/api/generated/label-suite.schemas";
import { RuledRows, type RuledRow, type RulingBasis } from "@/components/ruling/ruled-rows";

import type { AnswerItem, OutputType } from "../../answering/answer-blocks";
import { ItemName, SideWords } from "./side-words";

/** Whose answer holds, and who took it; null while there is none. */
function basisOf({ outcome, by }: RulingItemData): RulingBasis | null {
  if (outcome === "pending" || outcome === "excluded") return null;
  if (outcome === "custom") return "exception_custom";
  switch (by) {
    case "arbiter":
      return `arbitration_${outcome}`;
    case "leader_no_arbiter":
      return `leader_${outcome}_no_arbiter`;
    case "leader_arbiters_involved":
      return `leader_${outcome}_arbiters_involved`;
    case "exception_pool":
      return `exception_${outcome}`;
    default:
      return null;
  }
}

/** Props of {@link RulingResults}. */
export interface RulingResultsProps {
  /** What became of the unit. */
  ruling: RulingData;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The item of the data. */
  item: AnswerItem;
}

/**
 * What became of each item, the same for whoever may open the unit (spec 04-02
 * §仲裁版面 第 12、21 條). Which item it is stays untold where the platform does
 * not say it: then only the output type is named.
 */
export function RulingResults({ ruling, outputTypes, item }: RulingResultsProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const valueOf = (settled: RulingItemData, output: OutputType | undefined): ReactNode | null => {
    if (settled.outcome === "pending") return null;
    if (settled.outcome === "excluded") return t("ruling.excluded", { ns: "common" });
    // An answer the project leader wrote is given whole, with the first item it settled.
    if (settled.outcome === "custom" && settled.value === null) return t("exception.action.custom");
    // What cannot be written is said to be so, and never to be nothing.
    if (output === undefined || settled.value === null) return t("question.loadError");
    return <SideWords {...{ output, item }} side={settled.value} />;
  };
  const rows = ruling.items.map((settled): RuledRow => {
    const output = outputTypes.find(({ key }) => key === settled.outputType);
    const entry = settled.isWhole ? null : settled.item;
    return {
      name: output === undefined ? settled.outputType : <ItemName {...{ output, item, entry }} />,
      value: valueOf(settled, output),
      basis: basisOf(settled),
    };
  });
  return <RuledRows rows={rows} />;
}
