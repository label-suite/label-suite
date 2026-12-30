/**
 * An annotator reads the task's instructions and their files while she works
 * (annotation-workspace-instructions 7.2; spec 04-02 §右欄 第 4–10 條, §說明檔案的三種
 * 預覽). The files are real ones the platform keeps. This browser has no viewer
 * for a PDF, which is just the case S390 is about; a real PDF on the page is
 * looked at in public-entry/annotation-guideline-pdf.spec.ts.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import {
  closeButton,
  fileRow,
  fileRows,
  FILE_PATH,
  guideMarkdown,
  guidePdf,
  guidePicture,
  guidedTask,
  guidelineWindow,
  loseGuidelineFile,
  readGuidelineFile,
  replaceGuidelineFiles,
  watchWindows,
} from "../shared/annotation-guidelines.ts";
import { DESKTOP, PHONE, TABLET, signedInPerson } from "../shared/annotation-list-page.ts";
import { readAnswer } from "../shared/annotation-submission.ts";
import { LABELS } from "../shared/annotation-work.ts";
import {
  GUIDELINE_TEXT,
  answerBlock,
  drawerHandle,
  expectPlace,
  guidelineDrawer,
  nextButton,
  questionText,
  readOwnItems,
  saveButton,
  submitButton,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { boxOf, expectNoSideScroll, member, toast } from "../shared/task-list-page.ts";
import type { FilePart } from "../shared/task-settings.ts";
import { setTaskMember } from "../shared/tasks.ts";

const PDF_SENTENCE = "這個瀏覽器不能在頁面裡顯示 PDF。你可以下載後再看。";
const PDF_SENTENCE_EN =
  "This browser can't show PDFs on the page. You can download the file instead.";
const CANNOT_OPEN = "無法開啟「guide.pdf」。標記可以照常進行。";
const CANNOT_OPEN_EN = "Cannot open “guide.pdf”. You can keep annotating.";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("說明檔案負責人"));
});

/** The right column, in either language. */
const guidelineColumn = (page: Page): Locator => page.getByTestId("ws-guideline-panel");

/** An annotator of a new task with these files, on her first item. */
async function reader(
  browser: Browser,
  leaderPage: Page,
  files: readonly FilePart[],
  viewport = DESKTOP,
) {
  const { task, team } = await guidedTask(leaderPage, files);
  const { page, context } = await signedInPerson(browser, team.annotators[0]!, viewport);
  const scope = { taskId: task.id };
  const items = await readOwnItems(page, scope);
  // A phone has no list beside the question to wait for.
  await page.goto(workspaceAddress(scope, items[0]!.datasetItemId));
  await expect(questionText(page).first()).toBeVisible();
  return { task, page, context, scope, items };
}

/** Opens a file from its row and waits for the window. */
async function preview(page: Page, name: string, place = guidelineColumn(page)): Promise<Locator> {
  await fileRow(place, name).click();
  await expect(guidelineWindow(page)).toBeVisible();
  return guidelineWindow(page);
}

test("the files the platform keeps are the ones that were sent, each with its own type", async ({
  browser,
  page,
}) => {
  const files = [guidePdf(), await guidePicture(page), guideMarkdown("# 判準")];
  const person = await reader(browser, page, files);

  for (const [index, type] of [
    "application/pdf",
    "image/png",
    "text/markdown; charset=utf-8",
  ].entries()) {
    const read = await readGuidelineFile(person.page, person.scope, index);
    expect(read).toMatchObject({ status: 200, type });
    expect(read.body.equals(files[index]!.buffer)).toBe(true);
  }
});

