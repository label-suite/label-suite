import { Check } from "lucide-react";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/** The four steps, in order (spec 03-02 §四個步驟). */
const STEPS = ["basicInfo", "labelConfig", "startup", "guidelines"] as const;

/** Where a step is relative to the current one. */
type StepState = "done" | "current" | "upcoming";

const CIRCLE_CLASSES: Record<StepState, string> = {
  done: "border-cta bg-cta text-cta-foreground",
  current: "border-ring bg-ring text-primary-foreground",
  upcoming: "border-border bg-card text-muted-foreground",
};

const LABEL_CLASSES: Record<StepState, string> = {
  done: "font-medium text-cta",
  current: "font-semibold text-primary",
  upcoming: "font-medium text-muted-foreground",
};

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
    <ol aria-label={t("steps.label")} className="flex items-center">
      {STEPS.map((step, index) => {
        const number = index + 1;
        const state: StepState =
          number < current ? "done" : number === current ? "current" : "upcoming";
        return (
          <Fragment key={step}>
            {index > 0 ? (
              <li
                aria-hidden="true"
                className={cn(
                  "mx-(--space-sm) h-0.5 min-w-4 flex-1 md:mb-4.5",
                  number <= current ? "bg-cta" : "bg-border",
                )}
              />
            ) : null}
            <li
              aria-current={state === "current" ? "step" : undefined}
              data-state={state}
              className="flex shrink-0 flex-col items-center gap-1.5"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-(length:--text-meta) font-semibold",
                  CIRCLE_CLASSES[state],
                )}
              >
                {state === "done" ? <Check className="size-4" /> : number}
              </span>
              <span
                className={cn(
                  "sr-only text-(length:--text-label) whitespace-nowrap md:not-sr-only",
                  LABEL_CLASSES[state],
                )}
              >
                {t(`steps.${step}`)}
                {state === "done" ? (
                  <span className="sr-only">{` ${t("steps.completed")}`}</span>
                ) : null}
              </span>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
