/**
 * New Task's label preview and remove buttons as the prototype draws them
 * (issue #1177; specs task-label-config and task-creation), measured in a real
 * browser at 1470 and 390 pixels in both themes. The target values are in
 * shared/label-preview-styles.ts; task-settings-preview-look.spec.ts measures
 * the same on the task detail. The background reference and the dataset file's
 * buttons are only here. Real backend and Vite dev server.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { PAIR_TEXTS, pairUpload } from "../shared/fixtures/pair-datasets.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { datasetUpload, type UploadPayload } from "../shared/fixtures/task-new-datasets.ts";
import {
  buildTriples,
  checkAnswerBox,
  checkContent,
  checkDimension,
  checkEmptyTriples,
  checkEvidence,
  checkPreviewDatasetButton,
  checkPreviewPanel,
  checkPreviewTitles,
  checkRelationStart,
  checkRelationWithE1,
  checkRemoveButton,
  checkTreeButtons,
  checkTripleRow,
  checkUnifiedTicks,
  mark,
  type PreviewKind,
} from "../shared/label-preview-styles.ts";
import { DESKTOP, PHONE, member } from "../shared/task-list-page.ts";
import {
  action,
  applyConfig,
  fileRows,
  fillStepOne,
  nameField,
  openNew,
  reachStepTwo,
  roleOf,
  upload,
  type Chips,
} from "../shared/task-new-page.ts";
import {
  DIMENSION_PREVIEW,
  DIMENSIONS_PREVIEW,
  ENTITY_PREVIEW,
  FREE_TEXT_PREVIEW,
  SEQUENCE_PREVIEW,
  SINGLE_OUTPUT,
  TREE_PREVIEW,
  UNIFIED_PREVIEW,
  type TaskPayload,
} from "../shared/task-settings.ts";

// Each part is measured in two widths and two themes.
test.describe.configure({ timeout: 120_000 });

/** The first record's text. */
const TEXT = "句子 1";
const LIGHT_REMOVE = { width: 32, height: 32 };
const FILE_REMOVE = { width: 38, height: 36 };

/** Step one's chips and step two's configuration of each preview. */
const PREVIEWS: Record<Exclude<PreviewKind, "relation">, { chips: Chips; payload: TaskPayload }> = {
  sequence: { chips: [["序列", "checkbox", "序列標註"]], payload: SEQUENCE_PREVIEW },
  entity: { chips: [["序列", "checkbox", "實體辨識"]], payload: ENTITY_PREVIEW },
  unified: { chips: [["序列", "checkbox", "實體辨識", "關係識別"]], payload: UNIFIED_PREVIEW },
  singleLabel: { chips: [["分類", "radio", "單一標籤"]], payload: SINGLE_OUTPUT },
  multiLabel: { chips: [["分類", "radio", "多標籤"]], payload: TREE_PREVIEW },
  dimension: { chips: [["回歸", "radio", "單維度"]], payload: DIMENSION_PREVIEW },
  dimensions: { chips: [["回歸", "radio", "多維度"]], payload: DIMENSIONS_PREVIEW },
  freeText: { chips: [["生成", "checkbox", "自由文字"]], payload: FREE_TEXT_PREVIEW },
};

/** A member signed in at 1470 pixels, on step one of New Task. */
async function arrive(page: Page): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("預覽外觀旅程"));
  await openNew(page);
}

/** Arrives on step two of the preview `kind`. */
async function openPreview(page: Page, kind: keyof typeof PREVIEWS): Promise<void> {
  const { chips, payload } = PREVIEWS[kind];
  await arrive(page);
  await reachStepTwo(page, chips, datasetUpload("array"));
  await applyConfig(page, payload.config);
}

/** `rows` as a dataset file. */
function jsonUpload(rows: readonly Record<string, unknown>[]): UploadPayload {
  return {
    name: "look.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(rows)),
  };
}

