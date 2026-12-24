/**
 * Sending the creation (design D2, D5; ui-design §資料來源 錯誤對照; clarification
 * Q6, Q11; spec task-creation 「同一次建立帶同一個識別」「建立沒有成功時留在標記說明」,
 * the sending half). MSW answers; the store holds the attempt.
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { delay } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/api-error";
import { getListTasksQueryKey } from "@/api/generated/label-suite";
import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";
import { heldVariables } from "@/test/mutation-variables";

import { optionsHandler } from "../task-new-fixtures.test-helper";
import { reachStep, renderTaskNewHost, type TaskNewHost } from "../task-new-host.test-helper";
import { getTaskNewDraft } from "../task-new-draft-store";
import { getCreateAttempt } from "./create-attempt-store";
import { createdResponse, createErrorResponse, createTaskHandler } from "./create-task.test-helper";
import { CREATE_TASK_TIMEOUT_MS, classifyCreateError } from "./use-create-task";

const ACCOUNT = "5a1e2c3d-4b5f-4a6e-8c7d-9e0f1a2b3c4d";

async function atStepFour(): Promise<TaskNewHost> {
  const host = await renderTaskNewHost(ACCOUNT);
  await reachStep(host, "guidelines");
  return host;
}

const create = () => screen.getByRole("button", { name: "建立任務" });

beforeEach(() => {
  server.use(optionsHandler());
});

describe("classifyCreateError", () => {
  const http = (status: number, code: string, fieldErrors: ApiError["fieldErrors"] = null) =>
    new ApiError({ kind: "http", status, code, message: "m", fieldErrors });

  it("sorts by code, never by message", () => {
    // Reached only when the account turned out to be the same after all.
    expect(classifyCreateError(http(403, "TASK_CREATE_ACCOUNT_MISMATCH"), [])).toEqual({
      kind: "failed",
      problem: null,
      errors: [],
    });
    expect(classifyCreateError(http(403, "PERMISSION_DENIED"), []).kind).toBe("permissionDenied");
    expect(classifyCreateError(http(409, "TASK_CREATE_CONFLICT"), []).kind).toBe("conflict");
    expect(classifyCreateError(http(403, "CSRF_FAILED"), []).kind).toBe("failed");
    expect(classifyCreateError(http(413, "TASK_CREATE_REQUEST_TOO_LARGE"), []).kind).toBe(
      "tooLarge",
    );
    // The public entry refuses the largest requests itself, without an envelope.
    const entry = new ApiError({ kind: "invalidResponse", status: 413, message: "m" });
    expect(classifyCreateError(entry, []).kind).toBe("tooLarge");
    expect(classifyCreateError(http(422, "VALIDATION_FAILED"), []).kind).toBe("failed");
    expect(classifyCreateError(http(500, "INTERNAL_ERROR"), []).kind).toBe("failed");
    expect(classifyCreateError(new ApiError({ kind: "network", message: "m" }), []).kind).toBe(
      "failed",
    );
    expect(classifyCreateError(new Error("x"), []).kind).toBe("failed");
  });

  it("a 400 on another field keeps the platform's positions; one on payload.config names the output", () => {
    const sampling = http(400, "TASK_CREATE_INVALID", [
      { field: "payload.samplingValue", code: "out_of_range", location: "body", message: "m" },
    ]);
    expect(classifyCreateError(sampling, ["sequence_tagging", "multi_label"])).toEqual({
      kind: "refused",
      problem: null,
      errors: sampling.fieldErrors,
    });
    expect(classifyCreateError(http(400, "TASK_CREATE_INVALID", []), []).kind).toBe("failed");

    const config = http(400, "TASK_CREATE_INVALID", [
      {
        field: "payload.config.outputs.1.config.label_options.0.color",
        code: "branch_color",
        location: "body",
        message: "m",
      },
    ]);
    expect(classifyCreateError(config, ["sequence_tagging", "multi_label"])).toEqual({
      kind: "configInvalid",
      problem: {
        path: ["outputs", 1, "config", "label_options", 0, "color"],
        code: "branch_color",
        outputType: "multi_label",
      },
      errors: [],
    });
  });
});

describe("sending", () => {
  it("[03-02-S205] (sending half) one request while it is out, however often it is pressed", async () => {
    const { handler, seen } = createTaskHandler(async () => {
      await delay(50);
      return createdResponse("T-1");
    });
    server.use(handler);
    const host = await atStepFour();

    await host.user.click(create());
    await host.user.click(screen.getByRole("button", { name: "建立中…" }));

    await waitFor(() => {
      expect(getCreateAttempt().phase).toBe("succeeded");
    });
    expect(seen).toHaveLength(1);
    expect(getCreateAttempt().createdTaskId).toBe("T-1");
  });

  it("sends the form with the payload and both headers, and marks the task list stale", async () => {
    const { handler, seen } = createTaskHandler(() => createdResponse("T-1"));
    server.use(handler);
    const host = await atStepFour();
    host.client.setQueryData(getListTasksQueryKey({ keyword: "x" }), { stale: false });

    await host.user.click(create());

    await waitFor(() => {
      expect(seen).toHaveLength(1);
    });
    expect(seen[0]?.expected).toBe(ACCOUNT);
    expect(seen[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(seen[0]?.payload ?? "{}")).toMatchObject({ name: "任務", samplingValue: 12 });
    // The contract types the part `application/json`; the platform reads it either way.
    expect(seen[0]?.payloadType).toBe("application/json");
    await waitFor(() => {
      expect(host.client.getQueryState(getListTasksQueryKey({ keyword: "x" }))?.isInvalidated).toBe(
        true,
      );
    });
    expect(seen[0]?.parts).toEqual(["datasetFiles:rows-100.json", "payload:blob"]);
    expect(JSON.parse(seen[0]?.payload ?? "{}")).toMatchObject({
      dataset: {
        files: [
          {
            classification: { public: ["id", "text"], answer: [], split: [], other: [] },
            review: { outcome: "deidentified_before_upload", evidenceIndex: null },
          },
        ],
      },
    });
    expect(host.notices).toContainEqual(
      expect.objectContaining({ variant: "success", message: "任務建立成功，正在前往任務詳情…" }),
    );
  });

  it("失敗後再按用同一個識別", async () => {
    const { handler, seen } = createTaskHandler((n) =>
      n === 1 ? createErrorResponse("INTERNAL_ERROR", 500) : createdResponse("T-1"),
    );
    server.use(handler);
    const host = await atStepFour();

    await host.user.click(create());
    await screen.findByRole("alert");
    await host.user.click(create());

    await waitFor(() => {
      expect(seen).toHaveLength(2);
    });
    expect(seen[1]?.key).toBe(seen[0]?.key);
    expect(seen.map((request) => request.expected)).toEqual([ACCOUNT, ACCOUNT]);
  });

  it("衝突之後再按換新的識別", async () => {
    const { handler, seen } = createTaskHandler((n) =>
      n === 1 ? createErrorResponse("TASK_CREATE_CONFLICT", 409) : createdResponse("T-1"),
    );
    server.use(handler);
    const host = await atStepFour();

    await host.user.click(create());
    await screen.findByRole("alert");
    await host.user.click(create());

    await waitFor(() => {
      expect(seen).toHaveLength(2);
    });
    expect(seen[1]?.key).not.toBe(seen[0]?.key);
  });

  it("leaves the expected account out when none is known", async () => {
    const { handler, seen } = createTaskHandler(() => createdResponse("T-1"));
    server.use(handler);
    const host = await renderTaskNewHost(null);
    await reachStep(host, "guidelines");

    await host.user.click(create());

    await waitFor(() => {
      expect(seen).toHaveLength(1);
    });
    expect(seen[0]?.expected).toBeNull();
  });
});

describe("the create request's timeout", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Presses Create task under fake timers, the answer coming after `answerMs`. */
  async function sendAnsweredAfter(answerMs: number): Promise<void> {
    server.use(
      createTaskHandler(async () => {
        await delay(answerMs);
        return createdResponse("T-1");
      }).handler,
    );
    await atStepFour();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(create());
  }

  it("上傳中的說明: an answer after 6 minutes still lands, with the note and no failure meanwhile", async () => {
    await sendAnsweredAfter(360_000);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(359_000);
    });
    expect(
      screen.getByText("正在上傳並匯入資料集，檔案較大時可能要幾分鐘，請不要關閉這個分頁。"),
    ).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "建立中…" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });

    vi.useRealTimers();
    await waitFor(() => {
      expect(getCreateAttempt().phase).toBe("succeeded");
    });
  });

  it("waits 15 minutes for the platform", () => {
    expect(CREATE_TASK_TIMEOUT_MS).toBe(15 * 60 * 1000);
  });

  it("still gives up after the create timeout, as a failure that can be pressed again", async () => {
    await sendAnsweredAfter(CREATE_TASK_TIMEOUT_MS + 60_000);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(CREATE_TASK_TIMEOUT_MS + 1_000);
    });

    vi.useRealTimers();
    await waitFor(() => {
      expect(getCreateAttempt()).toMatchObject({ phase: "idle", lastError: "failed" });
    });
  });
});

