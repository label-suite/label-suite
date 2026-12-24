/**
 * Editing the settings tab in a real browser against the real backend and Vite
 * dev server (task-settings-edit tasks 6.3; design D16, D17): the unsaved
 * question, the basics editor with its dialogue mapping and impact question,
 * the label settings editor with its text box, and closing the workspace tab
 * (07-02-S85). Every journey creates its own project leader and a draft task
 * through the real createTask API (shared/task-settings.ts).
 *
 * Partial scenarios carry their ID and check this change's half only, as the
 * title says. Changing the source files is in task-dataset-replacement.spec.ts. Waits are web-first
 * assertions or expect.poll.
 */
import type { Dialog, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { datasetUpload } from "../shared/fixtures/task-new-datasets.ts";
import {
  checkMarkedRowContrast,
  checkPairFrame,
  checkNarrowSequencePreview,
  checkSequencePreview,
  checkSingleLabelPreview,
  checkUnframedSource,
  checkUnifiedPreview,
  dragSelect,
  isCut,
  mark,
  markedRows,
  measureSequencePreview,
  pairPartsOf,
} from "../shared/label-preview-styles.ts";
import { breadcrumb, detailUrl, title } from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  PHONE,
  activeIndex,
  boxOf,
  closeTabAt,
  expectNoSideScroll,
  listUrl,
  mainNav,
  member,
  tabTitles,
  tabs,
  toast,
} from "../shared/task-list-page.ts";
import { applyConfig, openNew, reachLabelConfig } from "../shared/task-new-page.ts";
import {
  APPLIED_NOTICE,
  DIALOGUE,
  DIMENSION_PREVIEW,
  ENTITY_PREVIEW,
  FORMAT_LOCKED,
  ITEM_PAIR,
  OUTPUT_COLUMN,
  PAIR_UNIFIED_PREVIEW,
  PREVIEW_TYPE_NAMES,
  RELATION_PREVIEW,
  SAMPLE_TEXT,
  SAVED_BASIC,
  SAVED_LABELING,
  SEQUENCE_PREVIEW,
  SINGLE_OUTPUT,
  SPAN_SAMPLE_TEXT,
  TWO_OUTPUTS,
  UNAPPLIED_NOTICE,
  UNIFIED_PREVIEW,
  apiOrigin,
  applyButton,
  cardButton,
  configError,
  configJson,
  configText,
  configTools,
  countWrites,
  createConfiguredTask,
  createDatasetTask,
  createPreviewTask,
  csrfOf,
  dataOf,
  editButton,
  impactDialog,
  leaveDialog,
  nameField,
  openSettings,
  readSettings,
  rowOf,
  sectionCard,
  sectionItem,
  settingsApi,
  startEdit,
  storeConfigFileName,
  type TaskPayload,
} from "../shared/task-settings.ts";
import { setTaskStatus, turnOffBypass, type TestTask } from "../shared/tasks.ts";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A project leader of a new draft task made from `payload`, signed in on a desktop. */
async function leaderWith(page: Page, payload: TaskPayload = SINGLE_OUTPUT): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("設定編輯旅程"));
  return createConfiguredTask(page, payload);
}

/** Opens the basics, presses 「編輯」 and changes the name to `name`. */
async function editName(page: Page, task: TestTask, name = "改過的名稱"): Promise<void> {
  await openSettings(page, task);
  await startEdit(page, "基本資料");
  await nameField(page).fill(name);
}

/** The dialogue section's selects show the mapping of {@link DIALOGUE}. */
async function expectStoredMapping(page: Page): Promise<void> {
  const block = page.getByTestId("dialogue-fields-block");
  for (const [label, value] of [
    ["文字欄位", "text"],
    ["發言者欄位", "who"],
    ["發言編號欄位", "turn_no"],
  ]) {
    await expect(block.getByRole("combobox", { name: label })).toHaveValue(value ?? "");
  }
}

/** The first label name box of the label settings on the left. */
function firstLabel(page: Page) {
  return sectionCard(page).getByRole("textbox", { name: "標籤選項 1" });
}

/**
 * Answers every `beforeunload` question with stay on the page and counts them;
 * `stop` takes the answer back so a later handler can choose another one.
 */
function dismissUnload(page: Page): { asked: () => number; stop: () => void } {
  let asked = 0;
  const answer = (dialog: Dialog): void => {
    if (dialog.type() === "beforeunload") asked += 1;
    void dialog.dismiss();
  };
  page.on("dialog", answer);
  return { asked: () => asked, stop: () => page.off("dialog", answer) };
}

/** Answers every `beforeunload` question with continue and counts them. */
function answerUnload(page: Page): () => number {
  let asked = 0;
  page.on("dialog", (dialog) => {
    if (dialog.type() === "beforeunload") asked += 1;
    void dialog.accept();
  });
  return () => asked;
}

