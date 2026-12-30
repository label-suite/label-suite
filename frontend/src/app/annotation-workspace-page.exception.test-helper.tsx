/**
 * Shared set-up for the tests of a project leader's workspace on its real route
 * (final-exceptions tasks 7.2 to 7.6): the real router, guards and shell are
 * rendered, and MSW only drives the screen states.
 */
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach } from "vitest";

import {
  exceptionUrl,
  type ExceptionBackend,
} from "@/features/annotation/annotation-workspace/exception/exception-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { taskRoleSummaryHandler } from "@/test/task-role-fixtures";

import { openAt } from "./annotation-list-page.test-helper";

export const LANGUAGES = ["zh-TW", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

export async function settled(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
}

/** Opens the workspace with its card, the left column and every answer there. */
export async function openException(
  backend: ExceptionBackend,
  url = exceptionUrl(),
  language: Language = "zh-TW",
): Promise<void> {
  await changeInterfaceLanguage(language);
  server.use(...backend.handlers, taskRoleSummaryHandler(["project_leader"]));
  openAt(url);
  await screen.findByTestId("ws-exception-pool-item-name");
  await screen.findByTestId("ws-exception-queue");
  await settled();
}

export const button = (name: string | RegExp) => screen.getByRole("button", { name });
export const press = (name: string | RegExp) => userEvent.click(button(name));
export const crumbs = () => within(screen.getByTestId("entry-breadcrumb")).getAllByRole("listitem");
/** The name of the item on the card. */
export const itemName = () => screen.getByTestId("ws-exception-pool-item-name");
/** The rows of the left column. */
export const rows = () => screen.getAllByTestId("ws-exception-queue-item");
export const notices = () =>
  [...document.querySelectorAll("[data-slot=toast]")].map(({ textContent }) => textContent).join();
