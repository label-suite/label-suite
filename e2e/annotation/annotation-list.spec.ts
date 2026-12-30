/**
 * The annotation list, from the way in to the page bar, in a real browser against
 * the real backend (annotation-list-shell 9.2; spec 04-01 §進入標記模組, §任務資訊卡,
 * §分頁). A task is made the product's way and its first trial round published;
 * the annotator's own session reads the list. The quick entry's link is checked,
 * not followed. Waits are web-first
 * assertions or expect.poll; there is no fixed sleep.
 */
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { taskWithOutputs } from "../shared/agreement-thresholds.ts";
import {
  DESKTOP,
  ENTRY_QUERY,
  LIST_PATH,
  annotationLink,
  heading,
  infoCard,
  listAddress,
  listRows,
  listTable,
  openAnnotationList,
  pageBar,
  picker,
  publishedTask,
  readItems,
  readTaskCard,
  signedInPerson,
  trail,
} from "../shared/annotation-list-page.ts";
import { doWork } from "../shared/annotation-work.ts";
import { currentRow, workspaceAddress } from "../shared/annotation-workspace-page.ts";
import { member, mainNav } from "../shared/task-list-page.ts";
import { urlIs } from "../shared/workspace-tabs.ts";
import { runHelper } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import { startOfficialRun, submitWork } from "../shared/trial-rounds.ts";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("標記清單負責人"));
});

test("[04-01-S01] 側欄進來是清單: the third item opens the list with the tasks to pick", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);

  await expect(annotationLink(person.page)).toBeVisible();
  await mainNav(person.page).getByRole("link", { name: "標記作業" }).click();

  await expect(person.page).toHaveURL(urlIs(`${LIST_PATH}${ENTRY_QUERY}`));
  await expect(heading(person.page)).toBeVisible();
  await expect(picker(person.page).getByRole("heading", { name: task.name })).toBeVisible();
});

test("[04-01-S02] 儀表板非快速區進來是清單: an address that names the task, the role and the stage opens that task's list", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  // Work of the trial round, which the official run's numbers must not count.
  const person = await signedInPerson(browser, team.annotators[0]!);
  await doWork(person.page, { taskId: task.id }, 2);
  await endRound(page, task.id);
  await startOfficialRun(page, task.id);
  const official = { taskId: task.id, runType: "official_run" } as const;
  const own = await readItems(person.page, official, 20);
  expect(own.total).toBeGreaterThan(0);

  await openAnnotationList(person.page, listAddress(official));

  const card = infoCard(person.page);
  await expect(card.getByRole("heading", { level: 2, name: task.name })).toBeVisible();
  await expect(card.getByText("正式標記", { exact: true })).toBeVisible();
  // The whole sentence of 04-01-S205, with the unknown speed the backend really answers.
  await expect(
    card.getByText(`完成率 0.0% · 今日完成 0 筆 · 平均速度 未知 · 共 ${String(own.total)} 筆資料`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(listTable(person.page).getByRole("row")).toHaveCount(own.items.length + 1);
});

test("清單上的快速繼續同行為: the link goes to the workspace on the item the backend names", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  submitWork(task.id, 2, { member: team.annotators[0]!, at: "2026-12-20T02:00:00+00:00" });
  const person = await signedInPerson(browser, team.annotators[0]!);
  const card = await readTaskCard(person.page, { taskId: task.id });
  expect(card.resumeDatasetItemId).not.toBeNull();

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const link = infoCard(person.page).getByRole("link", { name: "快速繼續" });
  await expect(link).toHaveAttribute("href", /^\/annotation\/annotation-workspace\?/);
  const target = new URL((await link.getAttribute("href")) ?? "", "http://x");
  expect(target.searchParams.get("sample_id")).toBe(card.resumeDatasetItemId);
  expect(target.searchParams.get("task_id")).toBe(task.id);
});

test("[04-01-S06] 不得導向別的任務: a person in two tasks sees the one the address names, never the other", async ({
  browser,
  page,
}) => {
  const first = await publishedTask(page);
  const shared = first.team.annotators[0]!;
  const second = await publishedTask(page, 10, {}, {}, [shared]);
  const person = await signedInPerson(browser, shared);

  await openAnnotationList(person.page, listAddress({ taskId: first.task.id }));
  await expect(infoCard(person.page).getByRole("heading", { name: first.task.name })).toBeVisible();
  await openAnnotationList(person.page, listAddress({ taskId: second.task.id }));

  await expect(
    infoCard(person.page).getByRole("heading", { name: second.task.name }),
  ).toBeVisible();
  await expect(person.page.getByText(first.task.name)).toHaveCount(0);
});

