/**
 * The task detail's label preview and remove buttons as the prototype draws
 * them (issue #1177; specs task-label-config and task-creation), measured in a
 * real browser at 1470 and 390 pixels in both themes. The target values are in
 * shared/label-preview-styles.ts, and task-new-preview-look.spec.ts measures
 * New Task against the same ones; the last journey reads one configuration on
 * both pages. The dataset holds the text the prototype draws and no entity, so a
 * relation alone has none to pick and no triple. Real backend and Vite dev server.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { datasetUpload } from "../shared/fixtures/task-new-datasets.ts";
import {
  buildTriples,
  checkAnswerBox,
  checkContent,
  checkDimension,
  checkEmptyTriples,
  checkPreviewPanel,
  checkPreviewTitles,
  checkRelationStart,
  checkRelationWithE1,
  checkRemoveButton,
  checkTreeButtons,
  checkTripleRow,
  checkUnifiedTicks,
  mark,
  measureLook,
  relationParts,
  sliderParts,
} from "../shared/label-preview-styles.ts";
import { DESKTOP, PHONE, member } from "../shared/task-list-page.ts";
import { applyConfig, openNew, reachLabelConfig } from "../shared/task-new-page.ts";
import {
  DIMENSION_PREVIEW,
  DIMENSIONS_PREVIEW,
  ENTITY_PREVIEW,
  FREE_TEXT_PREVIEW,
  RELATION_PREVIEW,
  SAMPLE_TEXT,
  SPAN_SAMPLE_TEXT,
  SEQUENCE_PREVIEW,
  SINGLE_OUTPUT,
  TREE_PREVIEW,
  TWO_OUTPUTS,
  UNIFIED_PREVIEW,
  cardButton,
  createConfiguredTask,
  createPreviewTask,
  openSettings,
  pdfFile,
  sectionCard,
  startEdit,
  type TaskPayload,
} from "../shared/task-settings.ts";

// Each part is measured in two widths and two themes.
test.describe.configure({ timeout: 120_000 });

const LIGHT_REMOVE = { width: 32, height: 32 };
const FILE_REMOVE = { width: 38, height: 36 };

/** A project leader signed in at 1470 pixels, editing the label settings of a new task from `payload`. */
async function editPreview(page: Page, payload: TaskPayload): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("預覽外觀負責人"));
  await reopenPreview(page, payload);
}

/** The same for another task of the member already signed in. */
async function reopenPreview(page: Page, payload: TaskPayload): Promise<void> {
  const text = payload.outputTypes.includes("single_label") ? SAMPLE_TEXT : SPAN_SAMPLE_TEXT;
  const task = await createPreviewTask(page, payload, text);
  await openSettings(page, task, "標記設定");
  await startEdit(page, "標記設定");
  await expect(page.locator("[data-preview]").first()).toBeVisible();
}

test("序列標註與實體辨識：標題、間距與「無法判定」列", async ({ page }) => {
  await editPreview(page, SEQUENCE_PREVIEW);
  await mark(page, 0, 1, "PER");
  await checkPreviewTitles(page, "sequence");
  await cardButton(page, "取消").click();

  await reopenPreview(page, ENTITY_PREVIEW);
  await mark(page, 0, 1, "PER");
  await checkPreviewTitles(page, "entity");
});

test("多標籤加自由文字：面板、兩個標題、說明句與分隔線", async ({ page }) => {
  await editPreview(page, TWO_OUTPUTS);

  await checkPreviewPanel(page, { note: false });
});

test("單一標籤：標題、內容框與移除鈕", async ({ page }) => {
  await editPreview(page, SINGLE_OUTPUT);
  await checkPreviewTitles(page, "singleLabel");
  await checkContent(page, page.getByTestId("generation-input-preview").getByText(SAMPLE_TEXT));
  await checkRemoveButton(
    sectionCard(page).getByRole("button", { name: "移除", exact: true }).first(),
    LIGHT_REMOVE,
  );
});

test("多標籤：標題，以及階層標籤的刪除鈕連框變紅、其他四顆維持靛色", async ({ page }) => {
  await editPreview(page, TREE_PREVIEW);
  await checkPreviewTitles(page, "multiLabel");
  await checkTreeButtons(page);
});

test("整合預覽：標題、步驟鈕、欄位、三元組列與「無法判定」的排法", async ({ page }) => {
  await editPreview(page, UNIFIED_PREVIEW);
  await checkEmptyTriples(page);
  await checkRelationStart(page);
  await buildTriples(page, "PER", "causes");
  await checkPreviewTitles(page, "unified");
  await checkTripleRow(page);
  await checkUnifiedTicks(page, false);
  await page.setViewportSize(PHONE);
  await checkUnifiedTicks(page, false);
  await page.setViewportSize(DESKTOP);
  await checkRelationWithE1(page, page.getByTestId("sequence-source-text"), 0, 1);
});

test("關係識別：標題、步驟鈕、欄位與沒有三元組的提示", async ({ page }) => {
  await editPreview(page, RELATION_PREVIEW);
  await checkPreviewTitles(page, "relation");
  await checkRelationStart(page);
  await checkEmptyTriples(page);
});

test("單維度與多維度：標題、圓點、數值對準圓鈕、下限、輸入框與移除鈕", async ({ page }) => {
  await editPreview(page, DIMENSION_PREVIEW);
  await checkPreviewTitles(page, "dimension");
  await checkDimension(page, "score", { min: 1, max: 9 });
  await cardButton(page, "取消").click();

  await reopenPreview(page, DIMENSIONS_PREVIEW);
  await checkPreviewTitles(page, "dimensions");
  await checkDimension(page, "valence", { min: 1, max: 9 });
  await checkRemoveButton(
    page.getByTestId("regression-dimension-remove-btn").first(),
    LIGHT_REMOVE,
  );
});

test("自由文字：標題、內容框、作答框與字數", async ({ page }) => {
  await editPreview(page, FREE_TEXT_PREVIEW);
  await checkPreviewTitles(page, "freeText");
  await checkContent(page, page.getByTestId("free-text-input-content").locator("p"));
  await checkAnswerBox(page);
});

test("標記說明的附件：移除鈕滑過變紅，手機仍在該列最右邊", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("附件外觀負責人"));
  const task = await createConfiguredTask(page, SINGLE_OUTPUT, pdfFile("guide.pdf"));
  await openSettings(page, task, "標記說明");
  await startEdit(page, "標記說明");
  const row = sectionCard(page).getByRole("listitem").filter({ hasText: "guide.pdf" });

  await checkRemoveButton(row.getByRole("button", { name: /移除/ }), FILE_REMOVE, row);
});

// One visit to New Task per journey: a second one may find the first one's draft.
for (const [name, payload, chips, parts] of [
  [
    "標題、欄位與步驟鈕",
    UNIFIED_PREVIEW,
    ["序列", "checkbox", "實體辨識", "關係識別"],
    relationParts,
  ],
  ["滑桿", DIMENSION_PREVIEW, ["回歸", "radio", "單維度"], sliderParts],
] as const) {
  test(`同一份設定在兩頁的${name}相同`, async ({ page }) => {
    await editPreview(page, payload);
    const detail = await measureLook(parts(page));
    await cardButton(page, "取消").click();

    await openNew(page);
    await reachLabelConfig(page, [[...chips]], datasetUpload("array"));
    await applyConfig(page, payload.config);

    expect(await measureLook(parts(page))).toEqual(detail);
  });
}
