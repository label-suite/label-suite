import { useTranslation } from "react-i18next";

/** Props of {@link SamplePoolSplit}. */
export interface SamplePoolSplitProps {
  /** The summary line's `taskDetail` key. */
  summaryKey: string;
}

/**
 * The sample pool split (ui-design §元件樹 SamplePoolSplit; the prototype's
 * `.exec-data-split-viz`): the title, the summary and the bar named
 * 「資料分配比例」. Without counts the bar is only its empty track, with no
 * segment and no legend (spec 03-03 §概覽 第 13、15 條).
 */
export function SamplePoolSplit({ summaryKey }: SamplePoolSplitProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-(--space-md)">
      <span className="text-(length:--text-meta) text-muted-foreground">
        {t("overview.samplePool.title")}
      </span>
      <p data-testid="overview-split-summary" className="text-(length:--text-meta) text-foreground">
        {t(summaryKey)}
      </p>
      <div
        role="img"
        aria-label={t("overview.samplePool.ratioLabel")}
        className="flex h-7 overflow-hidden rounded-md bg-border"
      />
    </div>
  );
}