test("[04-01-S09] 任務設定讀已發布的那一份: the output type tags follow the published configuration's order", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(
    page,
    10,
    taskWithOutputs("free_text", "multi_dimension"),
  );
  const person = await signedInPerson(browser, team.annotators[0]!);

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const tags = infoCard(person.page)
    .getByRole("list", { name: /^輸出類型：/ })
    .getByRole("listitem");
  await expect(tags).toHaveText(["自由文字", "多維度"]);
});

test("[04-01-S11] 側欄沒帶任務時列出可挑的任務: both roles' tasks are listed under the sentence for picking", async ({
  browser,
  page,
}) => {
  const asAnnotator = await publishedTask(page);
  const asReviewer = await publishedTask(page);
  const account = asAnnotator.team.annotators[0]!;
  runHelper(["add-members", "--task", asReviewer.task.id, "--member", `${account.email}:reviewer`]);
  const person = await signedInPerson(browser, account);

  await person.page.goto(`${LIST_PATH}${ENTRY_QUERY}`);

  await expect(person.page.getByText("選一個任務，查看它的資料清單。")).toBeVisible();
  await expect(person.page.getByText("未指定任務，請回到儀表板重新選擇任務。")).toHaveCount(0);
  await expect(
    picker(person.page).getByRole("link", { name: `進入 ${asAnnotator.task.name}（標記員）` }),
  ).toBeVisible();
  await expect(
    picker(person.page).getByRole("link", { name: `進入 ${asReviewer.task.name}（審核員）` }),
  ).toBeVisible();
  await expect(picker(person.page).getByRole("link")).toHaveCount(2);
});

test("[04-01-S12] 挑一個任務進到它的清單: the task's card and list replace the picker, and the way back is one step", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await person.page.goto(`${LIST_PATH}${ENTRY_QUERY}`);

  await picker(person.page)
    .getByRole("link", { name: `進入 ${task.name}（標記員）` })
    .click();

  await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  await expect(infoCard(person.page).getByRole("heading", { name: task.name })).toBeFocused();
  await expect(listTable(person.page)).toBeVisible();
  await person.page.goBack();
  await expect(picker(person.page)).toBeVisible();
});

test("[04-01-S19] 任務資訊卡的內容: the name, the summary, the tags, both badges, the quick entry and the bar", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await doWork(person.page, { taskId: task.id }, 4);

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const card = infoCard(person.page);
  await expect(card.getByRole("heading", { name: task.name })).toBeVisible();
  await expect(
    card.getByText(
      /^完成率 40\.0% · 今日完成 \d+ 筆 · 平均速度 .+ · 第 1 輪 · 試標回合 R1 · 本回合清單 10 筆$/,
    ),
  ).toBeVisible();
  await expect(card.getByRole("list", { name: /^輸出類型：/ })).toBeVisible();
  await expect(card.getByText("試標", { exact: true })).toBeVisible();
  await expect(card.getByText("進行中", { exact: true })).toBeVisible();
  await expect(card.getByRole("link", { name: "快速繼續" })).toBeVisible();
  await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40");
});

test("返回時保留捲動位置: leaving the tab and coming back to the same address restores the scroll", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 30);
  const person = await signedInPerson(browser, team.annotators[0]!, { width: 1440, height: 500 });
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  await expect(listTable(person.page).getByRole("row")).toHaveCount(21);
  await person.page.evaluate(() => {
    window.scrollTo(0, 300);
  });
  await expect.poll(() => person.page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const before = await person.page.evaluate(() => window.scrollY);

  await mainNav(person.page).getByRole("link", { name: "儀表板" }).click();
  await expect(person.page).toHaveURL(urlIs("/dashboard/dashboard"));
  await person.page.getByRole("tab", { name: "標記清單" }).click();

  await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  await expect.poll(() => person.page.evaluate(() => window.scrollY)).toBe(before);
  await expect(person.page.getByRole("tab", { name: "標記清單" })).toHaveCount(1);
});

test("[04-01-S56] 深連結可帶頁次: page 2 of a list of 45 shows 「共 45 筆 · 第 2 / 3 頁」", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 45);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const { total } = await readItems(person.page, { taskId: task.id }, 1);
  expect(total).toBe(45);

  await openAnnotationList(person.page, listAddress({ taskId: task.id, more: "&page=2" }));

  await expect(person.page.getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
  await expect(listTable(person.page).getByRole("row")).toHaveCount(21);
});

test("[04-01-S99] 清單底部有分頁列: the total with the page, the page size choice, previous, the pages and next", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 25);
  const person = await signedInPerson(browser, team.annotators[0]!);

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const bar = pageBar(person.page);
  await expect(bar.getByText("共 25 筆 · 第 1 / 2 頁")).toBeVisible();
  await expect(bar.getByRole("combobox", { name: "每頁筆數" })).toHaveValue("20");
  await expect(bar.getByRole("button", { name: "上一頁" })).toBeDisabled();
  await expect(bar.getByRole("button", { name: "2" })).toBeVisible();
  await bar.getByRole("button", { name: "下一頁" }).click();
  await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id, more: "&page=2" })));
  await expect(bar.getByText("共 25 筆 · 第 2 / 2 頁")).toBeVisible();
  await expect(trail(person.page).getByRole("link", { name: "標記作業" })).toBeVisible();
});

