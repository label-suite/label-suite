/**
 * Reading and saving the settings (task-settings-edit design D11; ui-design
 * §資料來源; api-contract §介面文字的來源; spec frontend-i18n 「設定分頁的儲存錯誤
 * 不顯示後端訊息」, the classifying half). MSW answers.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getGetCurrentSessionQueryKey,
  getGetTaskOverviewQueryKey,
  getGetTaskQueryKey,
  getGetTaskSettingsDetailQueryKey,
} from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { endSession } from "@/lib/session-signal";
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
  datasetBody,
  datasetData,
  datasetHandler,
  detailHandler,
  impactHandler,
  labelConfigHandler,
  settingsData,
  settingsError,
  settingsOptionsHandler,
  settingsUrl,
  type SettingsAnswer,
} from "./settings-fixtures.test-helper";
import {
  classifySaveError,
  markSectionSwitch,
  useSaveTaskSettings,
  useTaskDataset,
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
  listTitle: null,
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

describe("useTaskDataset", () => {
  function renderDataset(reading: boolean, ...answers: Parameters<typeof datasetHandler>) {
    const dataset = datasetHandler(...answers);
    server.use(dataset.handler);
    const client = createQueryClient();
    const view = renderHook(
      (props: { reading: boolean }) => useTaskDataset(TASK_ID, props.reading),
      {
        wrapper: wrapper(client),
        initialProps: { reading },
      },
    );
    return { ...view, dataset, client };
  }

  function cached(client: QueryClient): string {
    return JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((query) => query.state.data),
    );
  }

  it("檢視狀態不讀: nothing is asked until the basics are in edit", async () => {
    const view = renderDataset(false);

    expect(view.result.current.status).toBe("idle");
    expect(view.dataset.requests()).toHaveLength(0);

    view.rerender({ reading: true });
    expect(view.result.current.status).toBe("loading");
    await waitFor(() => {
      expect(view.result.current).toMatchObject({ status: "ready", dataset: datasetData() });
    });
  });

  it("離開編輯就丟掉: the cache holds no file name or record, and the next edit reads again", async () => {
    const view = renderDataset(true);
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });
    expect(cached(view.client)).toContain("complaints.json");

    view.rerender({ reading: false });

    expect(cached(view.client)).not.toContain("complaints.json");
    expect(cached(view.client)).not.toContain("則訊息");
    expect(view.result.current).toMatchObject({ status: "idle", dataset: null });

    view.rerender({ reading: true });
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });
    expect(view.dataset.requests()).toHaveLength(2);
    view.unmount();
    expect(cached(view.client)).not.toContain("complaints.json");
  });

  it("answers null for a draft without a dataset", async () => {
    const view = renderDataset(true, null);

    await waitFor(() => {
      expect(view.result.current).toMatchObject({ status: "ready", dataset: null });
    });
  });

  it.each([
    [500, "INTERNAL_ERROR", "failed"],
    [403, "PERMISSION_DENIED", "denied"],
    [409, "TASK_NOT_DRAFT", "notDraft"],
    [404, "NOT_FOUND", "accessLoss"],
  ])("reads %i %s as %s", async (status, code, expected) => {
    const view = renderDataset(true, settingsError(status, code));

    await waitFor(() => {
      expect(view.result.current.status).toBe(expected);
    });
  });

  it("重試 reads again after a failure", async () => {
    const view = renderDataset(true, settingsError(500, "INTERNAL_ERROR"), datasetData());
    await waitFor(() => {
      expect(view.result.current.status).toBe("failed");
    });

    act(() => {
      view.result.current.retry();
    });

    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });
    expect(view.dataset.requests()).toHaveLength(2);
  });
});

/** Answers `answer` after `ms`; the fake timers of the test decide when that is. */
function answersAfter(ms: number, answer: () => Response) {
  return async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    return answer();
  };
}

describe("how long a request is waited for", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  it("getTaskDataset waits 60 seconds: an answer after 20 shows, none after 60 is a failure", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const url = settingsUrl("task-dataset");
    const answer = () => HttpResponse.json(datasetBody(datasetData()));
    server.use(http.get(url, answersAfter(20_000, answer)));
    const slow = renderHook(() => useTaskDataset(TASK_ID, true), {
      wrapper: wrapper(createQueryClient()),
    });
    await advance(19_000);
    expect(slow.result.current.status).toBe("loading");
    await advance(2_000);
    vi.useRealTimers();
    await waitFor(() => {
      expect(slow.result.current.status).toBe("ready");
    });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    server.use(http.get(url, answersAfter(90_000, answer)));
    const lost = renderHook(() => useTaskDataset(TASK_ID, true), {
      wrapper: wrapper(createQueryClient()),
    });
    await advance(59_000);
    expect(lost.result.current.status).toBe("loading");
    await advance(2_000);
    vi.useRealTimers();
    await waitFor(() => {
      expect(lost.result.current.status).toBe("failed");
    });
  });

  it("the other settings requests still wait 15 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const answer = () => settingsError(500, "INTERNAL_ERROR");
    server.use(http.put(settingsUrl("task-label-config"), answersAfter(20_000, answer)));
    const { result } = renderHook(() => useSaveTaskSettings(TASK_ID), {
      wrapper: wrapper(createQueryClient()),
    });

    const saving = result.current.saveLabelConfig({
      revision: REVISION,
      config: { input_type: "single_item", outputs: [] },
      configFileName: null,
    });
    await advance(16_000);
    vi.useRealTimers();

    expect(await saving).toMatchObject({ ok: false, failure: { lost: "none" } });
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
      listTitle: null,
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
      listTitle: null,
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
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useSaveTaskSettings(TASK_ID), {
      wrapper: wrapper(client),
    });

    const saving = result.current.saveBasicInfo(BASIC_BODY);
    endSession(client);

    expect(await saving).toEqual({ ok: false, failure: { kind: "signedOut", errors: [] } });
    expect(client.getQueryData(getGetTaskSettingsDetailQueryKey(TASK_ID))).toBeUndefined();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("classifies anything that is not an ApiError as a failure", () => {
    expect(classifySaveError(new Error("boom"))).toEqual({
      kind: "failed",
      errors: [],
      lost: "none",
    });
  });
});
