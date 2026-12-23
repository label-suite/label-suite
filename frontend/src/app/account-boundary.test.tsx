/**
 * The previous account's pages go in the same turn as the change is known
 * (dataset-classify design D17), before their cancelled requests answer. React
 * would otherwise take them down with its next drawing, so the tests' own
 * flushing is turned off here.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import { SAMPLE_ADMIN, SPEC_MEMBER } from "@/test/session-fixtures";

import { AccountBoundary } from "./account-boundary";
import { leavePages } from "./account-change";
import { createQueryClient } from "./query-client";

const gone = vi.fn();

function Page() {
  useEffect(() => gone, []);
  return <p>頁面</p>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  gone.mockReset();
});

describe("AccountBoundary", () => {
  it("takes the page down at once, and draws a new one for the other account", () => {
    const client = createQueryClient();
    const key = getGetCurrentSessionQueryKey();
    client.setQueryData(key, { kind: "signedIn", user: SPEC_MEMBER });
    render(
      <QueryClientProvider client={client}>
        <AccountBoundary>
          <Page />
        </AccountBoundary>
      </QueryClientProvider>,
    );

    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    leavePages();

    expect(screen.queryByText("頁面")).toBeNull();
    expect(gone).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();

    act(() => {
      client.setQueryData(key, { kind: "signedIn", user: SAMPLE_ADMIN });
    });
    return screen.findByText("頁面");
  });
});
