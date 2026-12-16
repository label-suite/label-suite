import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import type { OverviewAction, OverviewNextStep } from "./overview-model";

/** Props of {@link NextStepCard}. */
export interface NextStepCardProps {
  /** The card's state from the overview model. */
  nextStep: OverviewNextStep;
}

/** Props of {@link ActionButton}. */
interface ActionButtonProps {
  /** The button. */
  action: OverviewAction;
  /** Its name, already with 「（唯讀）」 when read-only. */
  label: string;
  /** The id of the visible sentence that says why it is disabled, if any. */
  describedBy: string | undefined;
  /** The same sentence as a hover title, for a reviewer (the prototype's `.btn-disabled-tip`). */
  hoverHint: string | undefined;
}

/** One action; a disabled one is wrapped so it can still show its hover title. */
function ActionButton({ action, label, describedBy, hoverHint }: ActionButtonProps) {
  return (
    <span title={hoverHint} className="inline-flex min-w-0 max-[640px]:flex-1">
      <Button
        type="button"
        variant={action.variant}
        disabled={action.disabled}
        aria-describedby={describedBy}
        className="max-[640px]:w-full max-[640px]:min-w-0"
      >
        {label}
      </Button>
    </span>
  );
}

/**
 * The next-step card (ui-design §元件樹 NextStepCard; spec 03-03 §概覽
 * 第 14–22 條): the status sentence and description on the left, the
 * state's buttons on the right in their place, and under them the visible
 * sentence the disabled buttons point at. A project leader also gets the
 * body where the conditions go; a reviewer gets read-only names and no
 * conditions. A completed task shows its one sentence alone.
 */
export function NextStepCard({ nextStep }: NextStepCardProps) {
  const { t } = useTranslation("taskDetail");
  const headingId = useId();
  const hintId = useId();

  if (nextStep.kind === "completed") {
    return (
      <section
        data-testid="next-step-card"
        aria-labelledby={headingId}
        className="rounded-md border border-border bg-card px-(--space-md) py-3.5"
      >
        <h3 id={headingId} className="text-(length:--text-body) font-semibold text-foreground">
          {t("overview.nextStep.completed")}
        </h3>
      </section>
    );
  }

  const hint = nextStep.hintKey === null ? null : t(nextStep.hintKey);
  return (
    <section
      data-testid="next-step-card"
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-md border border-border bg-card px-(--space-md) py-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-(--space-md)">
        <div className="min-w-50 flex-1">
          <h3 id={headingId} className="text-(length:--text-body) font-semibold text-foreground">
            {t(nextStep.titleKey)}
          </h3>
          <p className="mt-(--space-xs) text-(length:--text-meta) text-muted-foreground">
            {t(nextStep.descriptionKey)}
          </p>
        </div>
        <div className="flex max-w-full min-w-0 flex-col items-end gap-(--space-sm) max-[640px]:w-full max-[640px]:items-stretch">
          <div className="flex flex-wrap justify-end gap-(--space-sm) max-[640px]:flex-nowrap">
            {nextStep.actions.map((action) => {
              const name = t(action.labelKey, { ...action.labelValues });
              return (
                <ActionButton
                  key={action.labelKey}
                  action={action}
                  label={
                    nextStep.readOnly ? t("overview.nextStep.readOnly", { label: name }) : name
                  }
                  describedBy={action.disabled && hint !== null ? hintId : undefined}
                  hoverHint={nextStep.readOnly && hint !== null ? hint : undefined}
                />
              );
            })}
          </div>
          {hint === null ? null : (
            <p id={hintId} className="text-right text-(length:--text-meta) text-muted-foreground">
              {hint}
            </p>
          )}
        </div>
      </div>
      {nextStep.conditionsKey === null ? null : (
        <p className="text-(length:--text-meta) text-muted-foreground">
          {t(nextStep.conditionsKey)}
        </p>
      )}
    </section>
  );
}
