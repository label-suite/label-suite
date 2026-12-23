/**
 * Opening the annotation workspace, in a real browser against the real backend
 * (annotation-workspace-open 8.2; spec 04-02 §開啟工作區, §左欄, §中欄上方,
 * §入口麵包屑的第三層, §進不來的時候). A task is made the product's way and its
 * trial round really published; only submitted, reassigned and removed work is
 * written into the database. Each annotator reads with a session of her own.
 * Waits are web-first assertions; there is no fixed sleep.
 */
import { randomUUID } from "node:crypto";

import type { Response } from "@playwright/test";

import {
  DATASET_MARKS,
  DESKTOP,
  NOT_FOUND_TITLE,
  infoCard,
  listAddress,
  listTable,
  openAnnotationList,
  readItems,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import {
  GUIDELINE_TEXT,
  READ_ONLY_NOTE,
  crumb,
  currentRow,
  expectPlace,
  guidelineColumn,
  nextButton,
  openWorkspace,
  progressText,
  questionCard,
  questionText,
  readOwnItems,
  readWorkspace,
  readableTask,
  sampleColumn,
  sampleInAddress,
  sampleRows,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { ageSessions } from "../shared/accounts.ts";
import { recordApiRequests } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { member } from "../shared/task-list-page.ts";
import { createTask } from "../shared/tasks.ts";
import {
  excludeItems,
  finishRound,
  moveItems,
  publishRound,
  submitWork,
} from "../shared/trial-rounds.ts";
import { expectTitles, urlIs } from "../shared/workspace-tabs.ts";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("標記工作區負責人"));
});

test("[04-02-S01] 桌機三欄就位: a row of the list opens the list, the question and the guidelines side by side", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await listTable(person.page)
    .getByRole("link", { name: /^編輯 / })
    .nth(2)
    .click();

  await expectPlace(person.page, 3, 10);
  await expect(sampleColumn(person.page)).toBeInViewport();
  await expect(questionText(person.page)).toBeInViewport();
  const guide = guidelineColumn(person.page);
  await expect(guide).toBeInViewport();
  await expect(guide).toContainText(task.name);
  await expect(guide.getByTestId("ws-instructions-text")).toHaveText(GUIDELINE_TEXT);
  const [list, question, right] = await Promise.all(
    [sampleColumn(person.page), questionCard(person.page), guide].map(
      async (part) => (await part.boundingBox())!,
    ),
  );
  // Side by side: each one ends before the next begins, and all three share a height.
  for (const [one, following] of [
    [list!, question!],
    [question!, right!],
  ] as const) {
    expect(one.width).toBeGreaterThan(0);
    expect(one.x + one.width).toBeLessThanOrEqual(following.x);
    expect(one.y).toBeLessThan(following.y + following.height);
    expect(following.y).toBeLessThan(one.y + one.height);
  }
  // No page header: the one title is for screen readers.
  const title = await person.page.getByRole("heading", { level: 1 }).boundingBox();
  expect(title!.height).toBeLessThanOrEqual(1);
  await expect(person.page.getByText(READ_ONLY_NOTE)).toBeVisible();
  await expect(person.page.getByRole("button", { name: /儲存草稿|送出標記/ })).toHaveCount(0);
});

test("[04-02-S02] 網址帶的那一筆就是作用中的那一筆: the 55th of 60 is marked, in sight, and its text is shown", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page, { samples: 60 });
  const person = await signedInPerson(browser, team.annotators[0]!);
  const own = await readOwnItems(person.page, { taskId: task.id });
  expect(own).toHaveLength(60);
  const asked = own[54]!;

  await openWorkspace(person.page, workspaceAddress({ taskId: task.id }, asked.datasetItemId));

  await expectPlace(person.page, 55, 60);
  await expect(currentRow(person.page)).toHaveCount(1);
  await expect(currentRow(person.page)).toBeInViewport({ ratio: 1 });
  await expect(currentRow(person.page)).toContainText(asked.summary!);
  await expect(questionText(person.page)).toHaveText(asked.summary!);
});

test("[04-02-S03] 任務設定查不到就不給進: a task that is not there, archived or never published leads to the list", async ({
  browser,
  page,
}) => {
  const leader = member("標記工作區的建立者");
  const annotator = member("進不來的標記員");
  const members = [{ account: annotator, role: "annotator" as const }];
  const archived = createTask({
    creator: leader,
    name: "封存的任務",
    status: "official_run_in_progress",
    archived: true,
    members,
  });
  const unpublished = createTask({ creator: leader, name: "沒發布的任務", members });
  void page;
  const person = await signedInPerson(browser, annotator);

  for (const taskId of [randomUUID(), archived.id, unpublished.id]) {
    await person.page.goto(workspaceAddress({ taskId }, randomUUID()));

    await expect(person.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
    await expect(person.page).toHaveURL(urlIs(listAddress({ taskId })));
    await expect(sampleColumn(person.page)).toHaveCount(0);
    await expect(questionCard(person.page)).toHaveCount(0);
  }
});

test("[04-02-S04] 沒帶那一筆就不給進: the task's list, and no question was read", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const seen = recordApiRequests(person.page);

  await person.page.goto(workspaceAddress({ taskId: task.id }, "x").replace("&sample_id=x", ""));

  await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  await expect(listTable(person.page).getByRole("row")).toHaveCount(11);
  expect(seen.filter(({ path }) => path.includes("annotation-workspace"))).toEqual([]);
});

