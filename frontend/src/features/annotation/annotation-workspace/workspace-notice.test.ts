import { expect, it, vi } from "vitest";

import type { ToastNotice } from "@/components/ui/toast";

import { workspaceNotify } from "./workspace-notice";

it("asks for every notice of the workspace at the top, with all it says", () => {
  const show = vi.fn<(notice: ToastNotice) => void>();
  const notify = workspaceNotify(show);

  notify({ variant: "success", message: "已儲存" });
  notify({ variant: "error", message: "失敗", description: "說明", traceId: "9c1d7e2a" });

  expect(show.mock.calls).toEqual([
    [{ variant: "success", message: "已儲存", placement: "top-center" }],
    [
      {
        variant: "error",
        message: "失敗",
        description: "說明",
        traceId: "9c1d7e2a",
        placement: "top-center",
      },
    ],
  ]);
});
