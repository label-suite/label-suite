import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";

import type { StepTwoReason } from "../step-two-conditions";
import type { ChosenOutputType } from "../step-two-state";
import { useStepTwoReasonMessage } from "../use-step-two-reason-message";

/** Props of {@link StepTwoBlocker}. */
export interface StepTwoBlockerProps {
  /** The line's id; the field at the problem's path points at it. */
  id: string;
  /** The first reason 「下一步」 cannot be pressed; nothing is shown without one. */
  reason: StepTwoReason | null;
  /** The chosen output types, to name the panel and read the field. */
  chosen: readonly ChosenOutputType[];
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
  const messageOf = useStepTwoReasonMessage(chosen);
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
