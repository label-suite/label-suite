/**
 * New Task's second step through the real backend, browser and Web Worker
 * (task-new-output-settings tasks 5.1; spec task-creation, task-label-config).
 * Datasets are built in memory by shared/fixtures/task-new-datasets.ts. Waits
 * are web-first assertions or expect.poll.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { datasetUpload } from "../shared/fixtures/task-new-datasets.ts";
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

  test("第二步的設定與試標不進瀏覽器儲存: no label name or trial answer in any storage", async ({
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
  });

  test("切回頁籤還原第二步的設定: the dashboard asks nothing, and back on New Task step two is kept", async ({
    page,
  }) => {
    await arrive(page);
    await reachStepTwo(page, [["分類", "radio", "單一標籤"]], datasetUpload("array"));
    await page.getByRole("textbox", { name: "標籤選項 1" }).fill("正面");
    await page.getByRole("button", { name: "neutral", exact: true }).click();

    await mainNav(page).getByRole("link", { name: "儀表板" }).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await newTaskTab(page).click();

    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "標籤選項 1" })).toHaveValue("正面");
    await expect(page.getByRole("button", { name: "neutral", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});

test.describe("第二步的版面", () => {
  test("1470: settings left and preview right, equal and top-aligned, no red", async ({ page }) => {
    await arrive(page);
    await reachStepTwo(page, [["分類", "radio", "單一標籤"]], datasetUpload("array"));

    const settings = await boxOf(page.getByRole("heading", { name: "標記設定", exact: true }));
    const preview = await boxOf(page.getByRole("heading", { name: "標記預覽", exact: true }));
    expect(preview.x).toBeGreaterThan(settings.x + settings.width);
    expect(Math.abs(preview.y - settings.y)).toBeLessThan(1);
    await expect(page.getByTestId("label-config-workspace")).toHaveAttribute(
      "data-layout",
      "columns",
    );
    await expect(page.getByTestId("step-two-blocker")).toHaveCount(0);
  });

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
