import { useEffect, useRef } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { dismissCreateError } from "./create/create-attempt-store";
import { CreateTaskError } from "./create/create-task-error";
import { useCreateTaskSubmit } from "./create/use-create-task";
import { useDraftClassification } from "./classification/use-draft-classification";
import { stepTwoModel } from "./label-config/draft-preview";
import { DatasetRestoreNotice } from "./dataset-restore-notice";
import { LeaveConfirmDialog, type LeaveConfirmDialogProps } from "./leave-confirm-dialog";
import { useRestoreNotices } from "./restore-notice-store";
import type { StepOneConditions } from "./step-one-conditions";
import { StepIndicator } from "./step-indicator";
import { StepOneBlockerBanner } from "./step-one-blocker-banner";
import { setStep } from "./task-new-draft-store";
import { TaskNewHeader } from "./task-new-header";
import { TaskNewLoadError } from "./task-new-load-error";
import { TaskNewSkeleton } from "./task-new-skeleton";
import { useConditionText } from "./use-condition-text";
import type { TaskNewModel } from "./use-task-new";
import { useWizardGate } from "./use-wizard-gate";
import { WizardActionBar } from "./wizard-action-bar";
import { WizardStep } from "./wizard-step";
import { stepAfter, stepBefore, type TaskNewStep } from "./wizard-steps";
/** Props of {@link TaskNewView}. */
export interface TaskNewViewProps {
  /** The page's model from `useTaskNew`. */
  model: TaskNewModel;
  /** 「取消」 was pressed; the page decides whether to ask first. */
  onCancel: () => void;
  /** The leave question, owned by the page (it also serves closing the tab). */
  leave: LeaveConfirmDialogProps;
  /** Raises a notice in the shell (the config tool card's toasts); none when absent. */
  notify?: (notice: ToastNotice) => void;
}

/** Props of {@link Wizard}. */
interface WizardProps extends TaskNewViewProps {
  /** The options, once read. */
  options: TaskCreationOptionsData;
  /** The step-one conditions. */
  conditions: StepOneConditions;
}

/** Moves focus to the new step's card title on every step change, not on arrival. */
function useStepFocus(step: TaskNewStep) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const smooth = !reduced;
    window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
    titleRef.current?.focus();
  }, [step]);
  return titleRef;
}

const IGNORE_NOTICE = (): void => undefined;

function Wizard({ model, options, conditions, onCancel, leave, notify }: WizardProps) {
  const text = useConditionText();
  const { draft } = model;
  const titleRef = useStepFocus(draft.step);
  const inputTypeMessage = conditions.fields.inputType;
  const stepTwo = stepTwoModel(draft, options);
  const restore = useRestoreNotices();
  const datasetLost = restore.dataset && draft.files.length === 0;
  const classification = useDraftClassification(draft, options);
  const check = classification.check;
  const gate = useWizardGate(model, options, { conditions, check, stepTwo, datasetLost });
  const { submit } = useCreateTaskSubmit(options, notify ?? IGNORE_NOTICE);
  const { attempt } = model;
  const submitting = attempt.phase === "submitting";

  return (
    <>
      <TaskNewHeader />
      {draft.step === "labelConfig" && !datasetLost ? null : (
        <StepOneBlockerBanner message={gate.banner} />
      )}
      <StepIndicator current={draft.step} />
      {datasetLost ? <DatasetRestoreNotice /> : null}
      <WizardStep
        model={model}
        options={options}
        classification={classification}
        stepTwo={stepTwo}
        inputTypeMessage={inputTypeMessage === null ? null : text(inputTypeMessage)}
        titleRef={titleRef}
        locked={submitting}
        notify={notify ?? IGNORE_NOTICE}
        restore={restore}
      />
      {draft.step === "guidelines" && attempt.lastError !== null ? (
        <CreateTaskError
          kind={attempt.lastError}
          problem={attempt.lastProblem}
          refusal={attempt.lastRefusal}
          chosen={stepTwo.chosen}
        />
      ) : null}
      <WizardActionBar
        step={draft.step}
        canProceed={gate.canProceed}
        submitting={submitting}
        onCancel={onCancel}
        onBack={() => {
          dismissCreateError();
          setStep(stepBefore(draft.step));
        }}
        onNext={() => {
          if (draft.step === "guidelines") submit();
          else setStep(stepAfter(draft.step));
        }}
      />
      <LeaveConfirmDialog {...leave} />
    </>
  );
}

/**
 * The New Task page body (ui-design §元件樹 TaskNewView, §版面順序): a skeleton
 * until the options arrive, the retry panel when they cannot be read on the
 * first arrival, nothing when access is lost (the page draws the blocked
 * screen), and otherwise the header, banner, step progress, the current
 * step's card and the action bar.
 */
export function TaskNewView({ model, onCancel, leave, notify }: TaskNewViewProps) {
  const { status, options, conditions } = model;

  return (
    <div className="flex min-w-0 flex-col gap-(--space-lg)">
      {status === "loading" ? <TaskNewSkeleton /> : null}
      {status === "error" ? (
        <>
          <TaskNewHeader />
          <TaskNewLoadError onRetry={model.retry} retrying={model.retrying} />
        </>
      ) : null}
      {status === "ready" && options !== null && conditions !== null ? (
        <Wizard
          model={model}
          options={options}
          conditions={conditions}
          onCancel={onCancel}
          leave={leave}
          notify={notify}
        />
      ) : null}
    </div>
  );
}