test.describe("the unsaved question", () => {
  test("[03-03-S87] 有未儲存變更時切區塊會先問: 取消 stays with the address, 放棄變更 switches and focuses the item", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await editName(page, task);

    await sectionItem(page, "抽樣設定").click();
    await expect(leaveDialog(page)).toBeVisible();
    await expect(leaveDialog(page).getByRole("button", { name: "取消" })).toBeFocused();
    await leaveDialog(page).getByRole("button", { name: "取消" }).click();
    await expect(leaveDialog(page)).toHaveCount(0);
    await expect(nameField(page)).toHaveValue("改過的名稱");
    await expect(page).toHaveURL(detailUrl(task.id, "&tab=settings"));

    await sectionItem(page, "抽樣設定").click();
    await leaveDialog(page).getByRole("button", { name: "放棄變更" }).click();
    await expect(sectionCard(page, "抽樣設定")).toBeVisible();
    await expect(page).toHaveURL(detailUrl(task.id, "&tab=settings&section=sampling"));
    await expect(sectionItem(page, "抽樣設定")).toBeFocused();
  });

  test("[03-03-S88] 繼續編輯會保住改過的內容: Esc keeps the edit, focus on 取消", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await editName(page, task);
    await sectionItem(page, "抽樣設定").click();
    await expect(leaveDialog(page)).toBeVisible();

    await page.keyboard.press("Escape");

    await expect(leaveDialog(page)).toHaveCount(0);
    await expect(nameField(page)).toHaveValue("改過的名稱");
    await expect(cardButton(page, "取消")).toBeFocused();
  });

  test("[03-03-S89] 放棄變更回到檢視狀態: the stored labels back, focus on 編輯", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");
    await firstLabel(page).fill("退貨");

    await cardButton(page, "取消").click();
    await leaveDialog(page).getByRole("button", { name: "放棄變更" }).click();

    await expect(
      rowOf(sectionCard(page, "標記設定"), "單一標籤").getByTestId("settings-row-value"),
    ).toContainText("退款，物流");
    await expect(editButton(page, "標記設定")).toBeFocused();
  });

  test("[03-03-S90] 按「取消」也要先問: the page's own question, never the browser's", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    const native: string[] = [];
    page.on("dialog", (dialog) => {
      native.push(dialog.type());
      void dialog.dismiss();
    });
    await editName(page, task);

    await cardButton(page, "取消").click();

    await expect(leaveDialog(page)).toBeVisible();
    expect(native).toEqual([]);
  });

  test("沒改過就按取消不問", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);
    await startEdit(page, "基本資料");

    await cardButton(page, "取消").click();

    await expect(editButton(page, "基本資料")).toBeVisible();
    await expect(leaveDialog(page)).toHaveCount(0);
  });

  test("點麵包屑離開也用頁內對話框: 取消 stays, 放棄變更 goes to the list", async ({ page }) => {
    const task = await leaderWith(page);
    await editName(page, task);
    const root = breadcrumb(page).getByRole("link", { name: "任務管理" });

    await root.click();
    await leaveDialog(page).getByRole("button", { name: "取消" }).click();
    await expect(nameField(page)).toHaveValue("改過的名稱");

    await root.click();
    await leaveDialog(page).getByRole("button", { name: "放棄變更" }).click();
    await expect(page).toHaveURL(listUrl());
  });

  test("[03-03-S337] 點側欄不問且切回時內容還在", async ({ page }) => {
    const task = await leaderWith(page);
    await editName(page, task, "改到一半");

    await mainNav(page).getByRole("link", { name: "儀表板" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
    await expect(leaveDialog(page)).toHaveCount(0);
    await tabs(page)
      .and(page.locator(`[title="詳情 ${task.name}"]`))
      .click();

    await expect(nameField(page)).toHaveValue("改到一半");
    await expect(cardButton(page, "儲存")).toBeVisible();
  });

  test("[03-03-S338] 重新整理由瀏覽器先問: only with unsaved changes", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);
    const asked = answerUnload(page);

    await page.reload();
    await expect(editButton(page, "基本資料")).toBeVisible();
    expect(asked()).toBe(0);

    await startEdit(page, "基本資料");
    await nameField(page).fill("改過的名稱");
    await page.reload();
    await expect(editButton(page, "基本資料")).toBeVisible();
    expect(asked()).toBe(1);
  });

  test("[03-03-S338] 選留在頁面就保住內容: the browser asks once, staying keeps the edited name and 儲存", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await editName(page, task);
    const stay = dismissUnload(page);

    // The reload never finishes while the question is dismissed, so it is not awaited.
    await page.evaluate(() => {
      window.location.reload();
    });

    await expect.poll(stay.asked).toBe(1);
    await expect(nameField(page)).toHaveValue("改過的名稱");
    await expect(cardButton(page, "儲存")).toBeVisible();
    stay.stop();
  });

  test("[07-02-S85][03-03-S336] 任務詳情的設定編輯算未儲存: closing its workspace tab asks; 取消 keeps it, 放棄變更 closes it", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await editName(page, task);
    const detailTitle = `詳情 ${task.name}`;

    await closeTabAt(page, await activeIndex(page));
    await expect(leaveDialog(page)).toBeVisible();
    await leaveDialog(page).getByRole("button", { name: "取消" }).click();
    await expect.poll(() => tabTitles(page)).toContain(detailTitle);
    await expect(nameField(page)).toHaveValue("改過的名稱");

    await closeTabAt(page, await activeIndex(page));
    await leaveDialog(page).getByRole("button", { name: "放棄變更" }).click();
    await expect.poll(() => tabTitles(page)).not.toContain(detailTitle);
  });
});

