// @vitest-environment node
/**
 * specs/frontend-api-client: "AUTH_REQUIRED 時延續並重送原請求（各至多兩次）"
 * and "認證錯誤只認 401", driven through the generated client so every request
 * goes through apiFetch exactly as at runtime (design D7).
 */
import { delay, http, HttpResponse } from "msw";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  accountErrorBody,
  accountErrorResponse,
  SESSION_REFRESH_URL,
  scriptedHandler,
  sessionBody,
  sessionCreatedResponse,
  type ScriptedAnswer,
} from "@/test/session-fixtures";

import { isApiError, isAuthError } from "./api-error";
import { getCurrentSession } from "./generated/label-suite";
import { apiFetch, type RequestConfig } from "./mutator";
import { forgetSessionEnd, sessionEndCode } from "./session-end";
import { isAuthRequired } from "./session-refresh";
import { rememberSession } from "./session-watch";

// Keep fetch, FormData and File in the same realm for multipart encoding and parsing.
// This HTTP boundary reads only the CSRF cookie from the document.
beforeAll(() =>
  vi.stubGlobal("document", {
    get cookie() {
      return "";
    },
  }),
);
afterAll(() => vi.unstubAllGlobals());

/** Scripts the current-session query and the refresh, returning both counters. */
function script(original: ScriptedAnswer[], refresh: ScriptedAnswer[]) {
  const query = scriptedHandler("get", CURRENT_SESSION_URL, original);
  const refreshes = scriptedHandler("post", SESSION_REFRESH_URL, refresh);
  server.use(query.handler, refreshes.handler);
  return { originals: query.counter, refreshes: refreshes.counter };
}

/** Runs the query and returns what it threw, failing the test if it resolved. */
async function failureOf(): Promise<unknown> {
  try {
    await getCurrentSession();
  } catch (error: unknown) {
    return error;
  }
  throw new Error("the query resolved, but a failure was expected");
}

/** The error code of a caught value, or null when it is not an ApiError. */
function codeOf(error: unknown): string | null {
  return isApiError(error) ? error.code : null;
}

const AUTH_REQUIRED = { status: 401, code: "AUTH_REQUIRED" } as const;
const CONFLICT = { status: 409, code: "ACCOUNT_REFRESH_CONFLICT" } as const;
const OK = { status: 200 } as const;
const CREATED = { status: 201 } as const;

describe("session refresh on AUTH_REQUIRED", () => {
  it("resends the original request once after a successful refresh", async () => {
    const counts = script([AUTH_REQUIRED, OK], [CREATED]);

    const result = await getCurrentSession();

    expect(result.data.user.email).toBe("mei.lin@example.com");
    expect(counts.originals.count()).toBe(2);
    expect(counts.refreshes.count()).toBe(1);
  });

  it("hands the refresh's error to the caller and does not resend", async () => {
    const counts = script([AUTH_REQUIRED, OK], [{ status: 401, code: "ACCOUNT_SESSION_EXPIRED" }]);

    const error = await failureOf();

    expect(codeOf(error)).toBe("ACCOUNT_SESSION_EXPIRED");
    expect(counts.originals.count()).toBe(1);
    expect(counts.refreshes.count()).toBe(1);
  });

  it("has noted why before any request that shared the refresh hears of it", async () => {
    rememberSession("one");
    const refusal = { status: 401, code: "ACCOUNT_SESSION_EXPIRED" } as const;
    const counts = script([AUTH_REQUIRED], [refusal]);

    const noted = await Promise.all(
      [1, 2, 3].map(() => getCurrentSession().catch(() => sessionEndCode())),
    );

    expect(noted).toEqual([refusal.code, refusal.code, refusal.code]);
    expect(counts.refreshes.count()).toBe(1);
    forgetSessionEnd();
    rememberSession(null);
  });

  it("waits and resends once when the refresh conflicts", async () => {
    const counts = script([AUTH_REQUIRED, OK], [CONFLICT]);

    const result = await getCurrentSession();

    expect(result.data.user.role).toBe("user");
    expect(counts.originals.count()).toBe(2);
    expect(counts.refreshes.count()).toBe(1);
  });

  it("refreshes once more when the resend after a conflict is still refused", async () => {
    const counts = script([AUTH_REQUIRED, AUTH_REQUIRED, OK], [CONFLICT, CREATED]);

    await getCurrentSession();

    expect(counts.originals.count()).toBe(3);
    expect(counts.refreshes.count()).toBe(2);
  });

  it("refreshes at most twice", async () => {
    const counts = script(
      [AUTH_REQUIRED, AUTH_REQUIRED, OK],
      [CONFLICT, { status: 401, code: "ACCOUNT_SESSION_INVALID" }],
    );

    const error = await failureOf();

    expect(codeOf(error)).toBe("ACCOUNT_SESSION_INVALID");
    expect(counts.refreshes.count()).toBe(2);
    expect(counts.originals.count()).toBe(2);
  });

  it("does not refresh a third time when every attempt is refused", async () => {
    const counts = script([AUTH_REQUIRED], [CONFLICT, CREATED, CREATED]);

    const error = await failureOf();

    expect(codeOf(error)).toBe("AUTH_REQUIRED");
    expect(counts.refreshes.count()).toBe(2);
    expect(counts.originals.count()).toBe(3);
  });

  it("shares one refresh between three requests refused at the same time", async () => {
    let refreshed = false;
    let refreshes = 0;
    let originals = 0;
    server.use(
      http.post(SESSION_REFRESH_URL, async () => {
        refreshes += 1;
        // Slow enough that all three refusals arrive while it is in flight.
        await delay(50);
        refreshed = true;
        return HttpResponse.json(sessionBody(), { status: 201 });
      }),
      http.get(CURRENT_SESSION_URL, () => {
        originals += 1;
        return refreshed
          ? HttpResponse.json(sessionBody(), { status: 200 })
          : HttpResponse.json(accountErrorBody("AUTH_REQUIRED"), { status: 401 });
      }),
    );

    await Promise.all([getCurrentSession(), getCurrentSession(), getCurrentSession()]);

    expect(refreshes).toBe(1);
    expect(originals).toBe(6);
  });

  it("never refreshes because of the refresh request itself", async () => {
    const counts = script([AUTH_REQUIRED], [AUTH_REQUIRED]);

    const error = await failureOf();

    expect(codeOf(error)).toBe("AUTH_REQUIRED");
    expect(counts.refreshes.count()).toBe(1);
    expect(counts.originals.count()).toBe(1);
  });
});

