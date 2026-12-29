/**
 * An annotator reads the instructions before she starts, where the task asks
 * for it (annotation-workspace-instructions 7.3; spec 04-02 §指引閘門). Whether she
 * has to is the platform's answer; the journeys are what only a real browser
 * and a real platform show together: a reload, another person at the same
 * computer, another task, and that nothing behind the window can be used.
 */
import type { Browser, Page } from "@playwright/test";

import {
  backToList,
  fileRow,
  gateBody,
  guideMarkdown,
  guidedTask,
  guidelineWindow,
  loseGuidelineFile,
  replaceGuidelineFiles,
  startButton,
  watchWindows,
} from "../shared/annotation-guidelines.ts";
import {
  DESKTOP,
  heading,
  infoCard,
  signedInPerson,
  type PublishedTask,
} from "../shared/annotation-list-page.ts";
import { readAnswer } from "../shared/annotation-submission.ts";
import { LABELS } from "../shared/annotation-work.ts";
import {
  answerBlock,
  expectPlace,
  readOwnItems,
  readableTask,
  sampleInAddress,
  saveButton,
  submitButton,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member, toast } from "../shared/task-list-page.ts";

const TITLE = "請先閱讀任務說明";
const MARKDOWN = "# 判準\n\n先讀完整句。";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("先讀說明負責人"));
});

/** The address of the first item of the person on `page`. */
async function firstItem(page: Page, { task }: PublishedTask, more = ""): Promise<string> {
  const scope = { taskId: task.id };
  const [item] = await readOwnItems(page, scope);
  return workspaceAddress({ ...scope, more }, item!.datasetItemId);
}

/** A task that asks to read first, and its first annotator on the workspace. */
async function asked(browser: Browser, leaderPage: Page, more = "") {
  const made = await guidedTask(leaderPage, [guideMarkdown(MARKDOWN)], { asksToRead: true });
  const { page, context } = await signedInPerson(browser, made.team.annotators[0]!);
  const address = await firstItem(page, made, more);
  await page.goto(address);
  await expect(guidelineWindow(page)).toBeVisible();
  return { ...made, page, context, address, scope: { taskId: made.task.id } };
}

/** Notes every write of an answer the page sends. */
function writesOn(page: Page): string[] {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (/\/annotation-(draft|submission)\b/.test(request.url())) writes.push(request.url());
  });
  return writes;
}

const label = (page: Page, name: string) =>
  answerBlock(page, LABELS.block).getByRole("button", { name, exact: true });

test("[04-02-S59] 沒開先讀說明就不彈", async ({ browser, page }) => {
  const made = await readableTask(page, { samples: 3 });
  const person = await signedInPerson(browser, made.team.annotators[0]!);
  await person.page.goto(await firstItem(person.page, made));

  await expectPlace(person.page, 1, 3);
  await expect(guidelineWindow(person.page)).toHaveCount(0);
  await label(person.page, LABELS.first).click();
});

test("[04-02-S60][04-02-S63][04-02-S64] 開了就彈一次: she reads, starts, answers, and is not asked again", async ({
  browser,
  page,
}) => {
  const person = await asked(browser, page);
  const shown = guidelineWindow(person.page);
  await expect(shown).toHaveAccessibleName(TITLE);
  await expect(startButton(person.page)).toBeFocused();
  await expect(gateBody(person.page).getByRole("heading", { name: "判準" })).toBeVisible();
  await expect(gateBody(person.page).getByTestId("ws-guideline-gate-file-name")).toHaveText([
    "guide.md",
  ]);

  await startButton(person.page).click();

  await expect(shown).toHaveCount(0);
  await expect(person.page.getByRole("heading", { level: 1 })).toBeFocused();
  await label(person.page, LABELS.first).click();
  await saveButton(person.page).click();
  await expect(toast(person.page)).toContainText("已儲存");
  const [item] = await readOwnItems(person.page, person.scope);
  expect(await readAnswer(person.page, person.scope, item!.datasetItemId)).toMatchObject({
    status: "saved",
  });

  await person.page.goto(person.address);
  await expectPlace(person.page, 1, 3);
  await person.page.reload();
  await expectPlace(person.page, 1, 3);
  await expect(shown).toHaveCount(0);
  await submitButton(person.page).click();
  await expectPlace(person.page, 2, 3);
});

test("[04-02-S61] 閘門按 Esc 不關閉: nothing behind it can be used, by mouse, by Tab or by the keys", async ({
  browser,
  page,
}) => {
  const person = await asked(browser, page);
  const { page: hers } = person;
  const writes = writesOn(hers);
  const shown = guidelineWindow(hers);
  const at = sampleInAddress(hers);

  await hers.keyboard.press("Escape");
  await hers.mouse.click(4, 4);
  await expect(startButton(hers)).toBeFocused();
  for (const keys of ["Alt+ArrowRight", "ControlOrMeta+s", "ControlOrMeta+Enter"])
    await hers.keyboard.press(keys);
  for (const target of [saveButton(hers), submitButton(hers), label(hers, LABELS.first)]) {
    // Behind the window it is not even there for whoever asks by role.
    await expect(target).toHaveCount(0);
  }
  const save = hers.getByTestId("ws-save-btn");
  await expect(save.click({ timeout: 1000 })).rejects.toThrow(/intercepts pointer events/);
  for (let press = 0; press < 6; press += 1) {
    await hers.keyboard.press("Tab");
    await expect(shown.locator(":focus")).toHaveCount(1);
  }

  await expect(shown).toBeVisible();
  expect(sampleInAddress(hers)).toBe(at);
  expect(hers.context().pages()).toHaveLength(1);
  const [item] = await readOwnItems(hers, person.scope);
  expect(item).toMatchObject({ status: "pending" });
  expect(writes).toEqual([]);
});

