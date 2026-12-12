import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";

import type { ChosenOutputType } from "../step-two-state";
import type { SettingsProblem } from "../validate-label-config";

/** Props of {@link StepTwoBlocker}. */
export interface StepTwoBlockerProps {
  /** The line's id; the field at the problem's path points at it. */
  id: string;
  /** The first problem; nothing is shown without one. */
  problem: SettingsProblem | null;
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

/**
 * The step-two blocker (ui-design §什麼時候才能離開第二步; Q1, P2): one line
 * below the panels, live, naming only the first problem, prefixed with its
 * panel's number and name (M1). It shows even when that panel is collapsed,
 * which does not open by itself. Nothing shows with the defaults.
 */
export function StepTwoBlocker({ id, problem, chosen }: StepTwoBlockerProps) {
  const { t } = useTranslation("taskNew");
  const messageOf = useProblemMessage();
  const type =
    problem === null ? undefined : chosen.find((entry) => entry.key === problem.outputType);
  const message =
    problem === null || type === undefined
      ? ""
      : t("labelConfig.blocker.prefix", {
          n: type.number,
          name: type.name,
          message: messageOf(problem, type),
        });

  return (
    <div aria-live="polite">
      <FieldError id={id} testId="step-two-blocker" show={message !== ""}>
        {message}
      </FieldError>
    </div>
  );
}
