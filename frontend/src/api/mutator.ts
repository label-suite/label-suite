/**
 * apiFetch is the Orval mutator and the single HTTP boundary (api-agent-rules
 * A6). The base URL, credentials, Accept-Language, the CSRF header, timeout
 * and cancellation, the session refresh on `401 AUTH_REQUIRED`, and the
 * conversion of every failure into ApiError live here and nowhere else
 * (system-design §唯一出口的處理順序, login-auth-guard design D7). It knows no
 * operationId, so adding an endpoint needs no change here.
 */
import { composeSignals, type AbortSource } from "@/lib/abort";
import { getCurrentLanguage } from "@/lib/i18n";

import { ApiError } from "./api-error";
import { readApiConfig } from "./config";
import { isErrorEnvelope, isSuccessEnvelope } from "./envelope";
import { sendWithSessionRefresh } from "./session-refresh";

/** Request metadata lifted out of the success envelope. */
export interface ResponseMeta {
  /** The envelope's traceId, equal to the X-Correlation-ID response header. */
  traceId: string;
  /** The envelope's timestamp, an ISO 8601 UTC instant. */
  timestamp: string;
}

/** What apiFetch resolves to: the envelope's data plus meta, or T unchanged when T has no data. */
export type ApiResponse<T> = T extends { data: infer D } ? { data: D; meta: ResponseMeta } : T;

/** The request description Orval passes to the mutator. */
export interface RequestConfig {
  /** Path from the OpenAPI document, without the base URL. */
  url: string;
  /** HTTP method. */
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Query parameters. */
  params?: Record<string, unknown>;
  /** Native multipart form or a request body to serialize as JSON. */
  data?: unknown;
  /** Orval sets this for binary response operations. */
  responseType?: "blob";
  /** Extra request headers. */
  headers?: Record<string, string>;
  /** The caller's abort signal (TanStack Query passes one). */
  signal?: AbortSignal;
}

/** Per-call options of apiFetch. */
export interface ApiFetchOptions {
  /** Request timeout in milliseconds; defaults to readApiConfig's 15 seconds. */
  timeoutMs?: number;
  /**
   * Send the request once, without the refresh-and-resend on `401
   * AUTH_REQUIRED`. Only the refresh request itself sets it, so a refused
   * refresh never starts another refresh (design D7).
   */
  skipSessionRefresh?: boolean;
}

/** The cookie whose value the backend expects back in X-CSRF-Token (api-contract §CSRF). */
const CSRF_COOKIE = "__Host-ls_csrf";

/** Media types declared for successful image downloads. */
const IMAGE_TYPES: ReadonlySet<string> = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Methods that change state and so carry the CSRF header. */
const WRITE_METHODS: ReadonlySet<RequestConfig["method"]> = new Set([
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

/**
 * Returns the value of the CSRF cookie in a `document.cookie` string, or null
 * when it is absent or empty. This is the one cookie the frontend reads; the
 * access and refresh cookies are httpOnly and never visible here (S2).
 *
 * @param cookies The `document.cookie` string.
 */
export function readCsrfCookie(cookies: string): string | null {
  for (const pair of cookies.split(";")) {
    const separator = pair.indexOf("=");
    if (separator !== -1 && pair.slice(0, separator).trim() === CSRF_COOKIE) {
      const value = pair.slice(separator + 1).trim();
      return value === "" ? null : value;
    }
  }
  return null;
}

/** The request headers apiFetch adds to what the generated client passed. */
function buildHeaders(config: RequestConfig, csrf: string | null): Headers {
  const headers = new Headers(config.headers);
  headers.set("Accept-Language", getCurrentLanguage());
  if (config.data instanceof FormData) {
    // fetch supplies the boundary matching its encoding on every send.
    headers.delete("Content-Type");
  } else if (config.data !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (csrf === null) {
    headers.delete("X-CSRF-Token");
  } else {
    headers.set("X-CSRF-Token", csrf);
  }
  return headers;
}

/**
 * Every generated error type resolves to ApiError. Orval's mutator contract
 * requires the type parameter even though the result does not depend on it.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Orval passes the error schema here; apiFetch always throws ApiError.
export type ErrorType<_E> = ApiError;

/** Request bodies are passed through unchanged. */
export type BodyType<B> = B;

/** Appends one query value; null and undefined are skipped, arrays repeat the key. */
function appendParam(search: URLSearchParams, name: string, value: unknown): void {
  if (value === undefined || value === null) {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      appendParam(search, name, item);
    }
    return;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    search.append(name, String(value));
    return;
  }
  throw new TypeError(`Unsupported value for query parameter "${name}"`);
}

/**
 * Joins the base URL, the generated path and the query parameters. An empty
 * base URL yields a same-origin relative path such as `/api/v1/health`.
 *
 * @param baseUrl The validated VITE_API_BASE_URL, possibly empty.
 * @param url The generated path, already starting with `/api/v1`.
 * @param params Query parameters, serialised with URLSearchParams.
 */
export function buildRequestUrl(
  baseUrl: string,
  url: string,
  params?: Record<string, unknown>,
): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params ?? {})) {
    appendParam(search, name, value);
  }
  const query = search.toString();
  return `${baseUrl}${url}${query === "" ? "" : `?${query}`}`;
}

