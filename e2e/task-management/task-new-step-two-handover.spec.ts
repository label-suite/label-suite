/**
 * The screen halves of the six New Task Scenarios that #760 handed over to
 * #761 (task-new-preview-advanced acceptance): the rule halves were verified
 * by #760, these journeys check the same Then on the real page, backend and
 * Web Worker. Titles carry the Scenario names without an ID, because the
 * component layer already owns each ID (scenario-ledger.json). The records
 * are tiny made-up samples written inline; none is a real test set.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import type { UploadPayload } from "../shared/fixtures/task-new-datasets.ts";
import { DESKTOP, member } from "../shared/task-list-page.ts";
import { action, nameField, openNew, roleOf, upload } from "../shared/task-new-page.ts";

test.describe.configure({ timeout: 120_000 });

/** An in-memory JSON dataset. */
function records(name: string, rows: unknown[]): UploadPayload {
  return { name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(rows)) };
}

/** A triple over `text` whose two ends are the first places `cause` and `effect` appear. */
function triple(text: string, cause: string, effect: string) {
  const first = text.indexOf(cause);
  const second = text.indexOf(effect);
  return {
    e1: { start: first, end: first + cause.length, text: cause },
    rel: "causes",
    e2: { start: second, end: second + effect.length, text: effect },
  };
}

/** Signs in, fills step one with `file`, `roles` and one output type, and enters step two. */
async function stepTwo(
  page: Page,
  file: UploadPayload,
  roles: Record<string, string>,
  category: string,
  kind: "radio" | "checkbox",
  type: string,
): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("新增任務移交驗收"));
  await openNew(page);
  await nameField(page).fill("移交驗收");
  await upload(page, file);
  for (const [column, role] of Object.entries(roles)) await roleOf(page, column).selectOption(role);
  await page.getByRole("checkbox", { name: category, exact: true }).click();
  await page.getByRole(kind, { name: type, exact: true }).click();
  await page.getByRole("radio", { name: "單一項目" }).click();
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
  await expect(page.getByText("正在從資料集帶入預設值…")).toHaveCount(0);
}

function configEditor(page: Page): Locator {
  return page.getByRole("textbox", { name: "YAML / JSON 設定" });
}

/** The whole settings document as the editor shows it in JSON. */
interface ConfigDocument {
  outputs: { config: Record<string, unknown> }[];
}

/** Switches the editor to JSON and returns the parsed document. */
async function jsonDocument(page: Page): Promise<ConfigDocument> {
  await page.getByRole("button", { name: "JSON", exact: true }).click();
  return JSON.parse(await configEditor(page).inputValue()) as ConfigDocument;
}

/** The only output's config of `document`; fails the journey when there is none. */
function onlyConfig(document: ConfigDocument): Record<string, unknown> {
  const [output] = document.outputs;
  if (output === undefined) throw new Error("the settings document has no output");
  return output.config;
}

const FREE_TEXT_ROWS = records("free-text.json", [
  { id: 1, text: "很好吃", answer: "我同意" },
  { id: 2, text: "普通", answer: "還好" },
]);

