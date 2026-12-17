/**
 * The task invitation code carried by the invitation mail's link
 * (task-members-settings design D10): read from the sign-in page's URL, kept
 * for one browser tab across a Google round trip, and accepted once without
 * ever throwing.
 */
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import { TEST_API_BASE_URL, errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";

import {
  TASK_INVITATION_PARAM,
  acceptTaskInvitation,
  readTaskInvitation,
  stashTaskInvitation,
  takeStashedTaskInvitation,
} from "./task-invitation";

const ACCEPT_URL = `${TEST_API_BASE_URL}/api/v1/task-invitation-acceptances`;

afterEach(() => {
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

  it("reads nothing longer than the contract's 128 characters", () => {
    expect(readTaskInvitation(new URLSearchParams(`taskInvitation=${"a".repeat(129)}`))).toBeNull();
    expect(readTaskInvitation(new URLSearchParams(`taskInvitation=${"a".repeat(128)}`))).toBe(
      "a".repeat(128),
    );
  });
});

describe("the stash", () => {
  it("gives the code back once and then forgets it", () => {
    stashTaskInvitation("abc123");

    expect(takeStashedTaskInvitation()).toBe("abc123");
    expect(takeStashedTaskInvitation()).toBeNull();
  });

  it("holds nothing when nothing was stashed", () => {
    expect(takeStashedTaskInvitation()).toBeNull();
  });
});

describe("acceptTaskInvitation", () => {
  it("sends the code as the token once", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(ACCEPT_URL, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { accepted: true },
          timestamp: "2026-12-17T08:00:00.000Z",
          traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
        });
      }),
    );

    await acceptTaskInvitation("abc123");

    expect(bodies).toEqual([{ token: "abc123" }]);
  });

  it("swallows a failed acceptance", async () => {
    server.use(
      http.post(ACCEPT_URL, () =>
        HttpResponse.json(errorBody({ code: "INTERNAL_ERROR" }), { status: 500 }),
      ),
    );

    await expect(acceptTaskInvitation("abc123")).resolves.toBeUndefined();
  });

  it("swallows a dropped connection", async () => {
    server.use(http.post(ACCEPT_URL, () => HttpResponse.error()));

    await expect(acceptTaskInvitation("abc123")).resolves.toBeUndefined();
  });
});
