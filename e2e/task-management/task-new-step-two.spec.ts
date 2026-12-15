/**
 * New Task's second step through the real backend, browser and Web Worker
 * (task-new-output-settings tasks 5.1; spec task-creation, task-label-config).
 * Datasets are built in memory by shared/fixtures/task-new-datasets.ts. Waits
 * are web-first assertions or expect.poll.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import {
  datasetUpload,
  prefillUploads,
  type UploadPayload,
} from "../shared/fixtures/task-new-datasets.ts";
import { DESKTOP, PHONE, boxOf, mainNav, member, openList } from "../shared/task-list-page.ts";
import {
  action,
  apiRequests,
  nameField,
  newTaskTab,
  openNew,
  roleOf,
  upload,
} from "../shared/task-new-page.ts";

test.describe.configure({ timeout: 120_000 });

/** The output type chips to tick, by category. */
type Chips = [category: string, kind: "radio" | "checkbox", ...types: string[]][];

const SENTIMENT_AND_SEQUENCE: Chips = [
  ["分類", "radio", "單一標籤"],
  ["序列", "checkbox", "序列標註"],
];

/** Fills step one with `files` and `chips` (single item) and enters step two. */
async function reachStepTwo(page: Page, chips: Chips, ...files: Parameters<typeof upload>[1][]) {
  await nameField(page).fill("第二步旅程");
  await upload(page, ...files);
  for (const [category, kind, ...types] of chips) {
    await page.getByRole("checkbox", { name: category, exact: true }).click();
    for (const type of types) await page.getByRole(kind, { name: type, exact: true }).click();
  }
  await page.getByRole("radio", { name: "單一項目" }).click();
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
}

async function arrive(page: Page, viewport = DESKTOP): Promise<void> {
  await page.setViewportSize(viewport);
  await signIn(page, member("新增任務第二步旅程"));
  await openNew(page);
}

/** The sequence tagging preview's selectable text. */
function sourceText(page: Page): Locator {
  return page.getByTestId("sequence-source-text");
}

/** Drags over characters [start, end) of the selectable text. */
async function dragSelect(page: Page, start: number, end: number): Promise<void> {
  await sourceText(page).evaluate(
    (container, { from, to }) => {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      const at = (offset: number): [Node, number] => {
        let left = offset;
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const length = node.textContent?.length ?? 0;
          if (left <= length) return [node, left];
          left -= length;
        }
        return [container, container.childNodes.length];
      };
      const range = document.createRange();
      range.setStart(...at(from));
      walker.currentNode = container;
      range.setEnd(...at(to));
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      container.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    { from: start, to: end },
  );
}

