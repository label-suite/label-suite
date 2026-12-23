/**
 * Turns a step-one data condition into its sentence (ui-design §文案 三組選擇、
 * 說明與離開, 欄位預覽). The input type's name is the creation options' name the
 * condition carries; the role word comes from the `taskNew` locale.
 */
import { useTranslation } from "react-i18next";

import type { DataCondition } from "./step-one-conditions";

/** Returns a function that writes a condition's sentence in the interface language. */
export function useConditionText(): (condition: DataCondition) => string {
  const { t } = useTranslation("taskNew");
  return (condition) => {
    switch (condition.kind) {
      case "inputType":
        return t("conditions.inputType");
      case "noRecords":
        return t("conditions.noRecords");
      case "tooFewRecords":
        return t("conditions.tooFewRecords", condition.params);
      case "fileWithoutRecords":
        return t("conditions.fileWithoutRecords", condition.params);
      case "inputCount":
        return t("conditions.inputCount", condition.params);
      case "missing":
        return t("conditions.missing", {
          ...condition.params,
          role: t(`conditions.roles.${condition.params.role}`),
        });
    }
  };
}
