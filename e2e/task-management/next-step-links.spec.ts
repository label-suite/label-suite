/**
 * The links of the next-step card's conditions, in a real browser against the
 * real back end (next-step-links task 5.1; spec 03-03 §未滿足的條件帶你去處理):
 * who counts as able to review, where each link leads with the keyboard alone,
 * the way there and back that meets the condition, and where a link stands.
 * Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { setActive, type TestAccount } from "../shared/accounts.ts";
import { removeRole } from "../shared/annotation-submission.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import {
  detailTab,
  detailUrl,
  nextStep,
  openDetail,
  selectTab,
  type DetailTabName,
} from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  PHONE,
  admin,
  boxOf,
  expectNoSideScroll,
  member,
  tabs,
} from "../shared/task-list-page.ts";
import {
  SINGLE_OUTPUT,
  cardButton,
  createConfiguredTask,
  editButton,
  sectionItem,
  startEdit,
  type SectionName,
} from "../shared/task-settings.ts";
import { createOldDraft, setTaskMember, type TestTask } from "../shared/tasks.ts";
import { addTeam, setPool } from "../shared/trial-rounds.ts";

/** The row about the reviewers. */
function reviewersRow(page: Page): Locator {
  return nextStep(page)
    .getByRole("listitem")
    .filter({ hasText: /啟用中審核員|Active reviewers/ });
}

function linkIn(row: Locator): Locator {
  return row.getByTestId("condition-link");
}

/** The account of the project leader every journey signs in as. */
async function signInLeader(page: Page): Promise<TestAccount> {
  const leader = member("前往處理負責人");
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  return leader;
}

/**
 * A draft that can be published but for its reviewers: nobody can review it,
 * or `selected` is on the roster, and `unselected` are active and not on it.
 */
async function draftWith(
  page: Page,
  unselected: readonly TestAccount[] = [],
): Promise<{ task: TestTask; selected: TestAccount }> {
  const task = await createConfiguredTask(page, { ...SINGLE_OUTPUT, samplingValue: 10 });
  const { reviewer } = await addTeam(page, task.id, { arbiter: false });
  for (const each of unselected) {
    setTaskMember(task.id, each, { role: "reviewer", status: "active" });
  }
  return { task, selected: reviewer };
}

/** Removes the one on the roster from the task in member management, so that nobody is selected. */
function unselect(
  page: Page,
  { task, selected }: { task: TestTask; selected: TestAccount },
): Promise<void> {
  return removeRole(page, task.id, selected, "reviewer");
}

/** The row's value and its link, and that neither tells of an account or a person. */
async function expectRow(page: Page, value: string, link: string, people: readonly TestAccount[]) {
  const row = reviewersRow(page);
  await expect(row.getByTestId("condition-value")).toHaveText(value);
  await expect(linkIn(row)).toHaveText(link);
  await expect(nextStep(page)).not.toContainText("帳號");
  for (const { name, email } of people) {
    await expect(nextStep(page)).not.toContainText(name);
    await expect(nextStep(page)).not.toContainText(email);
  }
}

test("[03-03-S461] 不能審核的人不算進人數: (1) two of the three who are not selected can review", async ({
  page,
}) => {
  await signInLeader(page);
  const people = [member("審核甲"), member("審核乙"), member("審核丙")];
  const draft = await draftWith(page, people);
  await unselect(page, draft);
  setActive(people[2]!.email, false);

  await openDetail(page, draft.task.id, draft.task.name);

  await expectRow(page, "已有 2 位審核員，但還沒在審核設定勾選", "前往審核設定", people);
});

test("[03-03-S461] 不能審核的人不算進人數: (2) the one selected cannot, another one could", async ({
  page,
}) => {
  await signInLeader(page);
  const other = member("審核乙");
  const { task, selected } = await draftWith(page, [other]);
  setActive(selected.email, false);

  await openDetail(page, task.id, task.name);

  await expectRow(page, "已有 1 位審核員，但還沒在審核設定勾選", "前往審核設定", [selected, other]);
});

