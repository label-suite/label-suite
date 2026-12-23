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
import {
  ASK_LIMIT_MS,
  currentSessionValue,
  isLeaving,
  isUnanswered,
  knownSession,
  leaveSession,
  mayHandOver,
  rememberSession,
  sessionStands,
  watchSessionWith,
} from "./session-watch";

const URL = "/api/v1/samples";

let cookie = "";
let stop: () => void = () => undefined;
const ask = vi.fn<() => Promise<boolean>>();
/** Resolves once the screen shows what the session is now. */
const redrawn = vi.fn<() => Promise<void>>();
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
  redrawn.mockReset().mockResolvedValue(undefined);
  stop = watchSessionWith(ask, redrawn);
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
  vi.useRealTimers();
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

describe("the session a request was sent in", () => {
  it("stands while it is the one known and nobody is leaving it", () => {
    expect(knownSession()).toBe("one");
    expect(sessionStands("one")).toBe(true);
    expect(sessionStands(null)).toBe(false);
    expect(sessionStands("earlier")).toBe(false);

    rememberSession(null);
    expect(sessionStands("one")).toBe(false);
    expect(sessionStands(null)).toBe(false);
  });

  it("is being left from the press of the sign-out button on, also once it is over", () => {
    rememberSession("leaving");
    expect(isLeaving("leaving")).toBe(false);

    leaveSession();
    expect(sessionStands("leaving")).toBe(false);
    rememberSession(null);
    leaveSession();
    expect(isLeaving("leaving")).toBe(true);

    // The next sign-in has a value of its own.
    rememberSession("next");
    expect(isLeaving("next")).toBe(false);
    expect(isLeaving(null)).toBe(false);
    expect(sessionStands("next")).toBe(true);
  });
});

describe("before a failure is handed over", () => {
  /** Whether the promise has settled by now. */
  async function settled(promise: Promise<unknown>): Promise<boolean> {
    let done = false;
    void promise.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    return done;
  }

  it("asks nothing for a request of nobody or of an earlier session", async () => {
    await expect(mayHandOver(null)).resolves.toBe(true);
    await expect(mayHandOver("earlier")).resolves.toBe(true);

    expect(ask).not.toHaveBeenCalled();
    expect(redrawn).not.toHaveBeenCalled();
    expect(isUnanswered()).toBe(false);
  });

  it("hands it over while the same account is signed in", async () => {
    ask.mockImplementation(() => {
      rememberSession("one");
      return Promise.resolve(true);
    });

    await expect(mayHandOver("one")).resolves.toBe(true);

    expect(ask).toHaveBeenCalledTimes(1);
    expect(redrawn).not.toHaveBeenCalled();
    expect(isUnanswered()).toBe(false);
  });

  it("waits for the screen once the session is over, whoever found out", async () => {
    vi.useFakeTimers();
    let draw: () => void = () => undefined;
    redrawn.mockImplementation(() => new Promise((resolve) => (draw = resolve)));
    ask.mockImplementation(() => {
      rememberSession(null);
      return Promise.resolve(false);
    });

    const first = mayHandOver("one");
    expect(await settled(first)).toBe(false);
    draw();
    await expect(first).resolves.toBe(true);

    const second = mayHandOver("one");
    expect(await settled(second)).toBe(false);
    draw();
    await expect(second).resolves.toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("does not hand it over to another account", async () => {
    ask.mockImplementation(() => {
      rememberSession("two");
      return Promise.resolve(false);
    });

    await expect(mayHandOver("one")).resolves.toBe(false);
  });

  it.each([
    ["not answered", () => Promise.resolve(true)],
    ["cancelled", () => Promise.resolve(false)],
    ["failed", () => Promise.reject(new Error("offline"))],
  ])("hands it over when the question was %s, and remembers that", async (_, reply) => {
    ask.mockImplementation(reply);

    await expect(mayHandOver("one")).resolves.toBe(true);

    expect(knownSession()).toBe("one");
    expect(isUnanswered()).toBe(true);
    rememberSession("one");
    expect(isUnanswered()).toBe(false);
  });

  it.each(["the question", "the screen"])("waits for %s 15 seconds at most", async (slow) => {
    vi.useFakeTimers();
    if (slow === "the question") ask.mockReturnValue(new Promise(() => undefined));
    else {
      rememberSession(null);
      redrawn.mockReturnValue(new Promise(() => undefined));
    }

    const waiting = mayHandOver("one");
    await vi.advanceTimersByTimeAsync(ASK_LIMIT_MS - 1);
    expect(await settled(waiting)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(waiting).resolves.toBe(true);
    expect(ASK_LIMIT_MS).toBe(15_000);
  });
});
