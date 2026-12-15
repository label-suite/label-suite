import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";

import type { DataProblem, StepTwoReason } from "../step-two-conditions";
import type { ChosenOutputType } from "../step-two-state";
import type { SettingsProblem } from "../validate-label-config";

/** Props of {@link StepTwoBlocker}. */
export interface StepTwoBlockerProps {
  /** The line's id; the field at the problem's path points at it. */
  id: string;
  /** The first reason 「下一步」 cannot be pressed; nothing is shown without one. */
  reason: StepTwoReason | null;
  /** The chosen output types, to name the panel and read the field. */
  chosen: readonly ChosenOutputType[];
}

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

/** The data problem's sentence (ui-design §文案「資料錯誤」「超過最多可選數量」; Q7). */
function useDataMessage() {
  const { t } = useTranslation("taskNew");
  return (problem: DataProblem): string =>
    problem.kind === "too_many_selected"
      ? t("labelConfig.dataError.tooManySelected", problem)
      : t("labelConfig.dataError.row", {
          row: problem.row,
          column: problem.column,
          reason: t(`labelConfig.dataError.reasons.${problem.code}`),
        });
}

/** The sentence for a reason, before the panel prefix; and the type it belongs to. */
function useReasonMessage(chosen: readonly ChosenOutputType[]) {
  const { t } = useTranslation("taskNew");
  const problemMessage = useProblemMessage();
  const dataMessage = useDataMessage();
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
              ? t("labelConfig.blocker.selectionMismatch")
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

/**
 * The step-two blocker (ui-design §什麼時候才能離開第二步; design D4; Q1, P2):
 * one line below the panels, live, naming only the first reason. A settings
 * or data problem is prefixed with its panel's number and name (M1); the
 * prefill's reading line and 「請先儲存 Code 內容」 stand alone. Nothing shows
 * with the defaults.
 */
export function StepTwoBlocker({ id, reason, chosen }: StepTwoBlockerProps) {
  const { t } = useTranslation("taskNew");
  const messageOf = useReasonMessage(chosen);
  const found = reason === null ? null : messageOf(reason);
  const message =
    found === null
      ? ""
      : found.type === undefined
        ? found.message
        : t("labelConfig.blocker.prefix", {
            n: found.type.number,
            name: found.type.name,
            message: found.message,
          });

  return (
    <div aria-live="polite">
      <FieldError id={id} testId="step-two-blocker" show={message !== ""}>
        {message}
      </FieldError>
    </div>
  );
}
