import { describe, expect, it } from "vitest";

import {
  ApiError,
  classifyRejection,
  isAccessLoss,
  isApiError,
  isAuthError,
  isTraceId,
  traceIdOf,
} from "./api-error";

describe("ApiError", () => {
  it("carries every field of the error contract", () => {
    const error = new ApiError({
      kind: "http",
      status: 503,
      code: "DATABASE_UNAVAILABLE",
      message: "資料庫暫時無法連線，請稍後再試",
      traceId: "9c1d7e2a-4b3f-4a8e-8d6c-0f5e2a1b3c47",
      timestamp: "2026-11-20T08:15:35.456Z",
      fieldErrors: null,
    });

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: "ApiError",
      kind: "http",
      status: 503,
      code: "DATABASE_UNAVAILABLE",
      message: "資料庫暫時無法連線，請稍後再試",
      traceId: "9c1d7e2a-4b3f-4a8e-8d6c-0f5e2a1b3c47",
      timestamp: "2026-11-20T08:15:35.456Z",
      fieldErrors: null,
    });
  });

  it("defaults the optional fields to null", () => {
    const error = new ApiError({ kind: "network", message: "Network request failed" });

    expect(error).toMatchObject({
      kind: "network",
      status: null,
      code: null,
      traceId: null,
      timestamp: null,
      fieldErrors: null,
    });
  });
});

describe("isApiError", () => {
  it("accepts an ApiError", () => {
    expect(isApiError(new ApiError({ kind: "timeout", message: "Request timed out" }))).toBe(true);
  });

  it.each([new Error("plain"), new TypeError("Failed to fetch"), "text", null, undefined, {}])(
    "rejects %s",
    (value) => {
      expect(isApiError(value)).toBe(false);
    },
  );
});

describe("isAuthError", () => {
  it("is true for an http error with status 401", () => {
    expect(isAuthError(new ApiError({ kind: "http", status: 401, message: "unauthorised" }))).toBe(
      true,
    );
  });

  it("is false for 403, which means no permission rather than not signed in", () => {
    expect(isAuthError(new ApiError({ kind: "http", status: 403, message: "forbidden" }))).toBe(
      false,
    );
  });

  it("is false for a network failure", () => {
    expect(isAuthError(new ApiError({ kind: "network", message: "Network request failed" }))).toBe(
      false,
    );
  });

  it("is false for a non-envelope response that happens to carry 401", () => {
    expect(
      isAuthError(
        new ApiError({ kind: "invalidResponse", status: 401, message: "not an envelope" }),
      ),
    ).toBe(false);
  });

  it("is false for values that are not ApiError", () => {
    expect(isAuthError(new Error("401"))).toBe(false);
    expect(isAuthError({ kind: "http", status: 401 })).toBe(false);
  });
});

describe("isAccessLoss", () => {
  const http = (status: number | null, code: string | null) =>
    new ApiError({ kind: "http", status, code, message: "m" });

  it("is true for a 401", () => {
    expect(isAccessLoss(http(401, "UNAUTHENTICATED"))).toBe(true);
  });

  it("is true for a 403 PERMISSION_DENIED", () => {
    expect(isAccessLoss(http(403, "PERMISSION_DENIED"))).toBe(true);
  });

  it("is false for a 403 CSRF_FAILED, a 403 with a null or empty code, and a 404", () => {
    expect(isAccessLoss(http(403, "CSRF_FAILED"))).toBe(false);
    expect(isAccessLoss(http(403, null))).toBe(false);
    expect(isAccessLoss(http(403, ""))).toBe(false);
    expect(isAccessLoss(http(404, "NOT_FOUND"))).toBe(false);
  });

  it("is false for an http error without a status", () => {
    expect(isAccessLoss(http(null, null))).toBe(false);
  });

  it("is false for a non-http kind even when it carries a 401 or 403", () => {
    expect(isAccessLoss(new ApiError({ kind: "network", message: "m" }))).toBe(false);
    expect(isAccessLoss(new ApiError({ kind: "timeout", message: "m" }))).toBe(false);
    expect(isAccessLoss(new ApiError({ kind: "invalidResponse", status: 401, message: "m" }))).toBe(
      false,
    );
    expect(
      isAccessLoss(
        new ApiError({
          kind: "invalidResponse",
          status: 403,
          code: "PERMISSION_DENIED",
          message: "m",
        }),
      ),
    ).toBe(false);
  });

  it("is false for null, undefined and values that are not an ApiError", () => {
    expect(isAccessLoss(null)).toBe(false);
    expect(isAccessLoss(undefined)).toBe(false);
    expect(isAccessLoss(new Error("401"))).toBe(false);
    expect(isAccessLoss({ kind: "http", status: 401 })).toBe(false);
  });
});