describe("only 401 AUTH_REQUIRED starts a refresh", () => {
  it("sends a 401 with another code once, and it still counts as an auth error", async () => {
    const counts = script([{ status: 401, code: "ACCOUNT_INVALID_CREDENTIALS" }], [CREATED]);

    const error = await failureOf();

    expect(counts.originals.count()).toBe(1);
    expect(counts.refreshes.count()).toBe(0);
    expect(isAuthError(error)).toBe(true);
    expect(isAuthRequired(error)).toBe(false);
  });

  it("sends a 403 once, and it is not an auth error", async () => {
    const counts = script([{ status: 403, code: "CSRF_FAILED" }], [CREATED]);

    const error = await failureOf();

    expect(counts.originals.count()).toBe(1);
    expect(counts.refreshes.count()).toBe(0);
    expect(isAuthError(error)).toBe(false);
  });

  it("does not treat a connection failure as an auth error", async () => {
    server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.error()));

    const error = await failureOf();

    expect(isApiError(error) && error.kind).toBe("network");
    expect(isAuthError(error)).toBe(false);
    expect(isAuthRequired(error)).toBe(false);
  });
});

const PROFILE_FIELDS = { name: "Lin", contactInfo: "" };
const PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQUDAAAACkAGE0Zn1yAAAAAElFTkSuQmCC",
    "base64",
  ),
);

function profileWrite(method: "PATCH" | "PUT"): RequestConfig {
  if (method === "PATCH") {
    return { method, url: "/api/v1/current-profile", data: PROFILE_FIELDS };
  }
  const form = new FormData();
  form.append("name", PROFILE_FIELDS.name);
  form.append("contactInfo", PROFILE_FIELDS.contactInfo);
  form.append("avatarAction", "replace");
  form.append("avatar", new File([PNG], "avatar.png", { type: "image/png" }));
  return {
    method,
    url: "/api/v1/current-profile-avatar",
    data: form,
    headers: { "Content-Type": "multipart/form-data" },
  };
}

