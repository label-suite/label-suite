/**
 * Test helper for the settings tab: bodies of the five settings endpoints built
 * with the generated types and only the fields openapi.json declares, and MSW
 * handlers that answer them in turn and record what was sent. MSW drives the
 * screen states only; whether a write is allowed is the backend integration
 * tests' business (testing-agent-rules T1). Values follow the api-contract
 * examples; no answers or test-set data (Hard Rule 6). Only tests import it.
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  ErrorDetail,
  ErrorResponse,
  TaskAgreementThresholdData,
  TaskBasicInfoImpactData,
  TaskBasicInfoImpactDataResponse,
  TaskCreationOptionsData,
  TaskSettingsDetailData,
  TaskSettingsDetailDataResponse,
} from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

import { OPTIONS_EN, OPTIONS_ZH, optionsBody } from "../../task-new/task-new-fixtures.test-helper";
import { TASK_ID, TASK_NAME } from "../task-detail-fixtures.test-helper";

/** The absolute URL of one settings endpoint of `taskId`. */
export function settingsUrl(path: string, taskId: string = TASK_ID): string {
  return `${TEST_API_BASE_URL}/api/v1/tasks/${taskId}/${path}`;
}

/** The stored `revision` of the examples. */
export const REVISION = "2026-12-17T03:15:42.123456Z";

/**
 * The stored thresholds of `outputTypes`, in order: the filled ones from
 * `targets`, the default of the shipped options otherwise, and `null` for an
 * output type without a default, as the backend answers.
 */
export function thresholdsData(
  outputTypes: readonly string[],
  targets: Readonly<Record<string, number>> = {},
  resetTypes: readonly string[] = [],
): TaskAgreementThresholdData[] {
  const types = OPTIONS_ZH.categories.flatMap((category) => category.outputTypes);
  return outputTypes.map((outputType) => {
    const metric = types.find((type) => type.key === outputType)?.agreementMetric;
    const defaultThreshold = metric?.defaultThreshold ?? null;
    const targetThreshold = targets[outputType] ?? null;
    return {
      outputType,
      targetThreshold,
      effectiveThreshold: defaultThreshold === null ? null : (targetThreshold ?? defaultThreshold),
      wasReset: resetTypes.includes(outputType),
    };
  });
}

/** One task's settings, a classification and generation task by default. */
export function settingsData(
  overrides: Partial<TaskSettingsDetailData> = {},
): TaskSettingsDetailData {
  return {
    name: TASK_NAME,
    categories: ["classification", "generation"],
    inputType: "single_item",
    outputTypes: ["single_label", "free_text"],
    fieldRoles: { message: "input", channel: "evidence", intent: "output" },
    fieldOrder: ["message", "channel", "intent"],
    listTitle: null,
    threadFields: null,
    config: {
      input_type: "single_item",
      outputs: [
        {
          type: "single_label",
          config: {
            label_options: [
              { name: "退款", color: "#10B981" },
              { name: "物流", color: "#F59E0B" },
            ],
            allow_bypass: true,
          },
        },
        {
          type: "free_text",
          config: {
            input_instruction: "請閱讀以下對話",
            output_instruction: "請寫下摘要",
            max_length: 200,
            allow_bypass: false,
          },
        },
      ],
    },
    configFileName: null,
    createdBy: { name: "王小明", deletedCode: null },
    createdAt: "2026-12-10T02:00:00Z",
    updatedAt: "2026-12-17T03:15:42.123456Z",
    revision: REVISION,
    guideline: {
      versionNo: 1,
      forceGuideline: false,
      annotator: { text: "", attachments: [] },
      reviewer: { text: "", attachments: [] },
    },
    sampling: {
      samplingValue: 12,
      latestRoundItemCount: null,
      minAnnotators: 2,
      isolationEnabled: true,
      isolationLastChange: null,
      agreementThresholds: thresholdsData(overrides.outputTypes ?? ["single_label", "free_text"]),
    },
    review: { reviewerCount: 0, arbiterCount: 0 },
    resetSettings: [],
    totalItemCount: null,
    ...overrides,
  };
}

