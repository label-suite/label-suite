/**
 * Noticing another session of the browser at the HTTP boundary (dataset-classify
 * design D17; spec frontend-api-client 「登入狀態換了就先問是誰」). The CSRF
 * cookie's value stands for the session, as the backend makes it.
 */
import { http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import { accountErrorResponse, sessionCreatedResponse } from "@/test/session-fixtures";

import { apiFetch } from "./mutator";
import { currentSessionValue, rememberSession, watchSessionWith } from "./session-watch";

const URL = "/api/v1/samples";

let cookie = "";
let stop: () => void = () => undefined;
const ask = vi.fn<() => Promise<boolean>>();
/** The CSRF header of every request that reached the platform. */
let sent: (string | null)[] = [];
let answer: () => Response | Promise<Response>;

const request = (options = {}) =>
  apiFetch<{ data: unknown }>({ url: URL, method: "POST" }, options);

beforeEach(() => {
  cookie = "__Host-ls_csrf=one";
  vi.spyOn(document, "cookie", "get").mockImplementation(() => cookie);
  rememberSession(currentSessionValue());
  ask.mockReset().mockResolvedValue(true);
  stop = watchSessionWith(ask);
  sent = [];
  answer = () => sessionCreatedResponse();
  server.use(
    http.post(`${TEST_API_BASE_URL}${URL}`, ({ request: { headers } }) => {
      sent.push(headers.get("X-CSRF-Token"));
      return answer();
    }),
  );
});

afterEach(() => {
  stop();
  rememberSession(null);
  vi.restoreAllMocks();
});

describe("before a request", () => {
  it("asks nothing while the session is the one known, or after signing out", async () => {
    await request();
    rememberSession(null);
    cookie = "__Host-ls_csrf=two";
    await request();
    rememberSession("one");
    cookie = "";
    await request();

    expect(ask).not.toHaveBeenCalled();
    expect(sent).toEqual(["one", "two", null]);
  });

  it("goes out with the new session for the same account, asked once for all waiting", async () => {
    cookie = "__Host-ls_csrf=two";
    ask.mockImplementation(() => {
      rememberSession("two");
      return Promise.resolve(true);
    });

    await Promise.all([request(), request()]);

    expect(ask).toHaveBeenCalledTimes(1);
    expect(sent).toEqual(["two", "two"]);
  });

  it.each([
    ["another account", () => Promise.resolve(false)],
    ["a question that failed", () => Promise.reject(new Error("offline"))],
  ])("is not sent for %s", async (_, reply) => {
    cookie = "__Host-ls_csrf=two";
    ask.mockImplementation(reply);
    const onSent = vi.fn();

    await expect(request({ onSent })).rejects.toMatchObject({ kind: "aborted" });

    expect(sent).toEqual([]);
    expect(onSent).not.toHaveBeenCalled();
  });

  it("lets the question itself through", async () => {
    cookie = "__Host-ls_csrf=two";

    await request({ skipSessionWatch: true });

    expect(ask).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
  });
});

describe("an answer after somebody signed in elsewhere", () => {
  const answers = [
    ["a success", () => sessionCreatedResponse()],
    ["a refusal", () => accountErrorResponse("AUTH_REQUIRED", 403)],
  ] as const;

  it.each(answers)("is not handed over for another account (%s)", async (_, reply) => {
    ask.mockResolvedValue(false);
    answer = () => {
      cookie = "__Host-ls_csrf=two";
      return reply();
    };
    const onFailed = vi.fn();
    const onSent = vi.fn();

    await expect(request({ onSent, onFailed })).rejects.toMatchObject({ kind: "aborted" });

    expect(onSent).toHaveBeenCalledTimes(1);
    expect(onFailed).toHaveBeenCalledTimes(reply().ok ? 0 : 1);
  });

  it("is handed over unchanged for the same account", async () => {
    answer = () => {
      cookie = "__Host-ls_csrf=two";
      return accountErrorResponse("AUTH_REQUIRED", 403);
    };

    await expect(request()).rejects.toMatchObject({ kind: "http", status: 403 });
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
