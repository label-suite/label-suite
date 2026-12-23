import type { Ref } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { FileCheck } from "./classification-problems";

/** Props of {@link ClassificationSummary}. */
export interface ClassificationSummaryProps {
  /** The shown file's result. */
  check: FileCheck;
  /** How many columns 「其餘都標成「個資或其他」」 would mark. */
  restCount: number;
  /** Marks them. */
  onMarkRest: () => void;
  /** There is another file to apply the classification to. */
  showApply: boolean;
  /** Asks before applying. */
  onApply: () => void;
  /** 「把這份分類套用到其他檔案」, so focus can come back to it. */
  applyRef?: Ref<HTMLButtonElement>;
}

/**
 * How many columns have each kind, and the two actions on the whole file
 * (ui-design §版面與控制項對照「統計列」). An action that has nothing to do is
 * `aria-disabled`, not `disabled`: marking the rest leaves nothing to mark,
 * and the focus has to stay on the button.
 */
export function ClassificationSummary({
  check,
  restCount,
  onMarkRest,
  showApply,
  onApply,
  applyRef,
}: ClassificationSummaryProps) {
  const { t, i18n } = useTranslation("taskNew");
  const number = new Intl.NumberFormat(i18n.language);
  const { counts } = check;
  return (
    <div className="flex flex-col gap-(--space-sm) @min-[640px]:flex-row @min-[640px]:flex-wrap @min-[640px]:items-center @min-[640px]:justify-between">
      <p
        data-testid="classification-counts"
        className="text-(length:--text-meta) text-muted-foreground"
      >
        <Trans
          t={t}
          i18nKey="classification.summary.counts"
          values={{
            public: number.format(counts.public),
            answer: number.format(counts.answer),
            split: number.format(counts.split),
            other: number.format(counts.other),
            unclassified: number.format(counts.unclassified),
          }}
          components={{
            num: <span className="font-semibold text-foreground" />,
            open: <span className={cn(counts.unclassified > 0 && "font-semibold text-error")} />,
            openNum: (
              <span
                className={cn("font-semibold", counts.unclassified === 0 && "text-foreground")}
              />
            ),
          }}
        />
      </p>
      <div className="flex flex-col items-start gap-(--space-sm) @min-[640px]:flex-row @min-[640px]:flex-wrap">
        <Button
          type="button"
          variant="neutral-outline"
          size="xs"
          aria-disabled={restCount === 0 ? true : undefined}
          onClick={onMarkRest}
        >
          {t("classification.summary.markRest")}
        </Button>
        {showApply ? (
          <Button
            ref={applyRef}
            type="button"
            variant="neutral-outline"
            size="xs"
            aria-disabled={check.classified ? undefined : true}
            onClick={onApply}
          >
            {t("classification.summary.apply")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
