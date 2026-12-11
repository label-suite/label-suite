import { Check } from "lucide-react";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/** The four steps, in order (spec 03-02 §四個步驟). */
const STEPS = ["basicInfo", "labelConfig", "startup", "guidelines"] as const;

/** Props of {@link StepIndicator}. */
export interface StepIndicatorProps {
  /** The current step, 1-based. */
  current: number;
}

/**
 * The four-step progress (design/system step-indicator.md; ui-design
 * §design token 對應「進度指示」, §響應式與 a11y): done steps show a check and
 * a screen-reader 「已完成」, the current one carries `aria-current="step"`.
 * Below 768px the labels are read out but not drawn.
 */
export function StepIndicator({ current }: StepIndicatorProps) {
  const { t } = useTranslation("taskNew");

  return (
    <ol aria-label={t("steps.label")} className="flex items-center gap-(--space-sm)">
      {STEPS.map((step, index) => {
        const number = index + 1;
        const done = number < current;
        const active = number === current;
        return (
          <Fragment key={step}>
            {index > 0 ? (
              <li
                aria-hidden="true"
                className={cn("h-0.5 min-w-4 flex-1", number <= current ? "bg-cta" : "bg-border")}
              />
            ) : null}
            <li
              aria-current={active ? "step" : undefined}
              data-state={done ? "done" : active ? "current" : "upcoming"}
              className="flex items-center gap-(--space-sm)"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full border text-(length:--text-label) font-semibold",
                  done && "border-cta bg-cta text-cta-foreground",
                  active && "border-ring bg-ring text-primary-foreground",
                  !done && !active && "border-border bg-card text-muted-foreground",
                )}
              >
                {done ? <Check className="size-4" /> : number}
              </span>
              <span
                className={cn(
                  "sr-only text-(length:--text-caption) font-medium md:not-sr-only",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              >
                {t(`steps.${step}`)}
                {done ? <span className="sr-only">{` ${t("steps.completed")}`}</span> : null}
              </span>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