/** The `200` envelope around settings `data`. */
export function settingsBody(
  data: TaskSettingsDetailData = settingsData(),
): TaskSettingsDetailDataResponse {
  return {
    success: true,
    code: "OK",
    message: "Success",
    data,
    timestamp: "2026-12-17T03:16:00.000Z",
    traceId: "6b2a1c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  };
}

/** An error envelope with `status`, `code` and `message`, and `errors` when given. */
export function settingsError(
  status: number,
  code: string,
  message = `CANARY-${code}`,
  errors: ErrorDetail[] | null = null,
): Response {
  const body: ErrorResponse = {
    success: false,
    code,
    message,
    data: null,
    timestamp: "2026-12-17T03:21:10.880Z",
    traceId: "9e6b1d24-0c3a-4f57-b8e2-7a51c0d4f968",
    errors,
  };
  return HttpResponse.json(body, { status });
}

/** One answer of a handler: a response, or settings data for a `200`. */
export type SettingsAnswer = TaskSettingsDetailData | Response;

/** A recorded request: its JSON body, or null for a GET. */
export interface Recorded {
  /** The parsed body. */
  body: unknown;
}

/** A handler that answers in turn (the last answer repeats) and records its requests. */
export interface RecordingHandler {
  /** The MSW handler. */
  handler: HttpHandler;
  /** Every request so far, in order. */
  requests: () => readonly Recorded[];
}

function answerOf(answer: SettingsAnswer): Response {
  return answer instanceof Response ? answer.clone() : HttpResponse.json(settingsBody(answer));
}

function recording(
  method: "get" | "put" | "post",
  url: string,
  answers: readonly SettingsAnswer[],
): RecordingHandler {
  const seen: Recorded[] = [];
  const handler = http[method](url, async ({ request }) => {
    const body: unknown = method === "get" ? null : await request.json();
    const answer = answers[Math.min(seen.length, answers.length - 1)] ?? settingsData();
    seen.push({ body });
    return answerOf(answer);
  });
  return { handler, requests: () => seen };
}

/** Answers `getTaskSettingsDetail` in turn. */
export function detailHandler(...answers: SettingsAnswer[]): RecordingHandler {
  return recording(
    "get",
    settingsUrl("task-settings-detail"),
    answers.length > 0 ? answers : [settingsData()],
  );
}

/** Answers `updateTaskBasicInfo` in turn. */
export function basicInfoHandler(...answers: SettingsAnswer[]): RecordingHandler {
  return recording(
    "put",
    settingsUrl("task-basic-info"),
    answers.length > 0 ? answers : [settingsData()],
  );
}

/** Answers `updateTaskLabelConfig` in turn. */
export function labelConfigHandler(...answers: SettingsAnswer[]): RecordingHandler {
  return recording(
    "put",
    settingsUrl("task-label-config"),
    answers.length > 0 ? answers : [settingsData()],
  );
}

/** What an impact check lists: the sample count, the target thresholds, or both. */
type ImpactResets = TaskBasicInfoImpactData["resets"];

/** The `200` envelope of an impact check. */
export function impactBody(resets: ImpactResets): TaskBasicInfoImpactDataResponse {
  return {
    success: true,
    code: "OK",
    message: "Success",
    data: { resets },
    timestamp: "2026-12-17T03:16:30.000Z",
    traceId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  };
}

/** Answers `createTaskBasicInfoImpact` with each `resets` (or response) in turn. */
export function impactHandler(...answers: (ImpactResets | Response)[]): RecordingHandler {
  const seen: Recorded[] = [];
  const list = answers.length > 0 ? answers : [[]];
  const handler = http.post(settingsUrl("task-basic-info-impacts"), async ({ request }) => {
    const body: unknown = await request.json();
    const answer = list[Math.min(seen.length, list.length - 1)] ?? [];
    seen.push({ body });
    return answer instanceof Response ? answer.clone() : HttpResponse.json(impactBody(answer));
  });
  return { handler, requests: () => seen };
}

/** Answers `getTaskSettingsOptions` in the request's language, or with `options` when given. */
export function settingsOptionsHandler(
  options?: TaskCreationOptionsData | Response,
): RecordingHandler {
  const seen: Recorded[] = [];
  const handler = http.get(settingsUrl("task-settings-options"), ({ request }) => {
    seen.push({ body: null });
    if (options instanceof Response) return options.clone();
    const english = request.headers.get("Accept-Language") === "en";
    return HttpResponse.json(optionsBody(options ?? (english ? OPTIONS_EN : OPTIONS_ZH)));
  });
  return { handler, requests: () => seen };
}
