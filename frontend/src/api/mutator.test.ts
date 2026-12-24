import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { i18n } from "@/lib/i18n";
import {
  DATABASE_UNAVAILABLE_TRACE_ID,
  HEALTH_OK_TRACE_ID,
  HEALTH_URL,
  TEST_API_BASE_URL,
  errorBody,
  healthDatabaseUnavailableHandler,
  healthNetworkErrorHandler,
  healthOkHandler,
  healthPendingHandler,
} from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  SESSION_REFRESH_URL,
  accountErrorResponse,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { ApiError, isApiError } from "./api-error";
import type { HealthDataResponse } from "./generated/label-suite.schemas";
import {
  apiFetch,
  buildRequestUrl,
  readCsrfCookie,
  type ApiFetchOptions,
  type RequestConfig,
} from "./mutator";

const HEALTH_REQUEST: RequestConfig = { url: "/api/v1/health", method: "GET" };

/** The default request timeout, in milliseconds (the 15 seconds the timeout case waits for). */
const REQUEST_TIMEOUT_MS = 15_000;

/** Calls apiFetch and returns the thrown value, failing the test if it resolves. */
async function failureOf(
  config: RequestConfig = HEALTH_REQUEST,
  options?: ApiFetchOptions,
): Promise<unknown> {
  try {
    await apiFetch<HealthDataResponse>(config, options);
  } catch (error: unknown) {
    return error;
  }
  throw new Error("apiFetch resolved, but a failure was expected");
}

/** Narrows a caught value to ApiError so its fields can be asserted. */
function asApiError(value: unknown): ApiError {
  expect(isApiError(value)).toBe(true);
  if (!isApiError(value)) {
    throw new Error("not an ApiError");
  }
  return value;
}

