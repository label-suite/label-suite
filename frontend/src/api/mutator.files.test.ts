/**
 * Reading a file through the single HTTP exit (spec frontend-api-client): the
 * caller names the media types it takes, and may ask for a PDF's headers only.
 */
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DATABASE_UNAVAILABLE_TRACE_ID,
  HEALTH_URL,
  healthDatabaseUnavailableHandler,
} from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  SESSION_REFRESH_URL,
  accountErrorResponse,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { apiFetch, type ApiFetchOptions, type RequestConfig } from "./mutator";

const READ = { url: "/api/v1/health", method: "GET", responseType: "blob" } as const;
const IMAGES = ["image/jpeg", "image/png", "image/webp"];
const GUIDELINE_FILES = ["text/markdown", ...IMAGES];
/** A heading in Chinese, with a byte that is no UTF-8 at its end. */
const MARKDOWN = Uint8Array.of(...new TextEncoder().encode("# 判準\r\n"), 0xff);

/** Answers with `bytes` as a file of `type`. */
function file(type: string, bytes: Uint8Array<ArrayBuffer> = MARKDOWN) {
  return http.get(HEALTH_URL, () => new HttpResponse(bytes, { headers: { "Content-Type": type } }));
}

/** What apiFetch throws; fails the test when it resolves. */
async function failureOf(options: ApiFetchOptions, config: RequestConfig = READ): Promise<unknown> {
  return apiFetch(config, options).then(
    () => {
      throw new Error("apiFetch resolved, but a failure was expected");
    },
    (error: unknown) => error,
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("讀 Markdown 說明檔案", () => {
  it("hands over the same bytes to the operation that takes Markdown", async () => {
    server.use(file("text/markdown; charset=utf-8"));

    const blob = await apiFetch<Blob>(READ, { fileTypes: GUIDELINE_FILES });

    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(MARKDOWN);
  });

  it.each([
    ["HTML for the guideline file", "text/html", GUIDELINE_FILES],
    ["a PDF for the guideline file", "application/pdf", GUIDELINE_FILES],
    ["Markdown for the profile picture", "text/markdown", IMAGES],
    ["a picture where nothing is declared", "image/png", undefined],
  ])("refuses %s, and hands no content over", async (_, type, fileTypes) => {
    server.use(file(type, new TextEncoder().encode("CANARY-content")));

    const error = await failureOf({ fileTypes });

    expect(error).toMatchObject({ kind: "invalidResponse", status: 200 });
    expect(String(error)).not.toContain("CANARY-content");
  });
});

describe("只看 PDF 的標頭", () => {
  /** Answers with a PDF that never ends, and tells what became of its request. */
  function endlessPdf() {
    const seen: { signal: AbortSignal | null; read: boolean } = { signal: null, read: false };
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
      seen.signal = init?.signal ?? null;
      const response = new Response(new ReadableStream(), {
        headers: { "Content-Type": "application/pdf" },
      });
      const read = () => {
        seen.read = true;
        return new Promise<never>(() => undefined);
      };
      vi.spyOn(response, "blob").mockImplementation(read);
      vi.spyOn(response, "text").mockImplementation(read);
      return Promise.resolve(response);
    });
    return seen;
  }

  it("stops receiving at the headers, reads nothing and is no failure", async () => {
    const pdf = endlessPdf();
    const onFailed = vi.fn();

    await expect(apiFetch(READ, { headersOnly: true, onFailed })).resolves.toBeUndefined();

    expect(pdf.signal?.aborted).toBe(true);
    expect(pdf.read).toBe(false);
    expect(onFailed).not.toHaveBeenCalled();
  });

  it("hands over the refusal with its trace ID", async () => {
    server.use(healthDatabaseUnavailableHandler());

    expect(await failureOf({ headersOnly: true })).toMatchObject({
      kind: "http",
      status: 503,
      traceId: DATABASE_UNAVAILABLE_TRACE_ID,
    });
  });

  it("asks again after the session was renewed", async () => {
    let renewed = false;
    server.use(
      http.get(HEALTH_URL, () =>
        renewed
          ? new HttpResponse(MARKDOWN, { headers: { "Content-Type": "application/pdf" } })
          : accountErrorResponse("AUTH_REQUIRED", 401),
      ),
      http.post(SESSION_REFRESH_URL, () => {
        renewed = true;
        return sessionCreatedResponse();
      }),
    );

    await expect(apiFetch(READ, { headersOnly: true })).resolves.toBeUndefined();
    expect(renewed).toBe(true);
  });

  it.each(["aborted", "timeout"] as const)("tells %s before the headers came", async (kind) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("stopped"));
          });
        }),
    );
    const controller = new AbortController();
    const failure = failureOf(
      { headersOnly: true, timeoutMs: 20 },
      { ...READ, signal: controller.signal },
    );

    await vi.advanceTimersByTimeAsync(0);
    if (kind === "aborted") controller.abort();
    await vi.advanceTimersByTimeAsync(20);

    expect(await failure).toMatchObject({ kind });
  });

  it("takes nothing but a PDF", async () => {
    server.use(file("text/html"));

    expect(await failureOf({ headersOnly: true })).toMatchObject({
      kind: "invalidResponse",
      status: 200,
    });
  });
});
