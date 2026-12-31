import { useTranslation } from "react-i18next";

import type { HiddenItemsData } from "@/api/generated/label-suite.schemas";

import type { OutputType } from "../annotation-workspace/answering/answer-blocks";
import { countText } from "../annotation-workspace/numbers";

/** Props of {@link HiddenItems}. */
export interface HiddenItemsProps {
  /** How many items each output type has. */
  items: readonly HiddenItemsData[];
  /** The task's output types with their names in the language of now. */
  outputTypes: readonly OutputType[];
}

/**
 * What stands for the items while he has not submitted his own annotation of
 * the same question (spec 03-03 §負責人裁定 第 12 條): how many of which output
 * type, and nothing of either side. The platform gives no more than that.
 */
export function HiddenItems({ items, outputTypes }: HiddenItemsProps) {
  const { t } = useTranslation("annotationWorkspace");
  return items.map(({ outputType, count }) => (
    <p
      key={outputType}
      data-testid="leader-ruling-hidden"
      className="border-t border-border py-2.5 text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
    >
      {t(count === 1 ? "leader.rulings.hiddenOne" : "leader.rulings.hidden", {
        type: outputTypes.find(({ key }) => key === outputType)?.name ?? outputType,
        n: countText(count),
      })}
    </p>
  ));
}
