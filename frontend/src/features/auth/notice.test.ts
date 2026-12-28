import { describe, expect, it } from "vitest";

import { ApiError } from "@/api/api-error";

import {
  noticeForSessionError,
  noticeForSignInError,
  noticeKey,
  noticeState,
  readNoticeState,
} from "./notice";

/** An http ApiError with `status` and `code`. */
function httpError(status: number, code: string): ApiError {
  return new ApiError({ kind: "http", status, code, message: "x" });
}

describe("noticeState", () => {
  it("writes the trace id only when there is one", () => {
    expect(noticeState("unavailable", "9c1d7e2a")).toEqual({
      loginNotice: "unavailable",
      traceId: "9c1d7e2a",
    });
    expect(noticeState("unavailable", null)).toEqual({ loginNotice: "unavailable" });
    expect(noticeState("googleRejected")).toEqual({ loginNotice: "googleRejected" });
    expect(noticeState("unavailable", null)).not.toHaveProperty("traceId");
  });
});

describe("readNoticeState", () => {
  it("reads a known notice back from the navigation state", () => {
    expect(readNoticeState(noticeState("googleRejected"))).toEqual({
      notice: "googleRejected",
      traceId: null,
    });
  });

  it("reads the generic notice with its trace id", () => {
    expect(readNoticeState(noticeState("unavailable", "9c1d7e2a"))).toEqual({
      notice: "unavailable",
      traceId: "9c1d7e2a",
    });
  });

  it.each([
    ["markup", "<img src=x>"],
    ["7 characters", "abc1234"],
    ["a number", 12345678],
    ["65 characters", "a".repeat(65)],
  ])("drops a carried trace id that is %s", (_label, traceId) => {
    expect(readNoticeState({ loginNotice: "unavailable", traceId })).toEqual({
      notice: "unavailable",
      traceId: null,
    });
  });

  it("drops a valid trace id carried with a sentence that is not the generic one", () => {
    expect(readNoticeState({ loginNotice: "googleRejected", traceId: "9c1d7e2a" })).toEqual({
      notice: "googleRejected",
      traceId: null,
    });
  });

  it.each([
    [null],
    [undefined],
    ["unavailable"],
    [{}],
    [{ loginNotice: "other" }],
    [{ loginNotice: 1 }],
    [{ traceId: "9c1d7e2a" }],
  ])("ignores %j", (state) => {
    expect(readNoticeState(state)).toBeNull();
  });
});

describe("noticeForSessionError", () => {
  it.each([
    [httpError(401, "ACCOUNT_SESSION_EXPIRED"), "sessionExpired"],
    [httpError(401, "ACCOUNT_SESSION_INVALID"), "sessionInvalid"],
    [httpError(401, "AUTH_REQUIRED"), null],
    [httpError(409, "ACCOUNT_REFRESH_CONFLICT"), null],
    [httpError(503, "DATABASE_UNAVAILABLE"), "unavailable"],
    [httpError(403, "CSRF_FAILED"), null],
    [new ApiError({ kind: "network", message: "x" }), "unavailable"],
    [new ApiError({ kind: "invalidResponse", status: 200, message: "x" }), "unavailable"],
    [new Error("not an ApiError"), "unavailable"],
  ])("maps %s to %s", (error, notice) => {
    expect(noticeForSessionError(error, null)).toBe(notice);
  });

  it.each([
    httpError(401, "AUTH_REQUIRED"),
    httpError(409, "ACCOUNT_REFRESH_CONFLICT"),
    httpError(503, "DATABASE_UNAVAILABLE"),
    new ApiError({ kind: "network", message: "x" }),
  ])("says why the sign-in ended when that is known already, whatever %s says", (error) => {
    expect(noticeForSessionError(error, "ACCOUNT_SESSION_EXPIRED")).toBe("sessionExpired");
    expect(noticeForSessionError(error, "ACCOUNT_SESSION_INVALID")).toBe("sessionInvalid");
  });

  it("goes by the reason the check hears itself", () => {
    const error = httpError(401, "ACCOUNT_SESSION_EXPIRED");

    expect(noticeForSessionError(error, "ACCOUNT_SESSION_INVALID")).toBe("sessionExpired");
  });
});

describe("noticeForSignInError", () => {
  it("has one sentence for wrong credentials and the retry sentence otherwise", () => {
    expect(noticeForSignInError(httpError(401, "ACCOUNT_INVALID_CREDENTIALS"))).toBe(
      "invalidCredentials",
    );
    expect(noticeForSignInError(httpError(422, "VALIDATION_FAILED"))).toBe("unavailable");
    expect(noticeForSignInError(new Error("x"))).toBe("unavailable");
  });

  it("picks the locked sentence by the error code", () => {
    expect(noticeForSignInError(httpError(429, "ACCOUNT_LOGIN_LOCKED"))).toBe("locked");
  });

  it.each([
    [httpError(429, "RATE_LIMITED")],
    [httpError(429, "SOMETHING_ELSE")],
    [httpError(500, "INTERNAL_ERROR")],
    [httpError(503, "DATABASE_UNAVAILABLE")],
  ])("keeps the retry sentence for %s", (error) => {
    expect(noticeForSignInError(error)).toBe("unavailable");
  });
});

describe("noticeKey", () => {
  it("points at the auth namespace's error sentences", () => {
    expect(noticeKey("sessionExpired")).toBe("login.error.sessionExpired");
  });
});
