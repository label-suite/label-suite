import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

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

/**
 * The current step's gate (ui-design §頁首說明與欄位下方的說明): step one's
 * first data condition, step three's sample count (Q3) and step four's
 * guideline length (Q12) each put their first sentence in the banner and
 * hold the main button; step two shows its own blocker line instead. A
 * dataset a reload could not bring back comes first on every step.
 */
export function useWizardGate(
  model: TaskNewModel,
  options: TaskCreationOptionsData,
  conditions: StepOneConditions,
  stepTwo: StepTwoModel,
  datasetLost: boolean,
): WizardGate {
  const { t } = useTranslation("taskNew");
  const text = useConditionText();
  const sampling = useSamplingMessage(model.stepThree);
  const guideline = useFirstGuidelineMessage(
    model.guidelines,
    options.limits.guidelineTextMaxLength,
  );
  // A dataset a reload could not bring back holds every step until it is chosen again (E11).
  if (datasetLost) return { banner: t("restore.dataset"), canProceed: false };
  switch (model.draft.step) {
    case 1:
      return {
        banner: conditions.banner === null ? null : text(conditions.banner),
        canProceed: conditions.canProceed,
      };
    case 2:
      return { banner: null, canProceed: stepTwo.conditions.canProceed };
    case 3:
      return { banner: sampling, canProceed: sampling === null };
    case 4:
      return { banner: guideline, canProceed: guideline === null };
  }
}