/** Records the request a handler received, answering with the normal fixture body. */
function captureHealthRequest(): { last: () => Request | undefined } {
  let captured: Request | undefined;
  server.use(
    http.get(HEALTH_URL, ({ request }) => {
      captured = request;
      return HttpResponse.json({
        success: true,
        code: "OK",
        message: "Success",
        data: { status: "ok", database: "ok" },
        timestamp: "2026-11-20T08:15:30.123Z",
        traceId: HEALTH_OK_TRACE_ID,
      });
    }),
  );
  return { last: () => captured };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("buildRequestUrl", () => {
  it("returns the same-origin relative path when the base URL is empty", () => {
    expect(buildRequestUrl("", "/api/v1/health")).toBe("/api/v1/health");
  });

  it("prefixes a non-empty base URL", () => {
    expect(buildRequestUrl("http://localhost:8000", "/api/v1/health")).toBe(
      "http://localhost:8000/api/v1/health",
    );
  });

  it("serialises params with URLSearchParams and skips empty values", () => {
    expect(
      buildRequestUrl("http://localhost:8000", "/api/v1/tasks", {
        page: 2,
        q: "a b&c",
        archived: false,
        tag: ["x", "y"],
        cursor: undefined,
        owner: null,
      }),
    ).toBe("http://localhost:8000/api/v1/tasks?page=2&q=a+b%26c&archived=false&tag=x&tag=y");
  });

  it("leaves the URL without a query string when no param has a value", () => {
    expect(buildRequestUrl("", "/api/v1/tasks", { cursor: undefined })).toBe("/api/v1/tasks");
  });
});

describe("apiFetch request", () => {
  it("sends the health check with credentials and the language, without a content type", async () => {
    const capture = captureHealthRequest();
    // MSW rebuilds the intercepted Request without its credentials mode, so the
    // mode is read from the init that apiFetch handed to fetch.
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await apiFetch<HealthDataResponse>(HEALTH_REQUEST);

    const request = capture.last();
    expect(request?.method).toBe("GET");
    expect(request?.url).toBe("http://localhost:8000/api/v1/health");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[1]?.credentials).toBe("include");
    expect(request?.headers.get("Accept-Language")).toBe("zh-TW");
    expect(request?.headers.has("Content-Type")).toBe(false);
    expect(request?.headers.has("X-Correlation-ID")).toBe(false);
    expect(request?.headers.has("X-CSRF-Token")).toBe(false);
  });

  it("sends English as the request language when the interface is in English", async () => {
    await i18n.changeLanguage("en");
    const capture = captureHealthRequest();

    await apiFetch<HealthDataResponse>(HEALTH_REQUEST);

    expect(capture.last()?.headers.get("Accept-Language")).toBe("en");
  });

  it("sends a JSON content type and the JSON body when there is a body", async () => {
    let contentType: string | null = null;
    let body = "";
    server.use(
      http.post(`${TEST_API_BASE_URL}/api/v1/echo`, async ({ request }) => {
        contentType = request.headers.get("Content-Type");
        body = await request.text();
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await apiFetch<undefined>({ url: "/api/v1/echo", method: "POST", data: { name: "a" } });

    expect(contentType).toBe("application/json");
    expect(body).toBe('{"name":"a"}');
  });
});

describe("readCsrfCookie", () => {
  it("returns the value of __Host-ls_csrf among other cookies", () => {
    expect(readCsrfCookie("theme=dark; __Host-ls_csrf=abc123; other=1")).toBe("abc123");
  });

  it("returns null when there is no CSRF cookie", () => {
    expect(readCsrfCookie("theme=dark")).toBeNull();
    expect(readCsrfCookie("")).toBeNull();
  });

  it("does not take a cookie whose name only ends with the CSRF name", () => {
    expect(readCsrfCookie("x__Host-ls_csrf=evil")).toBeNull();
  });

  it("returns null for an empty CSRF cookie", () => {
    expect(readCsrfCookie("__Host-ls_csrf=")).toBeNull();
  });
});

describe("apiFetch CSRF header", () => {
  /** Makes document.cookie read as `cookies` for this test. */
  function withCookies(cookies: string): void {
    vi.spyOn(document, "cookie", "get").mockReturnValue(cookies);
  }

  /** Sends `method` to an echo endpoint and returns the X-CSRF-Token it carried. */
  async function csrfHeaderOf(method: "POST" | "PUT" | "PATCH" | "DELETE"): Promise<string | null> {
    let header: string | null = "not received";
    const url = `${TEST_API_BASE_URL}/api/v1/echo`;
    const resolver = ({ request }: { request: Request }) => {
      header = request.headers.get("X-CSRF-Token");
      return new HttpResponse(null, { status: 204 });
    };
    server.use(http.post(url, resolver), http.put(url, resolver), http.patch(url, resolver));
    server.use(http.delete(url, resolver));

    await apiFetch<undefined>({ url: "/api/v1/echo", method });
    return header;
  }

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "sends the CSRF cookie's value with %s",
    async (method) => {
      withCookies("__Host-ls_csrf=abc123");

      expect(await csrfHeaderOf(method)).toBe("abc123");
    },
  );

  it("sends no CSRF header when the cookie is absent", async () => {
    withCookies("theme=dark");

    expect(await csrfHeaderOf("POST")).toBeNull();
  });

  it("sends no CSRF header with a GET even when the cookie is present", async () => {
    withCookies("__Host-ls_csrf=abc123");
    const capture = captureHealthRequest();

    await apiFetch<HealthDataResponse>(HEALTH_REQUEST);

    expect(capture.last()?.headers.has("X-CSRF-Token")).toBe(false);
  });
});

describe("apiFetch success", () => {
  it("returns the data together with the trace id and timestamp", async () => {
    server.use(healthOkHandler());

    const result = await apiFetch<HealthDataResponse>(HEALTH_REQUEST);

    expect(result).toEqual({
      data: { status: "ok", database: "ok" },
      meta: {
        traceId: "3f2b8c1e-6a4d-4f0e-9b7a-2c5d1e8f9a01",
        timestamp: "2026-11-20T08:15:30.123Z",
      },
    });
    expect(Object.keys(result)).toEqual(["data", "meta"]);
  });

  it("clears its timeout timer once the response has arrived", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // Nothing from another case may be pending on this fake clock.
      vi.clearAllTimers();
      expect(vi.getTimerCount()).toBe(0);

      // The HTTP stack underneath fetch registers timers of its own (for example
      // a connect timeout) while a request is under way, so the count after the
      // request is not ours alone. Follow the timer apiFetch itself starts: the
      // one with the request timeout as its delay.
      const started: unknown[] = [];
      const cleared: unknown[] = [];
      const realSetTimeout = globalThis.setTimeout;
      const realClearTimeout = globalThis.clearTimeout;
      vi.spyOn(globalThis, "setTimeout").mockImplementation(((
        ...args: Parameters<typeof setTimeout>
      ) => {
        const id = realSetTimeout(...args);
        if (args[1] === REQUEST_TIMEOUT_MS) {
          started.push(id);
        }
        return id;
      }) as typeof setTimeout);
      vi.spyOn(globalThis, "clearTimeout").mockImplementation(
        (...args: Parameters<typeof clearTimeout>) => {
          cleared.push(args[0]);
          realClearTimeout(...args);
        },
      );
      server.use(healthOkHandler());

      await apiFetch<HealthDataResponse>(HEALTH_REQUEST);

      expect(started).toHaveLength(1);
      expect(cleared).toContain(started[0]);
    } finally {
      // The spies wrap the fake clock. Restore them before uninstalling it.
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it("returns nothing for a 204 without throwing", async () => {
    server.use(http.get(HEALTH_URL, () => new HttpResponse(null, { status: 204 })));

    await expect(apiFetch<undefined>(HEALTH_REQUEST)).resolves.toBeUndefined();
  });
});

describe("apiFetch error envelopes", () => {
  it("turns a 503 error envelope into an http ApiError", async () => {
    server.use(healthDatabaseUnavailableHandler());

    const error = asApiError(await failureOf());

    const { kind, status, code, message, traceId, timestamp, fieldErrors } = error;
    expect({ kind, status, code, message, traceId, timestamp, fieldErrors }).toEqual({
      kind: "http",
      status: 503,
      code: "DATABASE_UNAVAILABLE",
      message: "資料庫暫時無法連線，請稍後再試",
      traceId: DATABASE_UNAVAILABLE_TRACE_ID,
      timestamp: "2026-11-20T08:15:35.456Z",
      fieldErrors: null,
    });
  });

  it("turns a 404 error envelope into an http ApiError", async () => {
    server.use(
      http.get(HEALTH_URL, () =>
        HttpResponse.json(errorBody({ code: "NOT_FOUND", language: "zh-TW" }), { status: 404 }),
      ),
    );

    const error = asApiError(await failureOf());

    expect(error).toMatchObject({
      kind: "http",
      status: 404,
      code: "NOT_FOUND",
      message: "找不到指定的資源",
    });
  });

  it("carries the field errors of a 422", async () => {
    const errors = [
      { location: "body", field: "displayName", code: "missing", message: "Field required" },
    ];
    server.use(
      http.get(HEALTH_URL, () =>
        HttpResponse.json(errorBody({ code: "VALIDATION_FAILED", errors }), { status: 422 }),
      ),
    );

    const error = asApiError(await failureOf());

    expect(error).toMatchObject({ kind: "http", status: 422 });
    expect(error.fieldErrors).toEqual(errors);
  });

  it("carries the per-item errors of a 400 application-rule error (api-envelope delta)", async () => {
    const errors = [
      {
        location: "body",
        field: "cells.annotator.task.detail.view",
        code: "missing",
        message: "This cell is missing.",
      },
    ];
    server.use(
      http.get(HEALTH_URL, () =>
        HttpResponse.json(
          { ...errorBody({ code: "INTERNAL_ERROR" }), code: "ADMIN_ROLE_MATRIX_INVALID", errors },
          { status: 400 },
        ),
      ),
    );

    const error = asApiError(await failureOf());

    expect(error).toMatchObject({ kind: "http", status: 400, code: "ADMIN_ROLE_MATRIX_INVALID" });
    expect(error.fieldErrors).toEqual(errors);
  });

  it("drops errors that any other status carries", async () => {
    const errors = [{ location: "body", field: "x", code: "y", message: "z" }];
    server.use(
      http.get(HEALTH_URL, () =>
        HttpResponse.json({ ...errorBody({ code: "INTERNAL_ERROR" }), errors }, { status: 409 }),
      ),
    );

    expect(asApiError(await failureOf()).fieldErrors).toBeNull();
  });

  it("still treats an error envelope without the errors key as http", async () => {
    const body: Record<string, unknown> = { ...errorBody({ code: "INTERNAL_ERROR" }) };
    delete body.errors;
    server.use(http.get(HEALTH_URL, () => HttpResponse.json(body, { status: 500 })));

    const error = asApiError(await failureOf());

    expect(error).toMatchObject({ kind: "http", status: 500, fieldErrors: null });
  });
});

describe("apiFetch non-envelope responses", () => {
  it("turns an HTML page into invalidResponse without leaking the body", async () => {
    server.use(
      http.get(
        HEALTH_URL,
        () =>
          new HttpResponse("<!doctype html><html>SECRET-BODY</html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          }),
      ),
    );

    const error = asApiError(await failureOf());

    expect(error).toMatchObject({
      kind: "invalidResponse",
      status: 200,
      traceId: null,
      code: null,
      timestamp: null,
      fieldErrors: null,
    });
    expect(error.message).not.toContain("SECRET-BODY");
  });

  it("keeps the correlation header of an empty 502", async () => {
    server.use(
      http.get(
        HEALTH_URL,
        () =>
          new HttpResponse(null, { status: 502, headers: { "X-Correlation-ID": "abcd1234-ef56" } }),
      ),
    );

    const error = asApiError(await failureOf());

    expect(error).toMatchObject({ kind: "invalidResponse", status: 502, traceId: "abcd1234-ef56" });
  });

  it("does not count JSON of the wrong shape as success", async () => {
    server.use(http.get(HEALTH_URL, () => HttpResponse.json({ success: "yes", data: {} })));

    const error = asApiError(await failureOf());

    expect(error.kind).toBe("invalidResponse");
  });
});

describe("apiFetch connection failures", () => {
  it("turns a refused connection into network without the native message", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("NATIVE-FAILURE-TEXT"));

    const error = asApiError(await failureOf());

    expect(error).toMatchObject({ kind: "network", status: null, traceId: null, code: null });
    expect(error.message).not.toContain("NATIVE-FAILURE-TEXT");
    expect(error.stack ?? "").not.toContain("NATIVE-FAILURE-TEXT");
  });

  it("times out after 15 seconds without a response", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    server.use(healthPendingHandler());
    let outcome: unknown = "pending";
    const settled = apiFetch<HealthDataResponse>(HEALTH_REQUEST).then(
      () => (outcome = "resolved"),
      (error: unknown) => (outcome = error),
    );

    await vi.advanceTimersByTimeAsync(14_999);
    expect(outcome).toBe("pending");

    await vi.advanceTimersByTimeAsync(1);
    await settled;
    expect(asApiError(outcome).kind).toBe("timeout");
  });

  it("reports aborted when the caller cancels", async () => {
    server.use(healthPendingHandler());
    const controller = new AbortController();
    const pending = failureOf({ ...HEALTH_REQUEST, signal: controller.signal });

    controller.abort();

    expect(asApiError(await pending).kind).toBe("aborted");
  });
});

describe("apiFetch binary operations", () => {
  const read = { ...HEALTH_REQUEST, responseType: "blob" } as const;
  const pictures = { fileTypes: ["image/jpeg", "image/png", "image/webp"] };
  const bytes = Uint8Array.of(0, 128, 255);

  it.each(["image/jpeg", "image/png", "image/webp"])(
    "returns the original bytes and media type for %s",
    async (type) => {
      vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=readable");
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      server.use(
        http.get(HEALTH_URL, () => new HttpResponse(bytes, { headers: { "Content-Type": type } })),
      );

      const blob = await apiFetch<Blob>(read, pictures);

      expect(blob.type).toBe(type);
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
      const init = fetchSpy.mock.calls[0]?.[1];
      expect(init?.credentials).toBe("include");
      const headers = new Headers(init?.headers);
      expect(headers.get("Accept-Language")).toBe("zh-TW");
      expect(headers.has("X-CSRF-Token")).toBe(false);
    },
  );

  it("requires an explicit binary mode even when the response is an image", async () => {
    server.use(
      http.get(
        HEALTH_URL,
        () => new HttpResponse(bytes, { headers: { "Content-Type": "image/png" } }),
      ),
    );
    await expect(apiFetch(HEALTH_REQUEST)).rejects.toMatchObject({
      kind: "invalidResponse",
      status: 200,
    });
  });

  it("rejects a success envelope or an undeclared image type in binary mode", async () => {
    server.use(healthOkHandler());
    await expect(apiFetch(read, pictures)).rejects.toMatchObject({
      kind: "invalidResponse",
      status: 200,
    });
    server.use(
      http.get(
        HEALTH_URL,
        () => new HttpResponse(bytes, { headers: { "Content-Type": "image/svg+xml" } }),
      ),
    );
    await expect(apiFetch(read, pictures)).rejects.toMatchObject({
      kind: "invalidResponse",
      status: 200,
    });
  });

  it("rejects a successful HTML response in binary mode without exposing its contents", async () => {
    server.use(http.get(HEALTH_URL, () => HttpResponse.html("private proxy text")));
    const error = asApiError(await failureOf(read, pictures));
    expect(error).toMatchObject({ kind: "invalidResponse", status: 200 });
    expect(error.message).not.toContain("private proxy text");
  });

  it("reads the image after an expired download session refreshes", async () => {
    let refreshed = false;
    server.use(
      http.get(HEALTH_URL, () =>
        refreshed
          ? new HttpResponse(bytes, { headers: { "Content-Type": "image/png" } })
          : accountErrorResponse("AUTH_REQUIRED", 401),
      ),
      http.post(SESSION_REFRESH_URL, () => {
        refreshed = true;
        return sessionCreatedResponse();
      }),
    );
    const blob = await apiFetch<Blob>(read, pictures);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  });

  it("parses an error envelope for a binary operation", async () => {
    server.use(healthDatabaseUnavailableHandler());
    await expect(apiFetch(read, pictures)).rejects.toMatchObject({
      kind: "http",
      status: 503,
      code: "DATABASE_UNAVAILABLE",
    });
  });

  it("keeps the status of a proxy HTML error on upload without exposing its contents", async () => {
    server.use(
      http.put(HEALTH_URL, () => HttpResponse.html("private proxy text", { status: 413 })),
    );
    const error = asApiError(
      await failureOf({ ...HEALTH_REQUEST, method: "PUT", data: new FormData() }),
    );
    expect(error).toMatchObject({ kind: "invalidResponse", status: 413, traceId: null });
    expect(error.message).not.toContain("private proxy text");
  });

  it.each(["timeout", "aborted"] as const)("preserves %s while reading the Blob", async (kind) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let reading = false;
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
      const response = new Response(bytes, { headers: { "Content-Type": "image/png" } });
      vi.spyOn(response, "blob").mockImplementation(() => {
        reading = true;
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("read interrupted"));
          });
        });
      });
      return Promise.resolve(response);
    });
    const controller = new AbortController();
    const result = apiFetch(
      { ...read, signal: controller.signal },
      { ...pictures, timeoutMs: 20 },
    ).catch((error: unknown) => error);
    // A response with headers is available before its bytes finish arriving.
    await vi.advanceTimersByTimeAsync(0);
    if (kind === "aborted") controller.abort();
    await vi.advanceTimersByTimeAsync(20);
    expect(await result).toMatchObject({ kind });
    expect(reading).toBe(true);
  });
});

describe("apiFetch single error type", () => {
  it("throws ApiError for all five failure kinds", async () => {
    const kinds: string[] = [];

    server.use(healthDatabaseUnavailableHandler());
    kinds.push(asApiError(await failureOf()).kind);

    server.resetHandlers(http.get(HEALTH_URL, () => new HttpResponse("nope", { status: 200 })));
    kinds.push(asApiError(await failureOf()).kind);

    server.resetHandlers(healthNetworkErrorHandler());
    kinds.push(asApiError(await failureOf()).kind);

    server.resetHandlers(healthPendingHandler());
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const timedOut = failureOf();
    await vi.advanceTimersByTimeAsync(15_000);
    kinds.push(asApiError(await timedOut).kind);
    vi.useRealTimers();

    const controller = new AbortController();
    const cancelled = failureOf({ ...HEALTH_REQUEST, signal: controller.signal });
    controller.abort();
    kinds.push(asApiError(await cancelled).kind);

    expect(kinds).toEqual(["http", "invalidResponse", "network", "timeout", "aborted"]);
  });
});
