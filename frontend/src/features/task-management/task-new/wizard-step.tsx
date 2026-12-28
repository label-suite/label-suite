import type { Ref } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { BasicInfoCard } from "./basic-info-card";
import { ClassificationCard } from "./classification/classification-card";
import type { DraftClassification } from "./classification/use-draft-classification";
import { DatasetField } from "./dataset/dataset-field";
import { DraftFieldPreview } from "./field-preview/draft-field-preview";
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
  /** The files to classify and what is still missing. */
  classification: DraftClassification;
  /** The label settings' model. */
  stepTwo: StepTwoModel;
  /** The input type's message of step one, as a sentence; null for none. */
  inputTypeMessage: string | null;
  /** The current card's title, focused on a step change. */
  titleRef: Ref<HTMLHeadingElement>;
  /** A creation is being sent: the guidelines are locked. */
  locked: boolean;
  /** Raises a notice in the shell. */
  notify: (notice: ToastNotice) => void;
  /** What a reload could not bring back. */
  restore: RestoreNotices;
}

/** The current step's card (ui-design §元件樹): one of the five. */
export function WizardStep({
  model,
  options,
  classification,
  stepTwo,
  inputTypeMessage,
  titleRef,
  locked,
  notify,
  restore,
}: WizardStepProps) {
  const { draft } = model;
  switch (draft.step) {
    case "basicInfo":
      return (
        <BasicInfoCard titleRef={titleRef}>
          <TaskNameField
            value={draft.taskName}
            maxLength={options.limits.taskNameMaxLength}
            onChange={setTaskName}
          />
          <DatasetField />
          <DraftFieldPreview options={options} />
          <OutputSelection options={options} inputTypeMessage={inputTypeMessage} />
        </BasicInfoCard>
      );
    case "classification":
      return (
        <ClassificationCard
          titleRef={titleRef}
          draft={draft}
          classification={classification}
          limits={options.limits}
          restore={restore}
        />
      );
    case "labelConfig": {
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
    case "startup":
      return (
        <StepThreeCard
          titleRef={titleRef}
          startup={model.startup}
          condition={model.stepThree}
          onSamplingChange={setSamplingRaw}
          onIsolationChange={setIsolationEnabled}
        />
      );
    case "guidelines":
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
