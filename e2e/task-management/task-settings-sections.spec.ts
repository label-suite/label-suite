/**
 * The settings tab's three sections built by task-members-settings — 標記說明,
 * 抽樣設定 and 審核設定 — in a real browser against the real backend and Vite
 * dev server (task-members-settings tasks 6.2; design D18, D19). Every journey
 * signs in its own project leader and creates a draft task through the real
 * createTask API (shared/task-settings.ts); reviewers join with
 * `setTaskMember`, a status other than draft is written with `setTaskStatus`.
 *
 * Partial scenarios carry their ID and check this change's half only, as the
 * title says: S187 (the arbiter label follows the roster at once; the load
 * distribution waits for #780). S91 on the screen, with a target threshold of
 * 1.5, and every other threshold journey are in
 * task-settings-thresholds.spec.ts; here the same rule is checked on the API.
 * Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { expectStyleInBothThemes, taskWithOutputs } from "../shared/agreement-thresholds.ts";
import { signedInPerson } from "../shared/annotation-list-page.ts";
import { doWork } from "../shared/annotation-work.ts";
import { createAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { detailTab } from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  PHONE,
  boxOf,
  expectNoSideScroll,
  member,
  toast,
} from "../shared/task-list-page.ts";
import {
  assignmentTable,
  card,
  confirmDialog,
  openMembers,
  rowButton,
  search,
  searchRow,
} from "../shared/task-members.ts";
import {
  SECTIONS,
  SINGLE_OUTPUT,
  apiOrigin,
  cardButton,
  chooseSection,
  createConfiguredTask,
  csrfOf,
  editButton,
  impactDialog,
  openSettings,
  pdfFile,
  readSettings,
  rowOf,
  rowsOf,
  sectionCard,
  sectionItem,
  sectionNav,
  settingsApi,
  startEdit,
  type TaskPayload,
} from "../shared/task-settings.ts";
import { isolationRecords, setTaskMember, setTaskStatus, type TestTask } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import {
  closeCycle,
  createReadyTask,
  publishRound,
  setPool,
  setSampling,
} from "../shared/trial-rounds.ts";

const SAVED_GUIDELINE = "標記說明已更新";
const SAVED_SAMPLING = "抽樣設定已更新";
const SAVED_REVIEW = "審核設定已更新";
const SMALL_SAMPLE = "樣本數過小時，IAA 指標僅為描述性估計，不具統計推論意義。";
const SAMPLING_RULE = "每回合抽樣筆數要是 1 以上、小於資料集總筆數的整數。試標只抽資料集的一部分。";
const SAMPLING_RULE_EN =
  "Enter a whole number that is at least 1 and less than the dataset total. A dry run samples only part of the dataset.";
const FORCE_LOCKED = "只能在草稿狀態修改：標記開始之後再改，會改變已經在作答的人看到說明的前提。";
const RESET_TAG = "已重設為預設值";
const ARBITER_NOTE =
  "被指定者保留處理仲裁，不會收到新的審核工作；仲裁時不能裁自己標記過或審過的那一單位。可留空，留空時由專案負責人裁定爭議。";

/** The guideline as the settings read carries it. */
interface StoredGuideline {
  versionNo: number;
  forceGuideline: boolean;
  annotator: { text: string; attachments: { index: number; fileName: string }[] };
  reviewer: { text: string; attachments: { index: number; fileName: string }[] };
}

/** The sampling settings as the settings read carries them. */
interface StoredSampling {
  samplingValue: number;
  minAnnotators: number;
  isolationEnabled: boolean;
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A project leader of a new draft task made from `payload`, signed in on a desktop. */
async function leaderWith(page: Page, payload: TaskPayload = SINGLE_OUTPUT): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("設定三區塊旅程"));
  return createConfiguredTask(page, payload);
}

/** The stored guideline of `taskId`. */
async function guidelineOf(page: Page, taskId: string): Promise<StoredGuideline> {
  return (await readSettings(page, taskId)).guideline as StoredGuideline;
}

/** The stored sampling settings of `taskId`. */
async function samplingOf(page: Page, taskId: string): Promise<StoredSampling> {
  return (await readSettings(page, taskId)).sampling as StoredSampling;
}

/** Downloads attachment `index` of `group` in guideline version `versionNo`. */
async function download(
  page: Page,
  taskId: string,
  versionNo: number,
  group: "annotator" | "reviewer",
  index: number,
): Promise<{ status: number; body: Buffer }> {
  const origin = await apiOrigin(page);
  const response = await page
    .context()
    .request.get(
      `${origin}/api/v1/tasks/${taskId}/task-guideline-attachments/${String(versionNo)}/${group}/${String(index)}`,
    );
  return { status: response.status(), body: await response.body() };
}

/** One guideline group, in view or in edit. */
function group(page: Page, name: "提供給標記員" | "提供給審核員"): Locator {
  return sectionCard(page).getByRole("region", { name, exact: true });
}

