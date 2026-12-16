import { useId } from "react";
import { useTranslation } from "react-i18next";

/**
 * The dataset in the basics editor (ui-design §元件樹 DatasetSummaryField; W2,
 * U2): the files are not on the platform, so it reads 「—」 with one sentence,
 * never an upload area, a file row or an empty list. #737 swaps it for New
 * Task's dataset field once dataset import opens.
 */
export function DatasetSummaryField() {
  const { t } = useTranslation("taskDetail");
  const labelId = useId();
  return (
    <div
      data-testid="dataset-summary-field"
      role="group"
      aria-labelledby={labelId}
      className="flex flex-col gap-(--space-xs)"
    >
      <p id={labelId} className="text-(length:--text-meta) font-semibold text-foreground">
        {t("settings.basic.rows.dataset")}
        <span aria-hidden="true" className="ml-0.5 text-error">
          *
        </span>
        <span className="sr-only">{t("settings.required")}</span>
      </p>
      <p className="text-(length:--text-caption) text-foreground">{t("settings.empty")}</p>
      <p className="text-(length:--text-meta) text-muted-foreground">
        {t("settings.basic.datasetNote")}
      </p>
    </div>
  );
}
