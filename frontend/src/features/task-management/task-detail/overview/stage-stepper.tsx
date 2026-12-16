import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { STAGE_STEPS, stepLabelKey, type StageStep } from "../stage-label";

/** Props of {@link StageStepper}. */
export interface StageStepperProps {
  /** The step the task is on. */
  step: StageStep;
}

/** Where a step stands against the current one. */
type StepState = "done" | "current" | "ahead";

const NODE: Record<StepState, string> = {
  done: "border-ring bg-ring after:bg-card",
  current: "border-ring bg-accent shadow-[0_0_0_4px_var(--accent)] after:bg-ring",
  ahead: "border-border bg-card after:bg-transparent",
};

const LABEL: Record<StepState, string> = {
  done: "text-primary",
  current: "font-bold text-primary",
  ahead: "text-muted-foreground",
};

/**
 * The four-step indicator (ui-design §元件樹 StageStepper; spec 03-03 §概覽
 * 第 2–4 條): draft, trial stage, official run and completed, stopped at the
 * task's step. It only illustrates; the header's stage word is the
 * authority, so the indicator is hidden from assistive technology. It
 * scrolls inside its own box when the row does not fit.
 */
export function StageStepper({ step }: StageStepperProps) {
  const { t } = useTranslation("taskDetail");
  const current = STAGE_STEPS.indexOf(step);

  return (
    <div aria-hidden="true" data-testid="overview-stage-stepper" className="overflow-x-auto">
      <ol className="flex min-w-105 items-start">
        {STAGE_STEPS.map((each, index) => {
          let state: StepState = "ahead";
          if (index < current) state = "done";
          else if (index === current) state = "current";
          return (
            <li key={each} data-state={state} className="contents">
              {index > 0 ? (
                <span
                  data-connector={index <= current ? "done" : "ahead"}
                  className={cn(
                    "mt-2.5 h-0.5 min-w-6 flex-1",
                    index <= current ? "bg-ring" : "bg-border",
                  )}
                />
              ) : null}
              <span className="flex flex-col items-center gap-1.5">
                <span
                  className={cn(
                    "flex size-5.5 shrink-0 items-center justify-center rounded-full border-2 after:size-2 after:rounded-full after:content-['']",
                    NODE[state],
                  )}
                />
                <span
                  className={cn(
                    "text-center text-(length:--text-label) leading-(--leading-snug) whitespace-nowrap",
                    LABEL[state],
                  )}
                >
                  {t(stepLabelKey(each))}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
