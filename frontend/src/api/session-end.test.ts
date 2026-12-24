/** Why the sign-in ended, kept in memory (session-expired design D2). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "./api-error";
import { forgetSessionEnd, noteSessionEnd, sessionEndCode } from "./session-end";
import { leaveSession, rememberSession } from "./session-watch";

/** An http ApiError with `status` and `code`. */
const refusal = (code: string, status = 401) =>
  new ApiError({ kind: "http", status, code, message: "x" });
const EXPIRED = refusal("ACCOUNT_SESSION_EXPIRED");
const INVALID = refusal("ACCOUNT_SESSION_INVALID");

beforeEach(() => {
  rememberSession("one");
});

afterEach(() => {
  forgetSessionEnd();
  rememberSession(null);
  vi.restoreAllMocks();
});

describe("why the sign-in ended", () => {
  it.each([
    [EXPIRED, "ACCOUNT_SESSION_EXPIRED"],
    [INVALID, "ACCOUNT_SESSION_INVALID"],
  ])("keeps the code of %s until it is forgotten", (error, code) => {
    noteSessionEnd("one", error);
    expect(sessionEndCode()).toBe(code);

    forgetSessionEnd();
    expect(sessionEndCode()).toBeNull();
  });

  it("keeps the first one", () => {
    noteSessionEnd("one", EXPIRED);
    noteSessionEnd("one", INVALID);

    expect(sessionEndCode()).toBe("ACCOUNT_SESSION_EXPIRED");
  });

  it.each([
    refusal("AUTH_REQUIRED"),
    refusal("ACCOUNT_REFRESH_CONFLICT", 409),
    refusal("DATABASE_UNAVAILABLE", 503),
    new ApiError({ kind: "network", message: "x" }),
    new Error("x"),
  ])("keeps nothing of %s", (error) => {
    noteSessionEnd("one", error);

    expect(sessionEndCode()).toBeNull();
  });

  it("keeps nothing of a session that was not known, was replaced, or is being left", () => {
    noteSessionEnd(null, EXPIRED);
    rememberSession("two");
    noteSessionEnd("one", EXPIRED);
    leaveSession();
    noteSessionEnd("two", EXPIRED);

    expect(sessionEndCode()).toBeNull();
  });

  it("keeps nothing once the browser holds another session, though this page has not asked yet", () => {
    const cookie = vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=two");
    noteSessionEnd("one", EXPIRED);
    expect(sessionEndCode()).toBeNull();

    // Still its own session, or already without a cookie: the reason is its own.
    cookie.mockReturnValue("__Host-ls_csrf=one");
    noteSessionEnd("one", EXPIRED);
    expect(sessionEndCode()).toBe("ACCOUNT_SESSION_EXPIRED");
  });
});
