/**
 * Another account signed in in a second page of the same browser
 * (dataset-classify design D17; spec workspace-tabs 「登入狀態結束時清空頁籤」),
 * with two real accounts, the real cookies and the browser's own storage. The
 * dataset is made up and stands for no real answer (Hard Rule 6).
 */
import { expect, test } from "../shared/fixtures/index.ts";
import { pathIs, signIn } from "../shared/fixtures/roles.ts";
import { recordsUpload } from "../shared/fixtures/task-new-datasets.ts";
import {
  DESKTOP,
  LIST_PATH,
  listHeading,
  mainNav,
  member,
  tabTitles,
  toast,
} from "../shared/task-list-page.ts";
import {
  NEW_PATH,
  action,
  apiRequests,
  fileRows,
  nameField,
  openNew,
  reachClassification,
  toLabelConfig,
} from "../shared/task-new-page.ts";
import { browserStorage, savedRecords, saveHolds } from "../shared/task-new-storage.ts";
import { createTask, setTaskMember } from "../shared/tasks.ts";

test.describe.configure({ timeout: 120_000 });

const NAME = "機密任務-7781";
const SECRET = "CANARY-GOLD-7781";
const FILE = "canary-7781.json";
const NOTICE = "已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。";

test("the leader's New Task is gone once an annotator signs in in another page: not in the page, the storage or the tabs, and nothing was sent", async ({
  page,
  context,
}) => {
  const leader = member("換帳號負責人");
  const annotator = member("換帳號標記員");
  const task = createTask({ creator: leader, name: "換帳號宿主" });
  setTaskMember(task.id, annotator, { role: "annotator", status: "active" });
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  await page.goto(LIST_PATH);
  await expect(listHeading(page)).toBeVisible();
  await openNew(page);
  await reachClassification(page, NAME, recordsUpload(10, { gold_label: SECRET }, FILE));
  await action(page, "上一步").click();
  await toLabelConfig(page);
  await action(page, "下一步").click();
  await page.getByRole("spinbutton", { name: "每回合抽樣筆數" }).fill("2");
  await action(page, "下一步").click();
  await page.getByRole("textbox", { name: "標記說明內容" }).fill(`${NAME} 的說明`);
  await saveHolds(page, `${NAME} 的說明`);
  expect(await savedRecords(page)).toBeGreaterThan(0);
  expect(await tabTitles(page)).toContain("新增任務");

  const other = await context.newPage();
  await other.setViewportSize(DESKTOP);
  await other.goto("/dashboard/dashboard");
  await other.getByRole("button", { name: "登出" }).click();
  await expect(other).toHaveURL(pathIs("/account/login"));
  await signIn(other, annotator);

  const sent = apiRequests(page);
  await action(page, "建立任務").click();

  await expect(toast(page)).toHaveText(NOTICE);
  await expect(page).toHaveURL(pathIs(NEW_PATH));
  await expect(nameField(page)).toHaveValue("");
  await expect(fileRows(page)).toHaveCount(0);
  expect(await tabTitles(page)).toEqual(["新增任務"]);
  await expect.poll(() => savedRecords(page)).toBe(0);
  expect(sent.filter((request) => request.method() !== "GET")).toEqual([]);
  const html = await page.content();
  const stored = await browserStorage(page);
  for (const text of [NAME, SECRET, FILE]) {
    expect(html.includes(text), `${text} in the page`).toBe(false);
    expect(stored.includes(text), `${text} in the storage`).toBe(false);
  }

  // The page is the annotator's from here on.
  await mainNav(page).getByRole("link", { name: "任務管理" }).click();
  await expect(listHeading(page)).toBeVisible();
  await expect(page.getByText("換帳號標記員")).toBeVisible();
  await expect(page.getByText(NAME)).toHaveCount(0);
});
