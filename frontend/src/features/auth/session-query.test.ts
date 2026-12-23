/**
 * Dropping what the cache holds of an account (login-auth-guard design D7):
 * its session ends first, so nothing started in it can write afterwards.
 */
import type { QueryClient } from "@tanstack/react-query";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { sessionSignal } from "@/lib/session-signal";
import { server } from "@/test/msw-server";
import { heldVariables } from "@/test/mutation-variables";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SAMPLE_MEMBER,
  SESSION_REFRESH_URL,
  accountErrorResponse,
  signedInHandler,
} from "@/test/session-fixtures";

import { markSignedOut, reloadSessionState, sessionQueryKey } from "./session-query";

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
  });

  it("a check that finds the same account drops nothing and ends nothing", async () => {
    const { client, session, endedAtDrop } = setup();
    server.use(signedInHandler(SAMPLE_MEMBER));

    await reloadSessionState(client);

    expect(endedAtDrop).toEqual([]);
    expect(client.getQueryData(READ)).toBe("sample");
    expect(session.aborted).toBe(false);
  });
});
