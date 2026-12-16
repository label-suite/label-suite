import type { Ref } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { BasicInfoCard } from "./basic-info-card";
import { DatasetField } from "./dataset/dataset-field";
import { FieldPreview } from "./field-preview/field-preview";
import { StepFourCard } from "./guidelines/step-four-card";
import { configToolsProps } from "./label-config/config-tools/config-tools-props";
import { previewRecordOf, type StepTwoModel } from "./label-config/draft-preview";
import { StepTwoCard } from "./label-config/step-two-card";
import { OutputSelection } from "./output-selection/output-selection";
import { StepThreeCard } from "./startup/step-three-card";
import type { RestoreNotices } from "./restore-notice-store";
import { setIsolationEnabled, setSamplingRaw } from "./startup/task-new-startup-store";
import { setItemName, setOutputSetting, setTaskName } from "./task-new-draft-store";
import { TaskNameField } from "./task-name-field";
import type { TaskNewModel } from "./use-task-new";

/** Props of {@link WizardStep}. */
export interface WizardStepProps {
  /** The page's model. */
  model: TaskNewModel;
  /** The options, once read. */
  options: TaskCreationOptionsData;
  /** Step two's model. */
  stepTwo: StepTwoModel;
  /** The input type's message of step one, as a sentence; null for none. */
  inputTypeMessage: string | null;
  /** The current card's title, focused on a step change. */
  titleRef: Ref<HTMLHeadingElement>;
  /** A creation is being sent: step four is locked. */
  locked: boolean;
  /** Raises a notice in the shell. */
  notify: (notice: ToastNotice) => void;
  /** What a reload could not bring back. */
  restore: RestoreNotices;
}

/** The current step's card (ui-design §元件樹): one of the four. */
export function WizardStep({
  model,
  options,
  stepTwo,
  inputTypeMessage,
  titleRef,
  locked,
  notify,
  restore,
}: WizardStepProps) {
  const { draft } = model;
  switch (draft.step) {
    case 1:
      return (
        <BasicInfoCard titleRef={titleRef}>
          <TaskNameField
            value={draft.taskName}
            maxLength={options.limits.taskNameMaxLength}
            onChange={setTaskName}
          />
          <DatasetField />
          <FieldPreview options={options} />
          <OutputSelection options={options} inputTypeMessage={inputTypeMessage} />
        </BasicInfoCard>
      );
    case 2: {
      const hasItemNames =
        options.inputTypes.find((type) => type.key === draft.inputTypeKey)?.itemNameFallbacks !=
        null;
      return (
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
          configTools={configToolsProps(draft, options, notify)}
        />
      );
    }
    case 3:
      return (
        <StepThreeCard
          titleRef={titleRef}
          startup={model.startup}
          condition={model.stepThree}
          onSamplingChange={setSamplingRaw}
          onIsolationChange={setIsolationEnabled}
        />
      );
    case 4:
      return (
        <StepFourCard
          titleRef={titleRef}
          guidelines={model.guidelines}
          limits={options.limits}
          locked={locked}
          notify={notify}
          lost={restore}
        />
      );
  }
}