test.describe("第二步的主要旅程", () => {
  test("two files, renamed PER, a trial span, step three and back: settings kept, trial gone", async ({
    page,
  }) => {
    await arrive(page);
    await nameField(page).fill("第二步旅程");
    await upload(page, datasetUpload("array"), datasetUpload("array", "array-more.json"));
    await roleOf(page, "label").selectOption("output");
    for (const [category, kind, ...types] of SENTIMENT_AND_SEQUENCE) {
      await page.getByRole("checkbox", { name: category, exact: true }).click();
      for (const type of types) await page.getByRole(kind, { name: type, exact: true }).click();
    }
    await page.getByRole("radio", { name: "單一項目" }).click();
    await action(page, "下一步").click();

    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
    await expect(page.getByTestId("output-accordion-toggle")).toHaveText([
      /1\. ?單一標籤/,
      /2\. ?序列標註/,
    ]);
    await expect(page.locator("[data-preview]")).toHaveCount(2);
    expect(
      await page
        .locator("[data-preview]")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-preview"))),
    ).toEqual(["span_tagging", "single_choice"]);
    await expect(sourceText(page)).toHaveText("句子 1");
    await expect(action(page, "下一步")).toBeEnabled();
    // 1470: settings left and preview right, top-aligned, no red with the defaults.
    const settingsTitle = await boxOf(page.getByRole("heading", { name: "標記設定", exact: true }));
    const previewTitle = await boxOf(page.getByRole("heading", { name: "標記預覽", exact: true }));
    expect(previewTitle.x).toBeGreaterThan(settingsTitle.x + settingsTitle.width);
    expect(Math.abs(previewTitle.y - settingsTitle.y)).toBeLessThan(1);
    await expect(page.getByTestId("label-config-workspace")).toHaveAttribute(
      "data-layout",
      "columns",
    );
    await expect(page.getByTestId("step-two-blocker")).toHaveCount(0);

    const per = page.getByRole("textbox", { name: "標籤類型 1" });
    await per.fill("PERSON");
    await dragSelect(page, 0, 2);
    await page.getByRole("button", { name: "PERSON", exact: true }).click();
    await expect(page.getByRole("heading", { name: "已標記清單" })).toBeVisible();
    await expect(page.getByText("(0, 2)")).toBeVisible();

    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeFocused();
    await expect(action(page, "下一步")).toBeDisabled();
    await action(page, "上一步").click();

    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
    await expect(page.getByRole("textbox", { name: "標籤類型 1" })).toHaveValue("PERSON");
    await expect(page.getByRole("heading", { name: "已標記清單" })).toHaveCount(0);
  });

  test("第二步設定與試標都不送出: only the creation options are asked for, and no task is created", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, member("新增任務第二步不送出"));
    const sent = apiRequests(page);
    await openNew(page);
    await reachStepTwo(page, SENTIMENT_AND_SEQUENCE, datasetUpload("array"));
    const before = sent.length;

    await page.getByRole("textbox", { name: "標籤類型 1" }).fill("機密標籤");
    await dragSelect(page, 0, 2);
    await page.getByRole("button", { name: "機密標籤", exact: true }).click();
    await page.getByRole("button", { name: "positive", exact: true }).click();
    await action(page, "下一步").click();
    await action(page, "上一步").click();

    const during = sent
      .slice(before)
      .map((request) => `${request.method()} ${new URL(request.url()).pathname}`);
    expect(during.filter((line) => !line.endsWith("/api/v1/task-creation-options"))).toEqual([]);
    for (const request of sent) expect(request.postData() ?? "").not.toContain("機密標籤");
    await openList(page);
    await expect(page.getByText("尚無任務")).toBeVisible();
  });

  test("第二步的設定與試標不進瀏覽器儲存, 切回頁籤還原第二步的設定: nothing stored, and the settings come back after the dashboard", async ({
    page,
  }) => {
    await arrive(page);
    await reachStepTwo(
      page,
      [
        ["分類", "radio", "單一標籤"],
        ["生成", "checkbox", "自由文字"],
      ],
      datasetUpload("array"),
    );

    await page.getByRole("textbox", { name: "標籤選項 1" }).fill("機密標籤");
    await page.getByTestId("generation-answer-input").fill("試答");

    const stored = await page.evaluate(async () => {
      /** Every value of every object store of one database, as JSON. */
      const dump = (name: string) =>
        new Promise<string[]>((resolve, reject) => {
          const opening = indexedDB.open(name);
          opening.onerror = () => {
            reject(opening.error ?? new Error(`cannot open ${name}`));
          };
          opening.onsuccess = () => {
            const db = opening.result;
            const stores = Array.from(db.objectStoreNames);
            if (stores.length === 0) {
              db.close();
              resolve([]);
              return;
            }
            const transaction = db.transaction(stores, "readonly");
            const values: string[] = [];
            for (const store of stores) {
              const all = transaction.objectStore(store).getAll();
              all.onsuccess = () => {
                values.push(JSON.stringify(all.result));
              };
            }
            transaction.oncomplete = () => {
              db.close();
              resolve(values);
            };
            transaction.onerror = () => {
              reject(transaction.error ?? new Error(`cannot read ${name}`));
            };
          };
        });
      const databases = "databases" in indexedDB ? await indexedDB.databases() : [];
      const contents = await Promise.all(
        databases.flatMap((database) => (database.name === undefined ? [] : [dump(database.name)])),
      );
      return [
        JSON.stringify({ ...window.sessionStorage }),
        JSON.stringify({ ...window.localStorage }),
        JSON.stringify(databases),
        ...contents.flat(),
      ].join("\n");
    });
    expect(stored).not.toContain("機密標籤");
    expect(stored).not.toContain("試答");
    await expect(page).toHaveURL(pathIs("/task-management/task-new"));

    // Switching to the dashboard asks nothing; back on New Task, step two and its settings are kept.
    await page.getByRole("button", { name: "neutral", exact: true }).click();
    await mainNav(page).getByRole("link", { name: "儀表板" }).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await newTaskTab(page).click();

    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "標籤選項 1" })).toHaveValue("機密標籤");
    await expect(page.getByRole("button", { name: "neutral", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});

test.describe("第二步的版面", () => {
  test("390: settings above the preview, both full width, no side scroll", async ({ page }) => {
    await arrive(page, PHONE);
    await reachStepTwo(page, [["分類", "radio", "單一標籤"]], datasetUpload("array"));

    const workspace = page.getByTestId("label-config-workspace");
    await expect(workspace).toHaveAttribute("data-layout", "stacked");
    const settings = await boxOf(workspace.locator("> section").nth(0));
    const preview = await boxOf(workspace.locator("> section").nth(1));
    expect(preview.y).toBeGreaterThan(settings.y + settings.height - 1);
    expect(Math.abs(preview.width - settings.width)).toBeLessThan(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});

/** Every value of sessionStorage, localStorage and every IndexedDB store, as one text. */
async function browserStorage(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const dump = (name: string) =>
      new Promise<string[]>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => {
          reject(opening.error ?? new Error(`cannot open ${name}`));
        };
        opening.onsuccess = () => {
          const db = opening.result;
          const stores = Array.from(db.objectStoreNames);
          if (stores.length === 0) {
            db.close();
            resolve([]);
            return;
          }
          const transaction = db.transaction(stores, "readonly");
          const values: string[] = [];
          for (const store of stores) {
            const all = transaction.objectStore(store).getAll();
            all.onsuccess = () => {
              values.push(JSON.stringify(all.result));
            };
          }
          transaction.oncomplete = () => {
            db.close();
            resolve(values);
          };
          transaction.onerror = () => {
            reject(transaction.error ?? new Error(`cannot read ${name}`));
          };
        };
      });
    const databases = "databases" in indexedDB ? await indexedDB.databases() : [];
    const contents = await Promise.all(
      databases.flatMap((database) => (database.name === undefined ? [] : [dump(database.name)])),
    );
    return [
      JSON.stringify({ ...window.sessionStorage }),
      JSON.stringify({ ...window.localStorage }),
      JSON.stringify(databases),
      ...contents.flat(),
    ].join("\n");
  });
}