test("[04-01-S208] 頁次無效或超過最後一頁時回到第一頁: 0 and 9 both show page 1 and a tidy address", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 45);
  const person = await signedInPerson(browser, team.annotators[0]!);

  for (const invalid of ["0", "9"]) {
    await openAnnotationList(
      person.page,
      listAddress({ taskId: task.id, more: `&page=${invalid}` }),
    );

    await expect(person.page.getByText("共 45 筆 · 第 1 / 3 頁")).toBeVisible();
    await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  }
});

test("標記清單的瀏覽器標題: the page's name without the task's, in both languages and also where no task is shown", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const missing = listAddress({ taskId: "00000000-0000-4000-8000-000000000000" });
  const addresses = [
    listAddress({ taskId: task.id }),
    `${LIST_PATH}${ENTRY_QUERY}`,
    LIST_PATH,
    missing,
  ];

  for (const address of addresses) {
    await openAnnotationList(person.page, address);
    await expect(person.page).toHaveTitle("Label Suite — 標記清單");
  }
  await person.page.getByTestId("lang-toggle").first().click();
  for (const address of addresses) {
    await person.page.goto(address);
    await expect(
      person.page.getByRole("heading", { level: 1, name: "Annotation List" }),
    ).toBeVisible();
    await expect(person.page).toHaveTitle("Label Suite — Annotation List");
  }
});

test("準備資料: each option of submit-work is written once and read back by getAnnotationTask and the list", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const [first, second] = [team.annotators[0]!, team.annotators[1]!];
  submitWork(task.id, 2, { member: first, at: "2026-12-20T02:00:00+00:00" });
  submitWork(task.id, 1, { member: first, status: "draft" });
  const person = await signedInPerson(browser, first);
  const other = await signedInPerson(browser, second);

  const { items } = await readItems(person.page, { taskId: task.id });
  const submitted = items.filter((item) => item.status === "submitted");
  const saved = items.filter((item) => item.status === "saved");

  expect(submitted).toHaveLength(2);
  expect(saved).toHaveLength(1);
  expect(
    submitted.every((item) => item.submittedAt?.startsWith("2026-12-20T02:00:00") === true),
  ).toBe(true);
  expect(saved[0]?.submittedAt).toBeNull();
  const card = await readTaskCard(person.page, { taskId: task.id });
  expect(card.workStats?.completionRate).toBe(20);
  // Only the named member's slots were written.
  const others = await readItems(other.page, { taskId: task.id });
  expect(others.items.filter((item) => item.status !== "pending")).toEqual([]);
});

test("換頁與改每頁筆數之後的焦點: next, previous and a page number leave focus on the page reached, also where next ends, and the size choice keeps it", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 45);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  const bar = pageBar(person.page);
  const focusedPage = (name: string) => bar.getByRole("button", { name, exact: true });

  for (const reached of ["2", "3"]) {
    await bar.getByRole("button", { name: "下一頁" }).press("Enter");
    await expect(bar.getByText(`共 45 筆 · 第 ${reached} / 3 頁`)).toBeVisible();
    await expect(focusedPage(reached)).toBeFocused();
  }
  await expect(bar.getByRole("button", { name: "下一頁" })).toBeDisabled();
  await bar.getByRole("button", { name: "上一頁" }).press("Enter");
  await expect(bar.getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
  await expect(focusedPage("2")).toBeFocused();
  await focusedPage("1").press("Enter");
  await expect(bar.getByText("共 45 筆 · 第 1 / 3 頁")).toBeVisible();
  await expect(focusedPage("1")).toBeFocused();
  await expect(bar.getByRole("button", { name: "上一頁" })).toBeDisabled();
  await bar.getByRole("combobox", { name: "每頁筆數" }).selectOption("50");
  await expect(bar.getByText("共 45 筆 · 第 1 / 1 頁")).toBeVisible();
  await expect(bar.getByRole("combobox", { name: "每頁筆數" })).toBeFocused();
});

test("清除篩選之後的焦點: the filter that finds nothing is cleared and the table takes the focus", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 10);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await openAnnotationList(
    person.page,
    listAddress({ taskId: task.id, more: "&status=submitted" }),
  );
  const empty = person.page.locator("[data-slot=empty]");
  await expect(empty.getByText("找不到符合條件的資料。")).toBeVisible();

  await empty.getByRole("button", { name: "清除篩選" }).press("Enter");

  await expect(listTable(person.page).locator("tbody tr")).toHaveCount(10);
  await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  await expect(person.page.getByRole("region", { name: "標記清單", exact: true })).toBeFocused();
});

