/**
 * Moving between the items of the annotation workspace, in a real browser
 * against the real backend (annotation-workspace-open 8.3; spec 04-02
 * §網址一直指向目前這一筆, §工作區的外殼, §開著的時候失去角色, §鍵盤快捷鍵).
 * Waits are web-first assertions; there is no fixed sleep.
 */
import { randomUUID } from "node:crypto";

import {
  DESKTOP,
  NOT_FOUND_TITLE,
  PHONE,
  listAddress,
  listTable,
  openAnnotationList,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import {
  GUIDELINE_TEXT,
  drawerHandle,
  expectPlace,
  guidelineDrawer,
  nextButton,
  openWorkspace,
  previousButton,
  questionCard,
  questionText,
  readOwnItems,
  readableTask,
  sampleColumn,
  sampleInAddress,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { member } from "../shared/task-list-page.ts";
import { setTaskMember } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import { moveItems, publishRound } from "../shared/trial-rounds.ts";
import { expectTitles, urlIs } from "../shared/workspace-tabs.ts";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("標記工作區換筆負責人"));
});

test("[04-02-S23] 翻筆同步網址: the address is always the item on the screen, survives a reload, and is one step in the history", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const own = await readOwnItems(person.page, { taskId: task.id });
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  await listTable(person.page)
    .getByRole("link", { name: /^編輯 / })
    .first()
    .click();
  await expectPlace(person.page, 1, 10);
  const steps = () => person.page.evaluate(() => window.history.length);
  const before = await steps();

  for (const position of [2, 3, 4]) {
    await nextButton(person.page).click();
    const item = own[position - 1]!;
    await expect(person.page).toHaveURL(
      urlIs(workspaceAddress({ taskId: task.id }, item.datasetItemId)),
    );
    await expectPlace(person.page, position, 10);
    await expect(questionText(person.page)).toHaveText(item.summary!);
  }
  expect(await steps()).toBe(before);

  await person.page.reload();
  await expectPlace(person.page, 4, 10);
  await expect(questionText(person.page)).toHaveText(own[3]!.summary!);
  expect(sampleInAddress(person.page)).toBe(own[3]!.datasetItemId);

  // Behind the workspace is the list, not the third item; the tab keeps its own page then
  // (spec workspace-tabs), so she is still at the fourth.
  await person.page.goBack();
  await expect(person.page).toHaveURL(
    urlIs(workspaceAddress({ taskId: task.id }, own[3]!.datasetItemId)),
  );
  await expectPlace(person.page, 4, 10);
});

test("[04-02-S27] 查不到那一筆時網址正規化: an unknown item, another person's and one of the last round look the same", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const [mine] = team.annotators;
  const person = await signedInPerson(browser, mine!);
  const lastRound = await readOwnItems(person.page, { taskId: task.id });
  await endRound(page, task.id);
  await publishRound(page, task.id);
  const round = await readOwnItems(person.page, { taskId: task.id });
  const given = round[4]!;
  moveItems(task.id, mine!, [given.datasetItemId]);
  const formerly = lastRound.find(
    ({ datasetItemId }) => !round.some((item) => item.datasetItemId === datasetItemId),
  );
  expect(formerly).toBeDefined();
  const first = round[0]!;

  const seen: string[] = [];
  for (const item of [randomUUID(), given.datasetItemId, formerly!.datasetItemId]) {
    await person.page.goto(workspaceAddress({ taskId: task.id }, item));

    await expectPlace(person.page, 1, 9);
    await expect(person.page).toHaveURL(
      urlIs(workspaceAddress({ taskId: task.id }, first.datasetItemId)),
    );
    await expect(questionText(person.page)).toHaveText(first.summary!);
    await expect(person.page.getByRole("alert")).toHaveCount(0);
    seen.push(await person.page.getByRole("tabpanel").innerText());
  }
  expect(new Set(seen).size).toBe(1);
});

