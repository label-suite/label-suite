/**
 * The previous account's pages go in the same turn as the change is known
 * (dataset-classify design D17), before their cancelled requests answer. React
 * would otherwise take them down with its next drawing, so the tests' own
 * flushing is turned off here.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import type { SessionUserData } from "@/api/generated/label-suite.schemas";
import { SAMPLE_ADMIN, SPEC_MEMBER } from "@/test/session-fixtures";

import { AccountBoundary } from "./account-boundary";
import { leavePages } from "./account-change";
import { createQueryClient } from "./query-client";

const mounted = vi.fn();
const gone = vi.fn();

function Page() {
  useEffect(() => {
    mounted();
    return gone;
  }, []);
  return <p>頁面</p>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  mounted.mockReset();
  gone.mockReset();
});

const key = getGetCurrentSessionQueryKey();
const signedIn = (user: SessionUserData) => ({ kind: "signedIn", user });

/** The boundary around the page, with `session` as the first answer; undefined for none yet. */
function renderBoundary(session?: unknown): QueryClient {
  const client = createQueryClient();
  if (session !== undefined) client.setQueryData(key, session);
  render(
    <QueryClientProvider client={client}>
      <AccountBoundary>
        <Page />
      </AccountBoundary>
    </QueryClientProvider>,
  );
  return client;
}

/** The next answer about the session, drawn. */
async function answer(client: QueryClient, session: unknown): Promise<void> {
  await act(async () => {
    client.setQueryData(key, session);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("AccountBoundary", () => {
  it("takes the page down at once, and draws a new one for the other account", async () => {
    const client = renderBoundary(signedIn(SPEC_MEMBER));

    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    leavePages();

    expect(screen.queryByText("頁面")).toBeNull();
    expect(gone).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();

    await answer(client, signedIn(SAMPLE_ADMIN));
    expect(screen.getByText("頁面")).toBeInTheDocument();
    expect(mounted).toHaveBeenCalledTimes(2);
  });

  it("starts anew for another account also without having been told before", async () => {
    const client = renderBoundary(signedIn(SPEC_MEMBER));

    await answer(client, signedIn(SAMPLE_ADMIN));

    expect(mounted).toHaveBeenCalledTimes(2);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the first answer", undefined, [signedIn(SPEC_MEMBER)]],
    ["the same account again", signedIn(SPEC_MEMBER), [signedIn({ ...SPEC_MEMBER, name: "新名" })]],
    [
      "nobody and the same account again",
      signedIn(SPEC_MEMBER),
      [{ kind: "signedOut", notice: null, traceId: null }, signedIn(SPEC_MEMBER)],
    ],
  ])("keeps the page mounted for %s", async (_, first, next) => {
    const client = renderBoundary(first);

    for (const session of next) await answer(client, session);

    expect(mounted).toHaveBeenCalledTimes(1);
    expect(gone).not.toHaveBeenCalled();
  });
});