test("標記階段缺值回退成試標: without a stage, or with an empty one, the trial round is shown and the address says so", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const own = await readOwnItems(person.page, { taskId: task.id });
  const asked = own[1]!;
  const address = workspaceAddress({ taskId: task.id }, asked.datasetItemId);

  for (const stage of ["", "&run_type="]) {
    const before = await person.page.evaluate(() => window.history.length);
    await person.page.goto(address.replace("&run_type=dry_run", stage));

    await expectPlace(person.page, 2, 10);
    await expect(crumb(person.page, 1)).toHaveText(`${task.name}（試標）`);
    await expect(questionText(person.page)).toHaveText(asked.summary!);
    expect(new URL(person.page.url()).searchParams.get("run_type")).toBe("dry_run");
    expect(sampleInAddress(person.page)).toBe(asked.datasetItemId);
    expect(await person.page.evaluate(() => window.history.length)).toBe(before + 1);
  }
});

test("[04-02-S08] 筆數仍按回合顯示: in the second round four of ten are hers, and nothing says ten or two hundred", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page, { payload: { datasetRecordCount: 200 } });
  finishRound(task.id);
  await publishRound(page, task.id);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const all = await readOwnItems(person.page, { taskId: task.id });
  expect(all).toHaveLength(10);
  // Five go back to the pool and one is excluded: neither is hers any more.
  moveItems(
    task.id,
    team.annotators[0]!,
    all.slice(0, 5).map((item) => item.datasetItemId),
  );
  excludeItems(task.id, team.annotators[0]!, [all[5]!.datasetItemId]);
  const left = await readWorkspace(person.page, { taskId: task.id });
  expect(left.itemCount).toBe(4);

  await openWorkspace(person.page, workspaceAddress({ taskId: task.id }, all[6]!.datasetItemId));

  const column = sampleColumn(person.page);
  await expect(column.getByTestId("ws-sample-count")).toHaveText("4 筆");
  // 左欄標題不帶回合: the second round is named in the breadcrumb's task alone.
  await expect(column.getByRole("heading")).toHaveText("標記清單");
  await expect(column).not.toContainText(/試標|回合|R2/);
  await expect(sampleRows(person.page)).toHaveCount(4);
  await expectPlace(person.page, 1, 4);
  // Her sentences have numbers of their own, so only the words around them are read.
  const around = await person.page.getByRole("tabpanel").evaluate((panel) => {
    const copy = panel.cloneNode(true) as HTMLElement;
    for (const text of copy.querySelectorAll(
      "[data-testid=ws-sample-summary], [data-testid=ws-field-text], [data-testid=ws-task-name], nav a[title]",
    ))
      text.remove();
    return copy.textContent;
  });
  // The task's name ends with a random tag, which may hold any digits.
  expect(around!.replaceAll(task.name, "")).not.toMatch(/(?<!\d)(10|200)(?!\d)/);
});

test("[04-02-S11] 進度摘要（標記員）: three of her ten, whatever the others have done", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page, { samples: 30 });
  const [mine, other] = [team.annotators[0]!, team.annotators[1]!];
  const person = await signedInPerson(browser, mine);
  const all = await readOwnItems(person.page, { taskId: task.id });
  expect(all).toHaveLength(30);
  moveItems(
    task.id,
    mine,
    all.slice(10).map((item) => item.datasetItemId),
  );
  submitWork(task.id, 3, { member: mine });
  submitWork(task.id, 5, { member: other });

  await openWorkspace(person.page, workspaceAddress({ taskId: task.id }, all[4]!.datasetItemId));

  await expect(progressText(person.page)).toHaveText("3 / 10 已送出");
  const bar = person.page.getByRole("progressbar", { name: "送出進度" });
  await expect(bar).toHaveAttribute("aria-valuenow", "30");
  await expect
    .poll(() =>
      bar.evaluate((track) => {
        const fill = track.firstElementChild!.getBoundingClientRect().width;
        return Math.round((fill / track.getBoundingClientRect().width) * 100);
      }),
    )
    .toBe(30);
});