test.describe("the basics editor", () => {
  test("儲存成功回到檢視並通知: the new name, the notice, focus on 編輯, the header renamed", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    const renamed = `改名 ${task.name}`;
    await editName(page, task, renamed);

    await cardButton(page, "儲存").click();

    await expect(toast(page).filter({ hasText: SAVED_BASIC })).toHaveCount(1);
    await expect(
      rowOf(sectionCard(page, "基本資料"), "任務名稱").getByTestId("settings-row-value"),
    ).toHaveText(renamed);
    await expect(editButton(page, "基本資料")).toBeFocused();
    await expect(title(page)).toHaveText(renamed);
  });

  test("[03-03-S97] 進編輯時反映存著的任務類型: two categories, the input type and two output types", async ({
    page,
  }) => {
    const task = await leaderWith(page, TWO_OUTPUTS);
    await openSettings(page, task);
    await startEdit(page, "基本資料");

    const card = sectionCard(page);
    for (const name of ["分類", "生成"]) {
      await expect(card.getByRole("checkbox", { name, exact: true })).toBeChecked();
    }
    for (const name of ["回歸", "序列"]) {
      await expect(card.getByRole("checkbox", { name, exact: true })).not.toBeChecked();
    }
    await expect(card.getByRole("radio", { name: "單一項目", exact: true })).toBeChecked();
    await expect(card.getByRole("radio", { name: "項目對", exact: true })).not.toBeChecked();
    await expect(card.getByRole("radio", { name: "多標籤", exact: true })).toBeChecked();
    await expect(card.getByRole("radio", { name: "單一標籤", exact: true })).not.toBeChecked();
    await expect(card.getByRole("checkbox", { name: "自由文字", exact: true })).toBeChecked();
  });

  test("[03-03-S98] 對話串任務帶出確認區: the switch on, the stored mapping in the selects", async ({
    page,
  }) => {
    const task = await leaderWith(page, DIALOGUE);
    await openSettings(page, task);
    await startEdit(page, "基本資料");

    await expect(page.getByTestId("dialogue-fields-toggle")).toBeChecked();
    await expectStoredMapping(page);
  });

  test("非對話串任務不顯示確認區: no stored mapping, and none found in the imported records", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);
    await startEdit(page, "基本資料");

    await expect(page.getByTestId("imported-file-row")).toHaveCount(1);
    await expect(page.getByTestId("dialogue-fields-block")).toHaveCount(0);
  });

  test("[03-03-S100] 取消提議後存成「沒有」: stored as null, and the next edit has no dialogue section", async ({
    page,
  }) => {
    const task = await leaderWith(page, DIALOGUE);
    await openSettings(page, task);
    await startEdit(page, "基本資料");

    await page.getByTestId("dialogue-fields-toggle").uncheck();
    await cardButton(page, "儲存").click();

    await expect(toast(page).filter({ hasText: SAVED_BASIC })).toHaveCount(1);
    expect((await readSettings(page, task.id)).threadFields).toBeNull();
    await startEdit(page, "基本資料");
    await expect(page.getByTestId("imported-file-row")).toHaveCount(1);
    await expect(page.getByTestId("dialogue-fields-block")).toHaveCount(0);
  });

  test("[03-03-S101] 取消編輯會還原對話串設定: after 放棄變更 the next edit has the switch on and the stored mapping", async ({
    page,
  }) => {
    const task = await leaderWith(page, DIALOGUE);
    await openSettings(page, task);
    await startEdit(page, "基本資料");
    await page.getByTestId("dialogue-fields-toggle").uncheck();

    await cardButton(page, "取消").click();
    await leaveDialog(page).getByRole("button", { name: "放棄變更" }).click();
    await expect(editButton(page, "基本資料")).toBeVisible();
    await startEdit(page, "基本資料");

    await expect(page.getByTestId("dialogue-fields-toggle")).toBeChecked();
    await expectStoredMapping(page);
  });

  test("改任務類型後儲存要先確認影響: a type change resets the sample, read again as nothing left to reset", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);
    await startEdit(page, "基本資料");
    const card = sectionCard(page);
    await card.getByRole("checkbox", { name: "分類", exact: true }).click();
    await card.getByRole("checkbox", { name: "生成", exact: true }).click();
    await card.getByRole("checkbox", { name: "自由文字", exact: true }).click();
    const saves = countWrites(page, task.id, "PUT", "task-basic-info");

    await cardButton(page, "儲存").click();

    const dialog = impactDialog(page, "儲存會重設抽樣設定");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      "你改了任務類型或資料集。儲存後，以下設定會改回依新資料集換算的預設值，標記預覽也會跟著改變：",
    );
    await expect(dialog.getByRole("row")).toHaveText([
      "設定目前儲存後",
      "每回合抽樣筆數每回合 12 筆每回合 18 筆",
    ]);
    await expect(dialog.getByRole("button", { name: "取消" })).toBeFocused();
    expect(saves()).toBe(0);
    await dialog.getByRole("button", { name: "儲存並重設" }).click();
    await expect(toast(page).filter({ hasText: SAVED_BASIC })).toHaveCount(1);
    await expect(editButton(page, "基本資料")).toBeVisible();

    const stored = await readSettings(page, task.id);
    expect(stored.categories).toEqual(["generation"]);
    const origin = await apiOrigin(page);
    const trial = await page
      .context()
      .request.post(`${origin}${settingsApi(task.id, "task-basic-info-impacts")}`, {
        headers: { "X-CSRF-Token": await csrfOf(page) },
        data: {
          revision: stored.revision,
          name: stored.name,
          categories: stored.categories,
          inputType: stored.inputType,
          outputTypes: stored.outputTypes,
          fieldRoles: stored.fieldRoles,
          listTitle: stored.listTitle,
          threadFields: stored.threadFields,
        },
      });
    // The sample was reset to 18 with the save, so the saved choice has nothing left to reset.
    expect(await dataOf(trial)).toEqual({ resets: [] });
  });
});