test("[04-02-S38] 右欄任務說明區有名稱與操作指引", async ({ browser, page }) => {
  const person = await reader(browser, page, [guideMarkdown("# 判準")]);
  const column = guidelineColumn(person.page);
  const guide = column.getByTestId("ws-task-guide");
  const words = (title: string, small: string) =>
    new RegExp(`^${title}${person.task.name}${small}${GUIDELINE_TEXT.replace("\n", "\\s")}$`);

  await expect(guide).toHaveText(words("任務說明", "操作指引"));
  await expect(fileRows(column)).toHaveText(["guide.md 預覽"]);
  await expect(person.page.getByText("任務目標")).toHaveCount(0);
  await switchLanguage(person.page, "en");
  await expect(guide).toHaveText(words("Task Guideline", "Instructions"));
  await expect(person.page.getByTestId("entry-breadcrumb")).toContainText(person.task.name);
});

test("[04-02-S49] 圖片預覽: the whole picture, not distorted, inside the window", async ({
  browser,
  page,
}) => {
  const person = await reader(browser, page, [await guidePicture(page)]);
  const shown = await preview(person.page, "example.png");
  const picture = shown.getByRole("img", { name: "example.png" });
  await expect(picture).toBeVisible();

  const natural = await picture.evaluate((image: HTMLImageElement) => ({
    width: image.naturalWidth,
    height: image.naturalHeight,
  }));
  expect(natural).toEqual(DESKTOP);
  const box = await boxOf(picture);
  expect(box.width / box.height).toBeCloseTo(natural.width / natural.height, 1);
  expect(box.width).toBeGreaterThan(600);
  expect(box.height).toBeLessThanOrEqual(520);
});

for (const [where, viewport] of [
  ["the right column", DESKTOP],
  ["the phone's drawer", PHONE],
] as const) {
  test(`[04-02-S52][04-02-S53] 三條關閉路徑、焦點歸還: from ${where}`, async ({
    browser,
    page,
  }) => {
    const files = [
      await guidePicture(page),
      guideMarkdown("# 判準\n\n[連結](/dashboard/dashboard)"),
    ];
    const person = await reader(browser, page, files, viewport);
    const isPhone = viewport === PHONE;
    if (isPhone) await drawerHandle(person.page).click();
    const place = isPhone ? guidelineDrawer(person.page) : guidelineColumn(person.page);

    const ways: Readonly<Record<string, () => Promise<void>>> = {
      "the close button": () => closeButton(person.page).click(),
      "a press beside it": () => person.page.mouse.click(4, 4),
      Escape: () => person.page.keyboard.press("Escape"),
    };
    for (const name of ["example.png", "guide.md"]) {
      for (const [way, close] of Object.entries(ways)) {
        await test.step(`${name}, ${way}`, async () => {
          const shown = await preview(person.page, name, place);
          await expect(closeButton(person.page)).toBeFocused();
          for (let press = 0; press < 5; press += 1) {
            await person.page.keyboard.press("Tab");
            await expect(shown.locator(":focus")).toHaveCount(1);
          }
          // The dialog library starts to listen for a press beside the window only a moment after
          // it opened, and a press within those 20 ms or so is lost. Nobody presses that fast, and
          // a second press closes it, so the way is taken again until the window is gone.
          await expect(async () => {
            if (await guidelineWindow(person.page).isVisible()) await close();
            await expect(guidelineWindow(person.page)).toHaveCount(0, { timeout: 1_000 });
          }).toPass();
          await expect(fileRow(place, name)).toBeFocused();
          if (isPhone)
            await expect(drawerHandle(person.page)).toHaveAttribute("aria-expanded", "true");
        });
      }
    }
  });
}

test("[04-02-S56] 連結開新分頁: the workspace stays, and the new tab cannot reach it", async ({
  browser,
  page,
}) => {
  const person = await reader(browser, page, [guideMarkdown("[說明](https://guide.invalid/a)")]);
  await person.context.route("https://guide.invalid/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>elsewhere</title>" }),
  );
  const here = person.page.url();
  const shown = await preview(person.page, "guide.md");
  const opened = person.context.waitForEvent("page");

  await shown.getByRole("link", { name: /^說明/ }).click();

  const other = await opened;
  await expect(other).toHaveTitle("elsewhere");
  expect(await other.evaluate(() => window.opener === null)).toBe(true);
  expect(person.page.url()).toBe(here);
  await expect(shown).toBeVisible();
});

