/**
 * What the dataset prefills in New Task's preview, and what a settings file
 * may not turn off, through the real backend, browser and Web Worker
 * (dimension-step-limit tasks 8.2, 8.3; spec task-label-config 「預標記與圈選的
 * 位置以字元計」「輸出欄位每一筆都有值才預填」「套用的設定內容關掉固定開啟的類型時
 * 維持開啟」). The datasets are built in memory and made up. Waits are web-first
 * assertions.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import type { UploadPayload } from "../shared/fixtures/task-new-datasets.ts";
import { DESKTOP, member, toast } from "../shared/task-list-page.ts";
import {
  action,
  applyConfig,
  fileRows,
  nameField,
  openNew,
  reachLabelConfig,
  roleOf,
  toLabelConfig,
  upload,
} from "../shared/task-new-page.ts";
import { chooseSection, configJson, startEdit } from "../shared/task-settings.ts";

test.describe.configure({ timeout: 120_000 });

/** `records` as a dataset file. */
function file(name: string, records: readonly Record<string, unknown>[]): UploadPayload {
  return { name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(records)) };
}

async function arrive(page: Page): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("新增任務預填規則"));
  await openNew(page);
}

/** Step one with `dataset`, `column` as output and one output type; then the label settings. */
async function enter(
  page: Page,
  dataset: UploadPayload,
  column: string,
  [category, kind, type]: [string, "radio" | "checkbox", string],
): Promise<void> {
  await nameField(page).fill("預填規則旅程");
  await upload(page, dataset);
  await roleOf(page, column).selectOption("output");
  await page.getByRole("checkbox", { name: category, exact: true }).click();
  await page.getByRole(kind, { name: type, exact: true }).click();
  await page.getByRole("radio", { name: "單一項目" }).click();
  await toLabelConfig(page);
}

/** Drags the mouse over `part` where it first stands in `text`, as a person does. */
async function dragOver(page: Page, text: Locator, part: string): Promise<void> {
  const box = await text.evaluate((container, wanted) => {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(wanted) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + wanted.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x, y, width, height };
    }
    throw new Error(`no ${wanted}`);
  }, part);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.move(box.x + box.width - 1, y);
  await page.mouse.up();
}

test("[03-02-S272] 預標記的位置把組合的表情符號照組成的部分計算: 天氣 at 4 to 6, and the same when it is dragged over", async ({
  page,
}) => {
  const text = "\u{1F44D}\u{1F3FD}今天天氣很好";
  await arrive(page);
  await enter(
    page,
    file("emoji.json", [
      { text, spans: [{ start: 4, end: 6, label: "PER" }] },
      { text: "第二句", spans: [] },
    ]),
    "spans",
    ["序列", "checkbox", "序列標註"],
  );
  const source = page.getByTestId("sequence-source-text");
  const mark = page.getByTestId("sequence-span");

  await expect(source).toHaveText(text);
  await expect(mark).toHaveText(["天氣"]);
  await expect(page.getByText("(4, 6)")).toBeVisible();
  await expect(page.getByTestId("prefill-error-list")).toHaveCount(0);
  await expect(action(page, "下一步")).toBeEnabled();

  await page.getByRole("button", { name: "刪除", exact: true }).click();
  await expect(mark).toHaveCount(0);
  await dragOver(page, source, "天氣");
  await page.locator("[data-preview]").getByRole("button", { name: "LOC", exact: true }).click();

  await expect(mark).toHaveText(["天氣"]);
  await expect(page.getByText("(4, 6)")).toBeVisible();
});

test("[03-02-S275] 少一筆就整欄不預填: no choice, every option all the same; with the fifth value the first record's is chosen", async ({
  page,
}) => {
  const values = ["正向", "負向", "中性", "無關"];
  const records = Array.from({ length: 100 }, (_, index) => ({
    text: `第 ${String(index + 1)} 句`,
    // The last record alone holds 無關: an option comes from every record, not from the first ones.
    sentiment: index === 99 ? "無關" : (values[index % 3] ?? ""),
  }));
  const short = records.map((record, index) =>
    index === 4 ? { ...record, sentiment: null } : record,
  );
  const options = page.getByRole("textbox", { name: /^標籤選項 \d+$/ });
  const chips = page
    .locator("[data-preview]")
    .getByRole("button", { name: /^(正向|負向|中性|無關)$/ });
  await arrive(page);
  await enter(page, file("short.json", short), "sentiment", ["分類", "radio", "單一標籤"]);

  await expect(options).toHaveCount(4);
  expect(
    await options.evaluateAll((all) => all.map((each) => (each as HTMLInputElement).value)),
  ).toEqual(values);
  await expect(chips).toHaveCount(4);
  for (const chip of await chips.all()) await expect(chip).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("step-two-blocker")).toHaveCount(0);
  await expect(action(page, "下一步")).toBeEnabled();

  await action(page, "上一步").click();
  await action(page, "上一步").click();
  await expect(page.getByTestId("field-role-feedback").filter({ hasText: "預標記" })).toContainText(
    "有 1 筆沒有值，所以這一欄不會用來預填。",
  );
  await fileRows(page).getByRole("button", { name: "移除檔案" }).click();
  await upload(page, file("whole.json", records));
  await roleOf(page, "sentiment").selectOption("output");
  await toLabelConfig(page);

  await expect(chips.filter({ hasText: "正向" })).toHaveAttribute("aria-pressed", "true");
  await expect(chips.and(page.locator("[aria-pressed='true']"))).toHaveCount(1);
});

test("a settings file that turns 實體辨識's switch off: applied with it on, said once, and the created task has it on", async ({
  page,
}) => {
  await arrive(page);
  await reachLabelConfig(
    page,
    [["序列", "checkbox", "實體辨識"]],
    file(
      "rows.json",
      Array.from({ length: 100 }, (_, index) => ({ text: `第 ${String(index + 1)} 句` })),
    ),
  );

  await applyConfig(page, {
    input_type: "single_item",
    outputs: [
      {
        type: "entity_recognition",
        config: { entities: [{ name: "人物", color: "#6366F1" }], allow_bypass: false },
      },
    ],
  });

  const notice = toast(page).filter({ hasText: "Code 設定已同步" });
  await expect(notice).toHaveCount(1);
  await expect(notice).toContainText(
    "「實體辨識」的「允許無法判定 (Bypass)」固定開啟，設定內容裡的關閉沒有套用。",
  );
  await expect(page.getByRole("switch", { name: "允許無法判定 (Bypass)" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "實體類型 1" })).toHaveValue("人物");
  await expect(page.getByRole("textbox", { name: "YAML / JSON 設定" })).toHaveValue(
    /"allow_bypass": true/,
  );

  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeFocused();
  await action(page, "下一步").click();
  await action(page, "建立任務").click();
  await expect(page).toHaveURL(/task-detail/);

  await page.getByRole("tab", { name: "設定", exact: true }).click();
  await chooseSection(page, "標記設定");
  await startEdit(page, "標記設定");
  await expect(page.getByRole("switch", { name: "允許無法判定 (Bypass)" })).toBeChecked();
  const { outputs } = await configJson(page);
  expect(outputs[0]?.config.allow_bypass).toBe(true);
});
