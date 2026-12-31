/**
 * A PDF of the instructions inside the page, through the public entry with all
 * its security headers (annotation-workspace-instructions 7.4; spec 04-02
 * §說明檔案的三種預覽). Only the browser's full build has a PDF viewer, so the
 * whole file runs on it, and says so first. A frame alone proves nothing: that
 * the pages are there is proved by the colour each has of its own. Words copied
 * out of the PDF are no steady proof: the viewer selects them in its own time,
 * and a copy pressed at the same moment, as no person does, finds nothing.
 */
import type { Locator, Page, Request } from "@playwright/test";

import {
  FILE_PATH,
  PDF_COLOURS,
  closeButton,
  fileRow,
  guideMarkdown,
  guidePdf,
  guidePicture,
  guidelineWindow,
} from "../shared/annotation-guidelines.ts";
import { DESKTOP } from "../shared/annotation-list-page.ts";
import {
  annotationCard,
  guidelineColumn,
  saveButton,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expectSecurityHeadersOnce } from "../shared/entry-headers.ts";
import { EntryMember } from "../shared/entry-member.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { toast } from "../shared/task-list-page.ts";
import { SINGLE_OUTPUT, type FilePart } from "../shared/task-settings.ts";

// Traces of this authenticated journey would contain credentials and cookies.
test.use({ channel: "chromium", trace: "off", viewport: DESKTOP });

const MB = 1000 * 1000;

/** What the page did that it must not do. */
interface Watched {
  downloads: number;
  tabs: number;
}

/** The member on his item of a new task with these files. */
async function opened(page: Page, files: readonly FilePart[]) {
  test.slow();
  const member = await EntryMember.signIn(page.context().request);
  const payload = { ...SINGLE_OUTPUT, name: "Public entry guideline files", samplingValue: 1 };
  const { taskId, itemId } = await member.publish(payload, files);
  const seen: Watched = { downloads: 0, tabs: 0 };
  page.on("download", () => (seen.downloads += 1));
  page.context().on("page", () => (seen.tabs += 1));
  await page.addInitScript(() => {
    const violations: string[] = [];
    Object.assign(window, { violations });
    document.addEventListener("securitypolicyviolation", ({ violatedDirective }) =>
      violations.push(violatedDirective),
    );
  });
  await page.goto(workspaceAddress({ taskId }, itemId));
  await expect(annotationCard(page)).toBeVisible();
  expect(await page.evaluate(() => navigator.pdfViewerEnabled)).toBe(true);
  return { member, taskId, seen };
}

const violationsOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { violations: string[] }).violations);

/** Opens the PDF and gives its frame. */
async function openPdf(page: Page): Promise<Locator> {
  await fileRow(guidelineColumn(page), "guide.pdf").click();
  const frame = guidelineWindow(page).getByTitle("guide.pdf");
  await expect(frame).toBeVisible();
  return frame;
}

/** How many of the pixels of `frame` have about each colour of the PDF's pages. */
async function colours(page: Page, frame: Locator): Promise<number[]> {
  const picture = (await frame.screenshot()).toString("base64");
  return page.evaluate(
    async ({ source, wanted }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("no canvas");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const found = wanted.map(() => 0);
      for (let at = 0; at < data.length; at += 4) {
        wanted.forEach((colour, index) => {
          if (colour.every((part, offset) => Math.abs((data[at + offset] ?? 0) - part) < 24))
            found[index] = (found[index] ?? 0) + 1;
        });
      }
      return found;
    },
    { source: picture, wanted: PDF_COLOURS.map((colour) => [...colour]) },
  );
}

/**
 * Presses into the middle of the PDF until the focus is in its frame. On a slow
 * machine a press before the viewer is ready can be lost and leave the focus on the
 * page, so the first page is there before the first press, and a lost one is made again.
 */