describe("classifyRejection", () => {
  it("classifies 403 PERMISSION_DENIED as denied", () => {
    const error = new ApiError({
      kind: "http",
      status: 403,
      code: "PERMISSION_DENIED",
      message: "forbidden",
    });

    expect(classifyRejection(error)).toBe("denied");
  });

  it("classifies 404 NOT_FOUND as notFound", () => {
    const error = new ApiError({ kind: "http", status: 404, code: "NOT_FOUND", message: "gone" });

    expect(classifyRejection(error)).toBe("notFound");
  });

  it("does not count a CSRF failure as denied", () => {
    const error = new ApiError({ kind: "http", status: 403, code: "CSRF_FAILED", message: "csrf" });

    expect(classifyRejection(error)).toBe("other");
  });

  it.each([
    [
      "http 401 AUTH_REQUIRED",
      new ApiError({ kind: "http", status: 401, code: "AUTH_REQUIRED", message: "x" }),
    ],
    [
      "http 500 INTERNAL_ERROR",
      new ApiError({ kind: "http", status: 500, code: "INTERNAL_ERROR", message: "x" }),
    ],
    [
      "http 503 DATABASE_UNAVAILABLE",
      new ApiError({ kind: "http", status: 503, code: "DATABASE_UNAVAILABLE", message: "x" }),
    ],
    ["network", new ApiError({ kind: "network", message: "Network request failed" })],
    ["timeout", new ApiError({ kind: "timeout", message: "Request timed out" })],
    ["aborted", new ApiError({ kind: "aborted", message: "Request aborted" })],
    [
      "invalidResponse 414 with a null code",
      new ApiError({
        kind: "invalidResponse",
        status: 414,
        code: null,
        message: "not an envelope",
      }),
    ],
    ["a plain Error", new Error("404")],
    ["null", null],
  ])("classifies %s as other", (_label, value) => {
    expect(classifyRejection(value)).toBe("other");
  });

  it.each([
    ["404 with PERMISSION_DENIED", 404, "PERMISSION_DENIED"],
    ["403 with NOT_FOUND", 403, "NOT_FOUND"],
  ])("classifies %s as other when status and code disagree", (_label, status, code) => {
    expect(classifyRejection(new ApiError({ kind: "http", status, code, message: "x" }))).toBe(
      "other",
    );
  });
});

describe("isTraceId (error-trace-id design D1)", () => {
  it.each([
    ["8 characters", "9c1d7e2a"],
    ["64 characters", "a".repeat(64)],
    ["a UUID", "3f2e1d0c-aaaa-4bbb-8ccc-0123456789ab"],
    ["mixed case", "AbC-123-xYz"],
  ])("accepts %s", (_label, value) => {
    expect(isTraceId(value)).toBe(true);
  });

  it.each([
    ["7 characters", "abc1234"],
    ["65 characters", "a".repeat(65)],
    ["an empty string", ""],
    ["a space", "9c1d 7e2a"],
    ["a trailing newline", "9c1d7e2a\n"],
    ["markup", "<b>9c1d7e2a</b>"],
    ["an underscore", "9c1d_7e2a"],
    ["a number", 12345678],
    ["null", null],
    ["undefined", undefined],
    ["an object", { traceId: "9c1d7e2a" }],
  ])("rejects %s", (_label, value) => {
    expect(isTraceId(value)).toBe(false);
  });
});

describe("traceIdOf (error-trace-id design D1)", () => {
  it.each([
    [
      "an http error",
      new ApiError({ kind: "http", status: 500, message: "x", traceId: "9c1d7e2a" }),
      "9c1d7e2a",
    ],
    [
      "a non-envelope response with X-Correlation-ID",
      new ApiError({
        kind: "invalidResponse",
        status: 502,
        message: "not an envelope",
        traceId: "3f2e1d0c-aaaa-4bbb-8ccc-0123456789ab",
      }),
      "3f2e1d0c-aaaa-4bbb-8ccc-0123456789ab",
    ],
  ])("returns the trace id of %s", (_label, error, expected) => {
    expect(traceIdOf(error)).toBe(expected);
  });

  it.each([
    ["a network failure", new ApiError({ kind: "network", message: "Network request failed" })],
    ["a timeout", new ApiError({ kind: "timeout", message: "Request timed out" })],
    ["an abort", new ApiError({ kind: "aborted", message: "Request aborted" })],
    [
      "a non-envelope response without the header",
      new ApiError({ kind: "invalidResponse", status: 502, message: "not an envelope" }),
    ],
    [
      "a malformed header value",
      new ApiError({
        kind: "invalidResponse",
        status: 502,
        message: "not an envelope",
        traceId: "<b>9c1d7e2a</b>",
      }),
    ],
    [
      "a 7-character value",
      new ApiError({ kind: "http", status: 500, message: "x", traceId: "abc1234" }),
    ],
    ["a plain Error", new Error("9c1d7e2a")],
    ["an object that only looks like one", { kind: "http", traceId: "9c1d7e2a" }],
    ["null", null],
  ])("returns null for %s", (_label, value) => {
    expect(traceIdOf(value)).toBeNull();
  });
});