test("[03-03-S461] 不能審核的人不算進人數: (3) the only one was deleted by a system administrator", async ({
  page,
  browser,
}) => {
  await signInLeader(page);
  const { task, selected } = await draftWith(page);
  const { page: users } = await signedInDevice(browser, admin("前往處理管理員"), {
    viewport: DESKTOP,
  });
  await users.goto(`/admin/user-management?q=${encodeURIComponent(selected.email)}`);
  const account = users.getByRole("table", { name: "使用者列表" }).getByRole("row", {
    name: new RegExp(selected.email),
  });
  for (const step of ["停用", "刪除"]) {
    await account.getByRole("button", { name: new RegExp(`^${step}`) }).click();
    const confirm = users.getByRole("alertdialog");
    await confirm.getByRole("button", { name: step, exact: true }).click();
    await expect(confirm).toHaveCount(0);
  }
  await expect(account).toHaveCount(0);

  await openDetail(page, task.id, task.name);

  await expectRow(page, "審核員還差 1 位", "前往成員管理", [selected]);
});

test("[03-03-S466] 審核員看不到前往連結", async ({ page, browser }) => {
  await signInLeader(page);
  const reviewer = member("只有審核員角色");
  const draft = await draftWith(page, [reviewer]);
  await unselect(page, draft);
  // The same task has the list and the link for its leader.
  await openDetail(page, draft.task.id, draft.task.name);
  await expect(linkIn(reviewersRow(page))).toHaveText("前往審核設定");
  const { page: own } = await signedInDevice(browser, reviewer, { viewport: DESKTOP });

  await openDetail(own, draft.task.id, draft.task.name);

  await expect(nextStep(own).getByText("只有專案負責人能操作")).toBeVisible();
  await expect(nextStep(own).getByRole("listitem")).toHaveCount(0);
  await expect(nextStep(own).getByRole("link")).toHaveCount(0);
});

/** What a leader's draft lacks, the link of that row, and where it leads. */
interface Way {
  name: string;
  make: (page: Page, leader: TestAccount) => Promise<TestTask>;
  link: string;
  tab: DetailTabName;
  section?: SectionName;
  query: string;
}

const WAYS: readonly Way[] = [
  {
    name: "(1) no dataset",
    make: (_page, leader) => Promise.resolve(createOldDraft(leader, "沒有資料集")),
    link: "前往基本資料",
    tab: "設定",
    section: "基本資料",
    query: "&tab=settings",
  },
  {
    name: "(2) a round takes every item",
    make: async (page) => {
      const { task } = await draftWith(page);
      setPool(task.id, { samplingValue: 100 });
      return task;
    },
    link: "前往抽樣設定",
    tab: "設定",
    section: "抽樣設定",
    query: "&tab=settings&section=sampling",
  },
  {
    name: "(3) nobody selected",
    make: async (page) => {
      const draft = await draftWith(page, [member("審核甲")]);
      await unselect(page, draft);
      return draft.task;
    },
    link: "前往審核設定",
    tab: "設定",
    section: "審核設定",
    query: "&tab=settings&section=review",
  },
  {
    name: "(4) nobody can review",
    make: async (page) => {
      const draft = await draftWith(page);
      await unselect(page, draft);
      return draft.task;
    },
    link: "前往成員管理",
    tab: "成員管理",
    query: "&tab=member-management",
  },
];