describe("the creation belongs to its account and session", () => {
  /** Presses 「建立任務」 and holds the platform's answer. */
  async function sendAndHold(answer: () => Response) {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { handler, seen } = createTaskHandler(async (n) => {
      if (n === 1) await held;
      return n === 1 ? answer() : createErrorResponse("TASK_CREATE_ACCOUNT_MISMATCH", 403);
    });
    server.use(handler);
    const host = await atStepFour();
    await host.user.click(create());
    await waitFor(() => {
      expect(seen).toHaveLength(1);
    });
    return { host, seen, release };
  }

  /** Lets an answer that must change nothing arrive, until the client has dealt with it. */
  async function arrive({ host, release }: Awaited<ReturnType<typeof sendAndHold>>) {
    const [mutation] = host.client.getMutationCache().getAll();
    if (mutation === undefined) throw new Error("no request is out");
    await act(async () => {
      release();
      await vi.waitFor(() => {
        expect(mutation.state.status).not.toBe("pending");
      });
      // The page's own reactions follow the mutation's in the same turn.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it.each([
    ["created", () => createdResponse("T-1")],
    ["refused", () => createErrorResponse("PERMISSION_DENIED", 403)],
  ])("an answer after another account signed in changes nothing (%s)", async (_, answer) => {
    const held = await sendAndHold(answer);
    const { host } = held;
    const invalidate = vi.spyOn(host.client, "invalidateQueries");
    const before = getTaskNewDraft();

    act(() => {
      endSession(host.client);
    });
    expect(getCreateAttempt()).toMatchObject({ phase: "idle", lastError: null });
    await arrive(held);

    expect(getCreateAttempt()).toMatchObject({
      phase: "idle",
      lastError: null,
      createdTaskId: null,
    });
    expect(getTaskNewDraft()).toBe(before);
    expect(host.notices).toEqual([]);
    expect(invalidate).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the content still names the account it was made under, so the platform refuses it for another", async () => {
    const held = await sendAndHold(() => createdResponse("T-1"));
    const { host, seen } = held;
    act(() => {
      endSession(host.client);
    });
    await arrive(held);

    await host.user.click(create());

    await waitFor(() => {
      expect(getCreateAttempt().lastError).toBe("failed");
    });
    expect(seen.map(({ expected }) => expected)).toEqual([ACCOUNT, ACCOUNT]);
  });

  it("a creation that succeeded unseen leaves nothing for the next account", async () => {
    server.use(createTaskHandler(() => createdResponse("T-1")).handler);
    const host = await atStepFour();
    await host.user.click(create());
    await waitFor(() => {
      expect(getCreateAttempt().phase).toBe("succeeded");
    });

    act(() => {
      endSession(host.client);
    });

    expect(getCreateAttempt()).toMatchObject({ phase: "idle", createdTaskId: null });
    expect(getTaskNewDraft().files).toEqual([]);
  });

  it("no mutation holds the files after a failure or a success", async () => {
    const { handler } = createTaskHandler((n) =>
      n === 1 ? createErrorResponse("INTERNAL_ERROR", 500) : createdResponse("T-1"),
    );
    server.use(handler);
    const host = await atStepFour();

    await host.user.click(create());
    await screen.findByRole("alert");
    await waitFor(() => {
      expect(heldVariables(host.client)).toEqual([]);
    });

    await host.user.click(create());
    await waitFor(() => {
      expect(getCreateAttempt().phase).toBe("succeeded");
      expect(heldVariables(host.client)).toEqual([]);
    });
  });
});
