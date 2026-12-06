/**
 * Assertions for the trace id line under a generic error (error-trace-id;
 * spec 07-01 S74, S75, Q26). The line reads 「追蹤碼：{traceId}」 with a 「複製」
 * button named 「複製追蹤碼」; a failure that carries no trace id shows only the
 * sentence. Only zh-TW is covered here: the e2e browser context is fixed to it.
 */
import type { Locator } from "@playwright/test";

import { expect } from "./fixtures/index.ts";

/** The visible label in front of the id. */
export const TRACE_ID_PREFIX = "追蹤碼：";
/** The copy button's visible text before a copy. */
export const COPY_TEXT = "複製";
/** The copy button's fixed accessible name (07-01-S82). */
export const COPY_NAME = "複製追蹤碼";

/**
 * Asserts `container` shows `sentence`, then exactly one trace id line for
 * `traceId` and its copy button, and nothing else: the whole text is the
 * sentence followed by the line, so no code, message or path can sit in it.
 */
export async function expectSentenceWithTraceId(
  container: Locator,
  sentence: string,
  traceId: string,
): Promise<void> {
  await expect(container).toHaveText(`${sentence}${TRACE_ID_PREFIX}${traceId}${COPY_TEXT}`);
  await expect(container.getByText(`${TRACE_ID_PREFIX}${traceId}`, { exact: true })).toBeVisible();
  await expect(container.getByRole("button", { name: COPY_NAME, exact: true })).toHaveCount(1);
  await expect(container.getByRole("button", { name: COPY_NAME, exact: true })).not.toBeFocused();
}

/** Asserts `container` shows only `sentence`: no trace id line and no copy button (07-01-S75). */
export async function expectSentenceWithoutTraceId(
  container: Locator,
  sentence: string,
): Promise<void> {
  await expect(container).toHaveText(sentence);
  await expect(container.getByText(TRACE_ID_PREFIX)).toHaveCount(0);
  await expect(container.getByRole("button", { name: COPY_NAME })).toHaveCount(0);
}