test("[04-02-S43] 手機抽屜維持開合: opened it stays open, closed it stays closed, while the question changes", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!, PHONE);
  const own = await readOwnItems(person.page, { taskId: task.id });
  await person.page.goto(workspaceAddress({ taskId: task.id }, own[0]!.datasetItemId));
  await expect(questionText(person.page)).toHaveText(own[0]!.summary!);
  const instructions = guidelineDrawer(person.page).getByTestId("ws-instructions-text");
  await expect(drawerHandle(person.page)).toHaveAttribute("aria-expanded", "false");
  await expect(instructions).toBeHidden();

  await nextButton(person.page).click();
  await expect(questionText(person.page)).toHaveText(own[1]!.summary!);
  await expect(drawerHandle(person.page)).toHaveAttribute("aria-expanded", "false");

  await drawerHandle(person.page).click();
  await expect(instructions).toBeInViewport();
  await nextButton(person.page).click();

  await expect(questionText(person.page)).toHaveText(own[2]!.summary!);
  await expect(drawerHandle(person.page)).toHaveAttribute("aria-expanded", "true");
  await expect(instructions).toBeInViewport();
  await expect(instructions).toHaveText(GUIDELINE_TEXT);
});

test("[04-02-S376] 開著時失去角色就顯示找不到: she is a reviewer, too, and neither goes elsewhere nor sees that screen", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const both = team.annotators[0]!;
  setTaskMember(task.id, both, { role: "reviewer", status: "active", keepOtherRoles: true });
  const person = await signedInPerson(browser, both);
  const [first, second] = await readOwnItems(person.page, { taskId: task.id });
  const address = workspaceAddress({ taskId: task.id }, first!.datasetItemId);
  await openWorkspace(person.page, address);
  const title = `標記 ${task.name}`;
  await expectTitles(person.page, ["儀表板", title]);
  setTaskMember(task.id, both, { role: "annotator", status: "removed", keepOtherRoles: true });

  await nextButton(person.page).click();

  await expect(person.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeFocused();
  await expect(
    person.page.getByRole("tabpanel").getByRole("link", { name: "回儀表板" }),
  ).toBeVisible();
  await expect(person.page).toHaveURL(urlIs(address));
  await expectTitles(person.page, ["儀表板", title]);
  await expect(sampleColumn(person.page)).toHaveCount(0);
  await expect(questionCard(person.page)).toHaveCount(0);
  const panel = person.page.getByRole("tabpanel");
  for (const gone of [first!.summary!, second!.summary!, "先讀完整句", "無法開啟標記工作區"]) {
    await expect(panel).not.toContainText(gone);
  }
});

test("真的按 Alt 加方向鍵: the keys move one item, and at the first one the browser does not go back", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const own = await readOwnItems(person.page, { taskId: task.id });
  const at = (position: number) =>
    urlIs(workspaceAddress({ taskId: task.id }, own[position - 1]!.datasetItemId));
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  await listTable(person.page)
    .getByRole("link", { name: /^編輯 / })
    .first()
    .click();
  await expectPlace(person.page, 1, 10);
  // A headless browser has no history key of its own, so what is read is whether each press
  // was kept from the browser; the popstate event would tell a step back that did happen.
  await person.page.evaluate(() => {
    const note = (what: string) => {
      document.body.dataset.keys = `${document.body.dataset.keys ?? ""}${what} `;
    };
    window.addEventListener("popstate", () => {
      note("back");
    });
    window.addEventListener("keydown", (event) => {
      if (event.key.startsWith("Arrow")) note(event.defaultPrevented ? "kept" : "passed");
    });
  });

  await person.page.keyboard.press("Alt+ArrowRight");
  await expect(person.page).toHaveURL(at(2));
  await expectPlace(person.page, 2, 10);
  await person.page.keyboard.press("Alt+ArrowLeft");
  await expect(person.page).toHaveURL(at(1));
  await expectPlace(person.page, 1, 10);
  await expect(previousButton(person.page)).toHaveAttribute("aria-disabled", "true");

  await person.page.keyboard.press("Alt+ArrowLeft");
  // A move that did happen would be seen before the next one is.
  await person.page.keyboard.press("Alt+ArrowRight");
  await expect(person.page).toHaveURL(at(2));
  await expectPlace(person.page, 2, 10);
  await expect(person.page.locator("body")).toHaveAttribute("data-keys", "kept kept kept kept ");
});
