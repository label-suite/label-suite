/**
 * Reading the stored state again after a save's result was lost (dataset-classify
 * ui-design §儲存與建立 第 7 條), once the session it was asked in is over. MSW answers.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { getGetTaskSettingsDetailQueryKey } from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";

import { TASK_ID } from "../../task-detail-fixtures.test-helper";
import {
  REVISION,
  settingsBody,
  settingsData,
  settingsError,
  settingsUrl,
} from "../settings-fixtures.test-helper";
import { useBasicInfoRequests, type SentSave } from "./use-basic-info-requests";

const SENT: SentSave = {
  revision: REVISION,
  fields: {
    name: "新名稱",
    categories: ["classification"],
    inputType: "single_item",
    outputTypes: ["single_label"],
    fieldRoles: { message: "input" },
    listTitle: null,
    threadFields: null,
  },
  sources: null,
};

function requestsWith(client: QueryClient) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useBasicInfoRequests(TASK_ID), { wrapper }).result.current;
}

describe("useBasicInfoRequests", () => {
  it.each([
    ["answered", () => HttpResponse.json(settingsBody(settingsData()))],
    ["refused", () => settingsError(404, "NOT_FOUND")],
  ])("counts a re-read as not read once its session is over (%s)", async (_, answer) => {
    const client = createQueryClient();
    server.use(
      http.get(settingsUrl("task-settings-detail"), () => {
        endSession(client);
        return answer();
      }),
    );

    const found = await requestsWith(client).reread(SENT);

    expect(found).toEqual({ reread: { kind: "unreadable" }, detail: null });
    expect(client.getQueryData(getGetTaskSettingsDetailQueryKey(TASK_ID))).toBeUndefined();
  });
});
