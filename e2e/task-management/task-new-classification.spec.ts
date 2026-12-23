/**
 * New Task's 「欄位分類」 through the real backend, browser and Web Worker
 * (dataset-classify tasks 11.1; spec dataset-classification, task-creation):
 * from the first step to a created task with two files, and the total the
 * platform counted. Datasets are built in memory and every value is made up.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { pathIs, signIn } from "../shared/fixtures/roles.ts";
import type { UploadPayload } from "../shared/fixtures/task-new-datasets.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { mainNav, member, toast } from "../shared/task-list-page.ts";
import {
  NEW_PATH,
  action,
  attachEvidence,
  banner,
  classification,
  classificationFile,
  fileRows,
  fillStepOne,
  kindOf,
  nameField,
  openNew,
  reachClassification,
  reviewOf,
  roleOf,
  steps,
  upload,
} from "../shared/task-new-page.ts";

test.describe.configure({ timeout: 120_000 });

const WINDOW = { width: 1440, height: 900 };
const PDF = Buffer.from("%PDF-1.4\n% synthetic review record\n");
const REST = "其餘都標成「個資或其他」";
const APPLY = "把這份分類套用到其他檔案";

/** `name` with `content` as its JSON. */
function jsonUpload(name: string, content: unknown): UploadPayload {
  return { name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(content)) };
}

/** `count` made-up reviews whose ids start after `offset`. */
function reviews(name: string, count: number, offset: number, split: string): UploadPayload {
  return jsonUpload(
    name,
    Array.from({ length: count }, (_, index) => ({
      id: offset + index + 1,
      text: `第 ${String(offset + index + 1)} 則編造的評論`,
      meta: { source: "sample", length: 12 },
      gold_label: "pos",
      split,
      note: "編造的備註",
    })),
  );
}

/** Signs a new member in at 1440 and opens New Task. */
async function arrive(page: Page): Promise<void> {
  await page.setViewportSize(WINDOW);
  await signIn(page, member("欄位分類旅程"));
  await openNew(page);
}

/** The named steps, left to right. */
function stepItems(page: Page): Locator {
  return steps(page).locator("li[data-state]");
}

/** Fills the shown file's review in. */
async function review(page: Page, fileName: string, outcome: string): Promise<void> {
  const form = reviewOf(page, fileName);
  await form.getByRole("radio", { name: outcome }).check();
  await form.getByRole("textbox", { name: "審查依據" }).fill(`${fileName} 的內容都是編造的。`);
}

test.describe("五個步驟", () => {
  test("[03-02-S01] 五個步驟依序顯示, on 基本資料 with 任務管理 as the sidebar's place", async ({
    page,
  }) => {
    await arrive(page);

    await expect(page.getByRole("heading", { level: 1, name: "新增任務" })).toBeVisible();
    await expect(stepItems(page)).toHaveText([
      /基本資料/,
      /欄位分類/,
      /標記設定檔/,
      /啟動設定/,
      /標記說明/,
    ]);
    await expect(stepItems(page).first()).toHaveAttribute("aria-current", "step");
    await expect(page.getByRole("heading", { level: 2, name: "基本資料" })).toBeVisible();
    await expect(mainNav(page).getByRole("link", { name: "任務管理" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page).toHaveURL(pathIs(NEW_PATH));
  });

  test("[03-02-S05] 填完第一步才能進第二步: a file without records in the current source holds it, in both languages, until it is removed", async ({
    page,
  }) => {
    const rows = (prefix: string) => [1, 2].map((id) => ({ id, text: `${prefix} ${String(id)}` }));
    await arrive(page);
    await expect(action(page, "下一步")).toBeDisabled();
    await fillStepOne(page, jsonUpload("a.json", { first: rows("甲"), second: rows("乙") }));
    await upload(page, jsonUpload("b.json", { first: rows("丙") }));
    await expect(fileRows(page)).toHaveCount(2);

    // (1) Every file has records in the current source.
    await expect(action(page, "下一步")).toBeEnabled();

    // (2) Another source, where b.json has none.
    const source = page.getByRole("combobox", { name: "資料列來源" });
    await source.selectOption({ label: await optionWith(source, "second") });
    await expect(action(page, "下一步")).toBeDisabled();
    await expect(banner(page)).toHaveText(
      "「b.json」在目前的資料列來源下取不出紀錄，請移除它，或換一個資料列來源。",
    );
    await switchLanguage(page, "en");
    await expect(banner(page)).toHaveText(
      '"b.json" has no records in the current record source. Remove it or choose another source.',
    );
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
    await switchLanguage(page, "zh-TW");

    // (3) Without b.json.
    await fileRows(page)
      .filter({ hasText: "b.json" })
      .getByRole("button", { name: "移除檔案" })
      .click();
    await expect(banner(page)).toHaveText("");
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "欄位分類" })).toBeFocused();
  });

  test("[03-02-S230] 第一步之後是欄位分類, the second of five steps", async ({ page }) => {
    await arrive(page);

    await reachClassification(page, "第二步", reviews("a.json", 2, 0, "train"));

    await expect(stepItems(page)).toHaveCount(5);
    await expect(stepItems(page).nth(0)).toHaveAttribute("data-state", "done");
    await expect(stepItems(page).nth(1)).toHaveAttribute("aria-current", "step");
    await expect(stepItems(page).nth(1)).toContainText("欄位分類");
    await expect(page.getByRole("heading", { level: 2, name: "基本資料" })).toHaveCount(0);
  });
});