/** The ApiError for a rejected fetch or body read, told apart by which signal fired. */
function failureFromRejection(source: AbortSource | null, request: string): ApiError {
  switch (source) {
    case "timeout":
      return new ApiError({ kind: "timeout", message: `Request timed out (${request})` });
    case "caller":
      return new ApiError({ kind: "aborted", message: `Request was cancelled (${request})` });
    case null:
      return new ApiError({ kind: "network", message: `Network request failed (${request})` });
  }
}

/** Parses a body as JSON, or returns undefined for an empty or non-JSON body. */
function parseJson(text: string): unknown {
  if (text === "") {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Binary content is valid only on an operation and status that declare it. */
function isImageDownload(config: RequestConfig, response: Response): boolean {
  if (config.responseType !== "blob" || response.status !== 200) {
    return false;
  }
  const mime = response.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  return mime !== undefined && IMAGE_TYPES.has(mime);
}

/**
 * The single HTTP exit of the frontend. Resolves to `{ data, meta }` for a
 * success envelope, a Blob for an image download, or undefined for a 204. Every failure is thrown as an
 * ApiError. Nothing is retried, except the refresh-and-resend on `401
 * AUTH_REQUIRED` (at most two refreshes and two resends, design D7).
 *
 * @param config The request Orval generated.
 * @param options Per-call options such as a longer timeout.
 */
export function apiFetch<T>(
  config: RequestConfig,
  options?: ApiFetchOptions,
): Promise<ApiResponse<T>> {
  const write = WRITE_METHODS.has(config.method);
  const csrf = write ? readCsrfCookie(document.cookie) : null;
  const send = (resend: boolean) => {
    if (
      config.signal?.aborted ||
      (resend && write && (csrf === null || csrf !== readCsrfCookie(document.cookie)))
    ) {
      return Promise.reject(failureFromRejection("caller", `${config.method} ${config.url}`));
    }
    return sendOnce<T>(config, options, csrf);
  };
  if (options?.skipSessionRefresh === true) {
    return send(false);
  }
  return sendWithSessionRefresh(send);
}

/** Sends one request and converts the response, without any refresh or resend. */
async function sendOnce<T>(
  config: RequestConfig,
  options: ApiFetchOptions | undefined,
  csrf: string | null,
): Promise<ApiResponse<T>> {
  const { baseUrl, defaultTimeoutMs } = readApiConfig();
  const request = `${config.method} ${config.url}`;

  const headers = buildHeaders(config, csrf);

  const composed = composeSignals(config.signal, options?.timeoutMs ?? defaultTimeoutMs);
  try {
    let response: Response;
    let text: string;
    try {
      response = await fetch(buildRequestUrl(baseUrl, config.url, config.params), {
        method: config.method,
        headers,
        credentials: "include",
        body: config.data instanceof FormData ? config.data : JSON.stringify(config.data),
        signal: composed.signal,
      });
      if (response.status === 204) {
        // A 204 endpoint is generated with a body-less T.
        return undefined as ApiResponse<T>;
      }
      if (isImageDownload(config, response)) {
        // Await here so cancellation and timeout during the read are normalized below.
        return (await response.blob()) as ApiResponse<T>;
      }
      text = await response.text();
    } catch {
      // The native error is dropped on purpose: its message never reaches callers.
      throw failureFromRejection(composed.reason(), request);
    }

    const body = parseJson(text);
    if (response.ok && config.responseType !== "blob" && isSuccessEnvelope(body)) {
      // The payload inside data is trusted to the generated types (api-contract §外層的判定規則).
      return {
        data: body.data,
        meta: { traceId: body.traceId, timestamp: body.timestamp },
      } as ApiResponse<T>;
    }
    if (!response.ok && isErrorEnvelope(body)) {
      throw new ApiError({
        kind: "http",
        status: response.status,
        code: body.code,
        message: body.message,
        traceId: body.traceId,
        timestamp: body.timestamp,
        // A 422 and a 400 application-rule error may name items (api-envelope delta).
        fieldErrors:
          response.status === 422 || response.status === 400 ? (body.errors ?? null) : null,
      });
    }
    throw new ApiError({
      kind: "invalidResponse",
      status: response.status,
      traceId: response.headers.get("X-Correlation-ID"),
      message: `Unexpected response format (${request}, status ${String(response.status)})`,
    });
  } finally {
    composed.cleanup();
  }
}