test.describe("#760 移交的畫面那一半", () => {
  test("有未儲存改動時擋下前進: a pasted and an uploaded config both stop Next until saved", async ({
    page,
  }) => {
    await stepTwo(page, FREE_TEXT_ROWS, { answer: "output" }, "生成", "checkbox", "自由文字");
    const document = await jsonDocument(page);
    onlyConfig(document).max_length = 300;
    await configEditor(page).fill(JSON.stringify(document, null, 2));

    await expect(page.getByTestId("step-two-blocker")).toHaveText("請先儲存 Code 內容");
    await expect(action(page, "下一步")).toBeDisabled();
    await page.getByRole("button", { name: "儲存", exact: true }).click();
    await expect(action(page, "下一步")).toBeEnabled();

    await page.locator('input[type="file"][accept*=".yaml"]').setInputFiles({
      name: "config.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(document)),
    });
    await expect(page.getByTestId("step-two-blocker")).toHaveText("請先儲存 Code 內容");
    await expect(action(page, "下一步")).toBeDisabled();
  });

  test("序列標註不接受允許重疊: the error row names the type and the key, the content stays", async ({
    page,
  }) => {
    await stepTwo(
      page,
      records("sequence.json", [
        { id: 1, text: "台積電在新竹" },
        { id: 2, text: "第二筆" },
      ]),
      {},
      "序列",
      "checkbox",
      "序列標註",
    );
    const document = await jsonDocument(page);
    onlyConfig(document).allow_overlapping = false;
    const pasted = JSON.stringify(document, null, 2);
    await configEditor(page).fill(pasted);
    await page.getByRole("button", { name: "儲存", exact: true }).click();

    await expect(page.getByTestId("config-error")).toHaveText(/^序列標註 › allow_overlapping：/);
    await expect(configEditor(page)).toHaveValue(pasted);
    await expect(page.getByTestId("label-config-workspace").getByText("允許重疊標記")).toHaveCount(
      0,
    );
    await expect(action(page, "下一步")).toBeDisabled();
  });

  test("自由文字沒有顯示參考答案的設定, 在設定內容區移除舊參考答案鍵: four keys before and after saving the old key", async ({
    page,
  }) => {
    await stepTwo(page, FREE_TEXT_ROWS, { answer: "output" }, "生成", "checkbox", "自由文字");
    const keys = ["input_instruction", "output_instruction", "max_length", "allow_bypass"];
    const document = await jsonDocument(page);
    expect(Object.keys(onlyConfig(document))).toEqual(keys);
    await expect(page.getByText(/參考答案/)).toHaveCount(0);

    onlyConfig(document).show_reference_to_annotator = true;
    await configEditor(page).fill(JSON.stringify(document, null, 2));
    await page.getByRole("button", { name: "儲存", exact: true }).click();

    await expect(page.getByTestId("config-error")).toHaveCount(0);
    const saved = JSON.parse(await configEditor(page).inputValue()) as ConfigDocument;
    expect(Object.keys(onlyConfig(saved)).sort()).toEqual([...keys].sort());
    await expect(action(page, "下一步")).toBeEnabled();
  });

  test("讀進帶舊設定的設定檔會清掉它: an uploaded free-text config loses the old key and gains the default copy", async ({
    page,
  }) => {
    await stepTwo(page, FREE_TEXT_ROWS, { answer: "output" }, "生成", "checkbox", "自由文字");
    await page.locator('input[type="file"][accept*=".yaml"]').setInputFiles({
      name: "old.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          input_type: "single_item",
          outputs: [
            {
              type: "free_text",
              config: { show_reference_to_annotator: true, max_length: 300, allow_bypass: true },
            },
          ],
        }),
      ),
    });
    await page.getByRole("button", { name: "儲存", exact: true }).click();

    await expect(page.getByRole("textbox", { name: /輸入區說明/ })).toHaveValue("請閱讀以下內容");
    await expect(page.getByRole("textbox", { name: /作答區說明/ })).toHaveValue("請輸入回答");
    await expect(page.getByRole("spinbutton", { name: /最大字數/ })).toHaveValue("300");
    await expect(configEditor(page)).not.toHaveValue(/show_reference/);
    await expect(action(page, "下一步")).toBeEnabled();
  });

  test("語意類型是空的就沒有類型選單, 新增語意類型後出現類型選單: entities come from the dataset's triples", async ({
    page,
  }) => {
    const text = "雨讓地面濕滑";
    await stepTwo(
      page,
      records("relations.json", [
        { id: 1, text, relations: [triple(text, "雨", "地面濕滑")] },
        { id: 2, text: "風雨導致停電", relations: [triple("風雨導致停電", "風雨", "停電")] },
      ]),
      { relations: "output" },
      "序列",
      "checkbox",
      "關係識別",
    );
    const row = page.getByTestId("relation-triple-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("雨");
    await expect(row.getByRole("button", { name: "類型" })).toHaveCount(0);
    await expect(row.getByText(/類型：/)).toHaveCount(0);

    const types = page.getByRole("textbox", { name: /語意類型/ });
    await types.fill("cause_effect");
    await types.press("Enter");

    await row.getByRole("button", { name: "類型" }).click();
    await expect(page.getByRole("dialog", { name: "類型" })).toContainText("cause_effect");
  });
});
