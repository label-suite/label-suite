import { useTranslation } from "react-i18next";

import type { TaskPublicationOptionData } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { ConditionTravel } from "./condition-link";
import { ConditionList, type ConditionGroup, type ConditionGroupKey } from "./condition-list";
import { MissingAnswerAlert } from "./missing-answer-alert";
import {
  NEXT_STEP_DESCRIPTION_ID,
  NEXT_STEP_HINT_ID,
  NEXT_STEP_TITLE_ID,
  actionButtonId,
} from "./next-step-ids";
import type { OverviewAction, OverviewNextStep, OverviewPress } from "./overview-model";
import type { MissingAnswers } from "./publication-errors";
import type { LifecycleAction, OverviewSend } from "./publish-store";

/** Props of {@link NextStepCard}. */
export interface NextStepCardProps {
  /** The card's state from the overview model. */
  nextStep: OverviewNextStep;
  /** The conditions, in order; none for a reviewer. */
  conditions: readonly ConditionGroup[];
  /** How the conditions' links travel. */
  travel: ConditionTravel;
  /** Why the last publication was refused, when the test set lacks answers; null otherwise. */
  missingAnswers?: MissingAnswers | null;
  /** What is being sent, or null; nothing else can be sent meanwhile. */
  sending: OverviewSend | null;
  /** A publishing button was pressed. */
  onPublish: (option: TaskPublicationOptionData) => void;
  /** 「退回草稿」, 「標記完成」 or 「重試計算」 was pressed. */
  onLifecycle: (action: LifecycleAction) => void;
}

/** The rows of the groups a button needs that are not met: why it is disabled. */
function unmetRowIds(
  conditions: readonly ConditionGroup[],
  needs: readonly ConditionGroupKey[],
): string[] {
  return conditions
    .filter((group) => needs.includes(group.key))
    .flatMap((group) => group.items)
    .filter((item) => item.status === "unmet")
    .map((item) => item.id);
}

/** What a press sends, or null. */
function sendOf(press: OverviewPress | null): OverviewSend | null {
  if (press === null) return null;
  return press.kind === "publish" ? press.option.kind : press.action;
}

/** Props of {@link ActionButton}. */
interface ActionButtonProps {
  /** The button. */
  action: OverviewAction;
  /** Its name, already with 「（唯讀）」 when read-only. */
  label: string;
  /** The ids of the visible reasons it is disabled. */
  reasonIds: readonly string[];
  /** What is being sent, or null. */
  sending: OverviewSend | null;
  /** Whether other buttons share its row. */
  shared: boolean;
  /** The reason as a hover title, for a reviewer (the prototype's `.btn-disabled-tip`). */
  hoverHint: string | undefined;
  /** It was pressed. */
  onPress: (press: OverviewPress) => void;
}

/**
 * One action; a disabled one is wrapped so it can still show its hover title.
 * The one being sent spins and keeps focus; the others are disabled meanwhile.
 * At 640px and below several buttons share one row, so their names wrap.
 */
function ActionButton({
  action,
  label,
  reasonIds,
  sending,
  shared,
  hoverHint,
  onPress,
}: ActionButtonProps) {
  const { press } = action;
  const own = sendOf(press);
  const busy = own !== null && own === sending;
  return (
    <span title={hoverHint} className="inline-flex min-w-0 max-[640px]:flex-1">
      <Button
        id={own === null ? undefined : actionButtonId(own)}
        type="button"
        variant={action.variant}
        loading={busy}
        disabled={!busy && (action.disabled || sending !== null)}
        aria-describedby={reasonIds.length === 0 ? undefined : reasonIds.join(" ")}
        onClick={() => {
          if (press !== null) onPress(press);
        }}
        className={cn(
          "max-[640px]:w-full max-[640px]:min-w-0",
          shared &&
            "max-[640px]:h-auto max-[640px]:min-h-11 max-[640px]:px-(--space-sm) max-[640px]:py-(--space-sm) max-[640px]:whitespace-normal",
        )}
      >
        {label}
      </Button>
    </span>
  );
}

