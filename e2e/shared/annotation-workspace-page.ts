/**
 * Locators, addresses and reads the annotation workspace journeys share
 * (annotation-workspace-open tasks 8.1 to 8.6). The task, the team, the list's
 * page and signing in as another person come from annotation-list-page.ts; what
 * an annotator is given is read through the workspace's own endpoints with her
 * session. Nothing here reads an answer (Hard Rule 6). Waits are web-first
 * assertions; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import type { AnnotationWorkspaceOutputTypeData } from "../../frontend/src/api/generated/label-suite.schemas.ts";

import { publishedTask, trail, type Context, type PublishedTask } from "./annotation-list-page.ts";
import { expect } from "./fixtures/index.ts";
import { OUTPUT_COLUMN, apiOrigin, dataOf, type TaskPayload } from "./task-settings.ts";
import type { TeamOptions } from "./trial-rounds.ts";

export const WORKSPACE_PATH = "/annotation/annotation-workspace";
export const GUIDELINE_TEXT = "先讀完整句，再判斷。\n同一句有兩種意思時，以主要的為準。";

/** What makes a question readable: one input column with a made-up sentence, and instructions. */
export const READABLE: Partial<TaskPayload> = {
  fieldRoles: { text: "input", [OUTPUT_COLUMN]: "output" },
  annotatorGuidelineText: GUIDELINE_TEXT,
};

/** What {@link readableTask} may change. */
export interface ReadableTaskOptions {
  /** How many items the round lists; 10 by default. */
  samples?: number;
  /** More of the task's payload. */
  payload?: Partial<TaskPayload>;
  /** The team; two annotators, a reviewer and an arbiter by default. */
  team?: TeamOptions;
  /** The records carry `DATASET_MARKS`. */
  marked?: boolean;
}

/** `publishedTask` with sentences the workspace really shows. */
export function readableTask(
  leaderPage: Page,
  { samples = 10, payload = {}, team = {}, marked = false }: ReadableTaskOptions = {},
): Promise<PublishedTask> {
  return publishedTask(leaderPage, samples, { ...READABLE, ...payload }, team, [], marked);
}

/** The workspace's address for an item, with `role` and `run_type` written in full. */
export function workspaceAddress(
  { taskId, role = "annotator", runType = "dry_run", more = "" }: Context,
  itemId: string,
): string {
  return `${WORKSPACE_PATH}?task_id=${taskId}&sample_id=${itemId}&role=${role}&run_type=${runType}${more}`;
}

/** The item in the page's address. */
export function sampleInAddress(page: Page): string | null {
  return new URL(page.url()).searchParams.get("sample_id");
}

/** The left column. */
export function sampleColumn(page: Page): Locator {
  return page.getByRole("navigation", { name: "標記清單", exact: true });
}

/** The loaded rows of the left column. */
export function sampleRows(page: Page): Locator {
  return sampleColumn(page).getByTestId("ws-sample-item");
}

/** The row of the item in the address. */
export function currentRow(page: Page): Locator {
  return sampleColumn(page).locator('[aria-current="true"]');
}

/** The row at a place, from 1. */
export function rowAt(page: Page, position: number): Locator {
  return sampleRows(page).filter({
    has: page.getByTestId("ws-sample-position").getByText(String(position), { exact: true }),
  });
}

/** The question card. */
export function questionCard(page: Page): Locator {
  return page.getByTestId("ws-question-card");
}

/** The whole text of the question's fields. */
export function questionText(page: Page): Locator {
  return questionCard(page).getByTestId("ws-field-text");
}

/** 「上一筆」. */
export function previousButton(page: Page): Locator {
  return page.getByRole("button", { name: "上一筆", exact: true });
}

/** 「下一筆」. */
export function nextButton(page: Page): Locator {
  return page.getByRole("button", { name: "下一筆", exact: true });
}

/** 「3 / 10 已送出」. */
export function progressText(page: Page): Locator {
  return page.getByTestId("ws-progress-text");
}

/** 「說明與檔案」 beside the question; it is not there on a phone. */
export function guidelineColumn(page: Page): Locator {
  return page.getByRole("complementary", { name: "說明與檔案", exact: true });
}

/** 「說明與檔案」 on a phone. */
export function guidelineDrawer(page: Page): Locator {
  return page.getByTestId("ws-guideline-drawer");
}