test.describe("the label settings editor", () => {
  test("[03-03-S108] 設定檔內容邊打邊檢查: the error line, 套用 off, the settings on the left unchanged", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");

    await configText(page).fill('{"input_type": "single_item", "outputs": [');

    await expect(configError(page)).toBeVisible();
    await expect(applyButton(page)).toBeDisabled();
    await expect(firstLabel(page)).toHaveValue("退款");
  });

  test("[03-03-S109] 改成合法就恢復: the error line goes, 套用 is back", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");
    const valid = JSON.stringify(await configJson(page), null, 2);
    await configText(page).fill('{"outputs": [');
    await expect(configError(page)).toBeVisible();

    await configText(page).fill(valid.replace("物流", "其他"));

    await expect(configError(page)).toHaveCount(0);
    await expect(applyButton(page)).toBeEnabled();
  });

  test("[03-03-S110] 套用只回填不送出: the left follows, the notice shows, nothing is sent or stored", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");
    const saves = countWrites(page, task.id, "PUT", "task-label-config");
    const text = JSON.stringify(await configJson(page), null, 2);
    await configText(page).fill(text.replace("退款", "退貨"));
    await expect(applyButton(page)).toBeEnabled();

    await applyButton(page).click();

    await expect(firstLabel(page)).toHaveValue("退貨");
    await expect(toast(page).filter({ hasText: APPLIED_NOTICE })).toHaveCount(1);
    expect(saves()).toBe(0);
    expect(JSON.stringify((await readSettings(page, task.id)).config)).toContain("退款");
    await expect(cardButton(page, "儲存")).toBeVisible();
  });

  test("[03-03-S111] 沒套用就儲存會被擋: nothing is sent, still in edit, the notice says apply first", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");
    const saves = countWrites(page, task.id, "PUT", "task-label-config");
    const text = JSON.stringify(await configJson(page), null, 2);
    await configText(page).fill(text.replace("退款", "退貨"));

    await cardButton(page, "儲存").click();

    await expect(toast(page).filter({ hasText: UNAPPLIED_NOTICE })).toHaveCount(1);
    await expect(cardButton(page, "儲存")).toBeVisible();
    await expect(configText(page)).toHaveValue(text.replace("退款", "退貨"));
    expect(saves()).toBe(0);
  });

  test("[03-03-S339] 只改標記設定直接儲存: apply then save returns to the view with no impact question", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");
    const impacts = countWrites(page, task.id, "POST", "task-basic-info-impacts");
    const saves = countWrites(page, task.id, "PUT", "task-label-config");
    const text = JSON.stringify(await configJson(page), null, 2);
    await configText(page).fill(text.replace("退款", "退貨"));
    await expect(applyButton(page)).toBeEnabled();
    await applyButton(page).click();
    await expect(firstLabel(page)).toHaveValue("退貨");

    await cardButton(page, "儲存").click();

    await expect(toast(page).filter({ hasText: SAVED_LABELING })).toHaveCount(1);
    await expect(editButton(page, "標記設定")).toBeVisible();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(impacts()).toBe(0);
    expect(saves()).toBe(1);
    await expect(
      rowOf(sectionCard(page, "標記設定"), "單一標籤").getByTestId("settings-row-value"),
    ).toContainText("退貨");
  });

  test("[03-03-S341] 設定檔檔名保留: editing a visual field and saving keeps the stored file name on the 設定檔 row", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await storeConfigFileName(page, task.id, "labels.yaml");
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");

    await firstLabel(page).fill("退貨");
    await cardButton(page, "儲存").click();

    await expect(toast(page).filter({ hasText: SAVED_LABELING })).toHaveCount(1);
    await expect(editButton(page, "標記設定")).toBeVisible();
    const card = sectionCard(page, "標記設定");
    await expect(rowOf(card, "設定檔").getByTestId("settings-row-value")).toHaveText("labels.yaml");
    await expect(rowOf(card, "單一標籤").getByTestId("settings-row-value")).toContainText("退貨");
  });

  test("[03-03-S112] 文字區沒有第二顆儲存: the tool card has 套用 and no 儲存", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");

    await expect(applyButton(page)).toBeVisible();
    await expect(configTools(page).getByRole("button", { name: "儲存" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^儲存/ })).toHaveCount(1);
  });

  test("[03-03-S113] 每種已選輸出類型各有一顆範本按鈕: two templates and the upload", async ({
    page,
  }) => {
    const task = await leaderWith(page, TWO_OUTPUTS);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");

    await expect(configTools(page).getByRole("button", { name: /^套用預設範本：/ })).toHaveText([
      "套用預設範本：多標籤",
      "套用預設範本：自由文字",
    ]);
    await expect(
      configTools(page).getByRole("button", { name: "上傳設定檔（YAML / JSON）" }),
    ).toBeVisible();
  });

  test("[03-03-S147] 設定檔少了某個輸出類型就不通過: the error line, 套用 off, 儲存 sends nothing", async ({
    page,
  }) => {
    const task = await leaderWith(page, TWO_OUTPUTS);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");
    const saves = countWrites(page, task.id, "PUT", "task-label-config");
    const document = await configJson(page);
    document.outputs = document.outputs.filter((output) => output.type === "multi_label");

    await configText(page).fill(JSON.stringify(document, null, 2));

    await expect(configError(page)).toBeVisible();
    await expect(applyButton(page)).toBeDisabled();
    await cardButton(page, "儲存").click();
    await expect(cardButton(page, "儲存")).toBeVisible();
    expect(saves()).toBe(0);
    expect((await readSettings(page, task.id)).outputTypes).toEqual(["multi_label", "free_text"]);
  });

  test("[03-03-S152] 文字區有草稿時鎖住格式切換: both buttons aria-disabled with the line; the text and format stay", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");
    const text = JSON.stringify(await configJson(page), null, 2).replace("退款", "退貨");
    await configText(page).fill(text);

    const yaml = configTools(page).getByRole("button", { name: "YAML", exact: true });
    const json = configTools(page).getByRole("button", { name: "JSON", exact: true });
    await expect(yaml).toHaveAttribute("aria-disabled", "true");
    await expect(json).toHaveAttribute("aria-disabled", "true");
    await expect(configTools(page).getByText(FORMAT_LOCKED)).toBeVisible();
    // aria-disabled keeps the button focusable, so the keyboard can still try it.
    await yaml.focus();
    await page.keyboard.press("Enter");

    await expect(configText(page)).toHaveValue(text);
    await expect(json).toHaveAttribute("aria-pressed", "true");
  });

  test("[03-03-S153] 項目對任務有名稱設定卡: the two stored names", async ({ page }) => {
    const task = await leaderWith(page, ITEM_PAIR);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");

    const card = page.getByTestId("item-pair-labels-card");
    await expect(card).toContainText("項目對名稱");
    await expect(card.getByRole("textbox", { name: "項目一名稱" })).toHaveValue("問句");
    await expect(card.getByRole("textbox", { name: "項目二名稱" })).toHaveValue("答句");
  });

  test("預覽不取 Output 欄位: the first record's input, and neither the output's name nor its value", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, member("設定編輯旅程"));
    const task = await createDatasetTask(
      page,
      SINGLE_OUTPUT,
      Array.from({ length: 100 }, (_, index) => ({
        message: `第 ${String(index + 1)} 筆的訊息`,
        channel: "app",
        [OUTPUT_COLUMN]: "CANARY-OUTPUT",
      })),
    );
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");

    const preview = page.getByRole("region", { name: "標記預覽" });
    await expect(preview).toContainText("第 1 筆的訊息");
    await expect(preview).not.toContainText("範例文本");
    await expect(preview).not.toContainText(OUTPUT_COLUMN);
    await expect(preview).not.toContainText("CANARY-OUTPUT");
  });
});

