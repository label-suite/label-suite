/** The sentence of a prefill data problem (ui-design §文案「資料錯誤」「超過最多可選數量」; Q7). */
import { useTranslation } from "react-i18next";

import type { DataProblem } from "./step-two-conditions";

/** Words a data problem: 「第 {列} 列「{欄名}」：{原因}」, or the over-limit sentence (S157). */
export function useDataProblemMessage(): (problem: DataProblem) => string {
  const { t } = useTranslation("taskNew");
  return (problem) =>
    problem.kind === "too_many_selected"
      ? t("labelConfig.dataError.tooManySelected", problem)
      : t("labelConfig.dataError.row", {
          row: problem.row,
          column: problem.column,
          reason: t(`labelConfig.dataError.reasons.${problem.code}`),
        });
}