test("[04-02-S384] 外部圖片不載入", async ({ browser, page }) => {
  const person = await reader(browser, page, [
    guideMarkdown(
      [
        "![標記範例](https://pictures.invalid/a.png)",
        "![](https://pictures.invalid/b.png)",
        "![自己的](/favicon.svg)",
      ].join("\n\n"),
    ),
  ]);
  const elsewhere: string[] = [];
  person.page.on("request", (request) => {
    if (new URL(request.url()).hostname.endsWith(".invalid")) elsewhere.push(request.url());
  });

  const shown = await preview(person.page, "guide.md");

  const own = shown.getByRole("img");
  await expect(own).toHaveCount(1);
  await expect
    .poll(() => own.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth))
    .toBeGreaterThan(0);
  const links = shown.getByRole("link");
  await expect(links).toHaveText([/^標記範例/, "在新分頁開啟圖片"]);
  for (const [index, name] of ["a", "b"].entries()) {
    await expect(links.nth(index)).toHaveAttribute("href", `https://pictures.invalid/${name}.png`);
    await expect(links.nth(index)).toHaveAttribute("target", "_blank");
  }
  expect(elsewhere).toEqual([]);
});

test("[04-02-S389] 連到同一份說明的標題就在視窗裡捲", async ({ browser, page }) => {
  const person = await reader(browser, page, [
    guideMarkdown(`[去](#判準) [沒有](#nowhere)\n\n${"一段說明。\n\n".repeat(80)}## 判準`),
  ]);
  const here = person.page.url();
  const shown = await preview(person.page, "guide.md");
  const heading = shown.getByRole("heading", { name: "判準", exact: true });
  const box = shown.getByTestId("guideline-markdown");
  await expect(heading).not.toBeInViewport();

  await shown.getByRole("link", { name: "沒有" }).click();
  expect(await box.evaluate((element) => element.scrollTop)).toBe(0);
  await shown.getByRole("link", { name: "去" }).click();

  await expect(heading).toBeInViewport();
  expect(person.context.pages()).toHaveLength(1);
  expect(person.page.url()).toBe(here);
  await expect(shown).toBeVisible();
});

test("[04-02-S390] 瀏覽器不能顯示 PDF 時可以下載", async ({ browser, page }) => {
  const person = await reader(browser, page, [guidePdf()]);
  expect(await person.page.evaluate(() => navigator.pdfViewerEnabled)).toBe(false);
  const downloads: string[] = [];
  person.page.on("download", (download) => downloads.push(download.suggestedFilename()));

  const shown = await preview(person.page, "guide.pdf");
  await expect(shown.getByRole("heading", { level: 2 })).toHaveText("guide.pdf");
  await expect(shown.getByText(PDF_SENTENCE, { exact: true })).toBeVisible();
  await expect(shown.getByRole("link", { name: "下載檔案", exact: true })).toBeVisible();
  await expect(person.page.locator("iframe")).toHaveCount(0);
  await switchLanguage(person.page, "en");
  await expect(shown.getByText(PDF_SENTENCE_EN, { exact: true })).toBeVisible();
  const link = shown.getByRole("link", { name: "Download file", exact: true });
  await expect(link).toBeVisible();
  expect(downloads).toEqual([]);

  const [download] = await Promise.all([person.page.waitForEvent("download"), link.click()]);

  expect(download.suggestedFilename()).toBe("guide.pdf");
  expect(person.context.pages()).toHaveLength(1);
});