/** Walks with Tab from where the focus is until `target` has it. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error("the keyboard does not reach the link");
}

for (const { name, make, link, tab, section, query } of WAYS) {
  test(`[03-03-S467] 按連結到處理的地方: ${name}`, async ({ page }) => {
    const leader = await signInLeader(page);
    const task = await make(page, leader);
    await openDetail(page, task.id, task.name, "&tab=work-log");
    await selectTab(page, "概覽");
    const target = nextStep(page).getByRole("link", { name: link }).first();
    await expect(target).toBeVisible();
    const opened = await tabs(page).count();

    await tabTo(page, target);
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(detailUrl(task.id, query));
    await expect(detailTab(page, tab)).toHaveAttribute("aria-selected", "true");
    await expect(detailTab(page, tab)).toBeFocused();
    if (section !== undefined) {
      await expect(sectionItem(page, section)).toHaveAttribute("aria-selected", "true");
      // It is the section's view, not its form.
      await expect(editButton(page, section)).toBeVisible();
      await expect(cardButton(page, "儲存")).toHaveCount(0);
    }
    await expect(tabs(page)).toHaveCount(opened);

    await page.goBack();
    await expect(page).toHaveURL(detailUrl(task.id));
    await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");
    await expect(nextStep(page)).toBeVisible();
  });
}

test("[03-03-S469] 勾選之後條件就滿足: from the link to the tick, and back", async ({ page }) => {
  await signInLeader(page);
  const reviewer = member("審核甲");
  const draft = await draftWith(page, [reviewer]);
  await unselect(page, draft);
  await openDetail(page, draft.task.id, draft.task.name);
  const publish = nextStep(page).getByRole("button", { name: "新增試標回合 R1" });
  await expect(publish).toBeDisabled();

  await linkIn(reviewersRow(page)).click();
  await startEdit(page, "審核設定");
  await page
    .getByRole("group", { name: "審核員", exact: true })
    .getByRole("checkbox", { name: reviewer.name })
    .check();
  await cardButton(page, "儲存").click();
  await expect(editButton(page, "審核設定")).toBeVisible();
  await selectTab(page, "概覽");

  await expect(reviewersRow(page)).toHaveAttribute("data-status", "met");
  await expect(linkIn(reviewersRow(page))).toHaveCount(0);
  await expect(publish).toBeEnabled();
});

/** The value's last line, the link and the status word, in the window. */
async function placesOf(row: Locator) {
  const lines = await row
    .getByTestId("condition-value")
    .evaluate((element) =>
      [...element.getClientRects()].map(({ top, bottom, right }) => ({ top, bottom, right })),
    );
  const value = lines.at(-1);
  if (value === undefined) throw new Error("the value is not drawn");
  return {
    value,
    link: await boxOf(linkIn(row)),
    status: await boxOf(row.getByTestId("condition-status")),
  };
}

test("[03-03-S470] 手機上連結換到下一行: after the value on a desktop, under it on a phone", async ({
  page,
}) => {
  await signInLeader(page);
  const draft = await draftWith(page);
  await unselect(page, draft);
  await openDetail(page, draft.task.id, draft.task.name);
  const row = reviewersRow(page);
  await expect(linkIn(row)).toBeVisible();

  const wide = await placesOf(row);
  expect(wide.link.x).toBeGreaterThanOrEqual(wide.value.right);
  expect(wide.link.y).toBeLessThan(wide.value.bottom);
  expect(wide.link.y + wide.link.height).toBeGreaterThan(wide.value.top);

  await page.setViewportSize(PHONE);
  for (const language of ["zh-TW", "en"] as const) {
    if (language === "en") await switchLanguage(page, language);
    await expect(linkIn(row)).toHaveText(
      language === "en" ? "Go to Member Management" : "前往成員管理",
    );
    // The page lays itself out again after the window changed, so ask until it has.
    await expect(async () => {
      const narrow = await placesOf(row);
      expect(narrow.link.y).toBeGreaterThanOrEqual(narrow.value.bottom - 1);
      expect(Math.abs(narrow.link.x - narrow.status.x)).toBeLessThanOrEqual(4);
      // The prototype's line height is 1.8 in Chinese (35.4px) and 1.6 in English (32.8px);
      // the page has 1.8 in both, so in English the link is only never lower than there.
      if (language === "en") expect(narrow.link.height).toBeGreaterThanOrEqual(32.5);
      else expect(Math.abs(narrow.link.height - 35)).toBeLessThanOrEqual(2);
      await expectNoSideScroll(page);
    }).toPass({ timeout: 5_000 });
  }
});
