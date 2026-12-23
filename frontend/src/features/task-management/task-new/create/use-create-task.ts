/**
 * Sending the creation (design D2, D5; ui-design §建立任務, §資料來源 錯誤對照;
 * clarification Q6, Q11, Q14 U3). Pressing 「建立任務」 first checks the whole
 * config with the label settings' checker and sends nothing when it fails; otherwise
 * it sends one `createTask` with this creation's `Idempotency-Key` and the
 * expected account. The outcome lands in the create-attempt store, not in
 * the component, so a send survives switching tabs: the success notice is
 * raised when the answer arrives, and the page goes on to the task once it is
 * shown. Answers are sorted by `code` only, never by `message`.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { isAccessLoss, isApiError } from "@/api/api-error";
import { getListTasksQueryKey, useCreateTask } from "@/api/generated/label-suite";
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { getTaskNewSnapshot } from "../draft-later-steps";
import { configDraftOf } from "../draft-settings";
import { toConfigDocument } from "../label-config/config-document";
import {
  configProblemCodes,
  taskConfigCatalog,
  validateTaskConfig,
  type ConfigProblem,
} from "../label-config/validate-task-config";
import { settingsProblemCodes, type SettingsPath } from "../label-config/validate-label-config";
import {
  beginCreateAttempt,
  failCreateAttempt,
  getCreateAttempt,
  succeedCreateAttempt,
  type CreateTaskErrorKind,
} from "./create-attempt-store";
import { buildTaskCreateFields, buildTaskCreateForm, datasetParts } from "./create-task-payload";

/** A failure's kind, and for `configInvalid` the problem it names. */
export interface ClassifiedCreateError {
  /** Which of the five sentences. */
  kind: CreateTaskErrorKind;
  /** The config problem behind `configInvalid`; null otherwise. */
  problem: ConfigProblem | null;
}

/**
 * The create request's own timeout, 15 minutes (dataset-classify api-contract
 * §前端要配合的 第 2 件): sending 600 MB and importing it can take several. The
 * public entry's 300 s are between two reads and for the answer, not for the
 * whole request.
 */
export const CREATE_TASK_TIMEOUT_MS = 900_000;

const CONFIG_FIELD = "payload.config.";

const KNOWN_CODES: readonly string[] = [...configProblemCodes, ...settingsProblemCodes];

function isProblemCode(code: string): code is ConfigProblem["code"] {
  return KNOWN_CODES.includes(code);
}

function pathOf(field: string): SettingsPath {
  return field
    .slice(CONFIG_FIELD.length)
    .split(".")
    .map((segment) => (/^\d+$/.test(segment) ? Number(segment) : segment));
}

/**
 * Sorts a failed send (ui-design §資料來源 錯誤對照): the account check, lost
 * access (`isAccessLoss`), a conflicting resend, a config the platform
 * refused (named by its output, `outputTypes` in the order sent), and every
 * other failure alike, `CSRF_FAILED`, `413`, `422`, `5xx` and the network
 * included.
 */
export function classifyCreateError(
  error: unknown,
  outputTypes: readonly string[],
): ClassifiedCreateError {
  const plain = (kind: CreateTaskErrorKind): ClassifiedCreateError => ({ kind, problem: null });
  if (!isApiError(error) || error.kind !== "http") return plain("failed");
  if (error.code === "TASK_CREATE_ACCOUNT_MISMATCH") return plain("accountMismatch");
  if (isAccessLoss(error)) return plain("permissionDenied");
  if (error.code === "TASK_CREATE_CONFLICT") return plain("conflict");
  if (error.code !== "TASK_CREATE_INVALID") return plain("failed");
  const found = (error.fieldErrors ?? []).find((entry) => entry.field.startsWith(CONFIG_FIELD));
  if (found === undefined) return plain("failed");
  const path = pathOf(found.field);
  const [outputs, index] = path;
  const outputType =
    outputs === "outputs" && typeof index === "number" ? (outputTypes[index] ?? null) : null;
  // The platform runs the same checker (design D2); a code it alone has reads generically.
  const code = isProblemCode(found.code) ? found.code : "wrong_type";
  return { kind: "configInvalid", problem: { path, code, outputType } };
}

/** What the create button needs. */
export interface CreateTaskSubmit {
  /** Presses 「建立任務」. */
  submit: () => void;
}

/** The send of 「建立任務」 for `options`, raising its success notice through `notify`. */
export function useCreateTaskSubmit(
  options: TaskCreationOptionsData,
  notify: (notice: ToastNotice) => void,
): CreateTaskSubmit {
  const { t } = useTranslation("taskNew");
  const queryClient = useQueryClient();
  const { mutateAsync } = useCreateTask({ request: { timeoutMs: CREATE_TASK_TIMEOUT_MS } });

  const submit = () => {
    if (getCreateAttempt().phase !== "idle") return;
    const { draft, startup, guidelines } = getTaskNewSnapshot();
    const catalog = taskConfigCatalog(options);
    const document = toConfigDocument(configDraftOf(draft), catalog);
    const selection = { inputType: draft.inputTypeKey ?? "", outputTypes: draft.outputTypeKeys };
    const [problem] = validateTaskConfig(document, selection, catalog);
    if (problem !== undefined) {
      failCreateAttempt("configInvalid", problem);
      return;
    }
    const parts = datasetParts(draft);
    if (parts === null) {
      failCreateAttempt("failed");
      return;
    }
    const headers = beginCreateAttempt();
    const fields = buildTaskCreateFields(
      {
        draft,
        dataset: parts.dataset,
        startup,
        guidelines: {
          annotatorText: guidelines.annotator.text,
          reviewerText: guidelines.reviewer.text,
          forceDisplay: guidelines.forceDisplay,
        },
      },
      catalog,
    );
    const attachments = {
      annotator: guidelines.annotator.files.map((entry) => entry.file),
      reviewer: guidelines.reviewer.files.map((entry) => entry.file),
    };
    const data = buildTaskCreateForm(fields, attachments, parts);
    // An answer for a creation left or cleared meanwhile changes nothing.
    const current = () =>
      getCreateAttempt().phase === "submitting" && getCreateAttempt().key === headers.key;
    mutateAsync({
      data,
      headers: {
        "Idempotency-Key": headers.key,
        ...(headers.expectedAccountId === null
          ? {}
          : { "X-Expected-Account-Id": headers.expectedAccountId }),
      },
    }).then(
      (answer) => {
        if (!current()) return;
        succeedCreateAttempt(answer.data.taskId);
        void queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        notify({ variant: "success", message: t("create.succeeded"), placement: "bottom-end" });
      },
      (error: unknown) => {
        if (!current()) return;
        const classified = classifyCreateError(error, draft.outputTypeKeys);
        failCreateAttempt(classified.kind, classified.problem);
      },
    );
  };

  return { submit };
}