/** The settings editor of the config tool card. */
function configEditor(page: Page): Locator {
  return page.getByRole("textbox", { name: "YAML / JSON 設定" });
}

/** Marks <html> once the prefill's reading line has been on screen, however briefly. */
async function watchForReading(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen = () => {
      if (document.body.textContent?.includes("正在從資料集帶入預設值") === true) {
        document.documentElement.dataset.sawReading = "yes";
      }
    };
    new MutationObserver(seen).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
}

/** Step one with `files`, the given column roles and `chips` (single item); then 下一步. */
async function enterWithRoles(
  page: Page,
  files: UploadPayload[],
  roles: Record<string, string>,
  chips: Chips,
): Promise<void> {
  await nameField(page).fill("帶入旅程");
  await upload(page, ...files);
  for (const [column, role] of Object.entries(roles)) await roleOf(page, column).selectOption(role);
  for (const [category, kind, ...types] of chips) {
    await page.getByRole("checkbox", { name: category, exact: true }).click();
    for (const type of types) await page.getByRole(kind, { name: type, exact: true }).click();
  }
  await page.getByRole("radio", { name: "單一項目" }).click();
  await watchForReading(page);
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
}

const PREFILL_CHIPS: Chips = [
  ["分類", "radio", "多標籤"],
  ["序列", "checkbox", "關係識別"],
  ["生成", "checkbox", "自由文字"],
];