/** The force-display switch of the guideline editor. */
function forceSwitch(page: Page): Locator {
  return sectionCard(page).getByRole("switch", { name: "開始標記前強制顯示" });
}

/** The isolation switch of the sampling editor. */
function isolationSwitch(page: Page): Locator {
  return sectionCard(page).getByRole("switch", { name: "是否啟用資料隔離（試標 / 正式）" });
}

/** A tick list of the review editor. */
function tickList(page: Page, legend: "審核員" | "仲裁者"): Locator {
  return sectionCard(page).getByRole("group", { name: legend, exact: true });
}

/** Saves the guideline text of the annotators as `text` through the page and waits for the notice. */
async function saveAnnotatorText(page: Page, text: string): Promise<void> {
  await startEdit(page, "標記說明");
  await page.getByRole("textbox", { name: "標記說明內容" }).fill(text);
  await cardButton(page, "儲存").click();
  await expect(toast(page).filter({ hasText: SAVED_GUIDELINE })).toHaveCount(1);
  await expect(editButton(page, "標記說明")).toBeVisible();
}

/** Two active reviewers of `task`, named 審核甲 and 審核乙 with a journey tag. */
function twoReviewers(task: TestTask): { first: string; second: string } {
  const first = member(`審核甲 ${task.id.slice(0, 4)}`);
  const second = member(`審核乙 ${task.id.slice(0, 4)}`);
  setTaskMember(task.id, first, { role: "reviewer", status: "active" });
  setTaskMember(task.id, second, { role: "reviewer", status: "active" });
  return { first: first.name, second: second.name };
}

test.describe("標記說明", () => {
  test("[03-03-S116] 標記說明分兩個角色", async ({ page }) => {
    const task = await leaderWith(page, {
      ...SINGLE_OUTPUT,
      annotatorGuidelineText: "先讀完整句再選標籤",
    });
    await openSettings(page, task, "標記說明");

    for (const name of ["提供給標記員", "提供給審核員"] as const) {
      expect((await rowsOf(group(page, name))).map((row) => row.label)).toEqual([
        "說明內容狀態",
        "附件清單",
        "說明內容摘要",
      ]);
    }
    expect(await rowsOf(group(page, "提供給標記員"))).toEqual([
      { label: "說明內容狀態", value: "已填寫說明" },
      { label: "附件清單", value: "無附件" },
      { label: "說明內容摘要", value: "先讀完整句再選標籤" },
    ]);
    await expect(rowOf(sectionCard(page), "開始標記前強制顯示")).toHaveCount(1);
    await expect(
      group(page, "提供給標記員").getByTestId("settings-row-label").filter({
        hasText: "開始標記前強制顯示",
      }),
    ).toHaveCount(0);
  });

  test("[03-03-S117] 兩個角色的說明各自維護", async ({ page }) => {
    const task = await leaderWith(page, {
      ...SINGLE_OUTPUT,
      reviewerGuidelineText: "審核依據原句",
    });
    await openSettings(page, task, "標記說明");
    const before = await guidelineOf(page, task.id);

    await startEdit(page, "標記說明");
    await page.getByRole("textbox", { name: "標記說明內容" }).fill("標記員的新說明");
    await group(page, "提供給標記員")
      .locator('input[type="file"]')
      .setInputFiles([pdfFile("annotator-guide.pdf")]);
    await expect(group(page, "提供給標記員").getByText("annotator-guide.pdf")).toBeVisible();
    await cardButton(page, "儲存").click();
    await expect(toast(page).filter({ hasText: SAVED_GUIDELINE })).toHaveCount(1);

    const after = await guidelineOf(page, task.id);
    expect(after.annotator.text).toBe("標記員的新說明");
    expect(after.annotator.attachments.map((file) => file.fileName)).toEqual([
      "annotator-guide.pdf",
    ]);
    expect(after.reviewer).toEqual(before.reviewer);
    await expect(rowOf(group(page, "提供給審核員"), "說明內容摘要")).toContainText("審核依據原句");
  });

  test("[03-03-S118] 改了指引內容就跳版本", async ({ page }) => {
    const guide = pdfFile("guide-v1.pdf", 4096);
    await page.setViewportSize(DESKTOP);
    await signIn(page, member("設定三區塊旅程"));
    const task = await createConfiguredTask(
      page,
      { ...SINGLE_OUTPUT, annotatorGuidelineText: "第一版" },
      guide,
    );
    await openSettings(page, task, "標記說明");
    await saveAnnotatorText(page, "第二版");
    expect((await guidelineOf(page, task.id)).versionNo).toBe(2);

    await saveAnnotatorText(page, "第三版");

    const now = await guidelineOf(page, task.id);
    expect(now.versionNo).toBe(3);
    expect(now.annotator.text).toBe("第三版");
    // Version 2 keeps its attachment: the same bytes download from it.
    const kept = await download(page, task.id, 2, "annotator", 0);
    expect(kept.status).toBe(200);
    expect(kept.body.equals(guide.buffer)).toBe(true);
  });

  test("[03-03-S119] 只改強制顯示不跳版本", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記說明");
    await saveAnnotatorText(page, "第二版");
    expect((await guidelineOf(page, task.id)).versionNo).toBe(2);

    await startEdit(page, "標記說明");
    await forceSwitch(page).click();
    await expect(forceSwitch(page)).toBeChecked();
    await cardButton(page, "儲存").click();
    await expect(rowOf(sectionCard(page), "開始標記前強制顯示")).toContainText("已啟用");

    const now = await guidelineOf(page, task.id);
    expect(now.forceGuideline).toBe(true);
    expect(now.versionNo).toBe(2);
  });

  test("[03-02-S200] 標記說明存進任務", async ({ page }) => {
    const guide = pdfFile("guide.pdf");
    await page.setViewportSize(DESKTOP);
    await signIn(page, member("設定三區塊旅程"));
    const task = await createConfiguredTask(
      page,
      { ...SINGLE_OUTPUT, annotatorGuidelineText: "先讀完整句" },
      guide,
    );

    await openSettings(page, task, "標記說明");

    const annotator = group(page, "提供給標記員");
    await expect(rowOf(annotator, "說明內容狀態")).toContainText("說明與附件都有");
    await expect(rowOf(annotator, "說明內容摘要")).toContainText("先讀完整句");
    await expect(annotator.getByRole("link", { name: /guide\.pdf/ })).toBeVisible();
    await expect(rowOf(group(page, "提供給審核員"), "附件清單")).toContainText("無附件");
    const file = await download(page, task.id, 1, "annotator", 0);
    expect(file.status).toBe(200);
    expect(file.body.equals(guide.buffer)).toBe(true);
  });

  test("[03-03-S157] 等待階段改不了強制顯示", async ({ page }) => {
    const task = await leaderWith(page);
    setTaskStatus(task.id, "waiting_iaa_confirmation");
    await openSettings(page, task, "標記說明");

    await startEdit(page, "標記說明");
    const toggle = forceSwitch(page);
    await expect(toggle).toBeDisabled();
    await toggle.click({ force: true });
    await expect(toggle).not.toBeChecked();
    await page.getByRole("textbox", { name: "標記說明內容" }).fill("等待期間補充的說明");
    await cardButton(page, "儲存").click();
    await expect(toast(page).filter({ hasText: SAVED_GUIDELINE })).toHaveCount(1);
    const stored = await guidelineOf(page, task.id);
    expect(stored.forceGuideline).toBe(false);
    expect(stored.annotator.text).toBe("等待期間補充的說明");
  });

  test("[03-03-S242] 強制顯示的開關在等待 IAA 確認時有說明", async ({ page }) => {
    const task = await leaderWith(page);
    setTaskStatus(task.id, "waiting_iaa_confirmation");
    await openSettings(page, task, "標記說明");

    await startEdit(page, "標記說明");

    await expect(forceSwitch(page)).toBeDisabled();
    await expect(page.getByTestId("force-guideline-locked-note")).toHaveText(FORCE_LOCKED);
    await expect(forceSwitch(page)).toHaveAccessibleDescription(new RegExp(FORCE_LOCKED));
  });
});

