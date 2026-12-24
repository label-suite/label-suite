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

import { ApiError, isApiError } from "./api-error";
import { readApiConfig } from "./config";
import { readCsrfCookie } from "./csrf-cookie";
import { isErrorEnvelope, isSuccessEnvelope } from "./envelope";
import { isAuthRequired, isRefreshConflict, sendWithSessionRefresh } from "./session-refresh";
import { knownSession, mayHandOver, sessionReplaced, stillSameAccount } from "./session-watch";

export { readCsrfCookie };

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
  /**
   * Send the request even when the browser has another session than the one
   * asked about. Only the question who is signed in sets it (session-watch.ts).
   */
  skipSessionWatch?: boolean;
  /**
   * Called as the request goes out. A request held back for another account
   * never calls it, so a caller can tell what was sent from what was not.
   */
  onSent?: () => void;
  /** Hears every failure of a sent request, also one its caller is not told of (another account). */
  onFailed?: (error: unknown) => void;
  /**
   * The media types a binary operation takes, in lower case and without
   * parameters. Every caller names its own; any other type is an invalid
   * response, and without a name nothing is taken.
   */
  fileTypes?: readonly string[];
  /**
   * Ask only whether a PDF may be read: a `200` with that type stops the
   * request at its headers and resolves to undefined, and is neither a
   * cancellation nor a timeout. A refusal is the usual ApiError.
   */
  headersOnly?: boolean;
}

/** The one type a request may stop at the headers of. */
const PDF_TYPE = "application/pdf";

/** Methods that change state and so carry the CSRF header. */
const WRITE_METHODS: ReadonlySet<RequestConfig["method"]> = new Set([
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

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
function isFileOf(
  types: readonly string[],
  { responseType }: RequestConfig,
  response: Response,
): boolean {
  if (responseType !== "blob" || response.status !== 200) {
    return false;
  }
  const mime = response.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  return mime !== undefined && types.includes(mime);
}

/** The renewal's two refusals that say why the sign-in ended. */
const SESSION_END_CODES: ReadonlySet<string | null> = new Set([
  "ACCOUNT_SESSION_EXPIRED",
  "ACCOUNT_SESSION_INVALID",
]);

/**
 * True for a failure that may mean the sign-in is over: what is left of a `401`
 * after the renewal, or a renewal that kept conflicting. A refused sign-in
 * (`ACCOUNT_INVALID_CREDENTIALS`) says nothing about who is signed in.
 */
function endsSignIn(error: unknown): boolean {
  return (
    isAuthRequired(error) ||
    isRefreshConflict(error) ||
    (isApiError(error) && error.status === 401 && SESSION_END_CODES.has(error.code))
  );
}

/**
 * The single HTTP exit of the frontend. Resolves to `{ data, meta }` for a
 * success envelope, a Blob for a file of a type the caller declared, or undefined
 * for a 204 and for a PDF asked for its headers only. Every failure is thrown as an
 * ApiError. Nothing is retried, except the refresh-and-resend on `401
 * AUTH_REQUIRED` (at most two refreshes and two resends, design D7).
 *
 * When another tab of the browser signed in meanwhile, who it is is asked
 * first: the request goes out for the same account only, and is cancelled for
 * another one, so nothing is ever read or written in the wrong name. An answer
 * that arrives after such a sign-in is handed over for the same account only.
 *
 * A failure that may mean the sign-in is over is handed over only after asking
 * who is signed in (session-expired design D1, D3). When it is over, the page
 * that waits is gone by then; when it is not, or nobody answers, the page gets
 * the failure as it is.
 *
 * @param config The request Orval generated.
 * @param options Per-call options such as a longer timeout.
 */
export function apiFetch<T>(
  config: RequestConfig,
  options?: ApiFetchOptions,
): Promise<ApiResponse<T>> {
  if (options?.skipSessionWatch === true || options?.skipSessionRefresh === true) {
    return startFetch<T>(config, options);
  }
  /** Goes on for the same account only; resolved at once while the session is the one known. */
  const checked = async <R>(next: () => Promise<R> | R): Promise<R> => {
    if (!sessionReplaced() || (await stillSameAccount())) return next();
    throw failureFromRejection("caller", `${config.method} ${config.url}`);
  };
  /** The session known as the request goes out; null while nobody is signed in. */
  let asked: string | null = null;
  /** The refusal a write was not sent again for, because its session had gone. */
  let stoppedBy: unknown = null;
  const start = () => {
    asked = knownSession();
    return startFetch<T>(config, options, (refusal) => (stoppedBy = refusal));
  };
  const answer = sessionReplaced() ? checked(start) : start();
  return answer.then(
    (value) => checked(() => value),
    async (error: unknown) => {
      options?.onFailed?.(error);
      const failure = asked === null ? error : (stoppedBy ?? error);
      if (endsSignIn(failure) && !sessionReplaced()) {
        if (await mayHandOver(asked)) throw failure;
        throw failureFromRejection("caller", `${config.method} ${config.url}`);
      }
      return checked(() => {
        throw failure;
      });
    },
  );
}

/**
 * Sends the request with the session of now, through the refresh flow. A write
 * whose session went before it could be sent again is cancelled, and
 * `onStopped` hears the refusal it would have been sent again for.
 */
function startFetch<T>(
  config: RequestConfig,
  options: ApiFetchOptions | undefined,
  onStopped?: (refusal: unknown) => void,
): Promise<ApiResponse<T>> {
  const write = WRITE_METHODS.has(config.method);
  const csrf = write ? readCsrfCookie(document.cookie) : null;
  let refusal: unknown = null;
  const send = (resend: boolean) => {
    const givenUp = config.signal?.aborted === true;
    const stopped = resend && write && (csrf === null || csrf !== readCsrfCookie(document.cookie));
    if (stopped && !givenUp) onStopped?.(refusal);
    if (givenUp || stopped) {
      return Promise.reject(failureFromRejection("caller", `${config.method} ${config.url}`));
    }
    options?.onSent?.();
    return sendOnce<T>(config, options, csrf).catch((error: unknown) => {
      refusal = error;
      throw error;
    });
  };
  if (options?.skipSessionRefresh === true) {
    return send(false);
  }
  return sendWithSessionRefresh(send);
}

/**
 * Reads what a response holds: `whole` when that is the caller's answer as it
 * is, else the text that is still to be judged as an envelope.
 *
 * @param stop Ends the request without its content.
 */
async function receive(
  config: RequestConfig,
  options: ApiFetchOptions | undefined,
  response: Response,
  stop: () => void,
): Promise<{ whole: Blob | undefined } | { text: string }> {
  if (response.status === 204) {
    // A 204 endpoint is generated with a body-less T.
    return { whole: undefined };
  }
  if (options?.headersOnly === true && isFileOf([PDF_TYPE], config, response)) {
    stop();
    return { whole: undefined };
  }
  if (isFileOf(options?.fileTypes ?? [], config, response)) {
    return { whole: await response.blob() };
  }
  return { text: await response.text() };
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
      // Await here so cancellation and timeout during the read are normalized below.
      const received = await receive(config, options, response, composed.stop);
      if ("whole" in received) {
        return received.whole as ApiResponse<T>;
      }
      text = received.text;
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
