/**
 * The task invitation code carried by the invitation mail's link
 * (invitation-expiry system-design §連結怎麼撐過登入): read from the sign-in
 * page's URL, kept for one browser tab with the account it was sent for, and
 * accepted without ever throwing.
 */
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TEST_API_BASE_URL, errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import { accountErrorResponse } from "@/test/session-fixtures";

import {
  TASK_INVITATION_PARAM,
  acceptTaskInvitation,
  dropTaskInvitation,
  keepTaskInvitation,
  keptTaskInvitation,
  readTaskInvitation,
} from "./task-invitation";

const ACCEPT_URL = `${TEST_API_BASE_URL}/api/v1/task-invitation-acceptances`;
const LIVE = new AbortController().signal;

afterEach(() => {
  vi.restoreAllMocks();
  dropTaskInvitation();
  window.sessionStorage.clear();
});

describe("readTaskInvitation", () => {
  it("reads the taskInvitation parameter", () => {
    expect(TASK_INVITATION_PARAM).toBe("taskInvitation");
    expect(readTaskInvitation(new URLSearchParams("taskInvitation=abc123"))).toBe("abc123");
  });

  it.each(["", "taskInvitation=", "taskInvitation=%20%20", "other=1"])(
    "reads nothing from %j",
    (query) => {
      expect(readTaskInvitation(new URLSearchParams(query))).toBeNull();
    },
  );

  it("cuts a longer one to the contract's 128 characters, which no code matches", () => {
    expect(readTaskInvitation(new URLSearchParams(`taskInvitation=${"a".repeat(500)}`))).toBe(
      "a".repeat(128),
    );
  });
});

describe("the code kept for this browser tab", () => {
  it("is there until it is dropped, with nobody's account at first", () => {
    expect(keptTaskInvitation()).toBeNull();

    keepTaskInvitation("abc123");
    expect(keptTaskInvitation()).toEqual({ token: "abc123", accountId: null });
    expect(keptTaskInvitation()).toEqual({ token: "abc123", accountId: null });

    dropTaskInvitation();
    expect(keptTaskInvitation()).toBeNull();
  });

  it("survives a new page load of the tab, with the account it was sent for", async () => {
    keepTaskInvitation("abc123", "account-1");

    vi.resetModules();
    const reloaded = await import("./task-invitation");

    expect(reloaded.keptTaskInvitation()).toEqual({ token: "abc123", accountId: "account-1" });
  });

  it("is replaced by the link opened later, which belongs to nobody yet", () => {
    keepTaskInvitation("first", "account-1");
    keepTaskInvitation("second");

    expect(keptTaskInvitation()).toEqual({ token: "second", accountId: null });
  });

  it("drops only the code that was answered", () => {
    keepTaskInvitation("second");

    dropTaskInvitation("first");
    expect(keptTaskInvitation()?.token).toBe("second");

    dropTaskInvitation("second");
    expect(keptTaskInvitation()).toBeNull();
  });

  it("goes to memory when the browser refuses to store it, over an older one", () => {
    keepTaskInvitation("first");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    keepTaskInvitation("second", "account-1");

    expect(keptTaskInvitation()).toEqual({ token: "second", accountId: "account-1" });
    dropTaskInvitation();
    expect(keptTaskInvitation()).toBeNull();
  });

  it.each(["abc123", "{", "null", "[]", '{"token":""}', '{"token":1,"accountId":null}'])(
    "reads %j, which it never wrote, as nothing",
    (stored) => {
      keepTaskInvitation("abc123");
      const key = window.sessionStorage.key(0);
      if (key === null) throw new Error("nothing was stored");
      window.sessionStorage.setItem(key, stored);

      expect(keptTaskInvitation()).toBeNull();
    },
  );
});

describe("acceptTaskInvitation", () => {
  function answering(answer: () => Response): unknown[] {
    const bodies: unknown[] = [];
    server.use(
      http.post(ACCEPT_URL, async ({ request }) => {
        bodies.push(await request.json());
        return answer();
      }),
    );
    return bodies;
  }

  const answered = (accepted: boolean, linkInvalid: boolean) => () =>
    HttpResponse.json({
      success: true,
      code: "OK",
      message: "Success",
      data: { accepted, linkInvalid },
      timestamp: "2026-12-17T08:00:00.000Z",
      traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
    });
  const refused = (status: number, code: "VALIDATION_FAILED" | "INTERNAL_ERROR") => () =>
    HttpResponse.json(errorBody({ code }), { status });

  it("sends the code as the token once", async () => {
    const bodies = answering(answered(true, false));

    await acceptTaskInvitation("abc123", LIVE);

    expect(bodies).toEqual([{ token: "abc123" }]);
  });

  it.each([
    ["it was accepted", answered(true, false), "settled"],
    ["there is nothing to say", answered(false, false), "settled"],
    ["the link had stopped working", answered(false, true), "invalid"],
    ["the code cannot be one", refused(422, "VALIDATION_FAILED"), "settled"],
    ["the platform failed", refused(500, "INTERNAL_ERROR"), "unanswered"],
    ["the request was refused", () => accountErrorResponse("CSRF_FAILED", 403), "unanswered"],
    ["the connection was lost", () => HttpResponse.error(), "unanswered"],
  ])("when %s", async (_what, answer, expected) => {
    answering(answer);

    expect(await acceptTaskInvitation("abc123", LIVE)).toBe(expected);
  });

  it("is unanswered once given up", async () => {
    answering(answered(true, false));
    const controller = new AbortController();
    controller.abort();

    expect(await acceptTaskInvitation("abc123", controller.signal)).toBe("unanswered");
  });
});
