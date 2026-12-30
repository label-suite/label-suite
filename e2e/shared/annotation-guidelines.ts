/**
 * Tasks whose annotators have instructions with files, and the files themselves
 * (annotation-workspace-instructions tasks 7.1). The files go in with the create
 * request, as New Task sends them, so the platform checks and keeps them; only a
 * file that is gone is made by shared/task_db.py, because no page can lose one.
 * All content is made up and says nothing about a ground truth (Hard Rule 6).
 */
import type { Locator, Page } from "@playwright/test";

import type { TestAccount } from "./accounts.ts";
import type { Context, PublishedTask } from "./annotation-list-page.ts";
import { READABLE } from "./annotation-workspace-page.ts";
import { expect } from "./fixtures/index.ts";
import {
  SINGLE_OUTPUT,
  apiOrigin,
  createConfiguredTask,
  csrfOf,
  dataOf,
  readSettings,
  settingsApi,
  type FilePart,
} from "./task-settings.ts";
import { runHelper } from "./tasks.ts";
import { endRound } from "./round-end.ts";
import { addTeam, alsoAnnotate, closeCycle, publishRound } from "./trial-rounds.ts";

/** The colours of the pages of {@link guidePdf}, as red, green and blue. */
export const PDF_COLOURS = [
  [214, 40, 57],
  [30, 136, 72],
  [36, 72, 201],
] as const;

/** What page `n` of {@link guidePdf} says; no other page says it. */
export const pdfText = (n: number): string => `CANARY guide page ${String(n)}`;

/**
 * A real PDF of A4 pages, each with words and a block of colour of its own.
 *
 * @param name The file's name.
 * @param size Pads it to that many bytes with a stream no page uses.
 */
export function guidePdf(name = "guide.pdf", size = 0): FilePart {
  const objects: string[] = [];
  const kids = PDF_COLOURS.map((_, index) => `${String(4 + index * 2)} 0 R`).join(" ");
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${String(PDF_COLOURS.length)} >>`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  PDF_COLOURS.forEach((colour, index) => {
    const paint = colour.map((part) => (part / 255).toFixed(4)).join(" ");
    const content = `${paint} rg 60 470 475 300 re f 0 g BT /F1 28 Tf 60 400 Td (${pdfText(index + 1)}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${String(5 + index * 2)} 0 R >>`,
      `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
    );
  });
  const write = (padding: number): Buffer => {
    const all =
      padding === 0
        ? objects
        : [
            ...objects,
            `<< /Length ${String(padding)} >>\nstream\n${" ".repeat(padding)}\nendstream`,
          ];
    let body = "%PDF-1.7\n";
    const places = all.map((object, index) => {
      const at = body.length;
      body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
      return `${String(at).padStart(10, "0")} 00000 n \n`;
    });
    const count = String(all.length + 1);
    const table = `xref\n0 ${count}\n0000000000 65535 f \n${places.join("")}`;
    return Buffer.from(
      `${body}${table}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${String(body.length)}\n%%EOF\n`,
      "latin1",
    );
  };
  const least = write(0).length;
  return {
    name,
    mimeType: "application/pdf",
    buffer: write(size > least ? size - least : 0),
  };
}

/** A real picture of some size: what `page` shows now. */
export async function guidePicture(page: Page, name = "example.png"): Promise<FilePart> {
  return { name, mimeType: "image/png", buffer: await page.screenshot() };
}

/** A Markdown file. */
export function guideMarkdown(text: string, name = "guide.md"): FilePart {
  return { name, mimeType: "text/markdown", buffer: Buffer.from(text) };
}

/** What {@link guidedTask} may change. */
export interface GuidedTaskOptions {
  /** The instructions for annotators; the usual ones of a readable task by default. */
  text?: string;
  /** The task asks them to read first. */
  asksToRead?: boolean;
  /** How many items the round lists; 3 by default. */
  samples?: number;
  /** People who annotate another task, and this one as well. */
  alsoAnnotating?: readonly TestAccount[];
}

/** Creates a task whose annotators have these files, gives it a team and publishes its first round. */
export async function guidedTask(
  leaderPage: Page,
  files: readonly FilePart[],
  { text, asksToRead = false, samples = 3, alsoAnnotating = [] }: GuidedTaskOptions = {},
): Promise<PublishedTask> {
  const task = await createConfiguredTask(
    leaderPage,
    {
      ...SINGLE_OUTPUT,
      ...READABLE,
      ...(text === undefined ? {} : { annotatorGuidelineText: text }),
      forceGuideline: asksToRead,
      samplingValue: samples,
    },
    files,
  );
  const team = await addTeam(leaderPage, task.id);
  if (alsoAnnotating.length > 0) {
    const members = alsoAnnotating.flatMap(({ email }) => ["--member", `${email}:annotator`]);
    runHelper(["add-members", "--task", task.id, ...members]);
    alsoAnnotate(task.id, alsoAnnotating);
  }
  await publishRound(leaderPage, task.id);
  return { task, team };
}

