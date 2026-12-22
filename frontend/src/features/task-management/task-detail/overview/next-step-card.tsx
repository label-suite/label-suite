import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { TaskPublicationOptionData } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ConditionList, type ConditionGroup } from "./condition-list";
import {
  NEXT_STEP_DESCRIPTION_ID,
  NEXT_STEP_HINT_ID,
  type OverviewAction,
  type OverviewNextStep,
} from "./overview-model";

/** The id of the sentence for a publication held back by {@link NextStepCardProps.heldBack}. */
const HELD_BACK_ID = "next-step-held-back";

/** Props of {@link NextStepCard}. */
export interface NextStepCardProps {
  /** The card's state from the overview model. */
  nextStep: OverviewNextStep;
  /** The conditions, in order; none for a reviewer and for a status that lists none yet. */
  conditions: readonly ConditionGroup[];
  /** What is being sent, or null. */
  publishing: TaskPublicationOptionData["kind"] | null;
  /** A publishing button was pressed. */
  onPublish: (option: TaskPublicationOptionData) => void;
  /**
   * True for a publication that needs a dialog this page does not have yet;
   * its button is disabled with a visible reason. Left out, none is.
   */
  heldBack?: (option: TaskPublicationOptionData) => boolean;
}

/** Props of {@link ActionButton}. */
interface ActionButtonProps {
  /** The button. */
  action: OverviewAction;
  /** Its name, already with 「（唯讀）」 when read-only. */
  label: string;
  /** What is being sent, or null. */
  publishing: TaskPublicationOptionData["kind"] | null;
  /** Whether it is held back for a dialog still to come. */
  held: boolean;
  /** The reason as a hover title, for a reviewer (the prototype's `.btn-disabled-tip`). */
  hoverHint: string | undefined;
  /** It was pressed. */
  onPublish: (option: TaskPublicationOptionData) => void;
}

/**
 * One action; a disabled one is wrapped so it can still show its hover title.
 * The one being sent spins and keeps focus; the others are disabled meanwhile.
 * At 640px and below the buttons share one row, so their names wrap.
 */
function ActionButton({
  action,
  label,
  publishing,
  held,
  hoverHint,
  onPublish,
}: ActionButtonProps) {
  const { option, reasonIds } = action;
  const sending = option !== null && option.kind === publishing;
  const reasons = held && !action.disabled ? [HELD_BACK_ID] : reasonIds;
  return (
    <span title={hoverHint} className="inline-flex min-w-0 max-[640px]:flex-1">
      <Button
        type="button"
        variant={action.variant}
        loading={sending}
        disabled={!sending && (action.disabled || held || publishing !== null)}
        aria-describedby={reasons.length === 0 ? undefined : reasons.join(" ")}
        onClick={() => {
          if (option !== null) onPublish(option);
        }}
        className="max-[640px]:h-auto max-[640px]:min-h-11 max-[640px]:w-full max-[640px]:min-w-0 max-[640px]:px-(--space-sm) max-[640px]:py-(--space-sm) max-[640px]:whitespace-normal"
      >
        {label}
      </Button>
    </span>
  );
}

/** Props of {@link ActionColumn}. */
interface ActionColumnProps extends Omit<Required<NextStepCardProps>, "nextStep" | "conditions"> {
  /** The card's state, with its buttons. */
  nextStep: Extract<OverviewNextStep, { kind: "actions" }>;
}

/** The buttons, and under them the sentences some of them are described by. */
function ActionColumn({ nextStep, publishing, onPublish, heldBack }: ActionColumnProps) {
  const { t } = useTranslation("taskDetail");
  const hint = nextStep.hintKey === null ? null : t(nextStep.hintKey);
  const isHeld = ({ option }: OverviewAction) => option !== null && heldBack(option);
  const showsHeld = nextStep.actions.some((action) => !action.disabled && isHeld(action));
  const hintClass = "text-right text-(length:--text-meta) text-muted-foreground";
  return (
    <div
      className={cn(
        "flex max-w-full min-w-0 flex-col items-end gap-(--space-sm) max-[640px]:w-full max-[640px]:items-stretch",
        nextStep.readOnly && "min-[641px]:max-w-105",
      )}
    >
      <div className="flex flex-wrap justify-end gap-(--space-sm) max-[640px]:flex-nowrap">
        {nextStep.actions.map((action) => {
          const name = t(action.labelKey, { ...action.labelValues });
          return (
            <ActionButton
              key={action.labelKey}
              action={action}
              label={nextStep.readOnly ? t("overview.nextStep.readOnly", { label: name }) : name}
              publishing={publishing}
              held={isHeld(action)}
              hoverHint={nextStep.readOnly && hint !== null ? hint : undefined}
              onPublish={onPublish}
            />
          );
        })}
      </div>
      {showsHeld ? (
        <p id={HELD_BACK_ID} className={hintClass}>
          {t("overview.nextStep.leaderHint")}
        </p>
      ) : null}
      {hint === null ? null : (
        <p id={NEXT_STEP_HINT_ID} className={hintClass}>
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * The next-step card (ui-design §元件樹 NextStepCard, §「下一步」卡片; spec
 * 03-03 §概覽 第 14–22 條): the status sentence and description on the left,
 * the state's buttons on the right in their place, and under them the
 * visible sentence some of them point at. A project leader also gets the
 * conditions, whose unmet rows say why a button is disabled; a reviewer gets
 * read-only names and no conditions. A completed task shows its one sentence
 * alone.
 */
export function NextStepCard({
  nextStep,
  conditions,
  publishing,
  onPublish,
  heldBack = () => false,
}: NextStepCardProps) {
  const { t } = useTranslation("taskDetail");
  const headingId = useId();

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
          <p
            id={NEXT_STEP_DESCRIPTION_ID}
            className="mt-(--space-xs) text-(length:--text-meta) text-muted-foreground"
          >
            {t(nextStep.descriptionKey)}
          </p>
        </div>
        <ActionColumn
          nextStep={nextStep}
          publishing={publishing}
          onPublish={onPublish}
          heldBack={heldBack}
        />
      </div>
      {conditions.length === 0 ? null : <ConditionList groups={conditions} />}
      {nextStep.conditionsKey === null ? null : (
        <p className="text-(length:--text-meta) text-muted-foreground">
          {t(nextStep.conditionsKey)}
        </p>
      )}
    </section>
  );
}