async function pressInto(page: Page, frame: Locator): Promise<void> {
  await expect
    .poll(async () => (await colours(page, frame))[0], { timeout: 15_000 })
    .toBeGreaterThan(5000);
  await expect(async () => {
    const box = await frame.boundingBox();
    if (box === null) throw new Error("the frame is not drawn");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.75);
    await expect(frame).toBeFocused({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test("[04-02-S50] PDF 不開新分頁: its pages are really on the page, and no rule is broken", async ({
  page,
}) => {
  const { seen } = await opened(page, [guidePdf()]);

  const frame = await openPdf(page);

  await expect(guidelineWindow(page).getByRole("heading", { level: 2 })).toHaveText("guide.pdf");
  // More than a small picture of a page at the side has: the page itself is there.
  const large = 20_000;
  await expect.poll(async () => (await colours(page, frame))[0]).toBeGreaterThan(large);
  await pressInto(page, frame);
  for (const [index] of PDF_COLOURS.entries()) {
    if (index === 0) continue;
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, 300);
        return (await colours(page, frame))[index];
      })
      .toBeGreaterThan(large);
  }

  expect(seen).toEqual({ downloads: 0, tabs: 0 });
  expect(await violationsOf(page)).toEqual([]);
  // The watch works: what the policy forbids is seen.
  await page.evaluate(() => {
    const forbidden = document.createElement("iframe");
    forbidden.src = URL.createObjectURL(new Blob(["x"], { type: "application/pdf" }));
    document.body.append(forbidden);
  });
  await expect.poll(() => violationsOf(page)).toEqual(["frame-src"]);
});

test("三條關閉路徑、焦點歸還: a PDF closes in each way, and the focus is back on its row", async ({
  page,
}) => {
  await opened(page, [guidePdf()]);
  const row = fileRow(guidelineColumn(page), "guide.pdf");
  const ways: Readonly<Record<string, () => Promise<void>>> = {
    "the close button": () => closeButton(page).click(),
    "a press beside it": () => page.mouse.click(4, 4),
    Escape: () => page.keyboard.press("Escape"),
    "Escape, after he was in the PDF": async () => {
      await pressInto(page, guidelineWindow(page).getByTitle("guide.pdf"));
      await closeButton(page).focus();
      await page.keyboard.press("Escape");
    },
  };
  for (const [way, close] of Object.entries(ways)) {
    await test.step(way, async () => {
      await openPdf(page);
      await expect(closeButton(page)).toBeFocused();
      await close();
      await expect(guidelineWindow(page)).toHaveCount(0);
      await expect(row).toBeFocused();
    });
  }
});

test("看預覽的時間算作答: the seconds inside the PDF are in what is sent", async ({ page }) => {
  await opened(page, [guidePdf()]);
  const frame = await openPdf(page);
  await pressInto(page, frame);
  const inside = Date.now();
  await expect.poll(() => Date.now() - inside, { timeout: 10_000 }).toBeGreaterThan(4000);
  const spent = Date.now() - inside;
  // He was in it the whole time.
  await expect(frame).toBeFocused();
  await closeButton(page).click();

  const sent = page.waitForRequest((request) => /\/annotation-draft\b/.test(request.url()));
  await saveButton(page).click();

  const { leadTimeMs } = (await sent).postDataJSON() as { leadTimeMs: number };
  expect(leadTimeMs).toBeGreaterThanOrEqual(spent - 1500);
  await expect(toast(page)).toContainText("已儲存");
});

test("PDF 不下載兩次: the question before the frame stops at the headers of 20 MB", async ({
  page,
}) => {
  const file = guidePdf("guide.pdf", 19 * MB);
  await opened(page, [file]);
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable");
  const asked: string[] = [];
  const received = new Map<string, number>();
  session.on("Network.requestWillBeSent", ({ requestId, request }) => {
    if (FILE_PATH.test(new URL(request.url).pathname) && request.method === "GET")
      asked.push(requestId);
  });
  session.on("Network.dataReceived", ({ requestId, dataLength }) => {
    received.set(requestId, (received.get(requestId) ?? 0) + dataLength);
  });
  const stopped = page.waitForEvent("requestfailed", (request: Request) =>
    FILE_PATH.test(new URL(request.url()).pathname),
  );

  const frame = await openPdf(page);

  expect((await stopped).failure()?.errorText).toBe("net::ERR_ABORTED");
  await expect.poll(async () => (await colours(page, frame))[0]).toBeGreaterThan(5000);
  expect(asked.length).toBeGreaterThanOrEqual(1);
  expect(received.get(asked[0]!) ?? 0).toBeLessThan(file.buffer.length / 4);
});

test("檔案下載沒有重複的安全標頭: a PDF, a picture and Markdown of the workspace", async ({
  page,
}) => {
  const files = [guidePdf(), await guidePicture(page), guideMarkdown("# 判準")];
  const { member, taskId } = await opened(page, files);
  const { guidelineId } = await member.workspace(taskId);

  for (const [index, disposition] of ["inline", "attachment", "attachment"].entries()) {
    const read = await member.request.get(
      `/api/v1/tasks/${taskId}/acting-roles/annotator/annotation-guideline-files/${String(index)}?runType=dry_run&guidelineId=${String(guidelineId)}`,
    );
    expect(read.status()).toBe(200);
    expect(read.headers()["content-disposition"]).toContain(disposition);
    expect((await read.body()).equals(files[index]!.buffer)).toBe(true);
    await expectSecurityHeadersOnce(member.request, read);
  }
});
