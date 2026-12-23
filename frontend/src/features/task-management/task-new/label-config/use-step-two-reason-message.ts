/**
 * The sentence of a reason step two cannot be left, before the panel prefix,
 * and the output type it belongs to (ui-design §文案 §阻擋訊息). The step-two
 * blocker shows it; 「建立任務」's config sentence reuses it (#762 ui-design C1).
 */
import { useTranslation } from "react-i18next";

import { dimensionAt } from "./dimension-at";
import type { StepTwoReason } from "./step-two-conditions";
import type { ChosenOutputType } from "./step-two-state";
import { useDataProblemMessage } from "./use-data-problem-message";
import type { SettingsProblem } from "./validate-label-config";

/** The message for one problem (ui-design §文案 §阻擋訊息), without the panel prefix. */
export function useProblemMessage() {
  const { t } = useTranslation("taskNew");
  return (problem: SettingsProblem, type: ChosenOutputType): string => {
    const field = type.declaration.fields.find((entry) => entry.key === problem.path[0]);
    const dimension = () => dimensionAt(type.declaration, problem.path, type.settings);
    switch (problem.code) {
      case "too_long":
        return t("labelConfig.blocker.tooLong", {
          field: field?.label ?? "",
          max: field?.kind === "text" ? (field.maxLength ?? 0) : 0,
        });
      case "min_not_below_max":
        return t("labelConfig.blocker.minNotBelowMax", { ...dimension() });
      case "step_not_positive":
        return t("labelConfig.blocker.stepNotPositive", { ...dimension() });
      case "step_exceeds_range":
        return t("labelConfig.blocker.stepTooLarge", { ...dimension() });
      case "too_few_items":
        return t("labelConfig.blocker.tooFewItems", { name: type.name });
      case "rejected_key":
        return (
          type.declaration.rejectedKeys.find((entry) => entry.key === problem.path[0])?.message ??
          t("labelConfig.blocker.required")
        );
      default:
        return t("labelConfig.blocker.required");
    }
  };
}

/** The sentence for a reason, before the panel prefix; and the type it belongs to. */
export function useStepTwoReasonMessage(chosen: readonly ChosenOutputType[]) {
  const { t } = useTranslation("taskNew");
  const problemMessage = useProblemMessage();
  const dataMessage = useDataProblemMessage();
  return (reason: StepTwoReason): { message: string; type: ChosenOutputType | undefined } => {
    const typeOf = (key: string | null) => chosen.find((entry) => entry.key === key);
    switch (reason.kind) {
      case "prefill_reading":
        return { message: t("labelConfig.blocker.prefillReading"), type: undefined };
      case "editor_unsaved":
        return { message: t("labelConfig.blocker.saveFirst"), type: undefined };
      case "data":
        return {
          message: dataMessage(reason.problem),
          type: typeOf(reason.problem.outputType),
        };
      case "config":
        return {
          message:
            reason.problem.code === "selection_mismatch"
              ? t("labelConfig.blocker.selectionMismatch", {
                  place: t("labelConfig.selectionPlace"),
                })
              : t("labelConfig.blocker.required"),
          type: typeOf(reason.problem.outputType),
        };
      case "settings": {
        const type = typeOf(reason.problem.outputType);
        return {
          message: type === undefined ? "" : problemMessage(reason.problem, type),
          type,
        };
      }
    }
  };
}
