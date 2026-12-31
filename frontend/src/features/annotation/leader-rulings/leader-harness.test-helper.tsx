/**
 * Draws the block of the rulings as the page of a task does, with what the page
 * hears of the results, for the tests of confirming.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { vi, type Mock } from "vitest";

import { createQueryClient } from "@/app/query-client";

import type { WorkspaceNotice } from "../annotation-workspace/workspace-notice";
import { TASK_ID } from "./leader-fixtures.test-helper";
import { LeaderRulingCard } from "./leader-ruling-card";
import { useRulingResults } from "./use-ruling-results";

/** What the page was told, and how often the task was read again. */
export interface Heard {
  notices: WorkspaceNotice[];
  onChanged: Mock<() => void>;
}

/** Draws the block of the task, in an official run unless it says otherwise. */
export function drawRulings(runType: "dry_run" | "official_run" = "official_run") {
  const heard: Heard = { notices: [], onChanged: vi.fn() };
  const scope = { taskId: TASK_ID, runType };
  function Page() {
    useRulingResults({
      ...{ scope, tabId: "tab", isAsked: false },
      notify: (notice) => {
        heard.notices.push(notice);
      },
      onChanged: () => {
        heard.onChanged();
      },
    });
    return (
      <LeaderRulingCard scope={scope} tabId="tab" isHeld={false} onAccessLoss={() => undefined} />
    );
  }
  const drawn = render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter useTransitions={false} initialEntries={["/x"]}>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...drawn, heard };
}

/** The open unit. */
export const openOne = (): HTMLElement => screen.getByTestId("leader-ruling-open");
/** Waits for a unit to be open, with its items. */
export async function openedAs(name: RegExp): Promise<HTMLElement[]> {
  await waitFor(() => {
    if (within(openOne()).queryByRole("button", { name, expanded: true }) === null)
      throw new Error("another unit is open");
  });
  return within(openOne()).findAllByTestId("ws-arbitration-item");
}
/** One of the three choices of an item of the open unit. */
export function choiceOf(which: "a" | "b" | "reject", item = 0): HTMLElement {
  const found = within(openOne()).getAllByTestId(`ws-arbitration-choose-${which}`)[item];
  if (found === undefined) throw new Error("no such choice");
  return found;
}
/** 「確認裁定」 of the open unit. */
export const confirmButton = (): HTMLElement =>
  within(openOne()).getByTestId("leader-ruling-confirm");