describe.each(["PATCH", "PUT"] as const)("session-bound %s", (method) => {
  const route = method === "PUT" ? http.put : http.patch;
  afterEach(() => vi.restoreAllMocks());

  for (const [path, statuses] of [
    ["refresh", [201]],
    ["conflict wait", [409]],
    ["second refresh", [409, 201]],
  ] as const) {
    function interceptRefresh(onRefresh?: (count: number) => void) {
      let count = 0;
      server.use(
        http.post(SESSION_REFRESH_URL, () => {
          const status = statuses[count++];
          onRefresh?.(count);
          return status === 409
            ? accountErrorResponse("ACCOUNT_REFRESH_CONFLICT", 409)
            : sessionCreatedResponse();
        }),
      );
    }

    it(`preserves the submitted fields and session header after ${path}`, async () => {
      vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=original");
      const write = profileWrite(method);
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const received: { headers: Headers; form?: FormData; json?: unknown }[] = [];
      server.use(
        route(TEST_API_BASE_URL + write.url, async ({ request }) => {
          const body =
            method === "PUT" ? { form: await request.formData() } : { json: await request.json() };
          received.push({ headers: request.headers, ...body });
          return received.length <= statuses.length
            ? accountErrorResponse("AUTH_REQUIRED", 401)
            : new HttpResponse(null, { status: 204 });
        }),
      );
      interceptRefresh();
      await apiFetch(write);

      const attempts = fetchSpy.mock.calls.filter(([, init]) => init?.method === method);
      expect(attempts).toHaveLength(statuses.length + 1);
      expect(received).toHaveLength(attempts.length);
      for (const [, init] of attempts) {
        expect(init?.credentials).toBe("include");
        if (method === "PUT") {
          expect(init?.body).toBe(write.data);
          expect(new Headers(init?.headers).has("Content-Type")).toBe(false);
        }
      }
      for (const request of received) {
        expect(request.headers.get("Accept-Language")).toBe("zh-TW");
        expect(request.headers.get("X-CSRF-Token")).toBe("original");
        if (method === "PATCH") {
          expect(request.json).toEqual(PROFILE_FIELDS);
        } else {
          expect(request.headers.get("Content-Type")).toMatch(
            /^multipart\/form-data;\s*boundary=/i,
          );
          const parts = request.form;
          if (!parts) throw new Error("missing multipart form");
          expect([...parts.keys()]).toEqual(["name", "contactInfo", "avatarAction", "avatar"]);
          expect(parts.get("name")).toBe(PROFILE_FIELDS.name);
          expect(parts.get("contactInfo")).toBe("");
          expect(parts.get("avatarAction")).toBe("replace");
          const file = parts.get("avatar");
          if (!file || typeof file === "string") throw new Error("missing avatar file");
          expect(file.name).toBe("avatar.png");
          expect(file.type).toBe("image/png");
          expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG);
        }
      }
    });

    it.each(["", "__Host-ls_csrf=another"])(
      `stops before the resend after ${path} when the cookie becomes %j`,
      async (replacement) => {
        const cookie = vi
          .spyOn(document, "cookie", "get")
          .mockReturnValue("__Host-ls_csrf=original");
        const write = profileWrite(method);
        let attempts = 0;
        server.use(
          route(TEST_API_BASE_URL + write.url, () => {
            attempts++;
            return attempts <= statuses.length
              ? accountErrorResponse("AUTH_REQUIRED", 401)
              : new HttpResponse(null, { status: 204 });
          }),
        );
        interceptRefresh((count) => {
          if (count === statuses.length) cookie.mockReturnValue(replacement);
        });
        await expect(apiFetch(write)).rejects.toMatchObject({ kind: "aborted" });
        expect(attempts).toBe(statuses.length);
      },
    );
  }

  it("keeps the original header if the cookie changes immediately after the resend check", async () => {
    let cookie = "__Host-ls_csrf=original";
    const getter = vi.spyOn(document, "cookie", "get").mockImplementation(() => cookie);
    const write = profileWrite(method);
    const headers: (string | null)[] = [];
    server.use(
      route(TEST_API_BASE_URL + write.url, ({ request }) => {
        headers.push(request.headers.get("X-CSRF-Token"));
        return headers.length === 1
          ? accountErrorResponse("AUTH_REQUIRED", 401)
          : accountErrorResponse("CSRF_FAILED", 403);
      }),
      http.post(SESSION_REFRESH_URL, () => {
        getter.mockImplementationOnce(() => {
          const previous = cookie;
          cookie = "__Host-ls_csrf=another";
          return previous;
        });
        return sessionCreatedResponse();
      }),
    );
    await expect(apiFetch(write)).rejects.toMatchObject({ code: "CSRF_FAILED", status: 403 });
    expect(cookie).toBe("__Host-ls_csrf=another");
    expect(headers).toEqual(["original", "original"]);
  });

  it("does not resend a cancelled write after a shared refresh succeeds", async () => {
    vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=original");
    const controller = new AbortController();
    const write = profileWrite(method);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    server.use(
      route(TEST_API_BASE_URL + write.url, () => accountErrorResponse("AUTH_REQUIRED", 401)),
      http.post(SESSION_REFRESH_URL, () => {
        controller.abort();
        return sessionCreatedResponse();
      }),
    );
    await expect(apiFetch({ ...write, signal: controller.signal })).rejects.toMatchObject({
      kind: "aborted",
    });
    expect(fetchSpy.mock.calls.filter(([, init]) => init?.method === method)).toHaveLength(1);
  });
});