test.describe("從資料集帶入", () => {
  test("two files: reading, then the tree, semantic types and preselection; row 3 of the second file blocks Next; nothing stored", async ({
    page,
  }) => {
    await arrive(page);
    await enterWithRoles(
      page,
      prefillUploads(),
      {
        tags: "output",
        relations: "output",
        note: "output",
        context: "evidence",
        gold_label: "unused",
      },
      PREFILL_CHIPS,
    );

    await expect(page.locator("html")).toHaveAttribute("data-saw-reading", "yes");
    await expect(page.getByText("正在從資料集帶入預設值…")).toHaveCount(0);
    for (const id of ["weather", "rain", "sun", "wind"]) {
      await expect(page.getByRole("textbox", { name: `顯示名稱 ${id}` })).toHaveValue(id);
    }
    // With three types only the first panel starts open.
    await page.getByRole("button", { name: /^2\. ?關係識別/ }).click();
    await expect(page.getByRole("button", { name: "移除 causes" })).toBeVisible();
    await expect(page.getByTestId("taxonomy-selected-path")).toHaveText(["rain"]);
    await expect(page.getByTestId("relation-triple-row")).toContainText(["雨"]);
    await expect(page.getByTestId("generation-answer-input")).toHaveValue("下雨");
    await expect(configEditor(page)).toHaveValue(/relation_types:\n\s+- causes/);
    await expect(action(page, "下一步")).toBeEnabled();

    await page.getByRole("spinbutton", { name: "最多可選數量（0 = 不限）" }).fill("1");

    await expect(page.getByTestId("step-two-blocker")).toHaveText(
      "1. 多標籤：第 3 列「tags」預選 2 個標籤，超過最多可選數量（1），請調整資料或上限。",
    );
    await expect(action(page, "下一步")).toBeDisabled();

    const stored = await browserStorage(page);
    for (const value of ["weather", "causes", "下雨", "input_type", "SECRET"]) {
      expect(stored).not.toContain(value);
    }
  });

  test("不是輸出的欄位不會成為預填或實體來源: SECRET-CTX and SECRET-GOLD reach no option, type, triple, answer or config; only the options are asked for", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, member("新增任務帶入不送出"));
    const sent = apiRequests(page);
    await openNew(page);
    const [first] = prefillUploads();
    const before = sent.length;
    await enterWithRoles(
      page,
      [first],
      {
        tags: "unused",
        relations: "output",
        note: "unused",
        context: "evidence",
        gold_label: "unused",
      },
      [
        ["分類", "radio", "單一標籤"],
        ["序列", "checkbox", "關係識別"],
        ["生成", "checkbox", "自由文字"],
      ],
    );
    await expect(page.getByText("正在從資料集帶入預設值…")).toHaveCount(0);
    await expect(page.getByTestId("relation-triple-row")).toHaveCount(1);

    const options = await page
      .getByRole("textbox", { name: /^標籤選項 \d+$/ })
      .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
    const places = [
      options.join("\n"),
      await configEditor(page).inputValue(),
      await page.getByTestId("generation-answer-input").inputValue(),
      (await page.getByTestId("relation-triple-row").allTextContents()).join("\n"),
      (await page.locator("[data-preview]").allTextContents()).join("\n"),
    ];
    for (const place of places) expect(place).not.toContain("SECRET-GOLD");
    for (const place of places.slice(0, 4)) expect(place).not.toContain("SECRET-CTX");
    await expect(page.getByTestId("relation-triple-row")).toContainText("causes");

    const during = sent
      .slice(before)
      .map((request) => `${request.method()} ${new URL(request.url()).pathname}`);
    expect(during.filter((line) => !line.endsWith("/api/v1/task-creation-options"))).toEqual([]);
  });
});