test("序列標註：標題、間距與「無法判定」列；標記設定與標記預覽的標題並排等高", async ({ page }) => {
  await openPreview(page, "sequence");
  await mark(page, 0, 1, "PER");

  await checkPreviewTitles(page, "sequence");
  await expect(
    page.locator("section[aria-labelledby='label-preview-title'] [data-preview]"),
  ).toHaveCount(1);
});

test("實體辨識：標題與間距", async ({ page }) => {
  await openPreview(page, "entity");
  await mark(page, 0, 1, "PER");

  await checkPreviewTitles(page, "entity");
});

test("單一標籤加多標籤：面板、兩個標題與分隔線", async ({ page }) => {
  await arrive(page);
  await reachStepTwo(
    page,
    [
      ["分類", "radio", "單一標籤"],
      ["回歸", "radio", "單維度"],
    ],
    datasetUpload("array"),
  );

  await checkPreviewPanel(page, { note: false });
});

test("單一標籤：標題與內容框", async ({ page }) => {
  await openPreview(page, "singleLabel");
  await checkPreviewTitles(page, "singleLabel");
  await checkContent(page, page.getByTestId("generation-input-preview").getByText(TEXT));
});

test("單一標籤的項目對：項目名稱沒有變，原始文本到內容 8px", async ({ page }) => {
  await arrive(page);
  await nameField(page).fill("項目對外觀");
  await upload(page, pairUpload());
  await page.getByRole("checkbox", { name: "分類", exact: true }).click();
  await page.getByRole("radio", { name: "單一標籤", exact: true }).click();
  await page.getByRole("radio", { name: "項目對" }).click();
  for (const column of Object.keys(PAIR_TEXTS)) await roleOf(page, column).selectOption("input");
  await action(page, "下一步").click();
  await expect(page.getByTestId("preview-item-name")).toHaveText(Object.keys(PAIR_TEXTS));
  await checkPreviewTitles(page, "singleLabel", { pair: true });
});

test("多標籤：標題，以及階層標籤的刪除鈕連框變紅、其他四顆維持靛色", async ({ page }) => {
  await openPreview(page, "multiLabel");
  await checkPreviewTitles(page, "multiLabel");
  await checkContent(page, page.getByTestId("generation-input-preview").getByText(TEXT));
  await checkTreeButtons(page);
});

test("整合預覽：標題、步驟鈕、欄位、三元組列與「無法判定」的排法", async ({ page }) => {
  await openPreview(page, "unified");
  await checkEmptyTriples(page);
  await checkRelationStart(page);
  await buildTriples(page, "PER", "causes");
  await checkPreviewTitles(page, "unified");
  await checkTripleRow(page);
  await checkUnifiedTicks(page, true);
  await page.setViewportSize(PHONE);
  await checkUnifiedTicks(page, false);
  await page.setViewportSize(DESKTOP);
  await checkRelationWithE1(page, page.getByTestId("sequence-source-text"), 0, 1);
});

test("關係識別：標題、步驟鈕、欄位與帶入的三元組列", async ({ page }) => {
  const text = "吸菸導致肺癌";
  await arrive(page);
  await nameField(page).fill("關係識別外觀");
  const relation = {
    e1: { start: 0, end: 2, text: "吸菸" },
    rel: "導致",
    e2: { start: 4, end: 6, text: "肺癌" },
    relation_type: "causes",
  };
  await upload(page, jsonUpload([1, 2].map((id) => ({ id, text, relations: [relation] }))));
  await roleOf(page, "text").selectOption("input");
  await roleOf(page, "relations").selectOption("output");
  await page.getByRole("checkbox", { name: "序列", exact: true }).click();
  await page.getByRole("checkbox", { name: "關係識別", exact: true }).click();
  await page.getByRole("radio", { name: "單一項目" }).click();
  await action(page, "下一步").click();
  await expect(page.getByText(/^類型：causes$/)).toBeVisible();

  await checkPreviewTitles(page, "relation");
  await checkTripleRow(page);
  await checkRelationStart(page);
  const source = page.locator("[data-preview] p").filter({ hasText: new RegExp(`^${text}$`) });
  await checkRelationWithE1(page, source, 0, 2);
});