test("最後動作是中文標籤, after really saving and submitting: a draft, then the same item submitted, the others empty", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 4);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const context = { taskId: task.id };
  const { items } = await readItems(person.page, context);
  const [first] = items;
  if (first === undefined) throw new Error("she has no item");
  const activity = (row: number) =>
    listRows(person.page).nth(row).getByTestId("list-summary-last-action");
  const time = () => listRows(person.page).first().getByTestId("list-summary-last-activity");

  await doWork(person.page, context, 1, { items: [first.datasetItemId], status: "draft" });
  await openAnnotationList(person.page, listAddress(context));
  await expect(activity(0)).toHaveText("已存草稿");
  await expect(time()).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  await expect(listRows(person.page).first()).toContainText("已儲存");

  await doWork(person.page, context, 1, { items: [first.datasetItemId] });
  await openAnnotationList(person.page, listAddress(context));
  await expect(activity(0)).toHaveText("已送出");
  await expect(listRows(person.page).getByTestId("list-summary-last-action")).toHaveCount(1);
  await expect(listRows(person.page).nth(1).getByRole("cell").nth(4)).toBeEmpty();
});

test("[04-01-S61] 點資料列進工作區: a click on the row opens the workspace on that item, with the task, the stage and the role", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 4);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const { items } = await readItems(person.page, { taskId: task.id });
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await listRows(person.page).nth(2).getByRole("cell").nth(2).click();

  await expect(person.page).toHaveURL(
    urlIs(workspaceAddress({ taskId: task.id }, items[2]!.datasetItemId)),
  );
  await expect(currentRow(person.page)).toHaveAttribute(
    "data-dataset-item-id",
    items[2]!.datasetItemId,
  );
});

test("[04-01-S62] 點編輯進工作區: 「編輯」 of the row goes to the same place", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 4);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const { items } = await readItems(person.page, { taskId: task.id });
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await listRows(person.page)
    .nth(2)
    .getByRole("link", { name: /^編輯 / })
    .click();

  await expect(person.page).toHaveURL(
    urlIs(workspaceAddress({ taskId: task.id }, items[2]!.datasetItemId)),
  );
});

test("重試之後的焦點: a retry that fails again stays on 「重試」, one that works goes to the table, or to the task's name", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 10);
  const person = await signedInPerson(browser, team.annotators[0]!);
  let failItems = true;
  let cards = 0;
  const failure = {
    success: false,
    code: "INTERNAL_ERROR",
    message: "made up",
    data: null,
    timestamp: "2026-12-23T08:00:00.000Z",
    traceId: "7b8c9d0e-1f2a-4b3c-9d4e-5f6a7b8c9d0e",
    errors: null,
  };
  await person.page.route("**/annotation-items**", async (route) => {
    if (failItems) await route.fulfill({ status: 500, json: failure });
    else await route.continue();
  });
  await person.page.route("**/annotation-task**", async (route) => {
    cards += 1;
    if (cards <= 1) await route.fulfill({ status: 500, json: failure });
    else await route.continue();
  });

  // The list has failed that many times. A press before its answer is there joins the read
  // under way, which was to fail, and nothing would be read again.
  let failed = 0;
  person.page.on("response", (response) => {
    if (response.url().includes("/annotation-items") && response.status() === 500) failed += 1;
  });
  const listFailed = (times: number) => expect.poll(() => failed).toBe(times);

  await person.page.goto(listAddress({ taskId: task.id }));
  await listFailed(1);
  // The card failed and the list too: the whole page has one 「重試」.
  await person.page.getByRole("button", { name: "重試" }).press("Enter");
  await listFailed(2);
  // The card works now, the list still fails: only the list has 「重試」.
  await expect(infoCard(person.page).getByRole("heading", { level: 2 })).toBeVisible();
  const retry = person.page.getByRole("button", { name: "重試" });
  await expect(retry).toBeVisible();
  // A retry that fails again: the error is taken down and put up again, and the focus is on 「重試」.
  const before = cards;
  await retry.press("Enter");
  await listFailed(3);
  await expect(person.page.getByText("標記清單載入失敗")).toBeVisible();
  await expect(person.page.getByRole("button", { name: "重試" })).toBeFocused();
  expect(cards).toBeGreaterThanOrEqual(before);
  // One that works: the table takes the focus.
  failItems = false;
  const again = person.page.getByRole("button", { name: "重試" });
  // The button of a retry that is under way takes no key.
  await expect(again).not.toHaveAttribute("aria-busy", "true");
  await again.press("Enter");
  await expect(listTable(person.page).locator("tbody tr")).toHaveCount(10);
  await expect(person.page.getByRole("region", { name: "標記清單", exact: true })).toBeFocused();
  await person.page.unrouteAll({ behavior: "wait" });
});
