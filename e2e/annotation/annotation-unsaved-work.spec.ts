/**
 * What an annotator changed and has not saved, in a real browser
 * (annotation-submission task 9.3; spec 04-02 §還沒儲存的內容 第 5、6 條): the
 * question before the tab is closed, the browser's own question before a
 * reload and both answers to it, and that no answer is ever in the browser's
 * storage. Waits are web-first assertions or expect.poll.
 */
import type { Browser, Dialog, Page } from "@playwright/test";

import { OUTPUTS, answeringTask, questions } from "../shared/annotation-answering.ts";
import { DESKTOP, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  SAVED_AT,
  actionRow,
  annotationCard,
  answerBlock,
  bypassTick,
  discardButton,
  keepButton,
  openToAnswer,
  readOwnItems,
  reasonBox,
  rowAt,
  saveButton,
  saveState,
  submitButton,
  unsavedDialog,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { mainNav, member, toast } from "../shared/task-list-page.ts";
import {
  closeTab,
  expectActive,
  expectTitles,
  openOverview,
  tab,
} from "../shared/workspace-tabs.ts";

const CHANGED = "尚未儲存的變更";
/** Words that are in no other place of the page, to be looked for. */
const DRAFT = "CANARY 草稿的一句";
const TYPED = "CANARY 改過的一句";
const REASON = "CANARY 看不出來";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("沒存的內容負責人"));
});

/** What {@link openThird} opened. */
interface Opened {
  page: Page;
  /** The title of the workspace tab. */
  title: string;
  /** The address of an item, by its place. */
  addressOf: (position: number) => string;
}

/** Her third item, whose draft holds {@link DRAFT} and which she then changed to {@link TYPED}. */
async function openThird(browser: Browser, leaderPage: Page): Promise<Opened> {
  const { task, team } = await answeringTask(leaderPage, {
    name: "沒存的內容",
    outputs: [OUTPUTS.singleLabel, OUTPUTS.freeText],
    records: questions(5),
  });
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  const items = await readOwnItems(page, { taskId: task.id });
  const addressOf = (position: number) =>
    workspaceAddress({ taskId: task.id }, items[position - 1]!.datasetItemId);
  await openToAnswer(page, addressOf(3));
  await textBox(page).fill(DRAFT);
  await saveButton(page).click();
  await expect(saveState(page)).toHaveText(SAVED_AT);
  await textBox(page).fill(TYPED);
  await expect(saveState(page)).toHaveText(CHANGED);
  return { page, title: `標記 ${task.name}`, addressOf };
}

const textBox = (page: Page) =>
  answerBlock(page, "自由文字").getByRole("textbox", { name: "請用一句話摘要" });

test("[04-02-S399] 取消就留著，放棄才關閉", async ({ browser, page }) => {
  const own = await openThird(browser, page);

  await test.step("(1) 取消", async () => {
    await closeTab(own.page, own.title);
    await expect(unsavedDialog(own.page)).toContainText(
      "還沒儲存的有 1 筆：樣本 3。關閉後這些內容就沒了。",
    );
    await expect(keepButton(own.page)).toBeFocused();
    await keepButton(own.page).click();
    await expect(unsavedDialog(own.page)).toHaveCount(0);
    await expectTitles(own.page, ["儀表板", own.title]);
    await expect(textBox(own.page)).toHaveValue(TYPED);
    await expect(saveState(own.page)).toHaveText(CHANGED);
  });

  await test.step("a press beside the dialog is 「取消」 as well", async () => {
    await closeTab(own.page, own.title);
    await expect(unsavedDialog(own.page)).toBeVisible();
    // The dialog hears a press beside it only a moment after it is drawn.
    await expect(async () => {
      await own.page.mouse.click(5, 5);
      await expect(unsavedDialog(own.page)).toHaveCount(0, { timeout: 500 });
    }).toPass();
    await expect(textBox(own.page)).toHaveValue(TYPED);
  });

  await test.step("from another tab it goes there and asks at once", async () => {
    await tab(own.page, "儀表板").click();
    await expectActive(own.page, "儀表板");
    await closeTab(own.page, own.title);
    await expect(unsavedDialog(own.page)).toBeVisible();
    await keepButton(own.page).click();
    await expectActive(own.page, own.title);
    await expect(textBox(own.page)).toHaveValue(TYPED);
  });

  await test.step("from the menu of the open pages the focus goes back to its button", async () => {
    const menu = await openOverview(own.page);
    await menu.getByRole("button", { name: `關閉 ${own.title}`, exact: true }).click();
    await expect(keepButton(own.page)).toBeFocused();
    await own.page.keyboard.press("Escape");
    await expect(unsavedDialog(own.page)).toHaveCount(0);
    await expect(own.page.getByRole("button", { name: /^已開啟 \d+ 頁$/ })).toBeFocused();
  });

  await test.step("the shell's own notice covers neither button", async () => {
    const menu = await openOverview(own.page);
    await menu.getByRole("button", { name: "全部關閉", exact: true }).click();
    await expect(toast(own.page)).toContainText("1 個頁籤有未儲存變更，沒有關閉。");
    const notice = await toast(own.page).boundingBox();
    const row = await actionRow(own.page).boundingBox();
    if (notice === null || row === null) throw new Error("not drawn");
    expect(notice.y + notice.height).toBeLessThan(row.y);
  });

  await test.step("(2) 放棄變更", async () => {
    await closeTab(own.page, own.title);
    await discardButton(own.page).click();
    // 「全部關閉」 has taken the other one.
    await expectTitles(own.page, []);
    await openToAnswer(own.page, own.addressOf(3));
    await expect(textBox(own.page)).toHaveValue(DRAFT);
    await expect(saveState(own.page)).toHaveText(SAVED_AT);
  });
});

