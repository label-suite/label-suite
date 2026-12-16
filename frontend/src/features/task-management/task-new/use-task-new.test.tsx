/**
 * The page's model (design D4; clarification Q6): step three's content and
 * condition, and the account the creation expects, remembered once.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { getCreateAttempt } from "./create/create-attempt-store";
import { resetTaskNewDraft } from "./task-new-draft-store";
import { optionsHandler } from "./task-new-fixtures.test-helper";
import { useTaskNew } from "./use-task-new";

function Wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={createQueryClient()}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  resetTaskNewDraft();
  server.use(optionsHandler());
});

describe("useTaskNew", () => {
  it("remembers the first signed-in account as the one the creation expects", async () => {
    const { result, rerender } = renderHook(({ account }) => useTaskNew(account), {
      wrapper: Wrapper,
      initialProps: { account: "account-a" },
    });
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    rerender({ account: "account-b" });

    expect(getCreateAttempt().expectedAccountId).toBe("account-a");
  });

  it("gives step three's content and its condition", async () => {
    const { result } = renderHook(() => useTaskNew(), { wrapper: Wrapper });
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    expect(result.current.startup.isolationEnabled).toBe(true);
    expect(result.current.stepThree).toEqual({ result: "blank", total: 0, max: -1 });
    expect(getCreateAttempt().expectedAccountId).toBeNull();
  });
});