test("[04-02-S315] 說明檔案失效不擋標記: gone, or the connection breaks, in both languages", async ({
  browser,
  page,
}) => {
  const person = await reader(browser, page, [guidePdf()]);
  const { scope, items } = person;
  loseGuidelineFile(scope.taskId);
  const row = fileRow(guidelineColumn(person.page), "guide.pdf");
  const block = answerBlock(person.page, LABELS.block);

  const cases = [
    { name: "gone, with a trace ID", hasTrace: true },
    { name: "the connection breaks, without one", hasTrace: false },
  ];
  for (const [index, { name, hasTrace }] of cases.entries()) {
    await test.step(name, async () => {
      if (!hasTrace)
        await person.page.route(
          (url) => FILE_PATH.test(url.pathname),
          (route) => route.abort("connectionfailed"),
        );
      for (const language of ["en", "zh-TW"] as const) {
        await switchLanguage(person.page, language);
        const isChinese = language === "zh-TW";
        const answered = hasTrace
          ? person.page.waitForResponse((each) => FILE_PATH.test(new URL(each.url()).pathname))
          : null;
        await row.click();
        const words = toast(person.page).locator("[data-slot='toast-text']");
        const sentence = isChinese ? CANNOT_OPEN : CANNOT_OPEN_EN;
        await expect(toast(person.page)).toContainText(sentence);
        if (answered === null) {
          await expect(words).toHaveText(sentence);
          await expect(toast(person.page).getByText(/追蹤碼|Trace ID/)).toHaveCount(0);
        } else {
          const response = await answered;
          expect(response.status()).toBe(404);
          const { traceId } = (await response.json()) as { traceId: string };
          await expect(toast(person.page)).toContainText(
            isChinese ? `追蹤碼：${traceId}` : `Trace ID: ${traceId}`,
          );
          await expect(
            toast(person.page).getByText(isChinese ? "複製" : "Copy", { exact: true }),
          ).toBeVisible();
        }
        await expect(guidelineWindow(person.page)).toHaveCount(0);
      }

      // The notice stays, covers no button, and the item is answered as ever.
      await expect(toast(person.page)).toBeVisible();
      await block.getByRole("button", { name: LABELS.first, exact: true }).click();
      await saveButton(person.page).click();
      await expect(toast(person.page)).toContainText("已儲存");
      const id = items[index]!.datasetItemId;
      expect(await readAnswer(person.page, scope, id)).toMatchObject({ status: "saved" });
      await submitButton(person.page).click();
      await expectPlace(person.page, index + 2, items.length);
      expect(await readAnswer(person.page, scope, id)).toMatchObject({ status: "submitted" });
    });
  }
});

