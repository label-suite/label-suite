/**
 * Dropping what the cache holds of an account (login-auth-guard design D7):
 * its session ends first, so nothing started in it can write afterwards.
 */
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/api-error";
import { apiFetch } from "@/api/mutator";
import { forgetSessionEnd, noteSessionEnd, sessionEndCode } from "@/api/session-end";
import {
  ASK_LIMIT_MS,
  isUnanswered,
  knownSession,
  mayHandOver,
  rememberSession,
  stillSameAccount,
} from "@/api/session-watch";

import { createQueryClient } from "@/app/query-client";
import { clearListFocus, peekListFocus, requestListFocusAt } from "@/lib/list-focus";
import { sessionSignal } from "@/lib/session-signal";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import { heldVariables } from "@/test/mutation-variables";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SAMPLE_MEMBER,
  SESSION_REFRESH_URL,
  accountErrorResponse,
  sessionBody,
  signedInHandler,
  signedOutHandlers,
} from "@/test/session-fixtures";

import {
  clearSessionNotice,
  markSignedOut,
  reloadSessionState,
  removeQueriesOtherThanSession,
  sessionQueryKey,
  watchSession,
  type SessionState,
} from "./session-query";
import { dropTaskInvitation, keepTaskInvitation, keptTaskInvitation } from "./task-invitation";

const READ = ["/api/v1/sample"];

/** A signed-in member with one cached read, noting the session's state as that read is dropped. */
function setup() {
  const client: QueryClient = createQueryClient();
  client.setQueryData(sessionQueryKey, { kind: "signedIn", user: SAMPLE_MEMBER });
  client.setQueryData(READ, "sample");
  const session = sessionSignal(client);
  const endedAtDrop: boolean[] = [];
  client.getQueryCache().subscribe(({ type }) => {
    if (type === "removed") endedAtDrop.push(session.aborted);
  });
  return { client, session, endedAtDrop };
}

describe("dropping the cache of an account", () => {
  const refused = () => accountErrorResponse("AUTH_REQUIRED", 401);

  it.each([
    [
      "signing out",
      (client: QueryClient) => {
        markSignedOut(client);
        return Promise.resolve();
      },
    ],
    [
      "a check that is refused",
      (client: QueryClient) => {
        server.use(http.get(CURRENT_SESSION_URL, refused), http.post(SESSION_REFRESH_URL, refused));
        return reloadSessionState(client);
      },
    ],
    [
      "a check that finds another account",
      (client: QueryClient) => {
        server.use(signedInHandler(SAMPLE_ADMIN));
        return reloadSessionState(client);
      },
    ],
  ])("%s ends the session before anything is dropped", async (_, end) => {
    const { client, session, endedAtDrop } = setup();
    requestListFocusAt("tasks", "row-1", "/tasks", { stay: true });
    // One request still out, as a long upload is; it goes on, only the cache lets go of it.
    let answer: (value: string) => void = () => undefined;
    const sending = client
      .getMutationCache()
      .build(client, { mutationFn: () => new Promise<string>((resolve) => (answer = resolve)) })
      .execute({ file: "sample" });
    await vi.waitFor(() => {
      expect(heldVariables(client)).toHaveLength(1);
    });

    await end(client);

    expect(heldVariables(client)).toEqual([]);
    answer("done");
    await expect(sending).resolves.toBe("done");
    expect(heldVariables(client)).toEqual([]);
    expect(endedAtDrop).toEqual([true]);
    expect(client.getQueryData(READ)).toBeUndefined();
    expect(session.aborted).toBe(true);
    expect(sessionSignal(client).aborted).toBe(false);
    expect(peekListFocus("tasks")).toBeNull();
  });

  it("a check that finds the same account drops nothing and ends nothing", async () => {
    const { client, session, endedAtDrop } = setup();
    requestListFocusAt("tasks", "row-1", "/tasks", { stay: true });
    server.use(signedInHandler(SAMPLE_MEMBER));

    await reloadSessionState(client);

    expect(endedAtDrop).toEqual([]);
    expect(client.getQueryData(READ)).toBe("sample");
    expect(session.aborted).toBe(false);
    expect(peekListFocus("tasks")).toBe("row-1");
    clearListFocus();
  });
});

/** Each test has a session value of its own, as the platform gives them out. */
let cookie = "";
let sessions = 0;
let value = "";
let stopWatching: () => void = () => undefined;