test.describe("設定檔工具卡", () => {
  test("template, save, an uploaded JSON config, format round trip, step three and back: draft and settings kept", async ({
    page,
  }) => {
    await arrive(page);
    await reachStepTwo(page, [["分類", "radio", "單一標籤"]], datasetUpload("array"));
    const first = page.getByRole("textbox", { name: "標籤選項 1" });
    await first.fill("正向");
    await expect(configEditor(page)).toHaveValue(/name: 正向/);

    await page.getByRole("button", { name: "套用預設範本：單一標籤" }).click();
    await expect(configEditor(page)).toHaveValue(/name: positive/);
    await expect(first).toHaveValue("正向");
    await expect(action(page, "下一步")).toBeDisabled();
    await page.getByRole("button", { name: "儲存" }).click();
    await expect(first).toHaveValue("positive");
    const synced = page.getByText("Code 設定已同步", { exact: true });
    await expect(synced).toBeVisible();
    // The toast sits in the bottom-right corner, not the bottom centre.
    const toast = await boxOf(synced);
    expect(toast.x + toast.width).toBeGreaterThan(DESKTOP.width - 120);
    expect(toast.x).toBeGreaterThan(DESKTOP.width / 2);

    const config = {
      input_type: "single_item",
      outputs: [
        {
          type: "single_label",
          config: {
            label_options: [
              { name: "好", color: "#10B981" },
              { name: "壞", color: "#EC4899" },
            ],
            allow_bypass: true,
          },
        },
      ],
    };
    await page.locator('input[type="file"][accept*=".yaml"]').setInputFiles({
      name: "config.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(config, null, 2)),
    });
    await expect(page.getByRole("button", { name: "JSON", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByText("設定檔已載入，請按「儲存」套用", { exact: true })).toBeVisible();
    await expect(first).toHaveValue("positive");
    await page.getByRole("button", { name: "儲存" }).click();
    await expect(first).toHaveValue("好");

    await page.getByRole("button", { name: "YAML", exact: true }).click();
    await expect(configEditor(page)).toHaveValue(/name: 好/);
    await page.getByRole("button", { name: "JSON", exact: true }).click();
    await expect(configEditor(page)).toHaveValue(/"name": "壞"/);
    const saved = await configEditor(page).inputValue();

    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeFocused();
    await action(page, "上一步").click();

    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
    await expect(first).toHaveValue("好");
    await expect(configEditor(page)).toHaveValue(saved);
    await expect(page.getByRole("button", { name: "儲存" })).toBeDisabled();
  });
});

test.describe("工具卡與選擇器的版面", () => {
  for (const viewport of [DESKTOP, PHONE]) {
    test(`${String(viewport.width)}: the tool card's first row and the selector's place`, async ({
      page,
    }) => {
      await arrive(page, viewport);
      await reachStepTwo(page, [["分類", "radio", "多標籤"]], datasetUpload("array"));

      const card = page.getByTestId("step2-supporting-tools");
      const title = await boxOf(card.getByText("從範本開始或者上傳設定檔"));
      const uploadButton = await boxOf(
        card.getByRole("button", { name: "上傳設定檔（YAML / JSON）" }),
      );
      const workspace = await boxOf(page.getByTestId("label-config-workspace"));
      const cardBox = await boxOf(card);
      expect(cardBox.y).toBeGreaterThan(workspace.y + workspace.height - 1);
      if (viewport.width > 480) {
        expect(uploadButton.x).toBeGreaterThan(title.x + title.width);
        expect(
          Math.abs(uploadButton.y + uploadButton.height / 2 - (title.y + title.height / 2)),
        ).toBeLessThan(4);
      } else {
        expect(uploadButton.y).toBeGreaterThan(title.y + title.height - 1);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);

      const trigger = page.getByTestId("taxonomy-selector-trigger");
      await trigger.click();
      const panel = page.getByRole("dialog", { name: /選擇階層標籤/ });
      await expect(panel).toBeVisible();
      await expect(panel).toBeInViewport();
      const panelBox = await boxOf(panel);
      if (viewport.width > 480) {
        const triggerBox = await boxOf(trigger);
        expect(panelBox.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height - 1);
        expect(panelBox.y - (triggerBox.y + triggerBox.height)).toBeLessThan(16);
        expect(Math.abs(panelBox.width - triggerBox.width)).toBeLessThan(2);
      } else {
        expect(Math.abs(panelBox.y + panelBox.height - viewport.height)).toBeLessThan(2);
        expect(Math.abs(panelBox.width - viewport.width)).toBeLessThan(2);
      }
      // The panel's lowest point must hit the panel itself, not the bottom navigation over it.
      const lowestHit = await panel.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height - 4);
        return hit !== null && element.contains(hit);
      });
      expect(lowestHit).toBe(true);
      // An option is clickable without force, so Playwright's own hit-test passes.
      await panel.getByTestId("taxonomy-preview-option").last().click({ trial: true });
    });
  }

  test("390: a tree row wraps to the name, then the id, then 36px buttons, without overlap", async ({
    page,
  }) => {
    await arrive(page, PHONE);
    await reachStepTwo(page, [["分類", "radio", "多標籤"]], datasetUpload("array"));

    const row = page.getByTestId("taxonomy-treeitem").first();
    const name = await boxOf(row.getByTestId("taxonomy-node-name-input"));
    const id = await boxOf(row.getByTestId("taxonomy-node-id-input"));
    expect(name.width).toBeGreaterThan(100);
    expect(id.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
    expect(Math.abs(id.x - name.x)).toBeLessThan(2);
    const buttons = row.getByRole("button", {
      name: /^(新增子標籤至|在後方新增同層標籤|上移|下移|刪除) /,
    });
    for (const button of await buttons.all()) {
      const box = await boxOf(button);
      expect(box.width).toBeCloseTo(36, 0);
      expect(box.height).toBeCloseTo(36, 0);
      expect(box.y).toBeGreaterThanOrEqual(id.y + id.height - 1);
    }
    expect(Math.abs((await boxOf(buttons.first())).x - name.x)).toBeLessThan(2);
  });
});