test.describe("抽樣設定", () => {
  test("[03-03-S121] 抽樣設定的檢視欄位", async ({ page }) => {
    const task = await leaderWith(
      page,
      taskWithOutputs("entity_recognition", "sequence_tagging", "free_text"),
    );
    await openSettings(page, task, "抽樣設定");

    expect((await rowsOf(sectionCard(page))).map((row) => row.label.replace("*必填", ""))).toEqual([
      "每回合抽樣筆數",
      "實體辨識",
      "序列標註",
      "自由文字",
      "最少標記者數",
      "資料隔離狀態",
      "隔離異動",
    ]);
    for (const [type, metric] of [
      ["實體辨識", "Pairwise Entity-level F1（strict）（目標門檻 0.80）"],
      ["序列標註", "Krippendorff 單位化 u-α"],
      ["自由文字", "不適用—由審核員評估"],
    ] as const) {
      await expect(rowOf(sectionCard(page), type).getByTestId("settings-row-value")).toHaveText(
        metric,
      );
    }
  });

  test("[03-03-S122] 抽樣設定不重複顯示回合", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");

    const labels = (await rowsOf(sectionCard(page))).map((row) => row.label);
    expect(labels.length).toBeGreaterThan(0);
    for (const gone of ["試標回合", "目前判定", "已用試標 / 可進正式"]) {
      expect(labels).not.toContain(gone);
      await expect(sectionCard(page).getByText(gone, { exact: true })).toHaveCount(0);
    }
  });

  test("[03-03-S123] 已建立的回合顯示實際筆數: 20 as drawn, then the stored value back in draft", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, member("設定三區塊旅程"));
    const task = await createReadyTask(page, 20);
    await publishRound(page, task.id);
    // Nothing on screen can change the stored value once the task left its draft.
    setPool(task.id, { samplingValue: 30 });

    await openSettings(page, task, "抽樣設定");

    const count = rowOf(sectionCard(page), "每回合抽樣筆數").getByTestId("settings-row-value");
    await expect(count).toHaveText("每回合 20 筆");

    await endRound(page, task.id);
    await closeCycle(page, task.id);
    await page.reload();

    await expect(count).toHaveText("每回合 30 筆");
    await startEdit(page, "抽樣設定");
    await expect(page.getByRole("textbox", { name: "每回合抽樣筆數" })).toHaveValue("30");
  });

  test("[03-03-S124] 小樣本忠告不擋操作", async ({ page }) => {
    const task = await leaderWith(page, { ...SINGLE_OUTPUT, samplingValue: 3 });
    await openSettings(page, task, "抽樣設定");

    await expect(rowOf(sectionCard(page), "每回合抽樣筆數")).toContainText("每回合 3 筆");
    await expect(page.getByTestId("sampling-small-sample-note")).toHaveText(SMALL_SAMPLE);
    await expect(editButton(page, "抽樣設定")).toBeEnabled();
    await expect(editButton(page, "抽樣設定")).not.toHaveAttribute("aria-disabled", "true");
    await startEdit(page, "抽樣設定");
    await page.getByRole("textbox", { name: "最少標記者數" }).fill("3");
    await cardButton(page, "儲存").click();
    await expect(toast(page).filter({ hasText: SAVED_SAMPLING })).toHaveCount(1);
  });

  test("[03-03-S129] 抽樣筆數的範圍會擋", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");
    await startEdit(page, "抽樣設定");

    await page.getByRole("textbox", { name: "每回合抽樣筆數" }).fill("100");
    await cardButton(page, "儲存").click();

    await expect(page.getByTestId("sampling-error")).toHaveText(
      "每回合抽樣筆數超出可抽樣的範圍，請調低後再儲存。",
    );
    await expect(cardButton(page, "儲存")).toBeVisible();
    expect((await samplingOf(page, task.id)).samplingValue).toBe(12);
  });

  test("[03-03-S130] 最少標記者數的下限會擋", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");
    await startEdit(page, "抽樣設定");
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PUT" && request.url().endsWith("/task-sampling")) {
        writes.push(request.url());
      }
    });

    const minimum = page.getByRole("textbox", { name: "最少標記者數" });
    await minimum.fill("0");
    await cardButton(page, "儲存").click();

    await expect(page.getByTestId("min-annotators-error")).toHaveText("最少標記者數需 >= 1。");
    await expect(cardButton(page, "儲存")).toBeVisible();
    expect(writes).toEqual([]);
    expect((await samplingOf(page, task.id)).minAnnotators).toBe(2);

    await minimum.fill("1");
    await cardButton(page, "儲存").click();

    await expect(toast(page).filter({ hasText: SAVED_SAMPLING })).toHaveCount(1);
    await expect(
      rowOf(sectionCard(page), "最少標記者數").getByTestId("settings-row-value"),
    ).toHaveText(/^1(?!\d)/);
    expect((await samplingOf(page, task.id)).minAnnotators).toBe(1);
  });

  test("[03-03-S131] 數字欄位可以直接鍵入", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");
    await startEdit(page, "抽樣設定");

    for (const [name, value] of [
      ["每回合抽樣筆數", "15"],
      ["最少標記者數", "4"],
    ] as const) {
      const field = page.getByRole("textbox", { name });
      await field.click();
      await field.press("ControlOrMeta+a");
      await page.keyboard.type(value);
      await expect(field).toHaveValue(value);
    }
    await cardButton(page, "儲存").click();
    await expect(toast(page).filter({ hasText: SAVED_SAMPLING })).toHaveCount(1);
    const stored = await samplingOf(page, task.id);
    expect([stored.samplingValue, stored.minAnnotators]).toEqual([15, 4]);
  });

  test("[03-03-S132] 抽樣筆數的規則放在說明氣泡", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");
    await startEdit(page, "抽樣設定");

    // Nothing under the field shows the rule: its one copy there is the screen-reader description.
    const field = page.getByRole("textbox", { name: "每回合抽樣筆數" });
    await expect(field).toHaveAccessibleDescription(SAMPLING_RULE);
    const boxes = await page
      .getByText(SAMPLING_RULE, { exact: true })
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
    expect(boxes.every((width) => width <= 1)).toBe(true);
    const bubble = page.getByRole("button", { name: "抽樣筆數規則" });
    await bubble.hover();
    await expect(page.getByRole("tooltip")).toContainText(SAMPLING_RULE);
  });

  test("說明氣泡在手機寬度整個留在畫面內，中英文都是", async ({ page }) => {
    const task = await leaderWith(page);
    await page.setViewportSize(PHONE);
    await openSettings(page, task, "抽樣設定");
    await startEdit(page, "抽樣設定");
    // Radix draws the text a second time, hidden, as the role=tooltip copy: the bubble is around it.
    const bubble = page.locator("[data-slot='tooltip-content']");

    for (const { help, rule } of [
      { help: "抽樣筆數規則", rule: SAMPLING_RULE },
      { help: "Sample count rules", rule: SAMPLING_RULE_EN },
    ]) {
      await page.getByRole("button", { name: help }).focus();
      await expect(bubble).toContainText(rule);
      const box = await boxOf(bubble);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
      expect(
        await bubble.evaluate((node) => node.scrollWidth - node.clientWidth),
        "no text is cut off",
      ).toBeLessThanOrEqual(0);
      await expectNoSideScroll(page);
      if (rule === SAMPLING_RULE) {
        await page.getByRole("banner").getByTestId("lang-toggle").click();
      }
    }
  });

  test("說明氣泡的樣式照設計 token，亮色與深色都是", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");
    await startEdit(page, "抽樣設定");
    await page.getByRole("button", { name: "抽樣筆數規則" }).focus();
    const bubble = page.locator("[data-slot='tooltip-content']");
    await expect(bubble).toContainText(SAMPLING_RULE);

    await expectStyleInBothThemes(page, bubble, {
      // The 6px of the prototype has no token; the shared bubble uses --radius-md (P6).
      "border-top-left-radius": "var(--radius-md)",
      "padding-left": "12px",
      "padding-top": "var(--space-sm)",
      "font-size": "var(--text-label)",
      "font-weight": "400",
      "background-color": "var(--color-ink)",
      color: "var(--color-white)",
    });
    expect((await boxOf(bubble)).width).toBeCloseTo(320, 0);
  });

  test("[03-03-S133] 資料隔離預設開啟", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");

    await expect(rowOf(sectionCard(page), "資料隔離狀態")).toContainText("已隔離");
    await startEdit(page, "抽樣設定");
    await expect(isolationSwitch(page)).toBeChecked();
  });

  test("[03-03-S134] 關掉資料隔離要先警示", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");
    await startEdit(page, "抽樣設定");

    await isolationSwitch(page).click();

    const dialog = page.getByRole("alertdialog", { name: "關掉資料隔離？" });
    await expect(dialog).toContainText("這個影響無法復原");
    await expect(dialog.getByRole("button", { name: "關掉隔離" })).toBeVisible();
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(isolationSwitch(page)).toBeChecked();
    expect((await samplingOf(page, task.id)).isolationEnabled).toBe(true);
  });

  test("[03-03-S257][03-03-S258][03-03-S259] 關隔離要高風險確認, 開啟不需, and each change leaves its record", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");
    const change = rowOf(sectionCard(page), "隔離異動").getByTestId("settings-row-value");
    const dialog = page.getByRole("alertdialog", { name: "關掉資料隔離？" });
    await expect(change).toHaveText("尚無異動");

    await startEdit(page, "抽樣設定");
    await isolationSwitch(page).click();
    await dialog.getByRole("button", { name: "關掉隔離" }).click();
    await cardButton(page, "儲存").click();

    await expect(toast(page).filter({ hasText: SAVED_SAMPLING })).toHaveCount(1);
    await expect(change).toHaveText(
      /^最後異動：設定三區塊旅程 · \d{4}-\d{2}-\d{2} \d{2}:\d{2}已隔離 → 未隔離$/,
    );

    await startEdit(page, "抽樣設定");
    await isolationSwitch(page).click();
    await expect(dialog).toHaveCount(0);
    await expect(isolationSwitch(page)).toBeChecked();
    await cardButton(page, "儲存").click();

    await expect(change).toContainText("未隔離 → 已隔離");
    expect((await samplingOf(page, task.id)).isolationEnabled).toBe(true);
    expect(isolationRecords(task.id)).toEqual([
      { before: true, after: false, reason: "sampling_settings" },
      { before: false, after: true, reason: "sampling_settings" },
    ]);
  });

  test("[03-03-S158] 抽樣筆數只有固定筆數一種模式", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "抽樣設定");
    await startEdit(page, "抽樣設定");

    const editor = sectionCard(page);
    await expect(editor.getByText(/百分比|%/)).toHaveCount(0);
    await expect(editor.getByRole("radio")).toHaveCount(0);
    await expect(editor.getByRole("combobox")).toHaveCount(0);
    await expect(editor.getByRole("textbox", { name: "每回合抽樣筆數" })).toBeVisible();
  });

  test("[03-02-S188] 抽樣設定在任務詳情看到同一份", async ({ page }) => {
    const task = await leaderWith(page, {
      ...SINGLE_OUTPUT,
      samplingValue: 7,
      isolationEnabled: false,
    });
    await openSettings(page, task, "抽樣設定");

    await expect(rowOf(sectionCard(page), "每回合抽樣筆數")).toContainText("每回合 7 筆");
    await expect(rowOf(sectionCard(page), "資料隔離狀態")).toContainText("未隔離");
    await startEdit(page, "抽樣設定");
    await expect(page.getByRole("textbox", { name: "每回合抽樣筆數" })).toHaveValue("7");
    await expect(isolationSwitch(page)).not.toBeChecked();
  });

  test("一次儲存是全有或全無 (the API half: a valid sample count with an invalid minimum annotators or a target threshold of 1.5 stores nothing)", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    const before = await readSettings(page, task.id);

    for (const wrong of [
      { minAnnotators: 0, agreementThresholds: [] },
      {
        minAnnotators: 2,
        agreementThresholds: [{ outputType: "single_label", targetThreshold: 1.5 }],
      },
    ]) {
      const response = await page
        .context()
        .request.put(`${await apiOrigin(page)}${settingsApi(task.id, "task-sampling")}`, {
          headers: { "X-CSRF-Token": await csrfOf(page) },
          data: {
            revision: before.revision,
            samplingValue: 20,
            isolationEnabled: true,
            ...wrong,
          },
        });

      expect(response.status()).toBe(400);
      expect(((await response.json()) as { code: string }).code).toBe("TASK_SETTINGS_INVALID");
    }
    const after = await readSettings(page, task.id);
    expect(after.revision).toBe(before.revision);
    expect(after.sampling).toEqual(before.sampling);
  });

  test("基本資料改大分類後抽樣設定標出已重設，存過抽樣設定就消失", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);
    await startEdit(page, "基本資料");
    const basics = sectionCard(page);
    await basics.getByRole("checkbox", { name: "分類", exact: true }).click();
    await basics.getByRole("checkbox", { name: "生成", exact: true }).click();
    await basics.getByRole("checkbox", { name: "自由文字", exact: true }).click();
    await cardButton(page, "儲存").click();
    await impactDialog(page, "儲存會重設抽樣設定")
      .getByRole("button", { name: "儲存並重設" })
      .click();
    await expect(toast(page).filter({ hasText: "基本資料已更新" })).toHaveCount(1);

    await chooseSection(page, "抽樣設定");
    await expect(rowOf(sectionCard(page), "每回合抽樣筆數")).toContainText(RESET_TAG);
    await startEdit(page, "抽樣設定");
    await expect(page.getByTestId("sampling-reset-tag")).toHaveText(RESET_TAG);
    await cardButton(page, "儲存").click();
    await expect(toast(page).filter({ hasText: SAVED_SAMPLING })).toHaveCount(1);

    await expect(page.getByTestId("sampling-reset-tag")).toHaveCount(0);
    expect((await readSettings(page, task.id)).resetSettings).toEqual([]);
  });
});

