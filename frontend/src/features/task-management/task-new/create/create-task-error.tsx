import { CircleAlert } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

import { stepTwoConditions } from "../label-config/step-two-conditions";
import { useStepTwoReasonMessage } from "../label-config/use-step-two-reason-message";
import type { ChosenOutputType } from "../label-config/step-two-state";
import type { ConfigProblem } from "../label-config/validate-task-config";
import type { CreateTaskErrorKind } from "./create-attempt-store";

/** Props of {@link CreateTaskError}. */
export interface CreateTaskErrorProps {
  /** Which failure. */
  kind: CreateTaskErrorKind;
  /** For `configInvalid`, the config's first problem. */
  problem: ConfigProblem | null;
  /** The label settings' panels, to number and name the output the problem is in. */
  chosen: readonly ChosenOutputType[];
}

const FULL_STOP = /[。.]$/;

/** The config sentence's parts: the panel, if any, and the label settings' reason without its full stop. */
function useConfigReason(problem: ConfigProblem | null, chosen: readonly ChosenOutputType[]) {
  const messageOf = useStepTwoReasonMessage(chosen);
  const reason =
    problem === null
      ? null
      : stepTwoConditions({
          prefillReading: false,
          configProblems: [problem],
          dataProblems: [],
          editorStatus: "synced",
        }).reason;
  if (reason === null) return null;
  const found = messageOf(reason);
  return { type: found.type, reason: found.message.replace(FULL_STOP, "") };
}

/**
 * The sentence above the action bar when 「建立任務」 did not create the task
 * (ui-design §建立失敗與其他四種狀態, E4, E10, C1; clarification Q6, Q8): one
 * of five, in Alert's error style. It is `role="alert"` and takes focus when
 * it appears, so a screen reader hears the reason first.
 */
export function CreateTaskError({ kind, problem, chosen }: CreateTaskErrorProps) {
  const { t } = useTranslation("taskNew");
  const ref = useRef<HTMLDivElement>(null);
  const config = useConfigReason(problem, chosen);

  useEffect(() => {
    ref.current?.focus();
  }, [kind, problem]);

  const message =
    kind !== "configInvalid"
      ? t(`create.${kind}`)
      : config === null
        ? t("create.failed")
        : config.type === undefined
          ? t("create.configInvalidRoot", { reason: config.reason })
          : t("create.configInvalid", {
              n: config.type.number,
              name: config.type.name,
              reason: config.reason,
            });

  return (
    <Alert
      ref={ref}
      variant="error"
      tabIndex={-1}
      data-testid="create-task-error"
      className="outline-none"
    >
      <CircleAlert aria-hidden="true" />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
