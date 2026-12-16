/**
 * The sentence of a reason step two cannot be left, before the panel prefix,
 * and the output type it belongs to (ui-design §文案 §阻擋訊息). The step-two
 * blocker shows it; 「建立任務」's config sentence reuses it (#762 ui-design C1).
 */
import { useTranslation } from "react-i18next";

import type { StepTwoReason } from "./step-two-conditions";
import type { ChosenOutputType } from "./step-two-state";
import { useDataProblemMessage } from "./use-data-problem-message";
import type { SettingsProblem } from "./validate-label-config";

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The dimension a range problem is about: the list item, or the single dimension's flat keys. */
function dimensionName(type: ChosenOutputType, path: SettingsProblem["path"]): string {
  const [key, index] = path;
  const list = typeof key === "string" ? type.settings[key] : undefined;
  const items: readonly unknown[] = Array.isArray(list) ? list : [];
  const item = typeof index === "number" ? items[index] : undefined;
  if (isRecord(item)) return typeof item.name === "string" ? item.name : "";
  const field = type.declaration.fields.find((entry) => entry.kind === "dimension");
  const name = field?.kind === "dimension" ? type.settings[field.dimensionKeys.name] : undefined;
  return typeof name === "string" ? name : "";
}

/** The message for one problem (ui-design §文案 §阻擋訊息), before the panel prefix. */
function useProblemMessage() {
  const { t } = useTranslation("taskNew");
  return (problem: SettingsProblem, type: ChosenOutputType): string => {
    const field = type.declaration.fields.find((entry) => entry.key === problem.path[0]);
    switch (problem.code) {
      case "too_long":
        return t("labelConfig.blocker.tooLong", {
          field: field?.label ?? "",
          max: field?.kind === "text" ? (field.maxLength ?? 0) : 0,
        });
      case "min_not_below_max":
        return t("labelConfig.blocker.minNotBelowMax", { name: dimensionName(type, problem.path) });
      case "step_not_positive":
        return t("labelConfig.blocker.stepNotPositive", {
          name: dimensionName(type, problem.path),
        });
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