test("單維度：標題、圓點、數值對準圓鈕、下限與輸入框", async ({ page }) => {
  await openPreview(page, "dimension");
  await checkPreviewTitles(page, "dimension");
  await checkDimension(page, "score", { min: 1, max: 9 });
});

test("多維度：標題、每一個維度，以及移除維度鈕", async ({ page }) => {
  await openPreview(page, "dimensions");
  await checkPreviewTitles(page, "dimensions");
  await checkDimension(page, "arousal", { min: 1, max: 9 });
  await checkRemoveButton(
    page.getByTestId("regression-dimension-remove-btn").first(),
    LIGHT_REMOVE,
  );
});

test("自由文字：標題、作答框與字數；背景參考下面沒有分隔線", async ({ page }) => {
  await arrive(page);
  await nameField(page).fill("自由文字外觀");
  const context = "背景說明，".repeat(40);
  await upload(page, jsonUpload([1, 2].map((id) => ({ id, text: TEXT, context }))));
  await roleOf(page, "text").selectOption("input");
  await roleOf(page, "context").selectOption("evidence");
  await page.getByRole("checkbox", { name: "生成", exact: true }).click();
  await page.getByRole("checkbox", { name: "自由文字", exact: true }).click();
  await page.getByRole("radio", { name: "單一項目" }).click();
  await action(page, "下一步").click();
  await expect(page.getByTestId("generation-evidence-preview")).toBeVisible();

  await checkEvidence(page);
  await checkPreviewTitles(page, "freeText");
  await checkContent(page, page.getByTestId("free-text-input-content").locator("p"));
  await checkAnswerBox(page);
});

test("對話串的內容框與原文相同", async ({ page }) => {
  await arrive(page);
  await nameField(page).fill("對話串外觀");
  await upload(page, datasetUpload("dialogue"));
  await page.getByRole("radio", { name: "單一項目" }).click();
  await roleOf(page, "turns").selectOption("input");
  await expect(page.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" })).toBeChecked();
  await page.getByRole("checkbox", { name: "分類", exact: true }).click();
  await page.getByRole("radio", { name: "單一標籤", exact: true }).click();
  await action(page, "下一步").click();

  await checkContent(page, page.getByTestId("dialogue-thread-preview"), { plain: false });
});

for (const [name, kind] of [
  ["標籤", "singleLabel"],
  ["實體類型", "entity"],
] as const) {
  test(`${name}的移除鈕滑過變紅`, async ({ page }) => {
    await openPreview(page, kind);
    await checkRemoveButton(
      page.getByRole("button", { name: "移除", exact: true }).first(),
      LIGHT_REMOVE,
    );
  });
}

test("第一步的資料集檔案與第四步的附件：移除鈕滑過變紅，「預覽資料集」維持靛色", async ({
  page,
}) => {
  await arrive(page);
  await fillStepOne(page, datasetUpload("array"));
  const row = fileRows(page);
  await checkRemoveButton(row.getByRole("button", { name: "移除檔案" }), FILE_REMOVE, row);
  await checkPreviewDatasetButton(row.getByRole("button", { name: "預覽資料集" }));

  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeVisible();
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
  await page.getByRole("spinbutton", { name: "每回合抽樣筆數" }).fill("1");
  await action(page, "下一步").click();
  const group = page.getByRole("region", { name: "提供給標記員" });
  await group.locator('input[type="file"]').setInputFiles({
    name: "guide.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n"),
  });
  const file = group.getByRole("listitem").filter({ hasText: "guide.pdf" });
  await checkRemoveButton(file.getByRole("button", { name: /移除/ }), FILE_REMOVE, file);
});
