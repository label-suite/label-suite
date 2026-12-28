/**
 * Sending the creation (design D2, D5; ui-design §建立任務, §資料來源 錯誤對照;
 * clarification Q6, Q11, Q14 U3). Pressing 「建立任務」 first checks the whole
 * config with the label settings' checker and sends nothing when it fails; otherwise
 * it sends one `createTask` with this creation's `Idempotency-Key` and the
 * expected account. The outcome lands in the create-attempt store, not in
 * the component, so a send survives switching tabs: the success notice is
 * raised when the answer arrives, and the page goes on to the task once it is
 * shown. Answers are sorted by `code` only, never by `message`. A send belongs
 * to its account and session: once that is over its answer changes nothing.
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { isAccessLoss, isApiError } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  getListTasksQueryKey,
  useCreateTask,
} from "@/api/generated/label-suite";
import type {
  ErrorDetail,
  TaskCreateFields,
  TaskCreationOptionsData,
} from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";
import { sessionSignal } from "@/lib/session-signal";

import { getTaskNewSnapshot } from "../draft-later-steps";
import { getDraftPersistence } from "../draft-persistence-browser";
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
  markCreateSent,
  releaseCreateAttempt,
  succeedCreateAttempt,
  type CreateAttemptHeaders,
  type CreateRefusal,
  type CreateTaskErrorKind,
} from "./create-attempt-store";
import { clearTaskNewDraft, revertListTitle } from "../task-new-draft-store";
import {
  buildTaskCreateFields,
  buildTaskCreateForm,
  datasetParts,
  type DatasetParts,
} from "./create-task-payload";

/** A failure's kind, and what it names. */
export interface ClassifiedCreateError {
  /** Which failure. */
  kind: CreateTaskErrorKind;
  /** The config problem behind `configInvalid`; null otherwise. */
  problem: ConfigProblem | null;
  /** The platform's problems behind `refused`; none otherwise. */
  errors: readonly ErrorDetail[];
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

/** A refused creation: the first problem of its config, or else every problem by position. */
function classifyRefusal(
  errors: readonly ErrorDetail[],
  outputTypes: readonly string[],
): ClassifiedCreateError {
  const found = errors.find((entry) => entry.field.startsWith(CONFIG_FIELD));
  if (found === undefined) {
    return { kind: errors.length === 0 ? "failed" : "refused", problem: null, errors };
  }
  const path = pathOf(found.field);
  const [outputs, index] = path;
  const outputType =
    outputs === "outputs" && typeof index === "number" ? (outputTypes[index] ?? null) : null;
  // The platform runs the same checker (design D2); a code it alone has reads generically.
  const code = isProblemCode(found.code) ? found.code : "wrong_type";
  return { kind: "configInvalid", problem: { path, code, outputType }, errors: [] };
}

/**
 * Sorts a failed send (ui-design §資料來源 錯誤對照): lost
 * access (`isAccessLoss`), a conflicting resend, a request that is too large
 * (also when the public entry says so, without an envelope), a config the
 * platform refused (named by its output, `outputTypes` in the order sent),
 * anything else it refused, and every other failure alike, `CSRF_FAILED`,
 * `422`, `5xx` and the network included.
 */
export function classifyCreateError(
  error: unknown,
  outputTypes: readonly string[],
): ClassifiedCreateError {
  const plain = (kind: CreateTaskErrorKind): ClassifiedCreateError => ({
    kind,
    problem: null,
    errors: [],
  });
  if (isApiError(error) && error.status === 413) return plain("tooLarge");
  if (!isApiError(error) || error.kind !== "http") return plain("failed");
  if (isAccessLoss(error)) return plain("permissionDenied");
  if (error.code === "TASK_CREATE_CONFLICT") return plain("conflict");
  if (error.code !== "TASK_CREATE_INVALID") return plain("failed");
  return classifyRefusal(error.fieldErrors ?? [], outputTypes);
}

/** What was sent, for the positions the platform's problems are given in. */
function refusalOf(
  errors: readonly ErrorDetail[],
  fields: TaskCreateFields,
  { dataset, files, evidence }: DatasetParts,
  options: TaskCreationOptionsData,
): CreateRefusal {
  const { fieldRoles, listTitle, threadFields, datasetRecordCount: total } = fields;
  const type = options.inputTypes.find(({ key }) => key === fields.inputType);
  return {
    errors,
    context: {
      place: "wizard",
      limits: options.limits,
      inputs: type === undefined ? null : { name: type.name, count: type.inputFieldCount },
      sent: { fieldRoles, listTitle, threadFields, dataset },
      fileNames: files.map((file) => file.name),
      evidenceNames: evidence.map((file) => file.name),
      imported: [],
    },
    sampling: { total, max: total - 1 },
  };
}

/** The platform's codes for a list title it takes no more. */
const LOST_LIST_TITLE: readonly string[] = ["role_not_allowed", "list_title_column"];

/** How the creation went besides having succeeded. */
interface CreatedOutcome {
  /** The records the platform counted; null when it did not say. */
  imported: number | null;
  /** The records this page counted. */
  shown: number;
  /** The content kept in the browser for a reload is gone. */
  cleared: boolean;
}

/**
 * The notice of a created task (ui-design §儲存與建立 第 8、9 條): one notice, in
 * the warning style with a line each when the platform counted other records
 * than this page, or when the browser would not delete the saved content.
 */
function successNotice(
  t: TFunction<"taskNew">,
  language: string,
  { imported, shown, cleared }: CreatedOutcome,
): ToastNotice {
  const format = new Intl.NumberFormat(language);
  const lines: string[] = [];
  if (imported !== null && imported !== shown) {
    const counts = { n: format.format(imported), m: format.format(shown) };
    lines.push(t("create.recordsDiffer", counts));
  }
  if (!cleared) lines.push(t("create.notCleared"));
  const message = t("create.succeeded");
  return lines.length === 0
    ? { variant: "success", message, placement: "bottom-end" }
    : { variant: "warning", message, description: lines.join("\n"), placement: "bottom-end" };
}

/** Another account is signed in than the one expected, so the platform created nothing. */
function isAccountMismatch(error: unknown): boolean {
  return isApiError(error) && error.code === "TASK_CREATE_ACCOUNT_MISMATCH";
}

/** The request; it is not kept once it is answered, since it holds the files. */
function useSendCreate() {
  const { mutateAsync, reset } = useCreateTask({
    mutation: { gcTime: 0 },
    request: {
      timeoutMs: CREATE_TASK_TIMEOUT_MS,
      onSent: () => {
        markCreateSent(true);
      },
      onFailed: (error) => {
        if (isAccountMismatch(error)) markCreateSent(false);
      },
    },
  });
  return (data: Parameters<typeof mutateAsync>[0]["data"], headers: CreateAttemptHeaders) =>
    mutateAsync({
      data,
      headers: {
        "Idempotency-Key": headers.key,
        ...(headers.expectedAccountId === null
          ? {}
          : { "X-Expected-Account-Id": headers.expectedAccountId }),
      },
    }).finally(reset);
}

/** The attempt's session is over: a created task's content goes, and any other attempt is idle again. */
function endAttempt(): void {
  if (getCreateAttempt().phase === "succeeded") clearTaskNewDraft();
  else releaseCreateAttempt();
}

/**
 * After the platform refused because another account is signed in than the one
 * expected: asks who it is, and the app clears the page for another one.
 */
async function recheckAccount(queryClient: QueryClient, error: unknown): Promise<void> {
  if (!isAccountMismatch(error)) return;
  await queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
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
  const { t, i18n } = useTranslation("taskNew");
  const queryClient = useQueryClient();
  const send = useSendCreate();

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
    const session = sessionSignal(queryClient);
    session.addEventListener("abort", endAttempt, { once: true });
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
    // An answer for a creation left or cleared meanwhile, or for an earlier session, changes nothing.
    const current = () =>
      !session.aborted &&
      getCreateAttempt().phase === "submitting" &&
      getCreateAttempt().key === headers.key;
    send(data, headers).then(
      (answer) => {
        if (!current()) return;
        const clearing = getDraftPersistence().clear();
        succeedCreateAttempt(answer.data.taskId);
        void queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        void clearing.then((cleared) => {
          if (session.aborted) return;
          const imported = answer.data.datasetRecordCount;
          notify(
            successNotice(t, i18n.language, {
              imported,
              shown: fields.datasetRecordCount,
              cleared,
            }),
          );
        });
      },
      async (error: unknown) => {
        await recheckAccount(queryClient, error);
        if (!current()) return;
        const { kind, problem, errors } = classifyCreateError(error, draft.outputTypeKeys);
        const refusal = kind === "refused" ? refusalOf(errors, fields, parts, options) : null;
        if (errors.some(({ code }) => LOST_LIST_TITLE.includes(code))) revertListTitle();
        failCreateAttempt(kind, problem, refusal);
      },
    );
  };

  return { submit };
}