test("[04-02-S62] 從閘門返回標記清單: with its filters, and it asks again", async ({
  browser,
  page,
}) => {
  const person = await asked(browser, page, "&status=pending");
  await expect(backToList(person.page)).toHaveText("返回標記清單");

  await backToList(person.page).click();

  await expect(heading(person.page)).toBeVisible();
  expect(new URL(person.page.url()).searchParams.get("status")).toBe("pending");
  expect(new URL(person.page.url()).searchParams.get("task_id")).toBe(person.task.id);
  await infoCard(person.page).getByRole("link", { name: "快速繼續" }).click();
  await expect(guidelineWindow(person.page)).toHaveAccessibleName(TITLE);
});

test("[04-02-S40] 共用電腦的第二個人照樣要讀", async ({ browser, page }) => {
  const person = await asked(browser, page);
  await startButton(person.page).click();
  await expect(guidelineWindow(person.page)).toHaveCount(0);
  await person.page.getByRole("banner").getByRole("button", { name: "登出", exact: true }).click();
  await expect(person.page).toHaveURL(/\/account\/login/);

  await signIn(person.page, person.team.annotators[1]!);
  await person.page.goto(await firstItem(person.page, person));

  await expect(guidelineWindow(person.page)).toHaveAccessibleName(TITLE);
});

test("[04-02-S65] 逐任務各自判定: one task confirmed, the other one still asks", async ({
  browser,
  page,
}) => {
  const person = await asked(browser, page);
  await startButton(person.page).click();
  await expect(guidelineWindow(person.page)).toHaveCount(0);

  const other = await guidedTask(page, [guideMarkdown(MARKDOWN)], {
    asksToRead: true,
    alsoAnnotating: [person.team.annotators[0]!],
  });
  const address = await firstItem(person.page, other);
  await person.page.goto(address);
  await expect(guidelineWindow(person.page)).toHaveAccessibleName(TITLE);
  await startButton(person.page).click();
  await expect(guidelineWindow(person.page)).toHaveCount(0);
  await person.page.goto(person.address);
  await expectPlace(person.page, 1, 3);
  await expect(guidelineWindow(person.page)).toHaveCount(0);
});

test("換指引版本要重新確認: with the page open, the file she read before never opens in its old version", async ({
  browser,
  page,
}) => {
  const person = await asked(browser, page);
  await startButton(person.page).click();
  await expect(guidelineWindow(person.page)).toHaveCount(0);
  await replaceGuidelineFiles(page, person.task.id, [guideMarkdown("CANARY 新的判準")]);
  const seen = await watchWindows(person.page, "先讀完整句。");

  await fileRow(person.page.getByTestId("ws-guideline-panel"), "guide.md").click();

  await expect(guidelineWindow(person.page)).toHaveAccessibleName(TITLE);
  await expect(gateBody(person.page)).toContainText("CANARY 新的判準");
  expect(await seen()).toEqual([]);
  await startButton(person.page).click();
  await expect(guidelineWindow(person.page)).toHaveCount(0);
});

test("[04-02-S393] 檔案不在了仍然可以確認, in both languages", async ({ browser, page }) => {
  const made = await guidedTask(page, [guideMarkdown(MARKDOWN)], { text: "", asksToRead: true });
  loseGuidelineFile(made.task.id);

  for (const [index, { language, sentence, trace }] of [
    {
      language: "zh-TW",
      sentence: "無法開啟「guide.md」。標記可以照常進行。",
      trace: /追蹤碼：[\w-]{8,}/,
    },
    {
      language: "en",
      sentence: "Cannot open “guide.md”. You can keep annotating.",
      trace: /Trace ID: [\w-]{8,}/,
    },
  ].entries()) {
    await test.step(language, async () => {
      const { page: hers } = await signedInPerson(browser, made.team.annotators[index]!);
      const address = await firstItem(hers, made);
      if (language === "en") await switchLanguage(hers, "en");
      await hers.goto(address);

      const alert = gateBody(hers).getByRole("alert");
      await expect(alert).toContainText(sentence);
      await expect(alert).toContainText(trace);
      await expect(startButton(hers)).toBeEnabled();
      await startButton(hers).click();

      await expect(guidelineWindow(hers)).toHaveCount(0);
      const choice = hers
        .getByTestId("ws-annotation-card")
        .getByRole("button", { name: LABELS.first, exact: true });
      await choice.click();
      await expect(choice).toHaveAttribute("aria-pressed", "true");
      await hers.getByTestId("ws-save-btn").click();
      const scope = { taskId: made.task.id };
      const [item] = await readOwnItems(hers, scope);
      await expect
        .poll(async () => (await readAnswer(hers, scope, item!.datasetItemId)).status)
        .toBe("saved");
    });
  }
});
