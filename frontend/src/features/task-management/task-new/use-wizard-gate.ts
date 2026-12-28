import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import type { ClassificationCheck } from "../dataset-classification/classification-problems";
import { useClassificationText } from "../dataset-classification/use-classification-text";
import { useFirstGuidelineMessage } from "./guidelines/use-guideline-text-message";
import type { StepTwoModel } from "./label-config/draft-preview";
import type { StepOneConditions } from "./step-one-conditions";
import { useSamplingMessage } from "./startup/use-sampling-message";
import { useConditionText } from "./use-condition-text";
import type { TaskNewModel } from "./use-task-new";
import { useTranslation } from "react-i18next";

/** What the banner says and whether the action bar's main button may be pressed. */
export interface WizardGate {
  /** The banner's sentence for the current step; null for none. */
  banner: string | null;
  /** 「下一步」 or 「建立任務」 may be pressed. */
  canProceed: boolean;
}

/** What the steps' own checks found. */
export interface WizardChecks {
  /** The step-one conditions. */
  conditions: StepOneConditions;
  /** What the classification still misses. */
  check: ClassificationCheck;
  /** The label settings' model. */
  stepTwo: StepTwoModel;
  /** A reload could not bring the dataset's files back. */
  datasetLost: boolean;
}

/**
 * The current step's gate (ui-design §頁首說明與欄位下方的說明): step one's
 * first data condition, the classification's first problem, the sample count
 * (Q3) and the guideline length (Q12) each put their first sentence in the
 * banner and hold the main button; the label settings show their own blocker
 * line instead. The classification holds for step one's conditions too: the
 * files may have been chosen again there after a reload. A dataset a reload
 * could not bring back comes first on every step.
 */
export function useWizardGate(
  model: TaskNewModel,
  options: TaskCreationOptionsData,
  { conditions, check, stepTwo, datasetLost }: WizardChecks,
): WizardGate {
  const { t } = useTranslation("taskNew");
  const text = useConditionText();
  const classification = useClassificationText("wizard");
  const sampling = useSamplingMessage(model.stepThree);
  const guideline = useFirstGuidelineMessage(
    model.guidelines,
    options.limits.guidelineTextMaxLength,
  );
  // A dataset a reload could not bring back holds every step until it is chosen again (E11).
  if (datasetLost) return { banner: t("restore.dataset"), canProceed: false };
  const basics = conditions.banner === null ? null : text(conditions.banner);
  switch (model.draft.step) {
    case "basicInfo":
      return { banner: basics, canProceed: conditions.canProceed };
    case "classification":
      return {
        banner: basics ?? classification.banner(check),
        canProceed: conditions.canProceed && check.complete,
      };
    case "labelConfig":
      return { banner: null, canProceed: stepTwo.conditions.canProceed };
    case "startup":
      return { banner: sampling, canProceed: sampling === null };
    case "guidelines":
      return { banner: guideline, canProceed: guideline === null };
  }
}
