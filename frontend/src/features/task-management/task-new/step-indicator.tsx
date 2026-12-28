import { Check } from "lucide-react";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { TASK_NEW_STEPS, type TaskNewStep } from "./wizard-steps";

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
  /** The current step. */
  current: TaskNewStep;
}

/**
 * The five-step progress (design/system step-indicator.md; ui-design
 * §design token 對應「進度指示」, §響應式與 a11y): done steps show a check and
 * a screen-reader 「已完成」, the current one carries `aria-current="step"`.
 * Below 768px the labels are read out but not drawn. Above it the steps shrink
 * when the row is too narrow for them, beside an open sidebar in English for
 * one, and the names wrap; the circles and the lines keep their height.
 */
export function StepIndicator({ current }: StepIndicatorProps) {
  const { t } = useTranslation("taskNew");
  const position = TASK_NEW_STEPS.indexOf(current) + 1;

  return (
    <ol aria-label={t("steps.label")} className="flex items-start">
      {TASK_NEW_STEPS.map((step, index) => {
        const number = index + 1;
        const state: StepState =
          number < position ? "done" : number === position ? "current" : "upcoming";
        return (
          <Fragment key={step}>
            {index > 0 ? (
              <li
                aria-hidden="true"
                className={cn(
                  "mx-(--space-sm) mt-3.75 h-0.5 min-w-4 flex-1 md:mt-4.5",
                  number <= position ? "bg-cta" : "bg-border",
                )}
              />
            ) : null}
            <li
              aria-current={state === "current" ? "step" : undefined}
              data-state={state}
              className="flex flex-col items-center gap-1.5"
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
                  "sr-only text-center text-(length:--text-label) md:not-sr-only",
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
