/** What the tests of saving and submitting do on the workspace's real route. */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { expect } from "vitest";

import {
  itemData,
  itemsPageHandler,
  taskBody,
  taskData,
  taskHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  FREE_TEXT,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  workspaceBackend,
  workspaceUrl,
  type Asked,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { formatLocalMonthDayTime } from "@/lib/date";
import { server } from "@/test/msw-server";

import { openAt } from "./annotation-list-page.test-helper";

/** A share of `count` items with one of two labels to choose, prefilled with 「positive」. */
export function answeringBackend(count = 5): WorkspaceBackend {
  const backend = workspaceBackend(count);
  backend.outputTypes = [SINGLE];
  backend.prefills = () => [
    { outputType: SINGLE.key, value: { shape: "label", value: "positive" } },
  ];
  server.use(
    ...backend.handlers,
    taskHandler(() => HttpResponse.json(taskBody(taskData()))),
    itemsPageHandler({ items: [itemData()] }),
  );
  return backend;
}

/** The same with a text to write next to it, which nothing is written into yet. */
export function withText(backend: WorkspaceBackend): void {
  backend.outputTypes = [SINGLE, FREE_TEXT];
}

/** Opens the n-th item and waits for its answers, the left column and its own read. */
export async function open(n = 1): Promise<void> {
  openAt(workspaceUrl(n));
  await screen.findByTestId("ws-annotation-card");
  await screen.findByTestId("ws-sample-list");
  await settled();
}

/** Lets every answer that is on its way arrive. */
export async function settled(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
}

export const card = () => screen.getByTestId("ws-annotation-card");
export const choice = (name: string) => within(card()).getByRole("button", { name });
export const chosen = () =>
  within(card())
    .queryAllByRole("button", { pressed: true })
    .map((each) => each.textContent);
export const saveButton = () => screen.getByTestId("ws-save-btn");
export const submitButton = () => screen.getByTestId("ws-submit-btn");
export const status = () => screen.getByTestId("ws-autosave-status").textContent;
export const savedAt = (iso: string) => `上次儲存於 ${formatLocalMonthDayTime(iso)}`;
export const textBox = () => within(card()).getByRole("textbox", { name: "請輸入回答" });
export const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

/** The notice on show. */
export const notice = () => document.querySelector("[data-slot=toast]");

/** Waits for the notice with exactly these words. */
export async function noticed(words: string, variant: string): Promise<void> {
  await waitFor(() => {
    expect(notice()?.querySelector("[data-slot=toast-text]")).toHaveTextContent(words);
  });
  expect(notice()).toHaveAttribute("data-variant", variant);
}

/** The writes that were sent. */
export function writesOf(backend: WorkspaceBackend): Asked[] {
  return backend.asked.filter(({ part }) => part === "draft" || part === "submission");
}

/** What the last write sent for the first output type. */
export function lastSent(backend: WorkspaceBackend): unknown {
  return writesOf(backend).at(-1)?.sent?.outputs[0]?.value;
}

/** One row of the left column, by its place. */
export function row(position: number): HTMLElement {
  const found = within(screen.getByTestId("ws-sample-list")).getAllByRole("link")[position - 1];
  if (found === undefined) throw new Error(`no row ${String(position)}`);
  return found;
}