/** A page load signed in as SAMPLE_MEMBER that has already asked once. */
function signedInPage(): QueryClient {
  const { client } = setup();
  sessions += 1;
  value = `session-${String(sessions)}`;
  cookie = `__Host-ls_csrf=${value}`;
  rememberSession(value);
  stopWatching = watchSession(client);
  return client;
}

const EXPIRED = new ApiError({
  kind: "http",
  status: 401,
  code: "ACCOUNT_SESSION_EXPIRED",
  message: "x",
});
const stateOf = (client: QueryClient) => client.getQueryData<SessionState>(sessionQueryKey);
const over = (notice: string | null) => ({ kind: "signedOut", notice, traceId: null });
const down = () => http.get(CURRENT_SESSION_URL, () => HttpResponse.error());

beforeEach(() => {
  vi.spyOn(document, "cookie", "get").mockImplementation(() => cookie);
});

afterEach(() => {
  stopWatching();
  onlineManager.setOnline(true);
  forgetSessionEnd();
  rememberSession(null);
  cookie = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the invitation link this tab still has to handle", () => {
  afterEach(() => {
    dropTaskInvitation();
  });

  it("goes when the person signs out", () => {
    const { client } = setup();
    keepTaskInvitation("abc123", SAMPLE_MEMBER.id);

    markSignedOut(client);

    expect(keptTaskInvitation()).toBeNull();
  });

  it("stays when the cache alone is dropped, as a finished registration does", () => {
    const { client } = setup();
    keepTaskInvitation("abc123");

    removeQueriesOtherThanSession(client);

    expect(keptTaskInvitation()?.token).toBe("abc123");
  });

  it("stays when the sign-in ends by itself", async () => {
    const { client } = setup();
    server.use(...signedOutHandlers());
    keepTaskInvitation("abc123", SAMPLE_MEMBER.id);

    expect((await reloadSessionState(client)).kind).toBe("signedOut");

    expect(keptTaskInvitation()?.token).toBe("abc123");
  });
});

describe("why the sign-in ended", () => {
  it.each([
    ["nobody signed in", signedOutHandlers()],
    ["no answer", [down()]],
  ])("is said from what a request heard first, then forgotten (%s)", async (_, answers) => {
    const client = signedInPage();
    noteSessionEnd(value, EXPIRED);
    server.use(...answers);

    // The page asks a second time before the sign-in page is up.
    await reloadSessionState(client);
    expect(await reloadSessionState(client)).toEqual(over("sessionExpired"));

    clearSessionNotice(client);
    expect(stateOf(client)).toEqual(over(null));
    server.use(...signedOutHandlers());
    expect(await reloadSessionState(client)).toEqual(over(null));
  });

  it("is forgotten by every opening of the sign-in page, also one without a sentence", () => {
    const client = signedInPage();
    noteSessionEnd(value, EXPIRED);

    clearSessionNotice(client);

    expect(sessionEndCode()).toBeNull();
  });

  it.each([
    ["the same account", SAMPLE_MEMBER],
    ["another account", SAMPLE_ADMIN],
  ])("is forgotten once %s signs in", async (_, user) => {
    const client = signedInPage();
    noteSessionEnd(value, EXPIRED);
    server.use(signedInHandler(user));

    await reloadSessionState(client);

    expect(sessionEndCode()).toBeNull();
  });

  it("is not said to the person who signed in elsewhere before the refusal arrived", async () => {
    const client = signedInPage();
    let refuse: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (refuse = resolve));
    const reached = vi.fn();
    server.use(
      http.get(`${TEST_API_BASE_URL}/api/v1/sample`, () =>
        accountErrorResponse("AUTH_REQUIRED", 401),
      ),
      http.post(SESSION_REFRESH_URL, async () => {
        reached();
        await held;
        return accountErrorResponse("ACCOUNT_SESSION_EXPIRED", 401);
      }),
      http.get(CURRENT_SESSION_URL, () => accountErrorResponse("ACCOUNT_GOOGLE_UNAVAILABLE", 503)),
    );
    const read = apiFetch({ url: "/api/v1/sample", method: "GET" }).catch(() => undefined);
    await vi.waitFor(() => {
      expect(reached).toHaveBeenCalledTimes(1);
    });
    // Only the cookie changes: this page has not heard of the other sign-in.
    cookie = "__Host-ls_csrf=somebody-else";
    refuse();
    await read;

    expect(sessionEndCode()).toBeNull();
    expect(await reloadSessionState(client)).toMatchObject({ notice: "unavailable" });
  });

  it("outlives an answer that was on its way when it became known", async () => {
    const client = signedInPage();
    server.use(
      http.get(CURRENT_SESSION_URL, () => {
        noteSessionEnd(value, EXPIRED);
        return HttpResponse.json(sessionBody(SAMPLE_MEMBER));
      }),
    );
    await reloadSessionState(client);
    server.use(...signedOutHandlers());

    expect(await reloadSessionState(client)).toEqual(over("sessionExpired"));
  });

  it("is not kept after signing out", async () => {
    const client = signedInPage();
    noteSessionEnd(value, EXPIRED);

    markSignedOut(client);

    expect(sessionEndCode()).toBeNull();
    server.use(...signedOutHandlers());
    expect(await reloadSessionState(client)).toEqual(over(null));
  });
});