test("[04-02-S16] 第 3 層（標記員）: her second is 「樣本 2 / 10」 though it is the seventh of the list, in English too", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page, { samples: 30 });
  const mine = team.annotators[0]!;
  const person = await signedInPerson(browser, mine);
  const all = await readOwnItems(person.page, { taskId: task.id });
  // She keeps the 3rd and the 7th to the 15th of the list.
  const kept = [2, 6, 7, 8, 9, 10, 11, 12, 13, 14];
  moveItems(
    task.id,
    mine,
    all.filter((_, index) => !kept.includes(index)).map((item) => item.datasetItemId),
  );
  const asked = all[6]!;
  const address = workspaceAddress({ taskId: task.id }, asked.datasetItemId);
  await openWorkspace(person.page, address);

  await expectPlace(person.page, 2, 10);
  await expect(crumb(person.page, 1)).toHaveText(`${task.name}（試標）`);
  for (const secret of [asked.datasetItemId, mine.email, mine.name]) {
    await expect(person.page.getByRole("navigation", { name: "頁面路徑" })).not.toContainText(
      secret,
    );
  }

  await person.page
    .getByRole("button", { name: /切換語言$/ })
    .first()
    .click();

  const english = person.page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(english).toContainText("Sample 2 of 10");
  await expect(english).toContainText(`${task.name} (Dry Run)`);
  await expect(person.page).toHaveURL(urlIs(address));
  await expect(questionText(person.page)).toHaveText(asked.summary!);
});

test("[04-02-S374] 自己一筆都沒有就導回清單: another person's item leads to her empty list", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page, { payload: { datasetRecordCount: 200 } });
  const mine = team.annotators[0]!;
  const person = await signedInPerson(browser, mine);
  const all = await readOwnItems(person.page, { taskId: task.id });
  moveItems(
    task.id,
    mine,
    all.map((item) => item.datasetItemId),
  );

  await person.page.goto(workspaceAddress({ taskId: task.id }, all[0]!.datasetItemId));

  await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  await expect(infoCard(person.page).getByText(/本回合清單 0 筆/)).toBeVisible();
  await expect(infoCard(person.page).getByText(/本回合清單 (10|200) 筆/)).toHaveCount(0);
  await expect(questionCard(person.page)).toHaveCount(0);
});

test("[04-02-S375] 沒有網址上的角色就不給進: a reviewer with the annotator's address finds no task", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const annotator = await signedInPerson(browser, team.annotators[0]!);
  const [first] = (await readItems(annotator.page, { taskId: task.id })).items;
  const person = await signedInPerson(browser, team.reviewer);

  await person.page.goto(workspaceAddress({ taskId: task.id }, first!.datasetItemId));

  await expect(person.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
  await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  await expectTitles(person.page, ["儀表板", "標記清單"]);
  await expect(sampleColumn(person.page)).toHaveCount(0);
  await expect(person.page.getByRole("button", { name: "快速審核" })).toHaveCount(0);
});

test("登入在平台上結束: the next move leads to the sign-in page, not to a question that loads for ever", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const mine = team.annotators[0]!;
  const person = await signedInPerson(browser, mine);
  const own = await readOwnItems(person.page, { taskId: task.id });
  await openWorkspace(person.page, workspaceAddress({ taskId: task.id }, own[0]!.datasetItemId));
  // The backend itself refuses the session from here on, and its renewal too.
  ageSessions(mine.email, 90, 0);

  await nextButton(person.page).click();

  await expect(person.page).toHaveURL(urlIs("/account/login"));
  await expect(person.page.getByRole("region", { name: "登入", exact: true })).toBeVisible();
  await expect(person.page.getByText(own[0]!.summary!)).toHaveCount(0);
});

test("標記員拿不到受保護的內容: the public mark is on the screen, the protected one and the answer are nowhere", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page, { marked: true });
  const person = await signedInPerson(browser, team.annotators[0]!);
  const [first, second] = await readOwnItems(person.page, { taskId: task.id });
  const bodies: Promise<string>[] = [];
  const collect = (response: Response) => {
    if (/\/acting-roles\/.*\/annotation-workspace/.test(response.url()))
      bodies.push(response.text());
  };
  person.page.on("response", collect);
  // The page also reads the next item ahead: its answer belongs to what she was given.
  const ahead = person.page.waitForResponse((response) =>
    response.url().includes(`/annotation-workspace-items/${second!.datasetItemId}`),
  );

  await openWorkspace(person.page, workspaceAddress({ taskId: task.id }, first!.datasetItemId));

  await expect(questionText(person.page)).toContainText(DATASET_MARKS.public);
  await expect(currentRow(person.page)).toContainText(DATASET_MARKS.public);
  await (await ahead).finished();
  person.page.off("response", collect);
  const places = {
    "the page": await person.page.content(),
    "the address": person.page.url(),
    "the browser storage": await person.page.evaluate(() =>
      JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }]),
    ),
    "a response": (await Promise.all(bodies)).join("\n"),
  };
  expect(bodies.length).toBeGreaterThanOrEqual(4);
  const kept = ["pii_note", "kept_answer", "answer_gold"];
  for (const mark of [DATASET_MARKS.protected, DATASET_MARKS.answer, ...kept]) {
    for (const [where, text] of Object.entries(places)) {
      expect(text, `${mark} in ${where}`).not.toContain(mark);
    }
  }
});
