import { useTranslation } from "react-i18next";

import type { StepThreeCondition } from "../draft-conditions";

/**
 * The sentence for a sample count that does not pass, or null when it does
 * (clarification Q7): the same sentence goes under the field and in the
 * banner (Q3).
 */
export function useSamplingMessage(condition: StepThreeCondition): string | null {
  const { t } = useTranslation("taskNew");
  const values = { total: condition.total, max: condition.max };
  switch (condition.result) {
    case "ok":
      return null;
    case "blank":
      return t("startup.blank");
    case "belowOne":
      return t("startup.belowOne");
    case "notLess":
      return t("startup.notLess", values);
  }
}
