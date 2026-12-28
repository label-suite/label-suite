/**
 * Member management in a real browser against the real backend and Vite dev
 * server (task-members-settings tasks 6.4; design D13, D19): the list and its
 * pages, search, adding, disabling, enabling and removing, the last project
 * leader, and review assignment. Every journey signs in its own project leader
 * and creates a draft task through the real createTask API; the people it
 * starts with join through `setTaskMember`, and the rows it pages through are
 * invitations written by `addInvitations`. Everything a Scenario is about goes
 * through the page.
 *
 * Partial scenarios carry their ID and check this change's half only; the
 * title names the issue that takes the rest: completed reviews are 0 until
 * #1229 (S174, S326), the pools until #781 (S188), and the work handed back on
 * disable or enable until #772 (S179, S181). The review figures come from
 * items an annotator really submits in a published round (#1327). The moved S180 is not written here. Waits are web-first
 * assertions or expect.poll; there is no fixed sleep.
 */
import { randomBytes } from "node:crypto";

import type { Browser, Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { signedInPerson } from "../shared/annotation-list-page.ts";
import { doWork } from "../shared/annotation-work.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { detailUrl } from "../shared/task-detail-page.ts";
import { DESKTOP, toast } from "../shared/task-list-page.ts";
import {
  CARDS,
  INVITATION_WORDS,
  LANGUAGES,
  LAST_LEADER,
  LIST_COLUMNS,
  SEARCH_COLUMNS,
  SEARCH_EMPTY,
  SEARCH_HINT,
  UPDATED,
  assignmentTable,
  card,
  cellsOf,
  confirmDialog,
  inviteEntry,
  memberPagination,
  memberRow,
  memberRows,
  memberTable,
  membersPanel,
  openMembers,
  roleSelect,
  rowButton,
  rowsNamed,
  search,
  searchBox,
  searchEntry,
  searchRow,
  searchRows,
  searchTable,
} from "../shared/task-members.ts";
import {
  SINGLE_OUTPUT,
  apiOrigin,
  createConfiguredTask,
  csrfOf,
  dataOf,
  readSettings,
  settingsApi,
} from "../shared/task-settings.ts";
import { addInvitations, setTaskMember, type TestTask } from "../shared/tasks.ts";
import { publishRound, setSampling } from "../shared/trial-rounds.ts";

/** A signed-in project leader and the draft task they created. */
interface Leader {
  /** The leader's account. */
  account: TestAccount;
  /** The task. */
  task: TestTask;
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A unique tag for the names of one journey's accounts. */
function tag(): string {
  return randomBytes(3).toString("hex");
}

/** A project leader signed in on a desktop, with a new draft task. */
async function leaderWith(page: Page): Promise<Leader> {
  await page.setViewportSize(DESKTOP);
  const account = createAccount({ name: `成員負責人 ${tag()}` });
  await signIn(page, account);
  const task = await createConfiguredTask(page, SINGLE_OUTPUT);
  return { account, task };
}

/** A fresh account joined to `task` as `role`, active. */
function joined(task: TestTask, role: "reviewer" | "annotator", name: string): TestAccount {
  const account = createAccount({ name: `${name} ${tag()}` });
  setTaskMember(task.id, account, { role, status: "active" });
  return account;
}

/** Stores the review roster of `task` through the API as the leader on `page`. */
async function storeRoster(
  page: Page,
  task: TestTask,
  reviewers: { name: string; arbiter: boolean }[],
): Promise<void> {
  const origin = await apiOrigin(page);
  const read = (await dataOf(
    await page.context().request.get(`${origin}${settingsApi(task.id, "task-review-roster")}`),
  )) as { revision: string; eligibleReviewers: { membershipId: string; name: string }[] };
  const ids = new Map(read.eligibleReviewers.map((entry) => [entry.name, entry.membershipId]));
  await dataOf(
    await page.context().request.put(`${origin}${settingsApi(task.id, "task-review-roster")}`, {
      headers: { "X-CSRF-Token": await csrfOf(page) },
      data: {
        revision: read.revision,
        reviewers: reviewers.map((each) => ({
          membershipId: ids.get(each.name),
          arbiter: each.arbiter,
        })),
      },
    }),
  );
}

/** The stored roster of `task`, as `getTaskReviewRoster` reads it. */
async function rosterOf(
  page: Page,
  task: TestTask,
): Promise<{ name: string; selected: boolean; arbiter: boolean }[]> {
  const origin = await apiOrigin(page);
  const read = (await dataOf(
    await page.context().request.get(`${origin}${settingsApi(task.id, "task-review-roster")}`),
  )) as { eligibleReviewers: { name: string; selected: boolean; arbiter: boolean }[] };
  return read.eligibleReviewers.map(({ name, selected, arbiter }) => ({ name, selected, arbiter }));
}

/** A task in its first trial round, and an annotator who really submits items of it. */
interface Reviewing {
  /** The task. */
  task: TestTask;
  /** The reviewers, in the order of the roster. */
  reviewers: TestAccount[];
  /** Submits the next `count` items of the annotator. */
  submit: (count: number) => Promise<void>;
}

/** Publishes a round with these reviewers on the roster; `arbiter` tells who arbitrates. */
async function reviewing(
  page: Page,
  browser: Browser,
  names: { name: string; arbiter?: boolean }[],
): Promise<Reviewing> {
  test.slow();
  const { task } = await leaderWith(page);
  const reviewers = names.map(({ name }) => joined(task, "reviewer", name));
  const annotator = joined(task, "annotator", "送出標記員");
  joined(task, "annotator", "另一位標記員");
  await storeRoster(
    page,
    task,
    reviewers.map(({ name }, index) => ({ name, arbiter: names[index]?.arbiter === true })),
  );
  await setSampling(page, task.id, { samplingValue: 6 });
  await publishRound(page, task.id);
  const { page: desk } = await signedInPerson(browser, annotator);
  const submit = (count: number) => doWork(desk, { taskId: task.id }, count);
  return { task, reviewers, submit };
}

/** The one at `index`, which must be there. */
function at(people: TestAccount[], index: number): TestAccount {
  const found = people[index];
  if (found === undefined) throw new Error("nobody is at that place");
  return found;
}

/** Checks a reviewer's figures in both places; the second is empty once they are disabled. */
async function expectLoad(page: Page, name: string, pending: number, active = true): Promise<void> {
  const figure = String(pending);
  await expect(cellsOf(memberRow(page, name, "審核員")).nth(3)).toHaveText(
    `${figure} 筆 · ${figure} 待審`,
  );
  const row = assignmentTable(page).locator("tbody tr").filter({ hasText: name });
  if (active) {
    for (const [cell, value] of [figure, figure, "0"].entries())
      await expect(cellsOf(row).nth(cell + 1)).toHaveText(value);
  } else await expect(row).toHaveCount(0);
}

/** Checks how many reviews nobody has. */
async function expectUnassigned(page: Page, count: number): Promise<void> {
  await expect(
    card(page, "審核指派").getByText(`未指派 ${String(count)} 筆`, { exact: true }),
  ).toBeVisible();
}

/** The stored status of `name`'s row in `task`, as the leader on `page` reads the overview. */
async function storedStatus(page: Page, task: TestTask, name: string): Promise<string | undefined> {
  const origin = await apiOrigin(page);
  const overview = (await dataOf(
    await page
      .context()
      .request.get(`${origin}/api/v1/tasks/${task.id}/task-member-overview?limit=100`),
  )) as { members: { items: { name: string | null; status: string }[] } };
  return overview.members.items.find((item) => item.name === name)?.status;
}

/** Presses `action` on the row of `who` as `role`, confirms when asked, and waits for the notice. */
async function act(
  page: Page,
  action: "移除" | "停用" | "啟用",
  who: string,
  role: "審核員" | "標記員",
): Promise<void> {
  await rowButton(page, action, who, role).click();
  if (action !== "啟用") {
    await confirmDialog(page).getByRole("button", { name: action, exact: true }).click();
    await expect(confirmDialog(page)).toHaveCount(0);
  }
  await expect(toast(page).filter({ hasText: UPDATED }).first()).toBeVisible();
}

test.describe("the list and its pages", () => {
  test("[03-03-S55] 審核員的網址給專案負責人看得到", async ({ page }) => {
    const { task } = await leaderWith(page);
    const emails = Array.from({ length: 21 }, (_, n) => `page-${tag()}-${String(n)}@example.com`);
    addInvitations(task.id, emails, "annotator");

    await openMembers(page, task, "&mm_page=2");

    await expect(page).toHaveURL(detailUrl(task.id, "&tab=member-management&mm_page=2"));
    await expect(memberPagination(page)).toContainText("共 22 筆 · 第 2 / 2 頁");
    await expect(memberRows(page)).toHaveCount(2);
  });

  test("[03-03-S71] 無效的頁碼安靜退回", async ({ page }) => {
    const { task, account } = await leaderWith(page);

    await openMembers(page, task, "&mm_page=9");

    await expect(page).not.toHaveURL(/mm_page=9/);
    await expect(memberPagination(page)).toContainText("第 1 / 1 頁");
    await expect(memberRow(page, account.name, "專案負責人")).toHaveCount(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("[03-03-S172] 成員清單欄位", async ({ page }) => {
    const { task } = await leaderWith(page);
    await openMembers(page, task);

    await expect(memberTable(page).locator("thead th")).toHaveText(LIST_COLUMNS);
    await expect(membersPanel(page).locator("[data-slot='card']")).toHaveCount(CARDS.length);
    for (const name of CARDS) await expect(card(page, name)).toBeVisible();
  });

  test("[03-02-S199] 建立成功後成為專案負責人", async ({ page }) => {
    const { task, account } = await leaderWith(page);
    await openMembers(page, task);

    const row = memberRow(page, account.name, "專案負責人");
    await expect(row).toHaveCount(1);
    await expect(cellsOf(row).nth(1)).toHaveText(account.email);
    await expect(cellsOf(row).nth(4)).toHaveText("啟用");
    await expect(memberRows(page).first()).toContainText("專案負責人");
  });

  test("[03-03-S173][03-03-S174] 審核負荷對標記員顯示破折號 / 審核負荷的已指派是推導值 (S174 this change's half: the field and the assigned = pending + completed shape with 0; completed reviews wait for #1229)", async ({
    page,
  }) => {
    const { task } = await leaderWith(page);
    const annotator = joined(task, "annotator", "負荷標記員");
    const reviewer = joined(task, "reviewer", "負荷審核員");
    await openMembers(page, task);

    await expect(cellsOf(memberRow(page, annotator.name, "標記員")).nth(3)).toHaveText("—");
    await expect(cellsOf(memberRow(page, reviewer.name, "審核員")).nth(3)).toHaveText(
      "0 筆 · 0 待審",
    );
    const assignment = assignmentTable(page).locator("tbody tr").filter({ hasText: reviewer.name });
    await expect(cellsOf(assignment)).toHaveText([reviewer.name, "0", "0", "0"]);
  });

  test("[03-03-S175] 既有成員的角色改不了", async ({ page }) => {
    const { task } = await leaderWith(page);
    const annotator = joined(task, "annotator", "角色標記員");
    await openMembers(page, task);

    const roleCell = cellsOf(memberRow(page, annotator.name, "標記員")).nth(2);
    await expect(roleCell).toHaveText("標記員");
    await expect(roleCell.locator("select, button, input, [role='combobox']")).toHaveCount(0);
    await expect(memberTable(page).getByRole("combobox")).toHaveCount(0);
    await expect(card(page, "目前成員清單")).toContainText(
      "任務角色在加入時決定，既有成員不可中途改角色；如需變更請移除後重新加入。",
    );
  });

  for (const language of LANGUAGES) {
    const words = INVITATION_WORDS[language];

    test(`[03-03-S176] 邀請中的人只能重寄或移除 (${language})`, async ({ page }) => {
      const { task } = await leaderWith(page);
      const email = `invited-${tag()}@example.com`;
      addInvitations(task.id, [email], "annotator");
      await openMembers(page, task);
      if (language === "en") await switchLanguage(page, "en");

      const row = rowsNamed(page, email, language);
      await expect(cellsOf(row).nth(4)).toHaveText(words.invited);
      await expect(row.getByRole("button")).toHaveText([words.remove, words.resend]);
    });

    test(`[03-03-S403] 邀請過期後的狀態與操作 (${language})`, async ({ page }) => {
      const { task } = await leaderWith(page);
      joined(task, "annotator", "過期旁的標記員");
      joined(task, "reviewer", "過期旁的審核員");
      const expired = `expired-${tag()}@example.com`;
      const waiting = `waiting-${tag()}@example.com`;
      addInvitations(task.id, [expired], "annotator", 8);
      addInvitations(task.id, [waiting], "annotator", 1);
      await openMembers(page, task);
      await expect(memberPagination(page)).toContainText("共 5 筆");
      await expect(memberRows(page)).toHaveCount(5);
      if (language === "en") await switchLanguage(page, "en");

      const row = rowsNamed(page, expired, language);
      await expect(cellsOf(row).nth(4)).toHaveText(words.expired);
      await expect(row.getByRole("button")).toHaveText([words.remove, words.resend]);
      for (const button of await row.getByRole("button").all()) await expect(button).toBeEnabled();
      // One neutral look for both states; the text alone tells them apart.
      const other = rowsNamed(page, waiting, language);
      await expect(cellsOf(other).nth(4)).toHaveText(words.invited);
      const look = (status: Locator) =>
        status.locator("[data-slot='badge']").evaluate((badge) => {
          const { color, backgroundColor, borderColor } = getComputedStyle(badge);
          return { color, backgroundColor, borderColor };
        });
      expect(await look(cellsOf(row).nth(4))).toEqual(await look(cellsOf(other).nth(4)));
    });
  }

  test("[03-03-S177] 操作欄的順序固定", async ({ page }) => {
    const { task } = await leaderWith(page);
    const annotator = joined(task, "annotator", "順序標記員");
    await openMembers(page, task);

    await expect(memberRow(page, annotator.name, "標記員").getByRole("button")).toHaveText([
      "移除",
      "停用",
    ]);
    const remove = await rowButton(page, "移除", annotator.name, "標記員").boundingBox();
    const disable = await rowButton(page, "停用", annotator.name, "標記員").boundingBox();
    expect(remove?.x ?? 0).toBeLessThan(disable?.x ?? 0);
  });

  test("[03-03-S324] 同一人兩個角色各一列", async ({ page }) => {
    const { task } = await leaderWith(page);
    const both = joined(task, "reviewer", "雙角色");
    setTaskMember(task.id, both, { role: "annotator", status: "active", keepOtherRoles: true });
    await openMembers(page, task);

    for (const role of ["審核員", "標記員"] as const) {
      const row = memberRow(page, both.name, role);
      await expect(row).toHaveCount(1);
      await expect(cellsOf(row).nth(4)).toHaveText("啟用");
      await expect(rowButton(page, "停用", both.name, role)).toBeVisible();
    }
  });

  test("[03-03-S343] 最後一位專案負責人不能停用或移除", async ({ page }) => {
    const { task, account } = await leaderWith(page);
    await openMembers(page, task);

    const row = memberRow(page, account.name, "專案負責人");
    for (const action of ["移除", "停用"] as const) {
      const button = rowButton(page, action, account.name, "專案負責人");
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await expect(button).toHaveAccessibleDescription(LAST_LEADER);
      await button.click({ force: true });
    }
    await expect(row.getByText(LAST_LEADER)).toBeVisible();
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(cellsOf(row).nth(4)).toHaveText("啟用");
  });

  test("[03-03-S172] 姓名與電子郵件很長時成員清單不左右捲", async ({ page }) => {
    const { task } = await leaderWith(page);
    const long = `long-invitation-address-for-layout-${tag()}@example.com`;
    addInvitations(task.id, [long], "annotator");
    joined(task, "reviewer", "一位姓名相當長而且需要換行的審核員帳號名稱");
    /** How far the member table's own frame scrolls sideways. */
    const frameOverflow = () =>
      memberTable(page).evaluate((table) => {
        let frame = table.parentElement;
        while (frame !== null && getComputedStyle(frame).overflowX === "visible") {
          frame = frame.parentElement;
        }
        return frame === null ? 0 : frame.scrollWidth - frame.clientWidth;
      });
    const pageOverflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

    // Like the prototype's desktop table, long names wrap instead of pushing the
    // table past its frame.
    await page.setViewportSize({ width: 1440, height: 900 });
    await openMembers(page, task);
    await expect(memberRow(page, long, "標記員")).toHaveCount(1);
    expect(await frameOverflow()).toBeLessThanOrEqual(0);

    // Narrower, the table may scroll inside its own frame, never the page.
    for (const width of [1024, 768, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(pageOverflow).toBeLessThanOrEqual(0);
    }
  });

  for (const viewport of [
    { width: 768, height: 900 },
    { width: 375, height: 812 },
  ]) {
    test(`[03-03-S177][03-03-S343] 窄螢幕操作欄兩顆同一列 (${viewport.width})`, async ({
      page,
    }) => {
      const { task, account } = await leaderWith(page);
      const annotator = joined(task, "annotator", "窄欄標記員");
      await page.setViewportSize(viewport);
      await openMembers(page, task);

      for (const [name, role] of [
        [annotator.name, "標記員"],
        [account.name, "專案負責人"],
      ] as const) {
        const remove = await rowButton(page, "移除", name, role).boundingBox();
        const toggle = await rowButton(page, "停用", name, role).boundingBox();
        // Side by side on one line, 「移除」 first, as the prototype's .inline-actions.
        expect(Math.abs((remove?.y ?? 0) - (toggle?.y ?? -100))).toBeLessThan(2);
        expect(remove?.x ?? 0).toBeLessThan(toggle?.x ?? 0);
      }
      // The reason spans the column the two buttons set, not a sliver of it.
      const remove = await rowButton(page, "移除", account.name, "專案負責人").boundingBox();
      const toggle = await rowButton(page, "停用", account.name, "專案負責人").boundingBox();
      const note = await memberRow(page, account.name, "專案負責人")
        .getByText(LAST_LEADER)
        .boundingBox();
      const buttonsWidth = (toggle?.x ?? 0) + (toggle?.width ?? 0) - (remove?.x ?? 0);
      expect(note?.width ?? 0).toBeGreaterThanOrEqual(buttonsWidth - 1);
    });
  }
});

test.describe("search and add", () => {
  test("[03-03-S160][03-03-S161] 搜尋前不顯示任何成員 / 加入成員只有兩個入口", async ({ page }) => {
    const { task } = await leaderWith(page);
    await openMembers(page, task);

    await expect(searchRows(page)).toHaveCount(1);
    await expect(searchRows(page)).toHaveText(SEARCH_HINT);
    // Plain text in the table body, as the prototype draws it: no box of its own.
    const hint = searchRows(page).getByText(SEARCH_HINT);
    await expect(hint).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(hint).toHaveCSS("border-top-width", "0px");
    await expect(hint).toHaveCSS("font-size", "14px");
    const entries = card(page, "加入成員").getByRole("heading", { level: 3 });
    await expect(entries).toHaveText(["搜尋平台成員", "電子郵件邀請"]);
    await expect(card(page, "加入成員").getByRole("table")).toHaveCount(1);
  });

  test("[03-03-S161] 兩個入口的角色選單照原型的大小", async ({ page }) => {
    const { task } = await leaderWith(page);
    await openMembers(page, task);

    const selects = [roleSelect(searchEntry(page)), roleSelect(inviteEntry(page))];
    for (const select of selects) {
      // The prototype's .role-select-inline: 130 wide, 34 high, 13px.
      const box = await select.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(126);
      expect(box?.width ?? 0).toBeLessThanOrEqual(132);
      expect(box?.height ?? 0).toBeLessThanOrEqual(34);
      await expect(select).toHaveCSS("font-size", "13px");
    }

    // At 768 the search row shrinks the select, but never below its own label.
    await page.setViewportSize({ width: 768, height: 900 });
    for (const select of selects) {
      const fits = await select.evaluate((element) => {
        if (!(element instanceof HTMLSelectElement)) return false;
        const style = getComputedStyle(element);
        const probe = document.createElement("span");
        probe.style.font = style.font;
        probe.style.position = "absolute";
        probe.textContent = element.selectedOptions[0]?.text ?? "";
        document.body.append(probe);
        const text = probe.getBoundingClientRect().width;
        probe.remove();
        const room =
          element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        // The chevron sits in the select's wrapper, so the select stays inside it.
        const frame = element.parentElement?.getBoundingClientRect();
        const inside =
          frame !== undefined && element.getBoundingClientRect().right <= frame.right + 0.5;
        return text <= room && inside;
      });
      expect(fits).toBe(true);
    }
  });

  test("[03-03-S162][03-03-S163] 搜尋可用三種條件 / 搜尋結果欄位", async ({ page }) => {
    const { task } = await leaderWith(page);
    const found = createAccount({ name: `搜尋對象 ${tag()}` });
    await openMembers(page, task);

    const [local] = found.email.split("@");
    for (const keyword of [local ?? found.email, found.name, found.email]) {
      await search(page, keyword);
      await expect(searchRow(page, found.name)).toHaveCount(1);
    }
    await expect(searchTable(page).locator("thead th")).toHaveText(SEARCH_COLUMNS);
    await expect(cellsOf(searchRow(page, found.name))).toHaveText([
      found.email,
      found.name,
      found.email,
      "0",
      "加入任務",
    ]);
  });

  test("[03-03-S164][03-03-S165] 同一人可被加成第二個角色 / 加入後成員清單更新", async ({
    page,
  }) => {
    const { task } = await leaderWith(page);
    const reviewer = joined(task, "reviewer", "第二角色");
    await openMembers(page, task);

    await search(page, reviewer.name, "審核員");
    await expect(searchRows(page)).toHaveText([SEARCH_EMPTY]);
    await search(page, reviewer.name, "標記員");
    await expect(searchRow(page, reviewer.name)).toHaveCount(1);

    await searchEntry(page)
      .getByRole("button", { name: `以標記員加入${reviewer.name}`, exact: true })
      .click();

    await expect(toast(page).filter({ hasText: UPDATED })).toHaveCount(1);
    const row = memberRow(page, reviewer.name, "標記員");
    await expect(row).toHaveCount(1);
    await expect(cellsOf(row).nth(4)).toHaveText("啟用");
    await expect(memberRow(page, reviewer.name, "審核員")).toHaveCount(1);
    await expect(searchRow(page, reviewer.name)).toHaveCount(0);
  });

  test("[03-03-S346] 關鍵字太短不搜尋", async ({ page }) => {
    // The search waits for a 300 ms pause on the page's clock; driving that clock
    // past the pause is what lets a wrongly sent search show up below.
    await page.clock.install();
    const { task } = await leaderWith(page);
    const searches: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/task-member-search")) searches.push(request.url());
    });
    await openMembers(page, task);

    await searchBox(page).fill("王");
    await page.clock.runFor(1_000);

    await expect(searchRows(page)).toHaveText([SEARCH_HINT]);
    expect(searches).toEqual([]);

    // The same pause on a keyword long enough does search, so the check above can fail.
    await searchBox(page).fill("王小");
    await page.clock.runFor(1_000);
    await expect.poll(() => searches.length).toBe(1);
  });
});

test.describe("disable, enable and remove", () => {
  test("[03-03-S178] 停用或移除成員都要確認", async ({ page }) => {
    const { task } = await leaderWith(page);
    const annotator = joined(task, "annotator", "確認標記員");
    await openMembers(page, task);
    const status = cellsOf(memberRow(page, annotator.name, "標記員")).nth(4);

    for (const action of ["停用", "移除"] as const) {
      await rowButton(page, action, annotator.name, "標記員").click();
      const dialog = confirmDialog(page);
      await expect(dialog.getByRole("heading")).toHaveText(
        `${action}${annotator.name}（標記員）？`,
      );
      // The list sits behind the modal; the stored row is still active.
      expect(await storedStatus(page, task, annotator.name)).toBe("active");
      await dialog.getByRole("button", { name: "取消" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(status).toHaveText("啟用");
    }
  });

  test("確認視窗點遮罩不關、Esc 取消", async ({ page }) => {
    const { task } = await leaderWith(page);
    const annotator = joined(task, "annotator", "遮罩標記員");
    await openMembers(page, task);

    await rowButton(page, "停用", annotator.name, "標記員").click();
    const dialog = confirmDialog(page);
    await expect(dialog.getByRole("button", { name: "取消" })).toBeFocused();
    await page.mouse.click(5, 5);
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(rowButton(page, "停用", annotator.name, "標記員")).toBeFocused();
    await expect(cellsOf(memberRow(page, annotator.name, "標記員")).nth(4)).toHaveText("啟用");
  });

  test("[03-03-S179][03-03-S181] 停用標記員 / 重新啟用不會自動取回作業 (the screen: disabling and enabling the row)", async ({
    page,
  }) => {
    const { task } = await leaderWith(page);
    const annotator = joined(task, "annotator", "停用標記員");
    await openMembers(page, task);
    const status = cellsOf(memberRow(page, annotator.name, "標記員")).nth(4);

    await rowButton(page, "停用", annotator.name, "標記員").click();
    await expect(confirmDialog(page)).toContainText(
      "已送出的標記會保留並計入統計。重新啟用後不會自動取回。",
    );
    await confirmDialog(page).getByRole("button", { name: "停用", exact: true }).click();
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(status).toHaveText("停用");
    await expect(rowButton(page, "啟用", annotator.name, "標記員")).toBeVisible();

    // [03-03-S181] enabling takes effect at once, without a confirmation.
    await rowButton(page, "啟用", annotator.name, "標記員").click();
    await expect(status).toHaveText("啟用");
    await expect(confirmDialog(page)).toHaveCount(0);
  });

  test("[03-03-S182] 人數不足時停用要加註警告", async ({ page }) => {
    const { task } = await leaderWith(page);
    const stored = await readSettings(page, task.id);
    await dataOf(
      await page
        .context()
        .request.put(`${await apiOrigin(page)}${settingsApi(task.id, "task-sampling")}`, {
          headers: { "X-CSRF-Token": await csrfOf(page) },
          data: {
            revision: stored.revision,
            samplingValue: 12,
            minAnnotators: 3,
            isolationEnabled: true,
            agreementThresholds: [],
          },
        }),
    );
    const annotators = ["人數甲", "人數乙", "人數丙"].map((name) =>
      joined(task, "annotator", name),
    );
    await openMembers(page, task);
    const [first] = annotators;
    if (first === undefined) throw new Error("No annotator joined.");

    await rowButton(page, "停用", first.name, "標記員").click();

    await expect(confirmDialog(page).getByRole("note")).toHaveText(
      "停用後啟用中的標記員少於 3 位，之後發布會被擋下。",
    );
  });

  test("[03-03-S183][03-03-S325] 移除只作用在被選的角色 / 停用只作用在那一列", async ({ page }) => {
    const { task } = await leaderWith(page);
    const both = joined(task, "reviewer", "單列操作");
    setTaskMember(task.id, both, { role: "annotator", status: "active", keepOtherRoles: true });
    await openMembers(page, task);

    // [03-03-S325]
    await act(page, "停用", both.name, "標記員");
    await expect(cellsOf(memberRow(page, both.name, "標記員")).nth(4)).toHaveText("停用");
    await expect(cellsOf(memberRow(page, both.name, "審核員")).nth(4)).toHaveText("啟用");

    // [03-03-S183]
    await rowButton(page, "移除", both.name, "標記員").click();
    await expect(confirmDialog(page)).toContainText("其他任務角色不受影響。");
    await confirmDialog(page).getByRole("button", { name: "移除", exact: true }).click();
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(memberRow(page, both.name, "標記員")).toHaveCount(0);
    await expect(cellsOf(memberRow(page, both.name, "審核員")).nth(4)).toHaveText("啟用");
    await expect(cellsOf(memberRow(page, both.name, "審核員")).nth(3)).toHaveText("0 筆 · 0 待審");
  });

  test("[03-03-S326] 移除有待審的審核員 (this change's half: off the roster after removal; pending reviews handed back wait for #1229)", async ({
    page,
  }) => {
    const { task } = await leaderWith(page);
    const kept = joined(task, "reviewer", "留下審核員");
    const gone = joined(task, "reviewer", "移除審核員");
    await storeRoster(page, task, [
      { name: kept.name, arbiter: false },
      { name: gone.name, arbiter: false },
    ]);
    await openMembers(page, task);

    await rowButton(page, "移除", gone.name, "審核員").click();
    // With no pending review the roster consequence is its own sentence.
    await expect(confirmDialog(page)).toContainText(
      "已完成的審核會保留。他會移出審核設定的名單。其他任務角色不受影響。",
    );
    await confirmDialog(page).getByRole("button", { name: "移除", exact: true }).click();
    await expect(confirmDialog(page)).toHaveCount(0);

    await expect(memberRow(page, gone.name, "審核員")).toHaveCount(0);
    expect((await rosterOf(page, task)).map((entry) => entry.name)).toEqual([kept.name]);
    const review = (await readSettings(page, task.id)).review as { reviewerCount: number };
    expect(review.reviewerCount).toBe(1);
  });

  test("[03-03-S344] 停用審核員會移出名冊", async ({ page, browser }) => {
    const { task, reviewers, submit } = await reviewing(page, browser, [
      { name: "一般審核員" },
      { name: "仲裁審核員", arbiter: true },
    ]);
    const [plain, arbiter] = [at(reviewers, 0), at(reviewers, 1)];
    await submit(2);
    await openMembers(page, task);
    await expectLoad(page, plain.name, 2);
    await expectUnassigned(page, 0);

    await rowButton(page, "停用", plain.name, "審核員").click();
    await expect(confirmDialog(page).getByRole("note")).toHaveText(
      "停用後沒有人能收新的審核工作，之後發布會被擋下。",
    );
    await expect(confirmDialog(page)).toContainText("2 筆待審會退回，由系統重新分派。");
    await confirmDialog(page).getByRole("button", { name: "停用", exact: true }).click();
    await expect(confirmDialog(page)).toHaveCount(0);

    await expect(cellsOf(memberRow(page, plain.name, "審核員")).nth(4)).toHaveText("停用");
    await expectLoad(page, plain.name, 0, false);
    await expectLoad(page, arbiter.name, 0);
    await expectUnassigned(page, 2);
    expect((await rosterOf(page, task)).map((entry) => entry.name)).toEqual([arbiter.name]);
  });

  test("英文介面也說有幾筆待審會重新分派", async ({ page, browser }) => {
    const { task, reviewers, submit } = await reviewing(page, browser, [{ name: "英文審核員" }]);
    await submit(2);
    await openMembers(page, task);
    await switchLanguage(page, "en");

    await rowsNamed(page, at(reviewers, 0).name, "en")
      .getByRole("button", { name: /^Disable/ })
      .click();

    await expect(confirmDialog(page)).toContainText(
      "2 pending reviews go back and are reassigned by the system.",
    );
  });

  test("[03-03-S345] 重新啟用審核員會恢復勾選", async ({ page, browser }) => {
    const { task, reviewers, submit } = await reviewing(page, browser, [
      { name: "一般審核員" },
      { name: "仲裁審核員", arbiter: true },
    ]);
    const [plain, arbiter] = [at(reviewers, 0), at(reviewers, 1)];
    await submit(2);
    await openMembers(page, task);
    await act(page, "停用", plain.name, "審核員");
    await expectUnassigned(page, 2);

    // (1) The arbiter arbitrates again and takes nothing.
    await act(page, "停用", arbiter.name, "審核員");
    expect(await rosterOf(page, task)).toEqual([]);
    await rowButton(page, "啟用", arbiter.name, "審核員").click();
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(cellsOf(memberRow(page, arbiter.name, "審核員")).nth(4)).toHaveText("啟用");
    await expect
      .poll(() => rosterOf(page, task))
      .toEqual([{ name: arbiter.name, selected: true, arbiter: true }]);
    await expect(
      assignmentTable(page).locator("tbody tr").filter({ hasText: arbiter.name }),
    ).toContainText("仲裁");
    await expectLoad(page, arbiter.name, 0);
    await expectUnassigned(page, 2);

    // (3) Nobody took the two, so they are theirs again.
    await rowButton(page, "啟用", plain.name, "審核員").click();
    await expect(confirmDialog(page)).toHaveCount(0);
    await expectLoad(page, plain.name, 2);
    await expectUnassigned(page, 0);

    // (2) Somebody else has them by now, and keeps them.
    const other = createAccount({ name: `接手審核員 ${tag()}` });
    await search(page, other.email, "審核員");
    await searchEntry(page)
      .getByRole("button", { name: `以審核員加入${other.name}`, exact: true })
      .click();
    await expectLoad(page, other.name, 0);
    await act(page, "停用", plain.name, "審核員");
    await expectLoad(page, other.name, 2);
    await act(page, "啟用", plain.name, "審核員");
    await expectLoad(page, plain.name, 0);
    await expectLoad(page, other.name, 2);
    await expectUnassigned(page, 0);
  });
});

test.describe("review assignment", () => {
  test("[03-03-S184][03-03-S186] 審核指派區塊恆為唯讀 / 審核指派與成員清單一致", async ({
    page,
    browser,
  }) => {
    const { task, reviewers, submit } = await reviewing(page, browser, [
      { name: "指派甲" },
      { name: "指派乙" },
    ]);
    await submit(3);
    await openMembers(page, task);

    const panel = card(page, "審核指派");
    await expect(assignmentTable(page).locator("thead th")).toHaveText([
      "審核員",
      "已指派",
      "待審",
      "已完成",
    ]);
    await expect(assignmentTable(page).locator("tbody tr")).toHaveCount(2);
    await expect(panel.getByRole("button")).toHaveCount(0);
    // [03-03-S186] Both places show the same figures, and none is 0.
    await expectLoad(page, at(reviewers, 0).name, 2);
    await expectLoad(page, at(reviewers, 1).name, 1);
    await expectUnassigned(page, 0);
    // The card sits below the member list.
    const list = await card(page, "目前成員清單").boundingBox();
    const assignment = await panel.boundingBox();
    expect(assignment?.y ?? 0).toBeGreaterThan(list?.y ?? 0);
  });

  test("[03-03-S185] 仲裁者有標籤", async ({ page }) => {
    const { task } = await leaderWith(page);
    const plain = joined(task, "reviewer", "標籤一般");
    const arbiter = joined(task, "reviewer", "標籤仲裁");
    await storeRoster(page, task, [
      { name: plain.name, arbiter: false },
      { name: arbiter.name, arbiter: true },
    ]);
    await openMembers(page, task);

    const rows = assignmentTable(page).locator("tbody tr");
    await expect(
      rows.filter({ hasText: arbiter.name }).getByText("仲裁", { exact: true }),
    ).toBeVisible();
    await expect(
      rows.filter({ hasText: plain.name }).getByText("仲裁", { exact: true }),
    ).toHaveCount(0);
  });

  test("[03-03-S188] 爭議池與例外池兩列唯讀 (this change's half: the two rows, their order and wording with 0, no button; the real pool figures wait for #781)", async ({
    page,
  }) => {
    const { task } = await leaderWith(page);
    joined(task, "reviewer", "池子審核員");
    await openMembers(page, task);

    const panel = card(page, "審核指派");
    const lines = panel.getByText(/^(爭議池|最終例外池) /);
    await expect(lines).toHaveText(["爭議池 0 項待仲裁", "最終例外池 0 項待處置"]);
    const table = await assignmentTable(page).boundingBox();
    const first = await lines.first().boundingBox();
    expect(first?.y ?? 0).toBeGreaterThan(table?.y ?? 0);
    await expect(panel.getByRole("button")).toHaveCount(0);
  });

  test("審核指派沒有啟用中審核員時的那一列", async ({ page }) => {
    const { task } = await leaderWith(page);
    await openMembers(page, task);

    await expect(assignmentTable(page).locator("tbody tr")).toHaveText(["還沒有啟用中的審核員。"]);
  });
});