/** The handle of the phone's drawer. */
export function drawerHandle(page: Page): Locator {
  return page.getByTestId("ws-guideline-mobile-drawer-handle");
}

/** The breadcrumb's level at `index`, from 0. */
export function crumb(page: Page, index: number): Locator {
  return trail(page).locator('li:not([role="presentation"])').nth(index);
}

/** Expects the workspace to stand at a place: the breadcrumb, the current row and the question. */
export async function expectPlace(page: Page, position: number, total: number): Promise<void> {
  await expect(crumb(page, 2)).toHaveText(`樣本 ${String(position)} / ${String(total)}`);
  await expect(currentRow(page).getByTestId("ws-sample-position")).toHaveText(String(position));
  await expect(questionText(page).first()).toBeVisible();
}

/** Opens `address` and waits for the question of the item. */
export async function openWorkspace(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await expect(questionText(page).first()).toBeVisible();
  await expect(currentRow(page)).toBeVisible();
}

/** The workspace as `getAnnotationWorkspace` answers `page`'s person. */
export interface WorkspaceFrame {
  /** The task's name. */
  taskName: string;
  /** How many items are hers. */
  itemCount: number;
  /** How many of them she has submitted. */
  submittedCount: number;
  /** The task's output types with their settings. */
  outputTypes: AnnotationWorkspaceOutputTypeData[];
  /** The annotators' instructions. */
  guidelineText: string;
  /** The item that would be opened. */
  currentItem: { datasetItemId: string; position: number } | null;
}

/** One item of the person's own share as `listAnnotationWorkspaceItems` answers. */
export interface OwnItem {
  /** The platform id of the item. */
  datasetItemId: string;
  /** Its place in her own share, from 1. */
  position: number;
  /** The completion state. */
  status: "submitted" | "saved" | "pending";
  /** The summary, or null. */
  summary: string | null;
}

/** Reads one of the workspace's endpoints as `page`'s person. */
async function read(
  page: Page,
  { taskId, role, runType }: Context,
  rest: string,
): Promise<unknown> {
  const response = await page
    .context()
    .request.get(
      `${await apiOrigin(page)}/api/v1/tasks/${taskId}/acting-roles/${role ?? "annotator"}/${rest}runType=${runType ?? "dry_run"}`,
    );
  return dataOf(response);
}

/** What the workspace says of her share, asked about `itemId` or about none. */
export async function readWorkspace(
  page: Page,
  context: Context,
  itemId?: string,
): Promise<WorkspaceFrame> {
  const asked = itemId === undefined ? "" : `datasetItemId=${itemId}&`;
  return (await read(page, context, `annotation-workspace?${asked}`)) as WorkspaceFrame;
}

/** Her own items, in order; the first 100. */
export async function readOwnItems(page: Page, context: Context): Promise<OwnItem[]> {
  const answer = await read(page, context, "annotation-workspace-items?limit=100&");
  return (answer as { items: OwnItem[] }).items;
}

/** The card with the answers. */
export function annotationCard(page: Page): Locator {
  return page.getByTestId("ws-annotation-card");
}

/** The block of one output type, by the name it has; 「整合預覽」 for the two in one. */
export function answerBlock(page: Page, name: string): Locator {
  return annotationCard(page).getByRole("region", { name, exact: true });
}

/** The text of a block that ranges are marked in; of a pair the one at `segment`. */
export function markedText(block: Locator, segment = 0): Locator {
  return block.getByTestId("sequence-source-text").nth(segment);
}

/** The rows of a block's list of marks. */
export function markRows(block: Locator): Locator {
  return block.getByRole("listitem").filter({ has: block.page().getByText(/^\(\d+, \d+\)$/) });
}

/** The rows of a block's list over a dialogue, whether or not a mark says where it is. */
export function dialogueMarkRows(block: Locator): Locator {
  return block
    .getByRole("listitem")
    .filter({ has: block.page().locator("[style*='--badge-color']") });
}

/** 「顯示已標實體」 or 「純文字」 of a block over a dialogue. */
export function viewButton(block: Locator, view: "entities" | "plain"): Locator {
  return block.getByTestId(`dialogue-view-${view}`);
}

/** What a dialogue says about the last selection, in sight over its end. */
export function selectionTray(block: Locator): Locator {
  return block.getByTestId("dialogue-selection-tray");
}