test.describe("預覽的作答 chip、已標記清單、原文塊與刪除鈕照原型呈現", () => {
  const PER = { text: SPAN_SAMPLE_TEXT, type: "PER", color: "var(--data-entity-1)" };

  /** The label settings editor of a new task made from `payload`, its preview drawn. */
  async function editPreview(
    page: Page,
    payload: TaskPayload,
    text = SPAN_SAMPLE_TEXT,
  ): Promise<void> {
    await page.setViewportSize(DESKTOP);
    await signIn(page, member("設定編輯旅程"));
    const task = await createPreviewTask(page, payload, text);
    await openSettings(page, task, "標記設定");
    await startEdit(page, "標記設定");
    await expect(page.locator("[data-preview]")).toHaveCount(1);
  }

  test("一般作答 chip 是小圓角矩形, 已標記清單的列、徽章與位置, 清單的「刪除」鈕是透明底紅框: the sequence preview", async ({
    page,
  }) => {
    await editPreview(page, SEQUENCE_PREVIEW);

    await checkSequencePreview(page, PER);
  });

  test("較大 chip 與「無法判定」 chip: the single label preview", async ({ page }) => {
    await editPreview(page, SINGLE_OUTPUT);

    await checkSingleLabelPreview(page, { label: "退款", color: "var(--data-entity-2)" });
  });

  test("整合預覽有白底內框, 三元組的「刪除」鈕與清單的相同: the unified preview", async ({
    page,
  }) => {
    await editPreview(page, UNIFIED_PREVIEW);

    await checkUnifiedPreview(page, PER);
  });

  for (const [name, payload, text] of [
    ["實體辨識", ENTITY_PREVIEW, SPAN_SAMPLE_TEXT],
    ["關係識別", RELATION_PREVIEW, SAMPLE_TEXT],
  ] as const) {
    test(`四種預覽的原文塊都是淺灰底, 其他預覽沒有白底內框: ${name} alone`, async ({ page }) => {
      await editPreview(page, payload, text);

      await checkUnframedSource(page, text);
    });
  }

  test("新增任務與任務詳情的樣式相同: one configuration computes to the same values on both pages", async ({
    page,
  }) => {
    // A chip fades from its default colour to the configured one; reading it halfway gives neither.
    const colorsAtRest = () =>
      expect
        .poll(() =>
          page
            .locator("[data-preview]")
            .evaluate((preview) => preview.getAnimations({ subtree: true }).length),
        )
        .toBe(0);
    await editPreview(page, SEQUENCE_PREVIEW);
    await mark(page, 0, 2, "PER");
    await colorsAtRest();
    const detail = await measureSequencePreview(page, "PER");
    await cardButton(page, "取消").click();

    await openNew(page);
    await reachLabelConfig(page, [["序列", "checkbox", "序列標註"]], datasetUpload("array"));
    await applyConfig(page, SEQUENCE_PREVIEW.config);
    await mark(page, 0, 2, "PER");
    await colorsAtRest();

    expect(await measureSequencePreview(page, "PER")).toEqual(detail);
  });

  test("深色主題沿用同一組樣式: the same shapes, the dark tokens, and AA contrast on the row", async ({
    page,
  }) => {
    await editPreview(page, SEQUENCE_PREVIEW);
    await page.getByRole("banner").getByRole("button", { name: "切換為深色模式" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await checkSequencePreview(page, PER);
    await checkMarkedRowContrast(page);
  });

  test("窄螢幕不破版: at 390 the chips wrap whole and a long mark stays on one line", async ({
    page,
  }) => {
    await editPreview(page, SEQUENCE_PREVIEW);
    await page.setViewportSize(PHONE);

    await mark(page, 0, 14, "PRODUCT");
    for (let at = 14; at < 19; at += 1) await mark(page, at, at + 1, "PER");

    await expect(markedRows(page)).toHaveCount(6);
    await checkNarrowSequencePreview(page, PREVIEW_TYPE_NAMES);
  });

  test("樣式修正不改行為: 刪除 removes its own mark only, and neither list nor title is drawn without one", async ({
    page,
  }) => {
    await editPreview(page, SEQUENCE_PREVIEW);
    const listTitle = page.getByRole("heading", { name: "已標記清單" });
    await expect(listTitle).toHaveCount(0);
    await mark(page, 0, 2, "PER");
    await mark(page, 4, 6, "ORG");
    await expect(markedRows(page)).toHaveCount(2);

    await markedRows(page).first().getByRole("button", { name: "刪除", exact: true }).click();

    await expect(markedRows(page)).toHaveCount(1);
    await expect(markedRows(page)).toContainText("ORG");
    await expect(markedRows(page)).toContainText("(4, 6)");
    await markedRows(page).getByRole("button", { name: "刪除", exact: true }).click();
    await expect(markedRows(page)).toHaveCount(0);
    await expect(listTitle).toHaveCount(0);
  });

  /** Marks characters [start, end) of the pair's text at `index` as `type`, which stays off. */
  async function markPair(page: Page, index: number, start: number, end: number, type: string) {
    await dragSelect(page.getByTestId("sequence-source-text").nth(index), start, end);
    const chip = page.locator("[data-preview]").getByRole("button", { name: type, exact: true });
    await chip.click();
    await chip.click();
  }

  /** Names both items with 100 letters and no space. */
  async function longNames(page: Page): Promise<string> {
    const long = "n".repeat(100);
    for (const index of [1, 2])
      await page.getByTestId(`item-pair-label-input-${String(index)}`).fill(long);
    await expect(page.getByTestId("preview-item-name")).toHaveText([long, long]);
    return long;
  }

  test("項目對任務的預覽畫兩塊: both sample texts in the white frame, light and dark", async ({
    page,
  }) => {
    await editPreview(page, PAIR_UNIFIED_PREVIEW);

    await expect(page.getByTestId("preview-item-name")).toHaveText(["問句", "答句"]);
    await expect(page.getByTestId("sequence-source-text")).toHaveText([
      SPAN_SAMPLE_TEXT,
      SPAN_SAMPLE_TEXT,
    ]);
    await checkPairFrame(page);
    await page.getByRole("banner").getByRole("button", { name: "切換為深色模式" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await checkPairFrame(page);

    await markPair(page, 1, 0, 3, "ORG");
    await expect(markedRows(page)).toHaveText(["ORG台積電答句(0, 3)刪除"]);
  });

  test("長名稱在桌面的清單列: one line, the name at most 96px with an ellipsis", async ({
    page,
  }) => {
    await editPreview(page, PAIR_UNIFIED_PREVIEW);
    await longNames(page);
    await markPair(page, 0, 0, 19, "PRODUCT");

    const row = markedRows(page).first();
    const { badge, text, name, position, remove } = pairPartsOf(row);
    const rowBox = await boxOf(row);
    expect(rowBox.height).toBeCloseTo(35, 0);
    let right = rowBox.x;
    for (const part of [badge, text, name, position, remove]) {
      const box = await boxOf(part);
      expect(box.x).toBeGreaterThanOrEqual(right);
      right = box.x + box.width;
    }
    expect(right).toBeCloseTo(rowBox.x + rowBox.width - 10, 0);
    expect((await boxOf(name)).width).toBeLessThanOrEqual(96);
    expect(await isCut(name)).toBe(true);
    await expect(position).toHaveText("(0, 19)");
    expect(await position.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(false);
  });

  test("手機的清單列是兩行, 手機的三元組列折行: at 390 with 100-letter names, nothing scrolls sideways", async ({
    page,
  }) => {
    await editPreview(page, PAIR_UNIFIED_PREVIEW);
    const long = await longNames(page);
    await page.setViewportSize(PHONE);
    await markPair(page, 1, 0, 19, "PRODUCT");

    const row = markedRows(page).first();
    const { badge, text, name, position, remove } = pairPartsOf(row);
    const middle = async (part: typeof row) => {
      const box = await boxOf(part);
      return box.y + box.height / 2;
    };
    for (const part of [text, remove])
      expect(Math.abs((await middle(part)) - (await middle(badge)))).toBeLessThan(2);
    const [badgeBox, nameBox, positionBox, removeBox, rowBox] = await Promise.all(
      [badge, name, position, remove, row].map(boxOf),
    );
    if (!badgeBox || !nameBox || !positionBox || !removeBox || !rowBox) throw new Error("no box");
    expect(nameBox.y).toBeGreaterThanOrEqual(removeBox.y + removeBox.height - 1);
    expect(nameBox.x).toBeCloseTo(badgeBox.x, 0);
    expect(nameBox.width).toBeGreaterThan(96);
    expect(await isCut(name)).toBe(true);
    expect(positionBox.x + positionBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
    expect(removeBox.x + removeBox.width).toBeCloseTo(rowBox.x + rowBox.width - 10, 0);

    const preview = page.locator("[data-preview]");
    for (const step of ["E1/Arg1", "Relation", "E2/Arg2"]) {
      await dragSelect(page.getByTestId("sequence-source-text").nth(1), 0, 19);
      await preview.getByRole("button", { name: step, exact: true }).click();
    }
    await preview.getByRole("button", { name: "新增", exact: true }).click();
    const triple = page.getByTestId("relation-triple-row");
    await expect(triple.getByTestId("relation-triple-end")).toHaveText(
      Array.from({ length: 3 }, () => `${SPAN_SAMPLE_TEXT} ${long} (0,19)`),
    );
    for (const place of await triple.getByText("(0,19)", { exact: true }).all())
      expect(await place.evaluate((node) => node.getClientRects().length)).toBe(1);
    for (const each of await triple.getByText(long, { exact: true }).all())
      expect((await boxOf(each)).width).toBeLessThanOrEqual(96);
    const tripleBox = await boxOf(triple);
    const last = await boxOf(triple.getByRole("button", { name: "刪除", exact: true }));
    expect(last.x + last.width).toBeCloseTo(tripleBox.x + tripleBox.width - 9, 0);
    for (const end of await triple.getByTestId("relation-triple-end").all()) {
      const box = await boxOf(end);
      expect(box.x + box.width).toBeLessThanOrEqual(tripleBox.x + tripleBox.width - 8);
    }
    await expectNoSideScroll(page);
  });

  test("樣式修正不改行為: without a triple the unified preview says so and has no 刪除", async ({
    page,
  }) => {
    await editPreview(page, UNIFIED_PREVIEW);

    await expect(page.getByText("（尚無三元組，請從上方新增）")).toBeVisible();
    await expect(
      page.locator("[data-preview]").getByRole("button", { name: "刪除", exact: true }),
    ).toHaveCount(0);
  });
});

test("[03-03-S393] 舊草稿存著的關閉當成開啟: on, with its tick in the preview and no error, in both languages", async ({
  page,
}) => {
  const task = await leaderWith(page, SEQUENCE_PREVIEW);
  turnOffBypass(task.id, "sequence_tagging");
  await openSettings(page, task, "標記設定");
  await startEdit(page, "標記設定");

  for (const { name, tick, why } of [
    {
      name: "允許無法判定 (Bypass)",
      tick: "無法判定 (Bypass)",
      why: "這種輸出類型一律允許無法判定：文字裡可能沒有東西可標，標記員要有辦法送出。",
    },
    {
      name: 'Allow "Unable to determine (Bypass)"',
      tick: "Unable to determine (Bypass)",
      why: "Always allowed for this output type: a text may have nothing to mark, and annotators still need a way to submit.",
    },
  ]) {
    const toggle = page.getByRole("switch", { name, exact: true });
    await expect(toggle).toBeChecked();
    await expect(toggle).toHaveAccessibleDescription(new RegExp(why.replace(/[()]/g, "\\$&")));
    await expect(page.getByRole("button", { name: tick, exact: true })).toBeVisible();
    await expect(page.getByTestId("settings-field-error")).toHaveCount(0);
    await expect(page.getByTestId("step-two-blocker")).toHaveCount(0);
    await page.getByRole("banner").getByTestId("lang-toggle").click();
  }
  // Nobody changed anything, so leaving the edit asks nothing.
  await cardButton(page, "取消").click();
  await expect(leaveDialog(page)).toHaveCount(0);
  await expect(editButton(page, "標記設定")).toBeVisible();
});

test("[03-03-S391][03-03-S392] 實體辨識的無法判定不能關，套用關閉的設定檔仍開啟，之後可以儲存: in both languages", async ({
  page,
}) => {
  const task = await leaderWith(page, ENTITY_PREVIEW);
  await openSettings(page, task, "標記設定");
  await startEdit(page, "標記設定");
  await configJson(page);

  for (const { switchName, why, editor, apply, save, said } of [
    {
      switchName: "允許無法判定 (Bypass)",
      why: "這種輸出類型一律允許無法判定：文字裡可能沒有東西可標，標記員要有辦法送出。",
      editor: "YAML / JSON 設定",
      apply: "套用",
      save: "儲存",
      said: "「實體辨識」的「允許無法判定 (Bypass)」固定開啟，設定內容裡的關閉沒有套用。",
    },
    {
      switchName: 'Allow "Unable to determine (Bypass)"',
      why: "Always allowed for this output type: a text may have nothing to mark, and annotators still need a way to submit.",
      editor: "YAML / JSON config",
      apply: "Apply",
      save: "Save",
      said: '"Unable to determine (Bypass)" is always allowed for Entity Recognition, so the setting that turns it off was not applied.',
    },
  ]) {
    const toggle = page.getByRole("switch", { name: switchName, exact: true });
    await expect(toggle).toBeChecked();
    await toggle.click({ force: true });
    await expect(toggle).toBeChecked();
    await expect(toggle).toHaveAccessibleDescription(new RegExp(why.replace(/[()]/g, "\\$&")));

    const box = page.getByRole("textbox", { name: editor });
    await box.fill(
      (await box.inputValue()).replace('"allow_bypass": true', '"allow_bypass": false'),
    );
    await page.getByRole("button", { name: apply, exact: true }).click();

    await expect(toast(page).filter({ hasText: said })).toHaveCount(1);
    await expect(toggle).toBeChecked();
    await expect(box).toHaveValue(/"allow_bypass": true/);
    await expect(page.getByRole("button", { name: save, exact: true })).toBeEnabled();
    await page.getByRole("banner").getByTestId("lang-toggle").click();
  }

  await cardButton(page, "儲存").click();
  await expect(toast(page).filter({ hasText: SAVED_LABELING })).toHaveCount(1);
  expect(JSON.stringify((await readSettings(page, task.id)).config)).toContain(
    '"allow_bypass":true',
  );
});

test("a step of 7 and of 0 is told in both places and keeps 儲存 disabled; repaired it saves, and a published task says nothing", async ({
  page,
}) => {
  const task = await leaderWith(page, DIMENSION_PREVIEW);
  await openSettings(page, task, "標記設定");
  await startEdit(page, "標記設定");
  const step = page.getByRole("spinbutton", { name: "間距", exact: true });
  await page.getByRole("spinbutton", { name: "最大值", exact: true }).fill("6");

  for (const [value, sentence] of [
    ["7", "「score」的間距不能大於最大值與最小值的差（5）"],
    ["0", "「score」的間距要大於 0"],
  ] as const) {
    await step.fill(value);
    await expect(page.getByTestId("settings-field-error")).toHaveText([sentence]);
    await expect(page.getByTestId("step-two-blocker")).toHaveText(`1. 單維度：${sentence}`);
    await expect(cardButton(page, "儲存")).toBeDisabled();
  }

  await step.fill("2");
  await expect(page.getByTestId("settings-field-error")).toHaveCount(0);
  await cardButton(page, "儲存").click();
  await expect(toast(page).filter({ hasText: SAVED_LABELING })).toHaveCount(1);

  setTaskStatus(task.id, "dry_run_in_progress");
  await openSettings(page, task, "標記設定");
  await expect(editButton(page, "標記設定")).toBeDisabled();
  await expect(sectionCard(page).getByRole("spinbutton")).toHaveCount(0);
  await expect(page.getByTestId("settings-field-error")).toHaveCount(0);
  await expect(page.getByTestId("step-two-blocker")).toHaveCount(0);
});

test("切分頁放棄後焦點落在目的分頁: the work log, no section, focus on its tab", async ({
  page,
}) => {
  const task = await leaderWith(page);
  await editName(page, task);

  await page
    .getByRole("tablist", { name: "任務詳情分頁" })
    .getByRole("tab", { name: "工時紀錄" })
    .click();
  await leaveDialog(page).getByRole("button", { name: "放棄變更" }).click();

  await expect(page).toHaveURL(detailUrl(task.id, "&tab=work-log"));
  await expect(
    page.getByRole("tablist", { name: "任務詳情分頁" }).getByRole("tab", { name: "工時紀錄" }),
  ).toBeFocused();
});