test.describe("審核設定", () => {
  test("[03-03-S135] 審核設定是最後一個區塊", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);

    await expect(sectionNav(page).getByRole("tab")).toHaveText([...SECTIONS]);
    await expect(sectionItem(page, "審核設定")).toHaveText("審核設定");
    expect(SECTIONS.indexOf("審核設定")).toBe(SECTIONS.indexOf("抽樣設定") + 1);
  });

  test("[03-03-S136][03-03-S150] 審核設定的檢視只有兩列 / 一個審核員都沒勾的摘要值", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "審核設定");

    expect(await rowsOf(sectionCard(page))).toEqual([
      { label: "審核員", value: "未勾選審核員" },
      { label: "仲裁者", value: "未指定仲裁者" },
    ]);
  });

  test("[03-03-S137] 勾兩位審核員其中一位是仲裁者", async ({ page }) => {
    const task = await leaderWith(page);
    const { first, second } = twoReviewers(task);
    await openSettings(page, task, "審核設定");
    await startEdit(page, "審核設定");

    await tickList(page, "審核員").getByRole("checkbox", { name: first }).check();
    await tickList(page, "審核員").getByRole("checkbox", { name: second }).check();
    await tickList(page, "仲裁者").getByRole("checkbox", { name: second }).check();
    await cardButton(page, "儲存").click();

    await expect(toast(page).filter({ hasText: SAVED_REVIEW })).toHaveCount(1);
    expect(await rowsOf(sectionCard(page))).toEqual([
      { label: "審核員", value: "已勾選 2 人" },
      { label: "仲裁者", value: "仲裁者 1 人" },
    ]);
  });

  test("[03-03-S138] 一個審核員都沒勾會被擋", async ({ page }) => {
    const task = await leaderWith(page);
    const { first } = twoReviewers(task);
    await openSettings(page, task, "審核設定");
    await startEdit(page, "審核設定");
    await tickList(page, "審核員").getByRole("checkbox", { name: first }).check();
    await tickList(page, "審核員").getByRole("checkbox", { name: first }).uncheck();

    await cardButton(page, "儲存").click();

    await expect(page.getByTestId("review-settings-error")).toHaveText("請至少勾選一位審核員。");
    await expect(cardButton(page, "儲存")).toBeVisible();
    const stored = (await readSettings(page, task.id)).review as { reviewerCount: number };
    expect(stored.reviewerCount).toBe(0);
  });

  test("[03-03-S139] 審核員全被勾成仲裁者會被擋", async ({ page }) => {
    const task = await leaderWith(page);
    const { first, second } = twoReviewers(task);
    await openSettings(page, task, "審核設定");
    await startEdit(page, "審核設定");
    for (const name of [first, second]) {
      await tickList(page, "審核員").getByRole("checkbox", { name }).check();
    }
    for (const name of [first, second]) {
      await tickList(page, "仲裁者").getByRole("checkbox", { name }).check();
    }

    await cardButton(page, "儲存").click();

    await expect(page.getByTestId("review-settings-error")).toHaveText(
      "請至少保留一位未被指定為仲裁者的審核員",
    );
    await expect(cardButton(page, "儲存")).toBeVisible();
    const stored = (await readSettings(page, task.id)).review as { reviewerCount: number };
    expect(stored.reviewerCount).toBe(0);
  });

  test("[03-03-S140][03-03-S141] 留一位非仲裁者的審核員就存得起來 / 仲裁者留空不擋存檔", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    const { first, second } = twoReviewers(task);
    await openSettings(page, task, "審核設定");
    await startEdit(page, "審核設定");
    await tickList(page, "審核員").getByRole("checkbox", { name: first }).check();
    await cardButton(page, "儲存").click();
    await expect(toast(page).filter({ hasText: SAVED_REVIEW })).toHaveCount(1);
    // [03-03-S141] no arbiter ticked: saved, and the row reads 未指定仲裁者.
    await expect(rowOf(sectionCard(page), "仲裁者")).toContainText("未指定仲裁者");

    await startEdit(page, "審核設定");
    await tickList(page, "審核員").getByRole("checkbox", { name: second }).check();
    await tickList(page, "仲裁者").getByRole("checkbox", { name: second }).check();
    await cardButton(page, "儲存").click();
    await expect(rowOf(sectionCard(page), "仲裁者")).toContainText("仲裁者 1 人");

    const origin = await apiOrigin(page);
    const roster = (await (
      await page.context().request.get(`${origin}${settingsApi(task.id, "task-review-roster")}`)
    ).json()) as {
      data: { eligibleReviewers: { name: string; selected: boolean; arbiter: boolean }[] };
    };
    const byName = new Map(roster.data.eligibleReviewers.map((entry) => [entry.name, entry]));
    // The one not ticked as arbiter takes new review work; the arbiter keeps arbitration.
    expect(byName.get(first)).toMatchObject({ selected: true, arbiter: false });
    expect(byName.get(second)).toMatchObject({ selected: true, arbiter: true });
  });

  test("[03-03-S142] 仲裁者人選限審核員", async ({ page }) => {
    const task = await leaderWith(page);
    const { first, second } = twoReviewers(task);
    await openSettings(page, task, "審核設定");
    await startEdit(page, "審核設定");

    await expect(tickList(page, "仲裁者").getByRole("checkbox")).toHaveCount(0);
    await tickList(page, "審核員").getByRole("checkbox", { name: first }).check();

    await expect(tickList(page, "仲裁者").getByRole("checkbox")).toHaveCount(1);
    await expect(tickList(page, "仲裁者").getByRole("checkbox", { name: first })).toBeVisible();
    await expect(tickList(page, "仲裁者").getByRole("checkbox", { name: second })).toHaveCount(0);
  });

  test("[03-03-S143] 取消審核員會連帶取消仲裁者", async ({ page }) => {
    const task = await leaderWith(page);
    const { first, second } = twoReviewers(task);
    await openSettings(page, task, "審核設定");
    await startEdit(page, "審核設定");
    await tickList(page, "審核員").getByRole("checkbox", { name: first }).check();
    await tickList(page, "審核員").getByRole("checkbox", { name: second }).check();
    await tickList(page, "仲裁者").getByRole("checkbox", { name: second }).check();

    await tickList(page, "審核員").getByRole("checkbox", { name: second }).uncheck();

    await expect(tickList(page, "仲裁者").getByRole("checkbox", { name: second })).toHaveCount(0);
    await expect(page.getByTestId("arbiter-auto-removed-note")).toHaveText(
      `${second}已取消審核員，仲裁者也一併取消，儲存後生效。`,
    );
    await cardButton(page, "儲存").click();
    await expect(toast(page).filter({ hasText: SAVED_REVIEW })).toHaveCount(1);
    expect(await rowsOf(sectionCard(page))).toEqual([
      { label: "審核員", value: "已勾選 1 人" },
      { label: "仲裁者", value: "未指定仲裁者" },
    ]);
  });

  test("編輯區講明仲裁者不接新審核", async ({ page }) => {
    const task = await leaderWith(page);
    twoReviewers(task);
    await openSettings(page, task, "審核設定");
    await startEdit(page, "審核設定");

    await expect(sectionCard(page).getByText(ARBITER_NOTE, { exact: true })).toBeVisible();
  });

  test("[03-03-S145] 原本的四個審核欄位不再出現", async ({ page }) => {
    const task = await leaderWith(page);
    twoReviewers(task);
    await openSettings(page, task, "審核設定");
    const gone = /每筆資料審核員數|審核指派方式|一致即定案|第三人仲裁/;

    await expect(sectionCard(page).getByText(gone)).toHaveCount(0);
    await startEdit(page, "審核設定");
    await expect(sectionCard(page).getByText(gone)).toHaveCount(0);
    await expect(sectionCard(page).getByRole("spinbutton")).toHaveCount(0);
    await expect(sectionCard(page).getByRole("radio")).toHaveCount(0);
    await expect(sectionCard(page).getByRole("switch")).toHaveCount(0);
  });

  test("改了仲裁者，審核指派的標籤即時反映", async ({ page }) => {
    const task = await leaderWith(page);
    const { first, second } = twoReviewers(task);
    await openMembers(page, task);
    const arbiterRows = () =>
      assignmentTable(page)
        .locator("tbody tr")
        .filter({ has: page.getByText("仲裁", { exact: true }) });
    await expect(card(page, "審核指派")).toBeVisible();
    await expect(arbiterRows()).toHaveCount(0);

    await detailTab(page, "設定").click();
    await chooseSection(page, "審核設定");
    await startEdit(page, "審核設定");
    await tickList(page, "審核員").getByRole("checkbox", { name: first }).check();
    await tickList(page, "審核員").getByRole("checkbox", { name: second }).check();
    await tickList(page, "仲裁者").getByRole("checkbox", { name: second }).check();
    await cardButton(page, "儲存").click();
    await expect(toast(page).filter({ hasText: SAVED_REVIEW })).toHaveCount(1);
    await detailTab(page, "成員管理").click();

    await expect(arbiterRows()).toHaveCount(1);
    await expect(arbiterRows()).toContainText(second);
  });

  test("[03-03-S187] 改了審核員名冊負荷即時反映", async ({ page, browser }) => {
    test.slow();
    const task = await leaderWith(page);
    const { first, second } = twoReviewers(task);
    const annotators = [member("名冊標記員甲"), member("名冊標記員乙")];
    for (const each of annotators) {
      setTaskMember(task.id, each, { role: "annotator", status: "active" });
    }
    const loadOf = (name: string) =>
      assignmentTable(page).locator("tbody tr").filter({ hasText: name }).getByRole("cell");
    const unassigned = (count: number) =>
      card(page, "審核指派").getByText(`未指派 ${String(count)} 筆`, { exact: true });
    const choose = async (chosen: string, other: string) => {
      await detailTab(page, "設定").click();
      await chooseSection(page, "審核設定");
      await startEdit(page, "審核設定");
      await tickList(page, "審核員").getByRole("checkbox", { name: chosen }).check();
      await tickList(page, "審核員").getByRole("checkbox", { name: other }).uncheck();
      await cardButton(page, "儲存").click();
      await expect(toast(page).filter({ hasText: SAVED_REVIEW }).first()).toBeVisible();
      await expect(editButton(page, "審核設定")).toBeVisible();
      await detailTab(page, "成員管理").click();
    };
    const [annotator] = annotators;
    if (annotator === undefined) throw new Error("the task has no annotator");

    // The roster can only change while nothing is submitted.
    await openMembers(page, task);
    await choose(first, second);
    await expect(loadOf(first)).toHaveText([first, "0", "0", "0"]);
    await choose(second, first);
    await setSampling(page, task.id, { samplingValue: 4 });
    await publishRound(page, task.id);
    const { page: desk } = await signedInPerson(browser, annotator);
    await doWork(desk, { taskId: task.id }, 2);

    // Back in member management, without reloading the browser.
    await detailTab(page, "概覽").click();
    await detailTab(page, "成員管理").click();
    await expect(loadOf(second)).toHaveText([second, "2", "2", "0"]);
    await expect(loadOf(first)).toHaveText([first, "0", "0", "0"]);
    await expect(unassigned(0)).toBeVisible();

    await rowButton(page, "停用", second, "審核員").click();
    await confirmDialog(page).getByRole("button", { name: "停用", exact: true }).click();
    await expect(unassigned(2)).toBeVisible();
    const third = createAccount({ name: `審核丙 ${task.id.slice(0, 4)}` });
    await search(page, third.email, "審核員");
    await searchRow(page, third.name)
      .getByRole("button", { name: `以審核員加入${third.name}`, exact: true })
      .click();
    await expect(loadOf(third.name)).toHaveText([third.name, "2", "2", "0"]);
    await expect(loadOf(first)).toHaveText([first, "0", "0", "0"]);
    await expect(unassigned(0)).toBeVisible();
  });
});
