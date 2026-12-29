/**
 * Test helper for the basics section: renders it with the settings context,
 * MSW answering `getTaskDataset`, and Worker stand-ins that run the real
 * per-file checks, since jsdom has no Worker. Only tests import it.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { vi } from "vitest";

import type {
  TaskDatasetContentData,
  TaskDetailData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "../../../task-new/dataset/worker-stand-in.test-helper";
import { TASK_ID, taskData } from "../../task-detail-fixtures.test-helper";
import { settingsEditKey } from "../settings-edit-store";
import {
  datasetData,
  datasetHandler,
  settingsData,
  type RecordingHandler,
} from "../settings-fixtures.test-helper";
import { BasicsHarness } from "./basic-info-harness.test-helper";

/** The edit store key the section is rendered with. */
export const BASICS_KEY = settingsEditKey("tab-1", TASK_ID);

/** Replaces the browser's Worker; `vi.unstubAllGlobals()` puts it back. */
export function stubDatasetWorkers(): WorkerStandIns {
  const standIns = workerStandIns();
  class StubWorker {
    readonly #port = standIns.createWorker();
    #message: (event: { data: unknown }) => void = () => undefined;
    #failure: () => void = () => undefined;
    constructor() {
      this.#port.listen({
        message: (data) => {
          this.#message({ data });
        },
        failure: () => {
          this.#failure();
        },
      });
    }
    addEventListener(type: string, listener: (event?: { data: unknown }) => void): void {
      if (type === "message") this.#message = listener;
      else this.#failure = listener;
    }
    postMessage: ReturnType<WorkerStandIns["createWorker"]>["postMessage"] = (message) => {
      this.#port.postMessage(message);
    };
    terminate(): void {
      this.#port.terminate();
    }
  }
  vi.stubGlobal("Worker", StubWorker);
  return standIns;
}

/** A JSON file of `value`. */
export function jsonFile(name: string, value: unknown): File {
  return new File([JSON.stringify(value)], name, { type: "application/json" });
}

/** What the section is rendered with. */
export interface BasicsSetup {
  /** The stored settings. */
  detail?: TaskSettingsDetailData;
  /** The task and the caller's cells. */
  task?: TaskDetailData;
  /** `getTaskDataset`'s answers in turn; null for a draft without a dataset. */
  dataset?: (TaskDatasetContentData | Response | null)[];
}

/** What a test gets back. */
export interface RenderedBasics {
  user: UserEvent;
  notify: ReturnType<typeof vi.fn>;
  onAccessLoss: ReturnType<typeof vi.fn>;
  client: QueryClient;
  dataset: RecordingHandler;
  /** Lets every Worker job finish. */
  settle: () => Promise<void>;
  /** Chooses files and lets every one of them finish reading. */
  upload: (...files: File[]) => Promise<void>;
  /** Presses 「編輯」 and waits for the dataset. */
  edit: () => Promise<void>;
  /** Renders the section again as the shell does when the tab comes back. */
  unmount: () => void;
}

/** Renders the basics section in view. */
export function renderBasics(
  { detail = settingsData(), task = taskData(), dataset = [datasetData()] }: BasicsSetup = {},
  english = false,
): RenderedBasics {
  const standIns = stubDatasetWorkers();
  const read = datasetHandler(...dataset);
  server.use(read.handler);
  const notify = vi.fn();
  const onAccessLoss = vi.fn();
  const client = createQueryClient();
  const user = userEvent.setup({ applyAccept: false });
  const view = render(
    <QueryClientProvider client={client}>
      <BasicsHarness
        editKey={BASICS_KEY}
        task={task}
        detail={detail}
        english={english}
        notify={notify}
        onAccessLoss={onAccessLoss}
      />
    </QueryClientProvider>,
  );
  const settle = async () => {
    await act(async () => {
      await finishAll(standIns);
    });
  };
  return {
    user,
    notify,
    onAccessLoss,
    client,
    dataset: read,
    settle,
    upload: async (...files) => {
      const input = view.container.querySelector<HTMLInputElement>('input[type="file"]');
      if (input === null) throw new Error("no file input");
      await user.upload(input, files);
      await settle();
    },
    edit: async () => {
      await user.click(screen.getByRole("button", { name: english ? /^Edit/ : "編輯基本資料" }));
      await waitFor(() => {
        if (screen.queryByTestId("dataset-loading") !== null) throw new Error("still loading");
      });
    },
    unmount: view.unmount,
  };
}

/** A column's role select. */
export function roleSelect(column: string): HTMLElement {
  return screen.getByRole("combobox", { name: `角色：${column}` });
}

/**
 * Classifies every column of the new file `name` as public, but for `kinds`,
 * and fills its review in.
 */
export async function classifyFile(
  user: UserEvent,
  name: string,
  records: readonly Record<string, unknown>[],
  kinds: Readonly<Record<string, string>> = {},
): Promise<void> {
  const region = within(screen.getByRole("region", { name: "欄位分類" }));
  await user.click(region.getByRole("button", { name: (label) => label.startsWith(name) }));
  for (const column of Object.keys(records[0] ?? {})) {
    await user.selectOptions(
      screen.getByRole("combobox", { name: `${column} 的分類` }),
      kinds[column] ?? "public",
    );
  }
  await user.click(screen.getByRole("radio", { name: "有，上傳前已經去識別化" }));
  await user.type(screen.getByRole("textbox", { name: "審查依據" }), "依程序檢查過");
}
