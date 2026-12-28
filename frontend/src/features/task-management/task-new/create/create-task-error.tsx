import { CircleAlert } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

import { datasetErrorLines } from "../../dataset-classification/dataset-error-text";
import { stepTwoConditions } from "../label-config/step-two-conditions";
import { useStepTwoReasonMessage } from "../label-config/use-step-two-reason-message";
import type { ChosenOutputType } from "../label-config/step-two-state";
import type { ConfigProblem } from "../label-config/validate-task-config";
import type { CreateRefusal, CreateTaskErrorKind } from "./create-attempt-store";

/** Props of {@link CreateTaskError}. */
export interface CreateTaskErrorProps {
  /** Which failure. */
  kind: CreateTaskErrorKind;
  /** For `configInvalid`, the config's first problem. */
  problem: ConfigProblem | null;
  /** For `refused`, what the platform refused. */
  refusal: CreateRefusal | null;
  /** The label settings' panels, to number and name the output the problem is in. */
  chosen: readonly ChosenOutputType[];
}

const SAMPLING_FIELD = "payload.samplingValue";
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
 * What the platform refused, a sentence each (ui-design §錯誤碼對到畫面上的字): the
 * sample count against its own total, the dataset's problems by file and
 * record, and that the task was not created where no sentence says why.
 */
function useRefusalLines(refusal: CreateRefusal | null): string[] {
  const { t, i18n } = useTranslation(["taskNew", "taskDetail"]);
  if (refusal === null) return [];
  const { errors, context, sampling } = refusal;
  const others = errors.filter(({ field }) => field !== SAMPLING_FIELD);
  const { lines, unnamed } = datasetErrorLines(others, context, t, i18n.language);
  if (others.length < errors.length) {
    return [t("startup.notLess", sampling), ...lines, t("create.failed")];
  }
  return unnamed ? [...lines, t("create.failed")] : lines;
}

/** Writes a failure's one sentence; `refused` has its own. */
function useFailureText(
  kind: Exclude<CreateTaskErrorKind, "refused">,
  problem: ConfigProblem | null,
  chosen: readonly ChosenOutputType[],
): string {
  const { t } = useTranslation("taskNew");
  const config = useConfigReason(problem, chosen);
  if (kind !== "configInvalid") return t(`create.${kind}`);
  if (config === null) return t("create.failed");
  const { type, reason } = config;
  return type === undefined
    ? t("create.configInvalidRoot", { reason })
    : t("create.configInvalid", { n: type.number, name: type.name, reason });
}

/**
 * The sentence above the action bar when 「建立任務」 did not create the task
 * (ui-design §建立失敗與其他四種狀態, E4, E10, C1; clarification Q6, Q8), or
 * one per problem of the dataset, in Alert's error style. It is `role="alert"` and takes focus when
 * it appears, so a screen reader hears the reason first.
 */
export function CreateTaskError({ kind, problem, refusal, chosen }: CreateTaskErrorProps) {
  const ref = useRef<HTMLDivElement>(null);
  const refused = useRefusalLines(refusal);
  const single = useFailureText(kind === "refused" ? "failed" : kind, problem, chosen);
  const lines = kind === "refused" && refused.length > 0 ? refused : [single];

  useEffect(() => {
    ref.current?.focus();
  }, [kind, problem, refusal]);

  return (
    <Alert
      ref={ref}
      variant="error"
      tabIndex={-1}
      data-testid="create-task-error"
      className="outline-none"
    >
      <CircleAlert aria-hidden="true" />
      <AlertDescription>
        {lines.map((line) => (
          <span
            key={line}
            data-testid="create-task-error-line"
            className="min-w-0 [overflow-wrap:anywhere]"
          >
            {line}
          </span>
        ))}
      </AlertDescription>
    </Alert>
  );
}
