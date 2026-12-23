/**
 * Noticing another session of the browser at the HTTP boundary (dataset-classify
 * design D17; spec frontend-api-client 「登入狀態換了就先問是誰」). The CSRF
 * cookie's value stands for the session, as the backend makes it.
 */
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  SESSION_REFRESH_URL,
  accountErrorResponse,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { apiFetch } from "./mutator";
import { forgetSessionEnd } from "./session-end";
import { REFRESH_CONFLICT_WAIT_MS } from "./session-refresh";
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
    let reply: (same: boolean) => void = () => undefined;
    if (slow === "the question") ask.mockReturnValue(new Promise((resolve) => (reply = resolve)));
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
    // The question itself goes on; answered, it is out of the next one's way.
    reply(true);
  });
});

describe.each(["GET", "POST"] as const)("a %s that stays refused after the renewal", (method) => {
  const WRITE = method === "POST";
  let requests = 0;
  let renewals = 0;
  let renewal: () => Response;

  const send = () => apiFetch<{ data: unknown }>({ url: URL, method });
  const refused = () => accountErrorResponse("AUTH_REQUIRED", 401);
  /** The question answers that `value` is signed in now, or nobody. */
  const answers = (value: string | null) => {
    ask.mockImplementation(() => {
      rememberSession(value);
      return Promise.resolve(value === "one");
    });
  };

  beforeEach(() => {
    requests = 0;
    renewals = 0;
    answer = refused;
    renewal = refused;
    server.use(
      http[WRITE ? "post" : "get"](TEST_API_BASE_URL + URL, () => {
        requests += 1;
        return answer();
      }),
      http.post(SESSION_REFRESH_URL, () => {
        renewals += 1;
        return renewal();
      }),
    );
    answers("one");
  });

  afterEach(() => {
    forgetSessionEnd();
  });

  it.each<[string, () => Response, object, number]>([
    ["the renewal has nothing to renew", refused, { status: 401, code: "AUTH_REQUIRED" }, 1],
    [
      "the sign-in timed out",
      () => accountErrorResponse("ACCOUNT_SESSION_EXPIRED", 401),
      { status: 401, code: "ACCOUNT_SESSION_EXPIRED" },
      1,
    ],
    [
      "the sign-in was revoked",
      () => accountErrorResponse("ACCOUNT_SESSION_INVALID", 401),
      { status: 401, code: "ACCOUNT_SESSION_INVALID" },
      1,
    ],
    [
      "the renewed sign-in is refused too",
      () => sessionCreatedResponse(),
      { status: 401, code: "AUTH_REQUIRED" },
      2,
    ],
  ])("asks once and hands over the failure: %s", async (_, reply, failure, sends) => {
    renewal = reply;

    await expect(send()).rejects.toMatchObject(failure);

    expect(ask).toHaveBeenCalledTimes(1);
    expect(requests).toBe(sends);
    expect(renewals).toBe(1);
  });

  it("asks once when the renewal conflicts to the end", async () => {
    renewal = () => accountErrorResponse("ACCOUNT_REFRESH_CONFLICT", 409);

    await expect(send()).rejects.toMatchObject({ status: 409, code: "ACCOUNT_REFRESH_CONFLICT" });

    expect(ask).toHaveBeenCalledTimes(1);
    expect([requests, renewals]).toEqual([2, 2]);
  });

  it("asks once for three that fail together", async () => {
    const failures = await Promise.allSettled([send(), send(), send()]);

    expect(failures.map(({ status }) => status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(ask).toHaveBeenCalledTimes(1);
    expect([requests, renewals]).toEqual([3, 1]);
  });

  it("asks no more once the sign-in is known to be over, and fails after the screen is drawn", async () => {
    answers(null);
    const events: string[] = [];
    redrawn.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      events.push("drawn");
    });
    const failing = () => send().catch(() => events.push("failed"));

    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let calls = 0;
    const later = apiFetch<{ data: unknown }>({ url: "/api/v1/later", method: "GET" });
    server.use(
      http.get(`${TEST_API_BASE_URL}/api/v1/later`, async () => {
        calls += 1;
        await held;
        return refused();
      }),
    );
    const laterFailed = later.catch(() => events.push("later failed"));
    await failing();
    release();
    await laterFailed;

    expect(events).toEqual(["drawn", "failed", "drawn", "later failed"]);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(calls).toBe(1);
  });

  it("is cancelled when another account is signed in now", async () => {
    answers("two");

    await expect(send()).rejects.toMatchObject({ kind: "aborted" });
  });

  it("asks nothing for a request of an earlier session", async () => {
    answer = () => {
      // Signed in again while the answer was on its way.
      rememberSession("two");
      cookie = "__Host-ls_csrf=two";
      return refused();
    };

    await expect(send()).rejects.toMatchObject({ kind: "http", status: 401 });

    expect(ask).not.toHaveBeenCalled();
  });

  it.each<[string, () => Response, object]>([
    ["403", () => accountErrorResponse("CSRF_FAILED", 403), { status: 403, code: "CSRF_FAILED" }],
    ["404", () => accountErrorResponse("ACCOUNT_LINK_UNUSABLE", 404), { status: 404 }],
    ["503", () => accountErrorResponse("ACCOUNT_GOOGLE_UNAVAILABLE", 503), { status: 503 }],
    ["a lost connection", () => HttpResponse.error(), { kind: "network" }],
    [
      "a wrong password",
      () => accountErrorResponse("ACCOUNT_INVALID_CREDENTIALS", 401),
      { status: 401 },
    ],
  ])("asks nothing after %s", async (_, reply, failure) => {
    answer = reply;

    await expect(send()).rejects.toMatchObject(failure);

    expect(ask).not.toHaveBeenCalled();
    expect(requests).toBe(1);
  });
});

describe("a write whose session cookie is gone before it is sent again", () => {
  const conflict = () => accountErrorResponse("ACCOUNT_REFRESH_CONFLICT", 409);

  beforeEach(() => {
    answer = () => accountErrorResponse("AUTH_REQUIRED", 401);
    server.use(http.post(SESSION_REFRESH_URL, conflict));
  });

  it("is not sent again, asks once and fails with the refusal", async () => {
    ask.mockImplementation(() => {
      rememberSession(null);
      return Promise.resolve(false);
    });
    setTimeout(() => (cookie = ""), REFRESH_CONFLICT_WAIT_MS / 2);

    await expect(request()).rejects.toMatchObject({ status: 401, code: "AUTH_REQUIRED" });

    expect(sent).toEqual(["one"]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the same person signed in again: the refusal", "two", true, { status: 401 }],
    ["another account: a cancel", "two", false, { kind: "aborted" }],
  ])("replaced by a new one, %s", async (_, value, same, failure) => {
    ask.mockImplementation(() => {
      rememberSession(value);
      return Promise.resolve(same);
    });
    setTimeout(() => (cookie = `__Host-ls_csrf=${value}`), REFRESH_CONFLICT_WAIT_MS / 2);

    await expect(request()).rejects.toMatchObject(failure);

    expect(sent).toEqual(["one"]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("stays a cancel, and asks nothing, when the caller gave it up", async () => {
    const giveUp = new AbortController();
    setTimeout(() => {
      giveUp.abort();
    }, REFRESH_CONFLICT_WAIT_MS / 2);

    await expect(
      apiFetch({ url: URL, method: "POST", signal: giveUp.signal }),
    ).rejects.toMatchObject({ kind: "aborted" });

    expect(ask).not.toHaveBeenCalled();
  });
});
