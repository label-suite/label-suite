/**
 * Reading and saving the settings (task-settings-edit design D11; ui-design
 * §資料來源; api-contract §介面文字的來源; spec frontend-i18n 「設定分頁的儲存錯誤
 * 不顯示後端訊息」, the classifying half). MSW answers.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getGetCurrentSessionQueryKey,
  getGetTaskOverviewQueryKey,
  getGetTaskQueryKey,
  getGetTaskSettingsDetailQueryKey,
} from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";
import {
  SESSION_REFRESH_URL,
  accountErrorResponse,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { draftOverview } from "../overview/overview-fixtures.test-helper";
import { TASK_ID, getTaskHandler, taskData } from "../task-detail-fixtures.test-helper";
import {
  REVISION,
  basicInfoHandler,
  detailHandler,
  impactHandler,
  labelConfigHandler,
  settingsData,
  settingsError,
  settingsOptionsHandler,
  type SettingsAnswer,
} from "./settings-fixtures.test-helper";
import {
  classifySaveError,
  markSectionSwitch,
  useSaveTaskSettings,
  useTaskSettings,
} from "./use-task-settings";

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function renderRead(...answers: SettingsAnswer[]) {
  const detail = detailHandler(...answers);
  const options = settingsOptionsHandler();
  server.use(detail.handler, options.handler);
  const client = createQueryClient();
  const view = renderHook(() => useTaskSettings(TASK_ID), { wrapper: wrapper(client) });
  return { ...view, detail, client };
}

const BASIC_BODY = {
  revision: REVISION,
  name: "新名稱",
  categories: ["classification"],
  inputType: "single_item",
  outputTypes: ["single_label"],
  fieldRoles: { message: "input" as const },
  threadFields: null,
  acknowledgeResets: false,
};

describe("useTaskSettings", () => {
  it("is loading, then ready with the settings and the options", async () => {
    const view = renderRead(settingsData());

    expect(view.result.current.status).toBe("loading");
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });
    expect(view.result.current.detail?.name).toBe(settingsData().name);
    expect(view.result.current.options?.categories.length).toBeGreaterThan(0);
  });

  it.each([
    [500, "INTERNAL_ERROR", "failed"],
    [403, "CSRF_FAILED", "failed"],
    [403, "PERMISSION_DENIED", "accessLoss"],
    [404, "NOT_FOUND", "accessLoss"],
  ])("reads %i %s as %s, asking only once", async (status, code, expected) => {
    const view = renderRead(settingsError(status, code));

    await waitFor(() => {
      expect(view.result.current.status).toBe(expected);
    });
    expect(view.detail.requests()).toHaveLength(1);
  });

  it("reads again on mount after a tab switch, but not after a section switch", async () => {
    const detail = detailHandler(settingsData());
    server.use(detail.handler, settingsOptionsHandler().handler);
    const client = createQueryClient();
    const first = renderHook(() => useTaskSettings(TASK_ID), { wrapper: wrapper(client) });
    await waitFor(() => {
      expect(first.result.current.status).toBe("ready");
    });
    first.unmount();

    markSectionSwitch(TASK_ID);
    const afterSection = renderHook(() => useTaskSettings(TASK_ID), { wrapper: wrapper(client) });
    expect(afterSection.result.current.status).toBe("ready");
    afterSection.unmount();
    expect(detail.requests()).toHaveLength(1);

    const afterTab = renderHook(() => useTaskSettings(TASK_ID), { wrapper: wrapper(client) });
    await waitFor(() => {
      expect(detail.requests()).toHaveLength(2);
    });
    expect(afterTab.result.current.status).toBe("ready");
  });
});

describe("useTaskSettings when reading again fails", () => {
  it("shows the load error instead of the last settings", async () => {
    const detail = detailHandler(settingsData(), settingsError(500, "INTERNAL_ERROR"));
    server.use(detail.handler, settingsOptionsHandler().handler);
    const client = createQueryClient();
    const first = renderHook(() => useTaskSettings(TASK_ID), { wrapper: wrapper(client) });
    await waitFor(() => {
      expect(first.result.current.status).toBe("ready");
    });
    first.unmount();

    const again = renderHook(() => useTaskSettings(TASK_ID), { wrapper: wrapper(client) });

    await waitFor(() => {
      expect(again.result.current.status).toBe("failed");
    });
    expect(detail.requests()).toHaveLength(2);
  });
});

describe("useSaveTaskSettings", () => {
  it("writes the saved settings into the cache and invalidates the task and the overview", async () => {
    const saved = settingsData({ name: "新名稱", revision: "r2" });
    const write = basicInfoHandler(saved);
    const read = getTaskHandler(taskData());
    server.use(write.handler, read.handler);
    const client = createQueryClient();
    client.setQueryData(getGetTaskQueryKey(TASK_ID), { data: taskData() });
    client.setQueryData(getGetTaskOverviewQueryKey(TASK_ID), { data: draftOverview() });
    const { result } = renderHook(() => useSaveTaskSettings(TASK_ID), { wrapper: wrapper(client) });

    let outcome: Awaited<ReturnType<typeof result.current.saveBasicInfo>> | undefined;
    await act(async () => {
      outcome = await result.current.saveBasicInfo(BASIC_BODY);
    });

    expect(outcome).toEqual({ ok: true, data: saved });
    expect(write.requests()[0]?.body).toEqual(BASIC_BODY);
    expect(client.getQueryData(getGetTaskSettingsDetailQueryKey(TASK_ID))).toMatchObject({
      data: saved,
    });
    expect(client.getQueryState(getGetTaskQueryKey(TASK_ID))?.isInvalidated).toBe(true);
    expect(client.getQueryState(getGetTaskOverviewQueryKey(TASK_ID))?.isInvalidated).toBe(true);
  });

  it("saves the label config and checks the impact", async () => {
    const write = labelConfigHandler(settingsData({ configFileName: "labels.yaml" }));
    const impact = impactHandler([{ setting: "samplingValue", current: 30, after: 18 }]);
    server.use(write.handler, impact.handler);
    const { result } = renderHook(() => useSaveTaskSettings(TASK_ID), {
      wrapper: wrapper(createQueryClient()),
    });

    const label = await result.current.saveLabelConfig({
      revision: REVISION,
      config: { input_type: "single_item", outputs: [] },
      configFileName: "labels.yaml",
    });
    const draft = {
      revision: REVISION,
      name: "新名稱",
      categories: ["classification"],
      inputType: "single_item",
      outputTypes: ["single_label"],
      fieldRoles: { message: "input" as const },
      threadFields: null,
    };
    const check = await result.current.checkImpact(draft);

    expect(label.ok).toBe(true);
    expect(check).toEqual({
      ok: true,
      data: [{ setting: "samplingValue", current: 30, after: 18 }],
    });
    expect(impact.requests()[0]?.body).toEqual(draft);
  });

  it.each([
    [400, "TASK_SETTINGS_INVALID", "invalid"],
    [409, "TASK_SETTINGS_CONFLICT", "conflict"],
    [409, "TASK_SETTINGS_RESET_UNCONFIRMED", "resetUnconfirmed"],
    [413, "TASK_SETTINGS_REQUEST_TOO_LARGE", "tooLarge"],
    [409, "TASK_NOT_DRAFT", "notDraft"],
    [403, "PERMISSION_DENIED", "accessLoss"],
    [404, "NOT_FOUND", "accessLoss"],
    [403, "CSRF_FAILED", "failed"],
    [500, "INTERNAL_ERROR", "failed"],
  ])("classifies %i %s as %s and keeps no message", async (status, code, kind) => {
    server.use(basicInfoHandler(settingsError(status, code, `CANARY-${code}`)).handler);
    const { result } = renderHook(() => useSaveTaskSettings(TASK_ID), {
      wrapper: wrapper(createQueryClient()),
    });

    const outcome = await result.current.saveBasicInfo(BASIC_BODY);

    expect(outcome).toMatchObject({ ok: false, failure: { kind } });
    expect(JSON.stringify(outcome)).not.toContain("CANARY");
  });

  it("reads the task again when the save finds it is no longer a draft", async () => {
    server.use(basicInfoHandler(settingsError(409, "TASK_NOT_DRAFT")).handler);
    const client = createQueryClient();
    client.setQueryData(getGetTaskQueryKey(TASK_ID), { data: taskData() });
    const { result } = renderHook(() => useSaveTaskSettings(TASK_ID), { wrapper: wrapper(client) });

    await result.current.saveBasicInfo(BASIC_BODY);

    expect(client.getQueryState(getGetTaskQueryKey(TASK_ID))?.isInvalidated).toBe(true);
  });

  it("keeps a 400's field paths and codes only", async () => {
    server.use(
      basicInfoHandler(
        settingsError(400, "TASK_SETTINGS_INVALID", "CANARY-invalid", [
          { location: "body", field: "name", code: "blank", message: "CANARY-detail" },
        ]),
      ).handler,
    );
    const { result } = renderHook(() => useSaveTaskSettings(TASK_ID), {
      wrapper: wrapper(createQueryClient()),
    });

    const outcome = await result.current.saveBasicInfo(BASIC_BODY);

    expect(outcome).toEqual({
      ok: false,
      failure: { kind: "invalid", errors: [{ field: "name", code: "blank" }] },
    });
  });

  describe("a 401", () => {
    const DRAFT = {
      revision: REVISION,
      name: "新名稱",
      categories: ["classification"],
      inputType: "single_item",
      outputTypes: ["single_label"],
      fieldRoles: { message: "input" as const },
      threadFields: null,
    };

    afterEach(() => {
      vi.restoreAllMocks();
    });

    /** Saves and checks the impact with a 401 for both, and the session as `kind` says. */
    function setup(kind: "signedOut" | "signedIn") {
      const refused = () => settingsError(401, "AUTH_REQUIRED");
      // A write is only sent again with the CSRF cookie it was first sent with.
      vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=sample");
      server.use(
        // The client first tries to extend the session, then sends the request again.
        http.post(SESSION_REFRESH_URL, () =>
          kind === "signedIn"
            ? sessionCreatedResponse()
            : accountErrorResponse("AUTH_REQUIRED", 401),
        ),
        basicInfoHandler(refused()).handler,
        impactHandler(refused()).handler,
      );
      const client = createQueryClient();
      client.setQueryData(getGetCurrentSessionQueryKey(), { kind });
      const { result } = renderHook(() => useSaveTaskSettings(TASK_ID), {
        wrapper: wrapper(client),
      });
      const askedAgain = () =>
        client.getQueryState(getGetCurrentSessionQueryKey())?.isInvalidated === true;
      return { saves: result.current, askedAgain };
    }

    it.each([
      ["signedOut", "signedOut"],
      ["signedIn", "failed"],
    ] as const)("at a save asks for the session again; %s reads as %s", async (kind, expected) => {
      const { saves, askedAgain } = setup(kind);

      const outcome = await saves.saveBasicInfo(BASIC_BODY);

      expect(askedAgain()).toBe(true);
      expect(outcome).toEqual({ ok: false, failure: { kind: expected, errors: [] } });
    });

    it.each([
      ["signedOut", "signedOut"],
      ["signedIn", "failed"],
    ] as const)("at the impact check too: %s reads as %s", async (kind, expected) => {
      const { saves, askedAgain } = setup(kind);

      const outcome = await saves.checkImpact(DRAFT);

      expect(askedAgain()).toBe(true);
      expect(outcome).toEqual({ ok: false, failure: { kind: expected, errors: [] } });
    });
  });

  it.each([
    ["saved", settingsData()],
    ["refused", settingsError(409, "TASK_NOT_DRAFT")],
  ])("writes nothing for a session that is over by the answer (%s)", async (_, answer) => {
    const save = basicInfoHandler(answer);
    server.use(save.handler);
    const client = createQueryClient();
    const sessionKey = getGetCurrentSessionQueryKey();
    client.setQueryData(sessionKey, { kind: "signedIn", user: { id: "a" } });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useSaveTaskSettings(TASK_ID), {
      wrapper: wrapper(client),
    });

    const saving = result.current.saveBasicInfo(BASIC_BODY);
    client.setQueryData(sessionKey, { kind: "signedOut" });

    expect(await saving).toEqual({ ok: false, failure: { kind: "signedOut", errors: [] } });
    expect(client.getQueryData(getGetTaskSettingsDetailQueryKey(TASK_ID))).toBeUndefined();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("classifies anything that is not an ApiError as a failure", () => {
    expect(classifySaveError(new Error("boom"))).toEqual({ kind: "failed", errors: [] });
  });
});
