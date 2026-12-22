import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { SettingsRow } from "../basic-info/basic-info-view";
import { formatThreshold, type AgreementRow } from "./agreement-rows";

/** Props of {@link AgreementMetricRows}. */
export interface AgreementMetricRowsProps {
  /** The task's output types, in order. */
  rows: readonly AgreementRow[];
  /** Draws the reset tag; the view owns it and passes it in (design D6). */
  resetTag: (shown: boolean) => ReactNode;
}

/**
 * The sampling view's metric list (ui-design §元件樹 AgreementMetricRows; spec
 * task-settings 「抽樣設定逐輸出類型列出指標與生效門檻」): one row per output
 * type. The metric carries the threshold in force once there is one, stands
 * alone until then, and an output type without an automatic metric says that
 * reviewers assess it.
 */
export function AgreementMetricRows({ rows, resetTag }: AgreementMetricRowsProps) {
  const { t } = useTranslation("taskDetail");
  const content = ({ metricName, effectiveThreshold }: AgreementRow): string => {
    if (metricName === null) return t("settings.sampling.noMetric");
    if (effectiveThreshold === null) return metricName;
    return t("settings.sampling.metricWithTarget", {
      metric: metricName,
      target: formatThreshold(effectiveThreshold),
    });
  };
  return rows.map((row) => (
    <SettingsRow key={row.outputType} label={row.typeName}>
      <span className="inline-flex flex-wrap items-center gap-(--space-sm)">
        <span>{content(row)}</span>
        {resetTag(row.wasReset)}
      </span>
    </SettingsRow>
  ));
}
