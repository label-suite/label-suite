/**
 * A New Task body over the real store for the later steps' tests: the view
 * with MSW's creation options, Worker stand-ins for the dataset, and the
 * first steps filled through the store, since they have their own tests.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";

import type { ToastNotice } from "@/components/ui/toast";
import { createQueryClient } from "@/app/query-client";

import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "./dataset/worker-stand-in.test-helper";
import {
  addDatasetFiles,
  resetTaskNewDraft,
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  setStep,
  setTaskName,
} from "./task-new-draft-store";
import { TaskNewView } from "./task-new-view";
import { useTaskNew } from "./use-task-new";

/** What the host was rendered with. */
export interface TaskNewHost {
  /** The user driving it. */
  user: UserEvent;
  /** The Worker stand-ins. */
  standIns: WorkerStandIns;
  /** Every notice raised, in order. */
  notices: ToastNotice[];
  /** The query client, to look at the cache. */
  client: QueryClient;
}

/** Renders the body on a blank store and waits for step one. */
export async function renderTaskNewHost(
  accountId: string | null = null,
  setup: { beforeRender?: () => void; waitForStepOne?: boolean } = {},
): Promise<TaskNewHost> {
  const standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  setup.beforeRender?.();
  const notices: ToastNotice[] = [];
  const client = createQueryClient();
  const notify = (notice: ToastNotice): void => {
    notices.push(notice);
  };
  function Host() {
    const model = useTaskNew(accountId);
    return (
      <TaskNewView
        model={model}
        onCancel={() => undefined}
        leave={{ open: false, onKeepEditing: () => undefined, onLeave: () => undefined }}
        notify={notify}
      />
    );
  }
  render(
    <QueryClientProvider client={client}>
      <Host />
    </QueryClientProvider>,
  );
  if (setup.waitForStepOne !== false) {
    await screen.findByRole("heading", { level: 2, name: /基本資料|Basic info/ });
  }
  return { user: userEvent.setup({ applyAccept: false }), standIns, notices, client };
}

/** A dataset of `count` records with `id` and `text`. */
export function recordsFile(count: number, extra: Record<string, string> = {}): File {
  const records = Array.from({ length: count }, (_, i) => ({
    id: i,
    text: `t${String(i)}`,
    ...extra,
  }));
  return new File([JSON.stringify(records)], `rows-${String(count)}.json`);
}

/** Fills step one through the store and enters `step`, through step two's prefill. */
export async function reachStep(
  host: TaskNewHost,
  step: 2 | 3 | 4,
  file: File = recordsFile(100),
): Promise<void> {
  await act(async () => {
    setTaskName("任務");
    addDatasetFiles([file]);
    await finishAll(host.standIns);
    setCategoryKeys(["classification"]);
    setOutputTypeKeys(["single_label"]);
    setInputTypeKey("single_item");
    setStep(2);
    await finishAll(host.standIns);
    if (step >= 3) setStep(3);
    if (step === 4) setStep(4);
  });
}