/** The label of `select`'s option that names `path`. */
async function optionWith(select: Locator, path: string): Promise<string> {
  const labels = await select.locator("option").allTextContents();
  const label = labels.find((text) => text.includes(path));
  if (label === undefined) throw new Error(`no option with ${path} in ${labels.join(", ")}`);
  return label;
}

test.describe("兩個檔案從頭走到建立成功", () => {
  test("[03-02-S231] 新欄位都是未分類, then classifies a.json, applies it to b.json, reviews both and creates the task with 10 records", async ({
    page,
  }) => {
    await arrive(page);
    await nameField(page).fill("兩個檔案的任務");
    await reachClassification(
      page,
      "兩個檔案的任務",
      reviews("a.json", 6, 0, "train"),
      reviews("b.json", 4, 6, "test"),
    );

    await test.step("nothing is chosen beforehand, and the first open column is named", async () => {
      await expect(classificationFile(page, "a.json")).toContainText("6 欄未分類・審查未完成");
      await expect(classificationFile(page, "b.json")).toContainText("6 欄未分類・審查未完成");
      await expect(page.getByTestId("classification-counts")).toHaveText(
        "可公開 0・標準答案 0・資料切分 0・個資或其他 0・未分類 6",
      );
      for (const column of ["id", "text", "meta", "gold_label", "split", "note"]) {
        await expect(kindOf(page, column)).toHaveValue("");
      }
      await expect(banner(page)).toHaveText("a.json 的「id」還沒有分類，請選擇可公開或受保護。");
      await expect(action(page, "下一步")).toBeDisabled();
    });

    await test.step("a column with a role can only be public; an object can be looked at whole", async () => {
      const text = kindOf(page, "text");
      await expect(text.getByRole("option", { name: "受保護：標準答案" })).toBeDisabled();
      await text.selectOption({ label: "可公開" });
      await expect(text).toHaveAccessibleDescription("這一欄有用途，只能是可公開。");

      await kindOf(page, "meta").selectOption({ label: "可公開" });
      await expect(kindOf(page, "meta")).toHaveAccessibleDescription(
        "裡面的所有子欄位都會一起公開。",
      );
      const view = page.getByRole("button", { name: "看內容：meta" });
      await view.click();
      const dialog = page.getByRole("dialog", { name: "「meta」第一筆的內容" });
      await expect(dialog).toContainText('"source": "sample"');
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(view).toBeFocused();
    });

    await test.step("the answer, the split and the rest", async () => {
      await kindOf(page, "gold_label").selectOption({ label: "受保護：標準答案" });
      await kindOf(page, "split").selectOption({ label: "受保護：資料切分" });
      await page.getByRole("button", { name: REST }).click();
      await expect(kindOf(page, "id")).toHaveValue("other");
      await expect(kindOf(page, "note")).toHaveValue("other");
      await expect(page.getByText("已把 2 欄標成「個資或其他」。")).toBeAttached();
      await expect(page.getByTestId("classification-counts")).toHaveText(
        "可公開 2・標準答案 1・資料切分 1・個資或其他 2・未分類 0",
      );
      await expect(classificationFile(page, "a.json")).toContainText("6 欄都已分類・審查未完成");
    });

    await test.step("the classification is applied to b.json, the review is not", async () => {
      await review(page, "a.json", "有，相關欄位都已標成受保護");
      await attachEvidence(page, "review.pdf", PDF);
      await expect(reviewOf(page, "a.json").getByText("review.pdf")).toBeVisible();
      await expect(classificationFile(page, "a.json")).toContainText("6 欄都已分類・審查完成");

      await page.getByRole("button", { name: APPLY }).click();
      const asking = page.getByRole("alertdialog", { name: "套用到其他檔案？" });
      await expect(asking).toContainText(
        "「a.json」的分類會蓋掉其他 1 個檔案已經選的分類。個資審查不會複製。",
      );
      await asking.getByRole("button", { name: "套用" }).click();
      await expect(classificationFile(page, "b.json")).toContainText("6 欄都已分類・審查未完成");
      await expect(action(page, "下一步")).toBeDisabled();

      await classificationFile(page, "b.json").click();
      await expect(kindOf(page, "gold_label")).toHaveValue("answer");
      await expect(reviewOf(page, "b.json").getByRole("textbox", { name: "審查依據" })).toHaveValue(
        "",
      );
      await expect(reviewOf(page, "b.json").getByText("review.pdf")).toHaveCount(0);
      await review(page, "b.json", "有，相關欄位都已標成受保護");
      await expect(banner(page)).toHaveText("");
    });

    await test.step("on to the last step, and back once with everything kept", async () => {
      await action(page, "下一步").click();
      await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
      await action(page, "上一步").click();
      await expect(kindOf(page, "split")).toHaveValue("split");
      await expect(reviewOf(page, "a.json").getByText("review.pdf")).toBeVisible();
      await action(page, "上一步").click();
      await expect(roleOf(page, "text")).toHaveValue("input");
      await action(page, "下一步").click();
      await action(page, "下一步").click();
      await action(page, "下一步").click();
      await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
      await page.getByRole("spinbutton", { name: "每回合抽樣筆數" }).fill("2");
      await action(page, "下一步").click();
      await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
    });

    await action(page, "建立任務").click();

    await expect(toast(page)).toContainText("任務建立成功，正在前往任務詳情…");
    await expect(page).toHaveURL(/\/task-management\/task-detail\?task_id=[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: "兩個檔案的任務" })).toBeVisible();
    await expect(page.getByTestId("overview-split-summary")).toContainText("總筆數 10 筆");
    await expect(classification(page)).toHaveCount(0);
  });
});