/**
 * Ends the round, puts other files in the place of the annotators' and publishes
 * the next round, which holds the new version of the instructions.
 */
export async function replaceGuidelineFiles(
  leaderPage: Page,
  taskId: string,
  files: readonly FilePart[],
): Promise<void> {
  await endRound(leaderPage, taskId);
  await closeCycle(leaderPage, taskId);
  const settings = (await readSettings(leaderPage, taskId)) as {
    revision: string;
    guideline: { annotator: { text: string }; forceGuideline: boolean };
  };
  const { annotator, forceGuideline } = settings.guideline;
  const form = new FormData();
  form.append(
    "payload",
    JSON.stringify({
      revision: settings.revision,
      annotatorGuidelineText: annotator.text,
      reviewerGuidelineText: "",
      keptAnnotatorAttachments: [],
      keptReviewerAttachments: [],
      forceGuideline,
    }),
  );
  for (const { name, mimeType, buffer } of files)
    form.append(
      "annotatorAttachments",
      new File([new Uint8Array(buffer)], name, { type: mimeType }),
    );
  const saved = await leaderPage
    .context()
    .request.put(`${await apiOrigin(leaderPage)}${settingsApi(taskId, "task-guideline")}`, {
      headers: { "X-CSRF-Token": await csrfOf(leaderPage) },
      multipart: form,
    });
  await dataOf(saved);
  await publishRound(leaderPage, taskId);
}

/** Takes the annotators' file at a place out of the storage; the platform still lists it. */
export function loseGuidelineFile(taskId: string, index = 0): void {
  runHelper(["lose-guideline-file", "--task", taskId, "--index", String(index)]);
}

/** The path of the files the workspace reads. */
export const FILE_PATH = /\/acting-roles\/annotator\/annotation-guideline-files\/\d+$/;

/** Reads a file as the annotator signed in on `page`, for the version her workspace has. */
export async function readGuidelineFile(
  page: Page,
  { taskId, runType = "dry_run" }: Context,
  index: number,
): Promise<{ status: number; type: string; body: Buffer }> {
  const base = `${await apiOrigin(page)}/api/v1/tasks/${taskId}/acting-roles/annotator`;
  const { request } = page.context();
  const frame = await request.get(`${base}/annotation-workspace?runType=${runType}`);
  expect(frame.status()).toBe(200);
  const { data } = (await frame.json()) as { data: { guidelineId: string } };
  const read = await request.get(
    `${base}/annotation-guideline-files/${String(index)}?runType=${runType}&guidelineId=${data.guidelineId}`,
  );
  return {
    status: read.status(),
    type: read.headers()["content-type"] ?? "",
    body: await read.body(),
  };
}

/**
 * Notes from now on whether a window ever draws `text`, or any picture, however
 * briefly; what it returns tells what was seen.
 */
export async function watchWindows(page: Page, text: string): Promise<() => Promise<string[]>> {
  await page.evaluate((old) => {
    const seen: string[] = [];
    Object.assign(window, { seenInWindows: seen });
    new MutationObserver(() => {
      const shown = document.querySelector("[role=dialog]");
      if (shown?.textContent?.includes(old) === true) seen.push(old);
      if (shown?.querySelector("img") != null) seen.push("a picture");
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }, text);
  return () =>
    page.evaluate(() => (window as unknown as { seenInWindows: string[] }).seenInWindows);
}

/** The rows of the files in `place`: the right column or the phone's drawer. */
export function fileRows(place: Locator): Locator {
  return place.getByTestId("ws-guideline-file-item");
}

/** The row of a file, in either language. */
export function fileRow(place: Locator, name: string): Locator {
  return fileRows(place).filter({
    has: place.page().getByTestId("ws-guideline-file-name").getByText(name, { exact: true }),
  });
}

/** The window that is open: a preview or the instructions to read first. */
export function guidelineWindow(page: Page): Locator {
  return page.getByRole("dialog");
}

/** The one button that closes a preview. */
export function closeButton(page: Page): Locator {
  return guidelineWindow(page).getByRole("button", {
    name: /^(關閉(圖片| PDF | Markdown )預覽|Close (image|PDF|Markdown) preview)$/,
  });
}

/** 「我已閱讀，開始標記」. */
export function startButton(page: Page): Locator {
  return guidelineWindow(page).getByTestId("ws-guideline-gate-confirm");
}

/** 「返回標記清單」 of the instructions to read first. */
export function backToList(page: Page): Locator {
  return guidelineWindow(page).getByTestId("ws-guideline-gate-back");
}

/** The instructions in the window. */
export function gateBody(page: Page): Locator {
  return guidelineWindow(page).getByTestId("ws-guideline-gate-body");
}