/** Asks the browser to load the page again and answers its question; gives the kind of the question. */
async function reloadAnswering(page: Page, answer: "stay" | "leave"): Promise<string> {
  const asked = new Promise<string>((resolve) => {
    page.once("dialog", (dialog: Dialog) => {
      const kind = dialog.type();
      void (answer === "stay" ? dialog.dismiss() : dialog.accept()).then(() => {
        resolve(kind);
      });
    });
  });
  // When he stays the new page never comes, so nobody waits for it here.
  void page.reload({ waitUntil: "commit" }).catch(() => undefined);
  return asked;
}

/** Marks the document, so that a new one can be told from it. */
async function markDocument(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.dataset.before = "yes";
  });
}

const isSameDocument = (page: Page) =>
  page.evaluate(() => document.documentElement.dataset.before === "yes");

test("[04-02-S400] 重新整理前瀏覽器先問: on the tab and on another one, and both answers to it", async ({
  browser,
  page,
}) => {
  const own = await openThird(browser, page);
  await markDocument(own.page);

  await test.step("(1) on the workspace: he stays, and everything is as it was", async () => {
    expect(await reloadAnswering(own.page, "stay")).toBe("beforeunload");
    expect(await isSameDocument(own.page)).toBe(true);
    await expect(textBox(own.page)).toHaveValue(TYPED);
    await expect(saveState(own.page)).toHaveText(CHANGED);
  });

  await test.step("(2) on another tab: he is asked as well", async () => {
    await mainNav(own.page).getByRole("link", { name: "儀表板" }).click();
    await expect(annotationCard(own.page)).toHaveCount(0);
    expect(await reloadAnswering(own.page, "stay")).toBe("beforeunload");
    expect(await isSameDocument(own.page)).toBe(true);
    await tab(own.page, own.title).click();
    await expect(textBox(own.page)).toHaveValue(TYPED);
  });

  await test.step("he leaves: the draft is there, what he had not saved is not, and the tab closes unasked", async () => {
    expect(await reloadAnswering(own.page, "leave")).toBe("beforeunload");
    await expect.poll(() => isSameDocument(own.page).catch(() => true)).toBe(false);
    await expect(textBox(own.page)).toHaveValue(DRAFT);
    await expect(saveState(own.page)).toHaveText(SAVED_AT);
    await closeTab(own.page, own.title);
    await expectTitles(own.page, ["儀表板"]);
  });

  await test.step("nothing is asked once all is saved", async () => {
    await openToAnswer(own.page, own.addressOf(3));
    await textBox(own.page).fill(TYPED);
    await saveButton(own.page).click();
    await expect(saveState(own.page)).toHaveText(SAVED_AT);
    let asked = 0;
    own.page.on("dialog", (dialog) => {
      asked += 1;
      void dialog.accept();
    });
    await own.page.reload();
    await expect(textBox(own.page)).toHaveValue(TYPED);
    expect(asked).toBe(0);
  });
});

/** Everything the browser keeps for the site and a script can read, as one text. */
function browserStorage(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const rows: unknown[] = [];
    for (const { name } of await indexedDB.databases()) {
      if (name === undefined) continue;
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onsuccess = () => {
          resolve(opening.result);
        };
        opening.onerror = () => {
          reject(new Error("the database cannot be read"));
        };
      });
      for (const store of database.objectStoreNames) {
        rows.push(
          await new Promise((resolve) => {
            const reading = database.transaction(store).objectStore(store).getAll();
            reading.onsuccess = () => {
              resolve([name, store, reading.result]);
            };
          }),
        );
      }
      database.close();
    }
    const cached: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) cached.push(request.url);
    }
    const web = [window.localStorage, window.sessionStorage].map((storage) =>
      Object.entries({ ...storage }),
    );
    return JSON.stringify([web, rows, cached, document.cookie, window.name, history.state]);
  });
}

test("瀏覽器的儲存空間沒有作答: not while it is typed, not after it is saved or submitted, and not in the address or the console", async ({
  browser,
  page,
}) => {
  const said: string[] = [];
  const own = await openThird(browser, page);
  own.page.on("console", (message) => said.push(message.text()));
  const expectNowhere = async () => {
    const kept = `${await browserStorage(own.page)}${decodeURIComponent(own.page.url())}`;
    // The tabs are kept there, so the reading itself is proved to see something.
    expect(kept).toContain("annotation-workspace");
    expect(kept).not.toMatch(/CANARY|positive|leadTime|startedAt|revision/);
    expect(said.join("\n")).not.toMatch(/CANARY|leadTime/);
  };

  await expectNowhere();
  await answerBlock(own.page, "單一標籤")
    .getByRole("button", { name: "positive", exact: true })
    .click();
  await bypassTick(answerBlock(own.page, "單一標籤")).click();
  await reasonBox(answerBlock(own.page, "單一標籤")).fill(REASON);
  await expectNowhere();
  await saveButton(own.page).click();
  await expect(saveState(own.page)).toHaveText(SAVED_AT);
  await expectNowhere();
  await submitButton(own.page).click();
  await expect(toast(own.page)).toContainText("標記已送出");
  await expect(rowAt(own.page, 3)).toContainText("已送出");
  await expectNowhere();
});
