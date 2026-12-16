import { useEffect, useRef } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { BasicInfoCard } from "./basic-info-card";
import { DatasetField } from "./dataset/dataset-field";
import { FieldPreview } from "./field-preview/field-preview";
import { configToolsProps } from "./label-config/config-tools/config-tools-props";
import { previewRecordOf, stepTwoModel } from "./label-config/draft-preview";
import { StepTwoCard } from "./label-config/step-two-card";
import { LeaveConfirmDialog, type LeaveConfirmDialogProps } from "./leave-confirm-dialog";
import { OutputSelection } from "./output-selection/output-selection";
import type { StepOneConditions } from "./step-one-conditions";
import { StepIndicator } from "./step-indicator";
import { StepOneBlockerBanner } from "./step-one-blocker-banner";
import { TaskNameField } from "./task-name-field";
import { StepThreeCard } from "./startup/step-three-card";
import { setIsolationEnabled, setSamplingRaw } from "./startup/task-new-startup-store";
import { useSamplingMessage } from "./startup/use-sampling-message";
import { setItemName, setOutputSetting, setStep, setTaskName } from "./task-new-draft-store";
import { TaskNewHeader } from "./task-new-header";
import { TaskNewLoadError } from "./task-new-load-error";
import { TaskNewSkeleton } from "./task-new-skeleton";
import { useConditionText } from "./use-condition-text";
import type { TaskNewModel } from "./use-task-new";
import { WizardActionBar } from "./wizard-action-bar";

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
function useStepFocus(step: number) {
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
  const samplingMessage = useSamplingMessage(model.stepThree);
  const bannerMessage =
    draft.step === 3
      ? samplingMessage
      : conditions.banner === null
        ? null
        : text(conditions.banner);
  const titleRef = useStepFocus(draft.step);
  const inputTypeMessage = conditions.fields.inputType;
  const stepTwo = stepTwoModel(draft, options);
  const hasItemNames =
    options.inputTypes.find((type) => type.key === draft.inputTypeKey)?.itemNameFallbacks != null;

  return (
    <>
      <TaskNewHeader />
      {draft.step !== 2 ? <StepOneBlockerBanner message={bannerMessage} /> : null}
      <StepIndicator current={draft.step} />
      {draft.step === 1 ? (
        <BasicInfoCard titleRef={titleRef}>
          <TaskNameField
            value={draft.taskName}
            maxLength={options.limits.taskNameMaxLength}
            onChange={setTaskName}
          />
          <DatasetField />
          <FieldPreview options={options} />
          <OutputSelection
            options={options}
            inputTypeMessage={inputTypeMessage === null ? null : text(inputTypeMessage)}
          />
        </BasicInfoCard>
      ) : null}
      {draft.step === 2 ? (
        <StepTwoCard
          titleRef={titleRef}
          chosen={stepTwo.chosen}
          conditions={stepTwo.conditions}
          record={previewRecordOf(draft)}
          inputFieldCount={stepTwo.inputFieldCount}
          onChange={setOutputSetting}
          itemNames={hasItemNames ? { names: stepTwo.itemNames, onChange: setItemName } : null}
          prefill={{ status: draft.prefill.status, progress: draft.prefill.progress }}
          previewPrefill={stepTwo.prefill}
          configTools={configToolsProps(draft, options, notify ?? IGNORE_NOTICE)}
        />
      ) : null}
      {draft.step === 3 ? (
        <StepThreeCard
          titleRef={titleRef}
          startup={model.startup}
          condition={model.stepThree}
          onSamplingChange={setSamplingRaw}
          onIsolationChange={setIsolationEnabled}
        />
      ) : null}
      <WizardActionBar
        step={draft.step}
        canProceed={
          {
            1: conditions.canProceed,
            2: stepTwo.conditions.canProceed,
            3: model.stepThree.result === "ok",
          }[draft.step]
        }
        onCancel={onCancel}
        onBack={() => {
          setStep(draft.step === 3 ? 2 : 1);
        }}
        onNext={() => {
          setStep(draft.step === 1 ? 2 : 3);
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