/** Reads a file and closes it again, so that the page keeps it. */
async function readAndClose(page: Page, name: string): Promise<void> {
  const shown = await preview(page, name);
  await expect(shown.locator("img, [data-testid=guideline-markdown]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(guidelineWindow(page)).toHaveCount(0);
}

test("開檔案時發現說明換了版本: what she has read of the old version never opens again", async ({
  browser,
  page,
}) => {
  const files = [guideMarkdown("CANARY 舊的判準", "b.md"), await guidePicture(page)];
  const person = await reader(browser, page, files);
  const column = guidelineColumn(person.page);
  for (const [name, next] of [
    ["b.md", [guideMarkdown("CANARY 新的判準", "b.md"), await guidePicture(page)]],
    ["example.png", [guideMarkdown("CANARY 第三版", "c.md")]],
  ] as const) {
    await test.step(name, async () => {
      await readAndClose(person.page, name);
      await replaceGuidelineFiles(page, person.task.id, next);
      const seen = await watchWindows(person.page, "CANARY 舊的判準");

      await fileRow(column, name).click();

      await expect(toast(person.page)).toContainText(`無法開啟「${name}」。標記可以照常進行。`);
      await expect(guidelineWindow(person.page)).toHaveCount(0);
      expect(await seen()).toEqual([]);
      await expect(fileRows(column)).toHaveText(next.map((file) => `${file.name} 預覽`));
    });
  }
  await expect(await preview(person.page, "c.md")).toContainText("CANARY 第三版");
});

test("看著檔案時失去角色: what she has read does not open any more", async ({ browser, page }) => {
  const files = [guideMarkdown("CANARY 舊的判準", "b.md")];
  const { task, team } = await guidedTask(page, files);
  const account = team.annotators[0]!;
  const { page: hers } = await signedInPerson(browser, account);
  const [item] = await readOwnItems(hers, { taskId: task.id });
  await hers.goto(workspaceAddress({ taskId: task.id }, item!.datasetItemId));
  await readAndClose(hers, "b.md");
  const seen = await watchWindows(hers, "CANARY 舊的判準");
  setTaskMember(task.id, account, { role: "annotator", status: "removed" });

  await fileRow(guidelineColumn(hers), "b.md").click();

  await expect(hers.getByRole("heading", { name: "找不到這個任務" })).toBeVisible();
  await expect(guidelineWindow(hers)).toHaveCount(0);
  expect(await seen()).toEqual([]);
});

test("寬的表格 and long names: nothing scrolls the page sideways at three widths", async ({
  browser,
  page,
}) => {
  const cells = (word: string) => `| ${Array.from({ length: 12 }, () => word).join(" | ")} |`;
  // Six short columns: they fit a phone only if every word is broken.
  const words = "| 標籤 | 意思 | 例子 | 反例 | 補充 | 再補充 |";
  const short = `${words}\n${"| - ".repeat(6)}|\n${"| positive ".repeat(6)}|`;
  const table = [cells("欄位名稱"), cells("---"), cells("一格內容")].join("\n");
  const long = `${"很長的檔名".repeat(16)}.md`;
  const person = await reader(browser, page, [
    guideMarkdown(`# 表格\n\n${short}\n\n${table}\n\n\`\`\`\n${"x".repeat(400)}\n\`\`\``, long),
  ]);

  for (const viewport of [DESKTOP, TABLET, PHONE]) {
    await test.step(`${String(viewport.width)} wide`, async () => {
      await person.page.setViewportSize(viewport);
      const isPhone = viewport === PHONE;
      if (isPhone) await drawerHandle(person.page).click();
      const place = isPhone ? guidelineDrawer(person.page) : guidelineColumn(person.page);
      const row = fileRow(place, long);
      const hint = await boxOf(row.getByText("預覽", { exact: true }));
      const outer = await boxOf(row);
      expect(hint.x + hint.width).toBeLessThanOrEqual(outer.x + outer.width);
      await expectNoSideScroll(person.page);

      const shown = await preview(person.page, long, place);
      await expect(shown.getByRole("table")).toHaveCount(2);
      for (const text of ["意思", "positive"]) {
        const cell = shown.getByRole("table").first().getByText(text, { exact: true }).first();
        expect((await boxOf(cell)).height, `${text} stands on one line`).toBeLessThan(40);
      }
      await expectNoSideScroll(person.page);
      const widths = await shown.evaluate((dialog) => {
        const measure = (element: Element | null | undefined) =>
          element == null ? 0 : element.scrollWidth - element.clientWidth;
        return {
          dialog: measure(dialog),
          box: measure(dialog.querySelector("[data-testid=guideline-markdown]")),
          table: measure(dialog.querySelector("table")?.parentElement),
          code: measure(dialog.querySelector("pre")),
        };
      });
      expect(widths.dialog).toBe(0);
      expect(widths.box).toBe(0);
      expect(widths.code).toBeGreaterThan(0);
      if (isPhone) expect(widths.table).toBeGreaterThan(0);
      await person.page.keyboard.press("Escape");
      await expect(guidelineWindow(person.page)).toHaveCount(0);
    });
  }
  await person.page.setViewportSize(DESKTOP);
  await nextButton(person.page).click();
  await expectPlace(person.page, 2, 3);
  await expect(fileRow(guidelineColumn(person.page), long)).toBeVisible();
});
