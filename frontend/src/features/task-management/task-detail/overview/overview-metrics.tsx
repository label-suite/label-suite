import { useTranslation } from "react-i18next";

import { Metric } from "@/components/ui/metric";

import type { OverviewMetric } from "./overview-model";

/** Props of {@link OverviewMetrics}. */
export interface OverviewMetricsProps {
  /** The four tiles, in order. */
  metrics: readonly OverviewMetric[];
}

/**
 * The four figure tiles (ui-design §元件樹 OverviewMetrics; the prototype's
 * `.exec-round-grid`): current round, latest IAA, trial used and official
 * pool, filling the row and wrapping when narrow.
 */
export function OverviewMetrics({ metrics }: OverviewMetricsProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <div
      data-testid="overview-metrics"
      className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-(--space-sm)"
    >
      {metrics.map((metric) => (
        <div key={metric.labelKey} data-testid="overview-metric">
          <Metric
            label={t(metric.labelKey)}
            value={
              typeof metric.value === "string"
                ? metric.value
                : t(metric.value.key, { ...metric.value.values })
            }
          />
        </div>
      ))}
    </div>
  );
}
