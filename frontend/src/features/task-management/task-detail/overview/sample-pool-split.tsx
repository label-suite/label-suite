import { Trans, useTranslation } from "react-i18next";

import { ColorDot } from "@/components/ui/color-dot";

import type { OverviewText } from "./overview-model";
import type { PoolSegment } from "./sample-pool";

/** Props of {@link SamplePoolSplit}. */
export interface SamplePoolSplitProps {
  /** The summary line's parts, joined by 「 · 」. */
  summary: readonly OverviewText[];
  /** The bar's segments, left to right; none without a dataset. */
  segments: readonly PoolSegment[];
}

/**
 * The sample pool split (ui-design §元件樹 SamplePoolSplit; the prototype's
 * `.exec-data-split-viz`): the title, the summary, the bar named
 * 「資料分配比例」 and its legend, which has the bar's order and colours and
 * says every count, so nothing depends on colour alone. Without counts the bar
 * is only its empty track, with no segment and no legend (spec 03-03 §概覽
 * 第 10–13 條).
 */
export function SamplePoolSplit({ summary, segments }: SamplePoolSplitProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-(--space-md)">
      <span className="text-(length:--text-meta) text-muted-foreground">
        {t("overview.samplePool.title")}
      </span>
      <p
        data-testid="overview-split-summary"
        className="text-(length:--text-meta) text-foreground tabular-nums"
      >
        {summary
          .map((part) => t(part.key, { ...part.values }))
          .join(t("overview.samplePool.summarySeparator"))}
      </p>
      <div
        role="img"
        data-testid="sample-pool-bar"
        aria-label={t("overview.samplePool.ratioLabel")}
        className="flex h-7 overflow-hidden rounded-md bg-border"
      >
        {segments.map((segment) => (
          <div
            key={segment.id}
            data-testid="sample-pool-segment"
            style={{ width: `${String(segment.share)}%`, backgroundColor: segment.color }}
            className="min-w-0 shadow-[inset_-1px_0_0_var(--card)] transition-[width] duration-(--dur-normal) ease-(--ease-standard) first:rounded-l-md last:rounded-r-md motion-reduce:transition-none"
          />
        ))}
      </div>
      {segments.length === 0 ? null : (
        <ul className="flex flex-wrap gap-(--space-md) text-(length:--text-meta) tabular-nums">
          {segments.map((segment) => (
            <li
              key={segment.id}
              data-testid="sample-pool-legend-item"
              className="flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1"
            >
              <ColorDot color={segment.color} className="size-2.5 rounded-full border-0" />
              <span>
                <Trans
                  t={t}
                  i18nKey={segment.label.key}
                  values={{ ...segment.label.values }}
                  components={{
                    label: <span data-testid="legend-label" className="text-muted-foreground" />,
                    count: (
                      <strong
                        data-testid="legend-count"
                        className="font-semibold text-foreground"
                      />
                    ),
                  }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