/** Props of {@link ActionColumn}. */
interface ActionColumnProps extends Omit<
  NextStepCardProps,
  "nextStep" | "missingAnswers" | "travel"
> {
  /** The card's state, with its buttons. */
  nextStep: Extract<OverviewNextStep, { kind: "actions" }>;
}

/** The buttons, and under a reviewer's the sentence they are described by. */
function ActionColumn({
  nextStep,
  conditions,
  sending,
  onPublish,
  onLifecycle,
}: ActionColumnProps) {
  const { t } = useTranslation("taskDetail");
  const hint = nextStep.readOnly ? t("overview.nextStep.reviewerHint") : undefined;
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
          const { reasonId, needs } = action;
          return (
            <ActionButton
              key={action.labelKey}
              action={action}
              label={nextStep.readOnly ? t("overview.nextStep.readOnly", { label: name }) : name}
              reasonIds={[
                ...(reasonId === null ? [] : [reasonId]),
                ...unmetRowIds(conditions, needs),
              ]}
              sending={sending}
              shared={nextStep.actions.length > 1}
              hoverHint={hint}
              onPress={(press) => {
                if (press.kind === "publish") onPublish(press.option);
                else onLifecycle(press.action);
              }}
            />
          );
        })}
      </div>
      {hint === undefined ? null : (
        <p
          id={NEXT_STEP_HINT_ID}
          className="text-right text-(length:--text-meta) text-muted-foreground"
        >
          {hint}
        </p>
      )}
    </div>
  );
}

/** Whether 「重試計算」 can be pressed, is being sent, or waits for another action. */
function retryState(sending: OverviewSend | null): "ready" | "busy" | "disabled" {
  if (sending === null) return "ready";
  return sending === "iaa_retry" ? "busy" : "disabled";
}

/**
 * The next-step card (ui-design §元件樹 NextStepCard, §「下一步」卡片; spec
 * 03-03 §概覽 第 14–22 條): the status sentence and description on the left,
 * the state's buttons on the right in their place. A project leader also gets
 * the conditions, whose unmet rows say why a button is disabled; a reviewer
 * gets read-only names, a sentence why, and no conditions. A completed task
 * shows its one sentence alone. A publication refused for missing answers is
 * explained between the buttons and the conditions. The title can take focus,
 * which goes there after an action.
 */
export function NextStepCard({ nextStep, missingAnswers = null, ...props }: NextStepCardProps) {
  const { conditions, travel, sending, onLifecycle } = props;
  const { t } = useTranslation("taskDetail");

  if (nextStep.kind === "completed") {
    return (
      <section
        data-testid="next-step-card"
        aria-labelledby={NEXT_STEP_TITLE_ID}
        className="rounded-md border border-border bg-card px-(--space-md) py-3.5"
      >
        <h3
          id={NEXT_STEP_TITLE_ID}
          tabIndex={-1}
          className="outline-none text-(length:--text-body) font-semibold text-foreground"
        >
          {t("overview.nextStep.completed")}
        </h3>
      </section>
    );
  }

  return (
    <section
      data-testid="next-step-card"
      aria-labelledby={NEXT_STEP_TITLE_ID}
      className="flex flex-col gap-3 rounded-md border border-border bg-card px-(--space-md) py-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-(--space-md)">
        <div className="min-w-50 flex-1">
          <h3
            id={NEXT_STEP_TITLE_ID}
            tabIndex={-1}
            className="outline-none text-(length:--text-body) font-semibold text-foreground"
          >
            {t(nextStep.titleKey)}
          </h3>
          <p
            id={NEXT_STEP_DESCRIPTION_ID}
            className="mt-(--space-xs) text-(length:--text-meta) text-muted-foreground"
          >
            {t(nextStep.descriptionKey)}
          </p>
        </div>
        <ActionColumn nextStep={nextStep} {...props} />
      </div>
      {missingAnswers === null ? null : <MissingAnswerAlert missing={missingAnswers} />}
      {conditions.length === 0 ? null : (
        <ConditionList
          groups={conditions}
          travel={travel}
          actionState={retryState(sending)}
          onAction={() => {
            onLifecycle("iaa_retry");
          }}
        />
      )}
    </section>
  );
}
