/**
 * Draws one exception as the middle column does, from what the stand-in gives of
 * it, for the tests of the card and of an answer of his own. The page around it
 * is not needed for what the card says.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";

import { getExceptionItem } from "@/api/generated/label-suite";
import type { ExceptionItemContentData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { answerItem } from "../answering/answer-blocks";
import { answeringKey } from "../answering/answering-key";
import { ExceptionArea } from "./exception-area";
import { TASK_ID, exceptionIdOf, type ExceptionBackend } from "./exception-fixtures.test-helper";
import { exceptionKeyOf, openException, pruneUnsavedExceptions } from "./unsaved-exceptions";

type RunType = "dry_run" | "official_run";

export const keyOf = (exceptionId: string, runType: RunType = "official_run"): string =>
  exceptionKeyOf({ tabId: "tab", taskId: TASK_ID, runType, exceptionId });

/** What the stand-in gives of an exception. */
export async function readFrom(
  backend: ExceptionBackend,
  exceptionId: string,
  runType: RunType = "official_run",
): Promise<ExceptionItemContentData> {
  server.use(...backend.handlers);
  const { data } = await getExceptionItem(TASK_ID, "project_leader", exceptionId, { runType });
  return data;
}

/** Opens an exception, as the page does with every reading of it. */
export function open(
  backend: ExceptionBackend,
  content: ExceptionItemContentData,
  runType: RunType = "official_run",
): void {
  const { outputTypes, itemNames } = backend;
  act(() => {
    openException(keyOf(content.exceptionId, runType), {
      ...{ content, outputTypes },
      readAt: { timestamp: "2026-12-30T08:00:00.000Z", receivedAt: performance.now() },
      settings: answeringKey("", outputTypes, itemNames),
      item: answerItem(content.item, itemNames),
    });
  });
}

/** Draws an exception with everything the stand-in says of it. */
export async function drawException(
  backend: ExceptionBackend,
  {
    exceptionId = exceptionIdOf(1),
    runType = "official_run",
    onConfirm = () => undefined,
  }: { exceptionId?: string; runType?: RunType; onConfirm?: () => void } = {},
) {
  const content = await readFrom(backend, exceptionId, runType);
  open(backend, content, runType);
  const drawn = render(
    <QueryClientProvider client={createQueryClient()}>
      <ExceptionArea
        exception={{ kind: "ready", key: keyOf(exceptionId, runType) }}
        outputTypes={backend.outputTypes}
        itemNames={backend.itemNames}
        runType={runType}
        titleRef={{ current: null }}
        {...{ onConfirm }}
        onReload={() => undefined}
        isReloading={false}
      />
    </QueryClientProvider>,
  );
  return { ...drawn, content };
}

export const dropAll = () => {
  act(() => {
    pruneUnsavedExceptions([]);
  });
};
export const action = (name: "annotator" | "reviewer" | "custom" | "exclude") =>
  screen.getByTestId(TEST_IDS[name]);
const TEST_IDS = {
  annotator: "ws-exception-pool-action-adopt_annotator",
  reviewer: "ws-exception-pool-action-adopt_reviewer",
  custom: "ws-exception-pool-action-custom_answer",
  exclude: "ws-exception-pool-action-exclude_from_dataset",
} as const;
export const summary = () => screen.getByTestId("ws-exception-pool-summary");
export const confirm = () => screen.getByTestId("ws-exception-pool-confirm");
export const reason = () => screen.getByTestId("ws-exception-pool-reason");