describe("asking again because a request failed", () => {
  it("leaves the sign-in alone without an answer, until there is one", async () => {
    const client = signedInPage();
    const before = stateOf(client);
    const session = sessionSignal(client);
    server.use(down());

    await expect(mayHandOver(value)).resolves.toBe(true);
    // The page's own check and the next page's find out no more than that.
    expect(await reloadSessionState(client)).toEqual(before);

    expect(stateOf(client)).toEqual(before);
    expect(client.getQueryData(READ)).toBe("sample");
    expect(session.aborted).toBe(false);
    expect(knownSession()).toBe(value);
    expect(isUnanswered()).toBe(true);

    // Answered once, a check without an answer is an ordinary one again.
    server.use(signedInHandler(SAMPLE_MEMBER));
    await reloadSessionState(client);
    server.use(down());
    expect(await reloadSessionState(client)).toEqual(over("unavailable"));
  });

  it("does not go on as the person before when the browser has another session", async () => {
    const client = signedInPage();
    server.use(down());
    await mayHandOver(value);
    cookie = "__Host-ls_csrf=somebody-else";

    expect(await reloadSessionState(client)).toEqual(over("unavailable"));
    expect(client.getQueryData(READ)).toBeUndefined();
  });

  it("follows the answer that nobody is signed in", async () => {
    const client = signedInPage();
    server.use(...signedOutHandlers());

    await expect(mayHandOver(value)).resolves.toBe(true);

    expect(stateOf(client)).toEqual(over(null));
  });

  it("does not wait for the connection longer than the limit, and follows the answer then", async () => {
    vi.useFakeTimers();
    const client = signedInPage();
    client.mount();
    const before = stateOf(client);
    server.use(...signedOutHandlers());
    onlineManager.setOnline(false);
    let handedOver = false;
    void mayHandOver(value).then(() => (handedOver = true));

    await vi.advanceTimersByTimeAsync(ASK_LIMIT_MS - 1);
    expect(handedOver).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(handedOver).toBe(true);
    expect(stateOf(client)).toEqual(before);

    vi.useRealTimers();
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(stateOf(client)).toEqual(over(null));
    });
    client.unmount();
  });
});

describe("a question that was cancelled", () => {
  /** Holds the first question back; the ones after it get `next`. */
  function cancelled(client: QueryClient, next: () => Response): () => Promise<void> {
    let asked = 0;
    server.use(
      http.get(CURRENT_SESSION_URL, () => {
        asked += 1;
        return asked === 1 ? new Promise<never>(() => undefined) : next();
      }),
    );
    return async () => {
      await vi.waitFor(() => {
        expect(asked).toBe(1);
      });
      await client.cancelQueries({ queryKey: sessionQueryKey });
    };
  }

  it("is no proof that the same person is signed in once the browser has another session", async () => {
    const client = signedInPage();
    const cancel = cancelled(client, () => HttpResponse.error());
    const same = stillSameAccount();
    cookie = "__Host-ls_csrf=somebody-else";

    await cancel();

    await expect(same).resolves.toBe(false);
  });

  it("waits for the one that took its place", async () => {
    const client = signedInPage();
    cancelled(client, () => accountErrorResponse("AUTH_REQUIRED", 401));
    server.use(...signedOutHandlers().slice(1));
    let stateThen: SessionState | undefined;
    const handedOver = mayHandOver(value).then(() => (stateThen = stateOf(client)));
    await new Promise((resolve) => setTimeout(resolve, 20));

    await reloadSessionState(client);
    await handedOver;

    expect(stateThen).toEqual(over(null));
  });
});
