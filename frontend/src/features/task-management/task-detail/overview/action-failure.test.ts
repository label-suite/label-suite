/**
 * How any of the next-step card's actions can fail (ui-design §沒有成功時;
 * api-contract §共用契約): sorted by status and code, never by the message.
 */
import { describe, expect, it } from "vitest";

import { ApiError } from "@/api/api-error";

import { classifyActionFailure, noResultNotice, unreadNotice } from "./action-failure";
import { ERROR_TRACE_ID, refusal, zhText } from "./overview-fixtures.test-helper";

function http(status: number, code: string, fieldErrors: ApiError["fieldErrors"] = null) {
  return new ApiError({
    kind: "http",
    message: "CANARY-message",
    status,
    code,
    traceId: ERROR_TRACE_ID,
    fieldErrors,
  });
}

describe("classifyActionFailure", () => {
  it("a 400 is a refusal with its items, whatever its code", () => {
    const items = [refusal("disputes_open")];

    expect(classifyActionFailure(http(400, "FROM_THE_FUTURE", items))).toEqual({
      kind: "refused",
      errors: items,
    });
    expect(classifyActionFailure(http(400, "TASK_CLOSURE_INVALID"))).toEqual({
      kind: "refused",
      errors: [],
    });
  });

  it.each([
    [409, "TASK_LIFECYCLE_STATE_CHANGED", { kind: "changed" }],
    [401, "AUTH_REQUIRED", { kind: "accessLoss" }],
    [403, "PERMISSION_DENIED", { kind: "accessLoss" }],
    [404, "NOT_FOUND", { kind: "accessLoss" }],
    [403, "CSRF_FAILED", { kind: "unknown", traceId: ERROR_TRACE_ID }],
    [413, "TASK_SETTINGS_REQUEST_TOO_LARGE", { kind: "unknown", traceId: ERROR_TRACE_ID }],
    [422, "VALIDATION_FAILED", { kind: "unknown", traceId: ERROR_TRACE_ID }],
    [500, "INTERNAL_ERROR", { kind: "unknown", traceId: ERROR_TRACE_ID }],
  ])("%i %s", (status, code, failure) => {
    expect(classifyActionFailure(http(status, code))).toEqual(failure);
  });

  it("no answer leaves the result unknown, with no trace id", () => {
    const lost = new ApiError({ kind: "network", message: "x" });

    expect(classifyActionFailure(lost)).toEqual({ kind: "unknown", traceId: null });
  });
});

describe("the notices every action shares", () => {
  it("no result: the action's sentence, and the trace id when there is one", () => {
    expect(noResultNotice("句子", ERROR_TRACE_ID)).toEqual({
      variant: "error",
      message: "句子",
      traceId: ERROR_TRACE_ID,
      placement: "bottom-end",
    });
    expect(noResultNotice("句子", null)).not.toHaveProperty("traceId");
  });

  it("an overview that cannot be read again claims nothing else", () => {
    expect(unreadNotice(zhText)).toMatchObject({
      variant: "error",
      message: "這個分頁載入失敗",
      placement: "bottom-end",
    });
  });
});
