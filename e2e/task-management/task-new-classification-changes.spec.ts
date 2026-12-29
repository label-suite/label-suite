/**
 * Going back to 「基本資料」 after 「欄位分類」 is done, through the real page
 * (spec dataset-classification; 03-02 §逐欄選分類, §個資審查): what a changed
 * role, another file, a file uploaded again and another record source leave of
 * the classification and the review. Every value is made up.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import type { UploadPayload } from "../shared/fixtures/task-new-datasets.ts";
import { member } from "../shared/task-list-page.ts";
import {
  action,
  attachEvidence,
  banner,
  classificationFile,
  completeClassification,
  fileRows,
  kindOf,
  openNew,
  reachClassification,
  reviewOf,
  roleOf,
  upload,
} from "../shared/task-new-page.ts";

test.describe.configure({ timeout: 120_000 });

const COLUMNS = ["id", "text", "note", "gold_label"];
const DONE = "4 欄都已分類・審查完成";
const OPEN = "4 欄未分類・審查未完成";
const PDF = Buffer.from("%PDF-1.4\n% synthetic review record\n");

/** `name` with the two record sources `train` and `dev`, both with the same columns. */
function twoSources(name: string): UploadPayload {
  const rows = (source: string) =>
    [1, 2, 3].map((id) => ({
      id,
      text: `${name} ${source} ${String(id)}`,
      note: "編造的備註",
      gold_label: "pos",
    }));
  const content = { train: rows("train"), dev: rows("dev") };
  return { name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(content)) };
}

/** Back to 「基本資料」, where `change` is made, and into 「欄位分類」 again. */
async function changeStepOne(page: Page, change: () => Promise<unknown>): Promise<void> {
  await action(page, "上一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "基本資料" })).toBeFocused();
  await change();
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "欄位分類" })).toBeFocused();
}

/** `file` starts over: every column open, no review and no document. */
async function expectStartsOver(page: Page, file: string): Promise<void> {
  await expect(classificationFile(page, file)).toContainText(OPEN);
  await classificationFile(page, file).click();
  for (const column of COLUMNS) await expect(kindOf(page, column)).toHaveValue("");
  const form = reviewOf(page, file);
  await expect(form.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(form.getByRole("textbox", { name: "審查依據" })).toHaveValue("");
  await expect(form.getByText("review.pdf")).toHaveCount(0);
}

/** The label of `select`'s option that names `path`. */
async function optionWith(select: Locator, path: string): Promise<string> {
  const labels = await select.locator("option").allTextContents();
  const label = labels.find((text) => text.includes(path));
  if (label === undefined) throw new Error(`no option with ${path} in ${labels.join(", ")}`);
  return label;
}

test("[03-02-S235][03-02-S248][03-02-S249][03-02-S250] 回第一步改用途、追加、重新上傳與換資料列來源: what stays classified and what starts over", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, member("回第一步旅程"));
  await openNew(page);
  await reachClassification(page, "回第一步", twoSources("a.json"), twoSources("b.json"));
  await kindOf(page, "note").selectOption({ label: "受保護：個資或其他" });
  await kindOf(page, "gold_label").selectOption({ label: "受保護：標準答案" });
  await attachEvidence(page, "review.pdf", PDF);
  await completeClassification(page);
  await expect(classificationFile(page, "a.json")).toContainText(DONE);
  await expect(classificationFile(page, "b.json")).toContainText(DONE);
  await expect(action(page, "下一步")).toBeEnabled();

  await test.step("S235: a protected column given a role stays protected and is in conflict", async () => {
    await changeStepOne(page, () => roleOf(page, "note").selectOption("evidence"));

    await expect(kindOf(page, "note")).toHaveValue("other");
    await expect(kindOf(page, "note")).toHaveAttribute("aria-invalid", "true");
    await expect(kindOf(page, "note")).toHaveAccessibleDescription(
      /「note」的用途是背景，不能受保護。/,
    );
    await expect(banner(page)).toContainText("「note」的用途是背景，不能受保護。");
    await expect(classificationFile(page, "a.json")).toContainText("分類有問題");
    await expect(action(page, "下一步")).toBeDisabled();

    await changeStepOne(page, () => roleOf(page, "note").selectOption("unused"));
    await expect(classificationFile(page, "a.json")).toContainText(DONE);
    await expect(action(page, "下一步")).toBeEnabled();
  });

  await test.step("S248: a file added later is all open, the finished ones are still done", async () => {
    await changeStepOne(page, () => upload(page, twoSources("c.json")));

    await expect(classificationFile(page, "b.json")).toContainText(DONE);
    await expect(classificationFile(page, "a.json")).toContainText(DONE);
    await classificationFile(page, "a.json").click();
    await expect(kindOf(page, "gold_label")).toHaveValue("answer");
    await expect(reviewOf(page, "a.json").getByText("review.pdf")).toBeVisible();
    await expectStartsOver(page, "c.json");
    await expect(action(page, "下一步")).toBeDisabled();
  });

  await test.step("S249: a finished file removed and uploaded again has to be done again", async () => {
    await changeStepOne(page, async () => {
      const row = fileRows(page).filter({ hasText: "a.json" });
      await row.getByRole("button", { name: "移除檔案" }).click();
      await expect(row).toHaveCount(0);
      await upload(page, twoSources("a.json"));
      await expect(row).toHaveCount(1);
    });

    await expectStartsOver(page, "a.json");
    await expect(classificationFile(page, "b.json")).toContainText(DONE);
    await expect(action(page, "下一步")).toBeDisabled();
  });

  await test.step("S250: another record source clears every file and says why", async () => {
    await classificationFile(page, "a.json").click();
    await attachEvidence(page, "review.pdf", PDF);
    await completeClassification(page);
    await expect(action(page, "下一步")).toBeEnabled();

    await changeStepOne(page, async () => {
      const source = page.getByRole("combobox", { name: "資料列來源" });
      const current = await source.inputValue();
      await source.selectOption({ label: await optionWith(source, "dev") });
      expect(await source.inputValue()).not.toBe(current);
    });

    await expect(page.getByText("已換資料列來源，請重新分類。")).toBeVisible();
    for (const file of ["a.json", "b.json", "c.json"]) await expectStartsOver(page, file);
    await expect(action(page, "下一步")).toBeDisabled();
  });
});