/** How many marks of a dialogue are kept without being drawn. */
export function markNotes(block: Locator): Locator {
  return block.getByTestId("mark-notes");
}

/** The rows of a block's list of triples. */
export function tripleRows(block: Locator): Locator {
  return block.getByTestId("relation-triple-row");
}

/** 「無法判定」 of a block; the name of the output type when the two are in one. */
export function bypassTick(block: Locator, outputType?: string): Locator {
  const name = outputType === undefined ? "" : `${outputType}：`;
  return block.getByRole("button", { name: `${name}無法判定 (Bypass)`, exact: true });
}

/**
 * Where character `position` of a text begins on the screen, or where the text
 * ends. Positions count characters, as the answers do; the browser's own
 * ranges count UTF-16 units.
 */
async function pointOf(text: Locator, position: number): Promise<{ x: number; y: number }> {
  return text.evaluate((element, at) => {
    const whole = element.textContent ?? "";
    let left = Array.from(whole).slice(0, at).join("").length;
    const atEnd = left === whole.length;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const length = node.textContent?.length ?? 0;
      if (left < length || (atEnd && left === length)) {
        const range = document.createRange();
        range.setStart(node, atEnd ? left - 1 : left);
        range.setEnd(node, atEnd ? left : left + 1);
        const boxes = range.getClientRects();
        const box = boxes[atEnd ? boxes.length - 1 : 0];
        if (box === undefined) throw new Error("the character is not drawn");
        return { x: atEnd ? box.right : box.left, y: box.top + box.height / 2 };
      }
      left -= length;
    }
    throw new Error("the text is shorter than the position");
  }, position);
}

/**
 * Brings a text into sight and waits until it stands still: rows a browser has
 * not drawn yet have a guessed height, so what is below may move once more.
 */
export async function standStill(text: Locator): Promise<void> {
  await text.scrollIntoViewIfNeeded();
  await text.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        let last = Number.NaN;
        let same = 0;
        const look = () => {
          const { top } = element.getBoundingClientRect();
          same = top === last ? same + 1 : 0;
          last = top;
          if (same >= 3) resolve();
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
  );
}

/** Drags the mouse from character `start` of `from` to character `end` of `to`. */
export async function dragBetween(
  from: Locator,
  start: number,
  to: Locator,
  end: number,
): Promise<void> {
  await standStill(from);
  const first = await pointOf(from, start);
  const last = await pointOf(to, end);
  const { mouse } = from.page();
  await mouse.move(first.x, first.y);
  await mouse.down();
  await mouse.move(last.x, last.y, { steps: 8 });
  await mouse.up();
}

/** Selects characters [start, end) of a text with the mouse. */
export async function dragOver(text: Locator, start: number, end: number): Promise<void> {
  await dragBetween(text, start, text, end);
}

/** Selects characters [start, end) of a text with the keyboard alone; `Enter` finishes it. */
export async function keyOver(text: Locator, start: number, end: number): Promise<void> {
  await text.focus();
  await text.press("Home");
  for (let at = 0; at < start; at += 1) await text.press("ArrowRight");
  for (let at = start; at < end; at += 1) await text.press("Shift+ArrowRight");
  await text.press("Enter");
}

/** What the browser itself has selected. */
export function selectedText(page: Page): Promise<string> {
  return page.evaluate(() => window.getSelection()?.toString() ?? "");
}

/**
 * Puts a finger on a text, selects characters [start, end) as a long press and
 * its handles do, and lifts the finger. A journey can move no handle of the
 * system, so the selection is set by script between the real touch events. Use
 * it in a context with a touch screen.
 *
 * @param text The text.
 * @param start The first character.
 * @param end One past the last character.
 * @param adjust Keeps the selection there is, and moves only its end.
 * @param held Waited for while the finger is still down on the finished selection.
 */
