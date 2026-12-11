/**
 * MSW fixtures for `getTaskCreationOptions` (task-new-basics api-contract.md),
 * built with the generated types so a renamed field fails type checking. They
 * only drive the screen states; who may read the options is verified by the
 * backend integration tests. The category, input type and output type names
 * live here, in test code, because the app takes them only from the backend
 * (Hard Rule 5). No dataset or answer data (Hard Rule 6).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  ErrorResponse,
  TaskCreationOptionsData,
  TaskCreationOptionsDataResponse,
} from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

/** GET of the creation options. */
export const OPTIONS_URL = `${TEST_API_BASE_URL}/api/v1/task-creation-options`;

const AUTO_INPUT_GUESS = {
  cues: ["text", "content", "sentence", "passage", "document", "body", "context"],
  limitWithoutInputType: 1,
};

const LIMITS = { taskNameMaxLength: 100, datasetFileMaxBytes: 209715200, datasetMinRecords: 2 };

/** The options in Traditional Chinese, in the backend's configuration order. */
export const OPTIONS_ZH: TaskCreationOptionsData = {
  categories: [
    {
      key: "classification",
      name: "分類",
      selection: "single",
      outputTypes: [
        { key: "single_label", name: "單一標籤" },
        { key: "multi_label", name: "多標籤" },
      ],
    },
    {
      key: "regression",
      name: "回歸",
      selection: "single",
      outputTypes: [
        { key: "single_dimension", name: "單維度" },
        { key: "multi_dimension", name: "多維度" },
      ],
    },
    {
      key: "sequence",
      name: "序列",
      selection: "multiple",
      outputTypes: [
        { key: "sequence_tagging", name: "序列標註" },
        { key: "entity_recognition", name: "實體辨識" },
        { key: "relation_identification", name: "關係識別" },
      ],
    },
    {
      key: "generation",
      name: "生成",
      selection: "multiple",
      outputTypes: [{ key: "free_text", name: "自由文字" }],
    },
  ],
  inputTypes: [
    { key: "single_item", name: "單一項目", inputFieldCount: 1 },
    { key: "item_pair", name: "項目對", inputFieldCount: 2 },
  ],
  autoInputGuess: AUTO_INPUT_GUESS,
  limits: LIMITS,
};

/** The options in English. */
export const OPTIONS_EN: TaskCreationOptionsData = {
  categories: [
    {
      key: "classification",
      name: "Classification",
      selection: "single",
      outputTypes: [
        { key: "single_label", name: "Single Label" },
        { key: "multi_label", name: "Multi-Label" },
      ],
    },
    {
      key: "regression",
      name: "Regression",
      selection: "single",
      outputTypes: [
        { key: "single_dimension", name: "Single Dimension" },
        { key: "multi_dimension", name: "Multi-Dimension" },
      ],
    },
    {
      key: "sequence",
      name: "Sequence",
      selection: "multiple",
      outputTypes: [
        { key: "sequence_tagging", name: "Sequence Tagging" },
        { key: "entity_recognition", name: "Entity Recognition" },
        { key: "relation_identification", name: "Relation Identification" },
      ],
    },
    {
      key: "generation",
      name: "Generation",
      selection: "multiple",
      outputTypes: [{ key: "free_text", name: "Free Text" }],
    },
  ],
  inputTypes: [
    { key: "single_item", name: "Single item", inputFieldCount: 1 },
    { key: "item_pair", name: "Item pair", inputFieldCount: 2 },
  ],
  autoInputGuess: AUTO_INPUT_GUESS,
  limits: LIMITS,
};

/** A success envelope for the options. */
export function optionsBody(data: TaskCreationOptionsData): TaskCreationOptionsDataResponse {
  return {
    success: true,
    code: "OK",
    message: "Success",
    timestamp: "2026-12-12T08:00:00.000Z",
    traceId: "8c9d0e1f-2a3b-4c4d-8e5f-6a7b8c9d0e1f",
    data,
  };
}

/** The language a request was sent in. */
export function requestLanguage(request: Request): "zh-TW" | "en" {
  return request.headers.get("Accept-Language") === "en" ? "en" : "zh-TW";
}

/** An error envelope; its message is a marker the screen must never show. */
export function optionsErrorResponse(code: string, status: number): Response {
  const body: ErrorResponse = {
    success: false,
    code,
    message: `backend message of ${code}`,
    data: null,
    timestamp: "2026-12-12T08:00:01.000Z",
    traceId: "9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a",
    errors: null,
  };
  return HttpResponse.json(body, { status });
}

/** Answers GET of the options with `answer(request, n)` for the n-th request (1-based). */
export function optionsHandler(
  answer: (request: Request, n: number) => Response | Promise<Response> = (request) =>
    HttpResponse.json(optionsBody(requestLanguage(request) === "en" ? OPTIONS_EN : OPTIONS_ZH)),
): HttpHandler & { count: () => number } {
  let n = 0;
  const handler = http.get(OPTIONS_URL, ({ request }) => {
    n += 1;
    return answer(request, n);
  });
  return Object.assign(handler, { count: () => n });
}