export async function touchOver(
  text: Locator,
  start: number,
  end: number,
  adjust = false,
  held?: () => Promise<void>,
): Promise<void> {
  await text.scrollIntoViewIfNeeded();
  const point = await pointOf(text, end - 1);
  const session = await text.page().context().newCDPSession(text.page());
  const finger = { x: point.x + 2, y: point.y };
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [finger] });
  await text.evaluate(
    (element, { from, to, extend }) => {
      const whole = Array.from(element.textContent ?? "");
      const placeOf = (position: number): [Node, number] => {
        let left = whole.slice(0, position).join("").length;
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const length = node.textContent?.length ?? 0;
          if (left <= length) return [node, left];
          left -= length;
        }
        throw new Error("the text is shorter than the position");
      };
      const selection = window.getSelection();
      if (selection === null) throw new Error("no selection");
      if (extend) {
        selection.extend(...placeOf(to));
        return;
      }
      element.dispatchEvent(new Event("selectstart", { bubbles: true }));
      selection.setBaseAndExtent(...placeOf(from), ...placeOf(to));
    },
    { from: start, to: end, extend: adjust },
  );
  await held?.();
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

/**
 * Puts a finger down again on the selection there is, moves its end to
 * character `end` of another text and lifts it, set by script as in {@link touchOver}.
 */
export async function touchInto(text: Locator, end: number): Promise<void> {
  const point = await pointOf(text, end - 1);
  const session = await text.page().context().newCDPSession(text.page());
  const finger = { x: point.x + 2, y: point.y };
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [finger] });
  await text.evaluate((element, to) => {
    const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
    if (node === null) throw new Error("the text is empty");
    window.getSelection()?.extend(node, to);
  }, end);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

/** The three buttons that fill a triple, and 「新增」. */
export const TRIPLE_STEPS = ["E1/Arg1", "Relation", "E2/Arg2"] as const;

/** Presses a button of a block by its whole name: a label, a type or a step. */
export async function pressIn(block: Locator, name: string): Promise<void> {
  await block.getByRole("button", { name, exact: true }).click();
}

/** Drags a slider to a share of its track, from 0 to 1. */
export async function slideTo(slider: Locator, share: number): Promise<void> {
  await slider.scrollIntoViewIfNeeded();
  const track = await slider.boundingBox();
  if (track === null) throw new Error("the slider is not drawn");
  const y = track.y + track.height / 2;
  const { mouse } = slider.page();
  await mouse.move(track.x + track.width / 2, y);
  await mouse.down();
  await mouse.move(track.x + 8 + (track.width - 16) * share, y, { steps: 5 });
  await mouse.up();
}

/** The row at the bottom that says what is saved and holds the two buttons. */
export function actionRow(page: Page): Locator {
  return page.getByRole("region", { name: /^(儲存與送出|Save and submit)$/ });
}

/** 「儲存草稿」. */
export function saveButton(page: Page): Locator {
  return actionRow(page).getByTestId("ws-save-btn");
}

/** 「送出標記」. */
export function submitButton(page: Page): Locator {
  return actionRow(page).getByTestId("ws-submit-btn");
}

/** What the row says is saved: 「尚未儲存」, 「尚未儲存的變更」 or 「上次儲存於…」. */
export function saveState(page: Page): Locator {
  return actionRow(page).getByTestId("ws-autosave-status");
}

/** 「上次儲存於 12/23 14:05」, in the browser's own time zone. */
export const SAVED_AT = /^上次儲存於 \d{2}\/\d{2} \d{2}:\d{2}$/;

/** The one line above the two buttons, which also says why one is off. */
export function actionNote(page: Page): Locator {
  return actionRow(page).getByTestId("ws-action-note");
}

/** The question before a tab with unsaved answers is closed. */
export function unsavedDialog(page: Page): Locator {
  return page.getByRole("alertdialog", {
    name: /^(放棄還沒儲存的標記？|Discard unsaved annotations\?)$/,
  });
}

/** 「取消」 of {@link unsavedDialog}. */
export function keepButton(page: Page): Locator {
  return unsavedDialog(page).getByRole("button", { name: /^(取消|Cancel)$/ });
}

/** 「放棄變更」 of {@link unsavedDialog}. */
export function discardButton(page: Page): Locator {
  return unsavedDialog(page).getByRole("button", { name: /^(放棄變更|Discard changes)$/ });
}

/** The reason's box of a block whose 「無法判定」 is ticked. */
export function reasonBox(block: Locator): Locator {
  return block.getByRole("textbox", {
    name: /^(無法判定的理由|Reason for marking this undecidable)$/,
  });
}

/** Opens `address` and waits until the item can be answered; its question may be in a control. */
export async function openToAnswer(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await expect(annotationCard(page)).toBeVisible();
  await expect(actionRow(page)).toBeVisible();
}
