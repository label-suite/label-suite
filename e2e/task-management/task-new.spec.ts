/**
 * New Task's first step through the real backend, browser and Web Worker
 * (task-new-basics tasks 6.1; spec task-creation). Datasets are built in
 * memory by shared/fixtures/task-new-datasets.ts and uploaded as Buffers; the
 * 150 MB and the over-limit files are written to a temporary directory and
 * removed afterwards. The journeys that close a permission cell live in
 * task-new-matrix.spec.ts. Waits are web-first assertions or expect.poll.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { pathIs, signIn } from "../shared/fixtures/roles.ts";
import {
  createHugeRecordDataset,
  createOversizedDataset,
  createProgressDataset,
  datasetUpload,
} from "../shared/fixtures/task-new-datasets.ts";
import {
  DESKTOP,
  LIST_PATH,
  PHONE,
  boxOf,
  expectNoSideScroll,
  mainNav,
  member,
  openList,
} from "../shared/task-list-page.ts";
import {
  NEW_PATH,
  action,
  apiRequests,
  banner,
  completeClassification,
  dropZone,
  fileInput,
  fileRows,
  fillStepOne,
  kindOf,
  nameField,
  openNew,
  roleOf,
  steps,
  toLabelConfig,
  upload,
} from "../shared/task-new-page.ts";

test.describe.configure({ timeout: 120_000 });

/** Signs a new member in at `viewport` and opens New Task. */
async function arrive(page: Page, viewport = DESKTOP): Promise<void> {
  await page.setViewportSize(viewport);
  await signIn(page, member("新增任務旅程"));
  await openNew(page);
}

/** The named steps, left to right. */
function stepItems(page: Page): Locator {
  return steps(page).locator("li[data-state]");
}

/** The upload's blocked-file lines. */
function rejections(page: Page): Locator {
  return page.getByTestId("dataset-rejection");
}

test.describe("arriving", () => {
  test("[03-01-S54] 點新增任務 on a phone reaches New Task on 基本資料", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await signIn(page, member());
    await openList(page);

    await page.getByRole("tabpanel").getByRole("link", { name: "新增任務" }).click();

    await expect(page).toHaveURL(pathIs(NEW_PATH));
    await expect(page.getByRole("heading", { level: 1, name: "新增任務" })).toBeVisible();
    await expect(stepItems(page).first()).toHaveAttribute("aria-current", "step");
    await expect(stepItems(page).first()).toContainText("基本資料");
  });

  test("[03-02-S01] 五個步驟依序顯示, with 任務管理 as the sidebar's place", async ({ page }) => {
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
    await expect(mainNav(page).getByRole("link", { name: "任務管理" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page).toHaveURL(pathIs(NEW_PATH));
  });
});

test.describe("the first steps", () => {
  test("[03-02-S04][03-02-S05] goes to the classification, on to the label settings and back with everything kept", async ({
    page,
  }) => {
    await arrive(page);
    await fillStepOne(page, datasetUpload("twoRecords"));
    await roleOf(page, "id").selectOption("evidence");

    await toLabelConfig(page);
    await expect(stepItems(page).nth(0)).toHaveAttribute("data-state", "done");
    await expect(stepItems(page).nth(1)).toHaveAttribute("data-state", "done");
    await expect(stepItems(page).nth(2)).toHaveAttribute("aria-current", "step");
    await expect(action(page, "下一步")).toBeEnabled();

    await action(page, "上一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "欄位分類" })).toBeFocused();
    await expect(kindOf(page, "id")).toHaveValue("public");
    await action(page, "上一步").click();

    await expect(page.getByRole("heading", { level: 2, name: "基本資料" })).toBeFocused();
    await expect(nameField(page)).toHaveValue("情感分類");
    await expect(fileRows(page)).toHaveText(/twoRecords\.json/);
    await expect(roleOf(page, "id")).toHaveValue("evidence");
    await expect(page.getByRole("checkbox", { name: "分類" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByRole("radio", { name: "單一標籤" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByRole("radio", { name: "單一項目" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  test("走完第一步與回上一步都不送出資料集, and no task is created", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, member());
    const sent = apiRequests(page);
    await openNew(page);

    await fillStepOne(page, datasetUpload("cues"));
    await action(page, "下一步").click();
    await action(page, "上一步").click();
    await expect(nameField(page)).toHaveValue("情感分類");

    const writes = sent.filter((request) => request.method() !== "GET");
    expect(writes.map((request) => `${request.method()} ${request.url()}`)).toEqual([]);
    for (const request of sent) {
      expect(request.postData() ?? "").not.toContain("gold_label");
      expect(request.url()).not.toContain("ctx1");
    }
    await openList(page);
    await expect(page.getByText("尚無任務")).toBeVisible();
  });
});

test.describe("uploading real files", () => {
  test("[03-02-S10] blocks notes.txt by name and keeps the file already there", async ({
    page,
  }) => {
    await arrive(page);
    await upload(page, datasetUpload("array"));

    await fileInput(page).setInputFiles([
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") },
    ]);

    await expect(rejections(page)).toHaveText([
      "「notes.txt」：不支援此格式，請上傳 JSON 檔案（.json）",
    ]);
    await expect(fileRows(page)).toHaveCount(1);
    await expect(fileRows(page)).toContainText("array.json");
  });

  test("[03-02-S11] reads one record per line, three records in all", async ({ page }) => {
    await arrive(page);

    await upload(page, datasetUpload("jsonl"));

    await expect(page.getByText(/共 3 筆資料/)).toBeVisible();
  });

  test("[03-02-S12] blocks a file one byte over 200 MB before reading it", async ({ page }) => {
    await arrive(page);
    const big = await createOversizedDataset();
    try {
      await fileInput(page).setInputFiles(big.path);

      await expect(rejections(page)).toHaveText(["「big.json」：檔案超過 200 MB 上限"]);
      await expect(fileRows(page)).toHaveCount(0);
    } finally {
      await big.cleanup();
    }
  });

  test("[03-02-S181] blocks a Big5 file as not UTF-8, with no preview and Next disabled", async ({
    page,
  }) => {
    await arrive(page);

    await fileInput(page).setInputFiles([datasetUpload("big5")]);

    await expect(rejections(page)).toHaveText([
      "「big5.json」不是 UTF-8 編碼，請轉成 UTF-8 後重新上傳",
    ]);
    await expect(fileRows(page)).toHaveCount(0);
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect(action(page, "下一步")).toBeDisabled();
  });

  test("讀取中顯示進度: a 150 MB file has its row at once, with progress, then reads", async ({
    page,
  }) => {
    await arrive(page);
    // Records each reading state the row shows, however briefly, with the
    // controls as they stood then; kept light so it does not slow the page.
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { readingStates: seen });
      const next = [...document.querySelectorAll("button")].find(
        (button) => button.textContent.trim() === "下一步",
      );
      new MutationObserver(() => {
        const row = document.querySelector("[data-testid='dataset-file-row']");
        if (row === null || row.querySelector("[role='progressbar']") === null) return;
        const text = /讀取中 \d+%|分析中…/.exec(row.textContent ?? "")?.[0];
        if (text === undefined || seen.some((state) => state.startsWith(`${text}|`))) return;
        const preview = row.querySelector("button[aria-label='預覽資料集']");
        const banner = document.querySelector("[data-testid='step-one-banner']")?.textContent ?? "";
        const previewOff = preview instanceof HTMLButtonElement && preview.disabled;
        const nextOff = next instanceof HTMLButtonElement && next.disabled;
        seen.push(`${text}|${String(previewOff)}|${String(nextOff)}|${banner}`);
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    const big = await createProgressDataset();
    // This machine may read 150 MB in about the 300 ms that hide progress;
    // slow the CPU to an ordinary laptop's pace so the read takes longer.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 3 });
    try {
      await fileInput(page).setInputFiles(big.path);

      await expect(fileRows(page)).toHaveCount(1);
      await expect(fileRows(page)).toHaveAttribute("data-status", "ready", { timeout: 90_000 });
      const states = await page.evaluate(() =>
        "readingStates" in window && Array.isArray(window.readingStates)
          ? window.readingStates.map(String)
          : [],
      );
      expect(states.length, "the row showed progress").toBeGreaterThan(0);
      // Preview disabled, 下一步 disabled, no banner message, while reading.
      for (const state of states) expect(state).toMatch(/^(讀取中 \d+%|分析中…)\|true\|true\|$/);
    } finally {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await big.cleanup();
    }
  });
});

test.describe("large files", () => {
  test("two files near 150 MB load while the page stays responsive and retains only bounded summaries", async ({
    page,
  }) => {
    test.slow();
    await arrive(page);
    // Long tasks on the main thread from here on, and the largest one.
    await page.evaluate(() => {
      const durations: number[] = [];
      Object.assign(window, { longTasks: durations });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) durations.push(entry.duration);
      }).observe({ type: "longtask", buffered: false });
    });
    const first = await createProgressDataset("first.json");
    const second = await createProgressDataset("second.json");
    try {
      await fileInput(page).setInputFiles([first.path, second.path]);

      await expect(fileRows(page)).toHaveCount(2);
      // While both files are read, typing still reaches the name field.
      await nameField(page).pressSequentially("回應");
      await expect(nameField(page)).toHaveValue("回應");
      await expect(fileRows(page).nth(1)).toHaveAttribute("data-status", "ready", {
        timeout: 180_000,
      });
      await expect(page.getByText(/共 155650 筆資料/)).toBeVisible();

      const longest = await page.evaluate(() =>
        "longTasks" in window && Array.isArray(window.longTasks)
          ? Math.max(0, ...window.longTasks.map(Number))
          : -1,
      );
      const heap = await page.evaluate(() => {
        const memory: unknown = Reflect.get(performance, "memory");
        return typeof memory === "object" && memory !== null
          ? Number(Reflect.get(memory, "usedJSHeapSize"))
          : -1;
      });
      test.info().annotations.push({
        type: "evidence",
        description: `longest main-thread task ${String(Math.round(longest))} ms; main heap ${String(Math.round(heap / 1048576))} MB`,
      });
      // The bounds: no main-thread task over 300 ms, and, sampled once after the
      // read, the main thread's heap under 150 MB, far below the 300 MB of the
      // two files' text.
      expect(longest).toBeLessThan(300);
      expect(heap).toBeGreaterThan(0);
      expect(heap).toBeLessThan(150 * 1048576);
    } finally {
      await first.cleanup();
      await second.cleanup();
    }
  });
});

test.describe("huge records", () => {
  test("a first record with a 50-million-character field is kept out, and is not retained after the read", async ({
    page,
  }) => {
    test.slow();
    await arrive(page);
    const huge = await createHugeRecordDataset();
    try {
      await fileInput(page).setInputFiles(huge.path);

      // A record may take 1 MB, so the file is refused once the Worker has read it.
      await expect(page.getByTestId("dataset-rejection")).toHaveText(
        "「huge.json」：第 1 筆超過 1 MB 上限",
        { timeout: 180_000 },
      );
      await expect(fileRows(page)).toHaveCount(0);
      const heap = await page.evaluate(() => {
        const memory: unknown = Reflect.get(performance, "memory");
        return typeof memory === "object" && memory !== null
          ? Number(Reflect.get(memory, "usedJSHeapSize"))
          : -1;
      });
      test.info().annotations.push({
        type: "evidence",
        description: `main heap ${String(Math.round(heap / 1048576))} MB with a 100 MB first-record field`,
      });
      // The field alone is 100 MB as a string. One sample after the read shows
      // the page does not retain it, not that it never
      // passed through the main thread.
      expect(heap).toBeGreaterThan(0);
      expect(heap).toBeLessThan(100 * 1048576);
    } finally {
      await huge.cleanup();
    }
  });
});

test.describe("single-file preview of a long record", () => {
  test("[03-02-S14] scrolling to the end loads every page, up to the record's last character", async ({
    page,
  }) => {
    test.slow();
    await arrive(page);
    // Just under the 1 MB a record may take, and over the million characters of a page.
    const text = "x".repeat(1_040_000);
    await fileInput(page).setInputFiles({
      name: "long.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify([
          { id: "long", text },
          { id: "b", text: "b" },
        ]),
      ),
    });
    await expect(fileRows(page)).toHaveAttribute("data-status", "ready", { timeout: 60_000 });

    await page.getByRole("button", { name: "預覽資料集" }).click();
    // Nearly the whole window, read-only.
    const dialog = page.getByRole("dialog", { name: "資料集預覽" });
    const frame = await boxOf(dialog);
    expect(frame.width).toBeGreaterThan(DESKTOP.width * 0.85);
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    const json = page.getByTestId("dataset-preview-json");
    // The record's JSON: the id line, then the long text.
    const whole = `{\n  "id": "long",\n  "text": "${text}"\n}`;
    await expect(page.getByRole("button", { name: "載入更多" })).toBeVisible();
    const shown = () => json.evaluate((element) => element.textContent.length);
    expect(await shown()).toBeLessThan(whole.length);

    // Scrolling near the end asks for the next page until none is left.
    await expect
      .poll(
        async () => {
          await json.evaluate((element) => {
            element.scrollTop = element.scrollHeight;
          });
          return shown();
        },
        { timeout: 60_000 },
      )
      .toBe(whole.length);
    expect(await json.evaluate((element) => element.textContent.endsWith('x"\n}'))).toBe(true);
    await expect(page.getByRole("button", { name: "載入更多" })).toHaveCount(0);
  });
});

test.describe("頁首與頁首說明", () => {
  test("1470: the header above the steps, no message on arrival, then only the first one", async ({
    page,
  }) => {
    await arrive(page);
    const title = await boxOf(page.getByRole("heading", { level: 1, name: "新增任務" }));
    const progress = await boxOf(steps(page));
    expect(title.y).toBeLessThan(progress.y);
    await expect(banner(page)).toHaveText("");
    await expect(page.getByRole("note")).toHaveCount(0);

    await upload(page, datasetUpload("oneRecord"));
    await expect(banner(page)).toHaveText("請先選擇輸入類型");
    await page.getByRole("radio", { name: "單一項目" }).click();

    await expect(banner(page)).toHaveText("資料集至少要 2 筆資料，目前只有 1 筆");
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    expect((await boxOf(banner(page))).y).toBeLessThan(progress.y);
  });

  test("390: stacked header, and one sentence within the content width", async ({ page }) => {
    await arrive(page, PHONE);
    const title = await boxOf(page.getByRole("heading", { level: 1, name: "新增任務" }));
    const subtitle = await boxOf(page.getByText("依序完成五個步驟以建立標記任務"));
    expect(subtitle.y).toBeGreaterThan(title.y);
    expect(Math.abs(subtitle.x - title.x)).toBeLessThan(2);

    await upload(page, datasetUpload("oneRecord"));

    await expect(banner(page)).toHaveText("請先選擇輸入類型");
    const box = await boxOf(banner(page));
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    await expectNoSideScroll(page);
  });
});

test.describe("欄位預覽表格", () => {
  for (const [label, viewport] of [
    ["390", PHONE],
    ["1470", DESKTOP],
  ] as const) {
    test(`${label}: every role select keeps the prototype's 120 px and shows its whole option`, async ({
      page,
    }) => {
      await arrive(page, viewport);
      // Four short columns: the narrow screen once squeezed their selects to about 41 px.
      const records = [1, 2, 3].map((n) => ({
        id: `r${String(n)}`,
        text: `第 ${String(n)} 筆`,
        label: `L${String(n)}`,
        meta: { k: n },
      }));
      await upload(page, {
        name: "four.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(records)),
      });

      const selects = page.getByRole("combobox", { name: /^角色：/ });
      await expect(selects.first()).toBeVisible();
      for (const select of await selects.all()) {
        const { width, cut } = await select.evaluate((element) => ({
          width: element.getBoundingClientRect().width,
          cut: element.scrollWidth > element.clientWidth,
        }));
        expect(width).toBeGreaterThanOrEqual(120);
        expect(cut).toBe(false);
      }
      await expect(selects.first()).toHaveValue("unused");
      await expectNoSideScroll(page);
    });
  }
});

test.describe("進度指示", () => {
  test("1470: five steps in a row above the card; then done and current on the label settings", async ({
    page,
  }) => {
    await arrive(page);
    const card = await boxOf(page.getByRole("heading", { level: 2, name: "基本資料" }));
    const boxes = await Promise.all((await stepItems(page).all()).map(boxOf));
    expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(1);
    expect(boxes.every((box) => box.y < card.y)).toBe(true);
    await expect(stepItems(page).nth(0)).toHaveAttribute("data-state", "current");
    for (const index of [1, 2, 3, 4]) {
      await expect(stepItems(page).nth(index)).toHaveAttribute("data-state", "upcoming");
    }

    await fillStepOne(page, datasetUpload("twoRecords"));
    await action(page, "下一步").click();

    await expect(stepItems(page).nth(0)).toHaveAttribute("data-state", "done");
    await expect(stepItems(page).nth(0).locator("svg")).toHaveCount(1);
    await expect(stepItems(page).nth(1)).toHaveAttribute("data-state", "current");
  });

  test("390: only the circles and lines, on one line, no step names", async ({ page }) => {
    await arrive(page, PHONE);

    const boxes = await Promise.all((await stepItems(page).all()).map(boxOf));
    expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(1);
    for (const name of ["基本資料", "欄位分類", "標記設定檔", "啟動設定", "標記說明"]) {
      const label = steps(page).getByText(name, { exact: true });
      expect((await boxOf(label)).width).toBeLessThanOrEqual(1);
    }
  });
});

test.describe("任務名稱", () => {
  test("1470: a red asterisk, the full card width, the count, cut at 100, no red when empty", async ({
    page,
  }) => {
    await arrive(page);
    const label = page.locator("label").filter({ hasText: "任務名稱" });
    await expect(label.locator(".text-error")).toHaveText("*");
    const field = await boxOf(nameField(page));
    const card = await boxOf(page.getByRole("heading", { level: 2, name: "基本資料" }));
    expect(Math.abs(field.width - card.width)).toBeLessThan(2);
    const count = page.getByText("0 / 100");
    const countBox = await boxOf(count);
    expect(countBox.y).toBeGreaterThan(field.y + field.height - 1);
    expect(Math.abs(countBox.x + countBox.width - (field.x + field.width))).toBeLessThan(2);

    await nameField(page).fill("字".repeat(101));
    await expect(nameField(page)).toHaveValue("字".repeat(100));
    await expect(page.getByText("100 / 100")).toBeVisible();
    await nameField(page).fill("");

    await expect(nameField(page)).not.toHaveAttribute("aria-invalid", "true");
    await expect(banner(page)).toHaveText("");
  });

  test("390: the field fills the card and the count stays right", async ({ page }) => {
    await arrive(page, PHONE);

    const field = await boxOf(nameField(page));
    const card = await boxOf(page.getByRole("heading", { level: 2, name: "基本資料" }));
    expect(Math.abs(field.width - card.width)).toBeLessThan(2);
    const count = await boxOf(page.getByText("0 / 100"));
    expect(Math.abs(count.x + count.width - (field.x + field.width))).toBeLessThan(2);
  });
});

test.describe("上傳與檔案列", () => {
  test("1470: the zone above the rows, each row icon-name-size-preview-remove, a click opens the preview", async ({
    page,
  }) => {
    await arrive(page);

    await fileInput(page).setInputFiles([
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") },
      datasetUpload("array"),
    ]);

    await expect(fileRows(page)).toHaveAttribute("data-status", "ready");
    await expect(rejections(page)).toHaveCount(1);
    const zone = await boxOf(dropZone(page));
    const row = fileRows(page);
    const rowBox = await boxOf(row);
    expect(zone.y + zone.height).toBeLessThanOrEqual(rowBox.y);
    const name = await boxOf(row.getByText("array.json"));
    const preview = await boxOf(row.getByRole("button", { name: "預覽資料集" }));
    const remove = await boxOf(row.getByRole("button", { name: "移除檔案" }));
    expect(name.x).toBeLessThan(preview.x);
    expect(preview.x).toBeLessThan(remove.x);
    expect(rowBox.x + rowBox.width - (remove.x + remove.width)).toBeLessThan(24);

    await row.getByText("array.json").click();

    await expect(page.getByRole("dialog", { name: "資料集預覽" })).toBeVisible();
  });

  test("390: a long name is cut, the buttons stay on its line at the right, the zone is full width", async ({
    page,
  }) => {
    await arrive(page, PHONE);

    await upload(page, datasetUpload("array", `${"很長的檔名".repeat(10)}.json`));

    const row = fileRows(page);
    const rowBox = await boxOf(row);
    const name = row.locator("[title$='.json']");
    expect(await name.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    const preview = await boxOf(row.getByRole("button", { name: "預覽資料集" }));
    const remove = await boxOf(row.getByRole("button", { name: "移除檔案" }));
    expect(Math.abs(preview.y - remove.y)).toBeLessThan(2);
    expect(remove.x + remove.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
    const zone = await boxOf(dropZone(page));
    const card = await boxOf(page.getByRole("heading", { level: 2, name: "基本資料" }));
    expect(Math.abs(zone.width - card.width)).toBeLessThan(2);
  });
});

test.describe("欄位預覽（表格之上）", () => {
  test("1470: appears by itself; the source select with two candidates and the list title above the table", async ({
    page,
  }) => {
    await arrive(page);

    await upload(page, datasetUpload("nestedTwoSources"));

    await expect(page.getByText("欄位預覽・指定欄位角色")).toBeVisible();
    const source = page.getByRole("combobox", { name: "資料列來源" });
    await expect(source).toBeEnabled();
    await expect(page.getByText("偵測到 2 個候選陣列")).toBeVisible();
    const title = await boxOf(page.getByTestId("list-title-field-select"));
    const sourceBox = await boxOf(source);
    const table = await boxOf(page.getByRole("table"));
    expect(sourceBox.y).toBeLessThan(title.y);
    expect(title.y + title.height).toBeLessThanOrEqual(table.y);

    await page.getByRole("button", { name: "移除檔案" }).click();
    await upload(page, datasetUpload("array"));
    await expect(page.getByRole("combobox", { name: "資料列來源" })).toBeDisabled();
  });

  test("390: the labels and selects wrap within the box; the list title stays above the table", async ({
    page,
  }) => {
    await arrive(page, PHONE);

    await upload(page, datasetUpload("nestedTwoSources"));

    const title = await boxOf(page.getByTestId("list-title-field-select"));
    const table = await boxOf(page.getByRole("table"));
    expect(title.y + title.height).toBeLessThanOrEqual(table.y);
    expect(title.x + title.width).toBeLessThanOrEqual(PHONE.width);
    await expectNoSideScroll(page);
  });
});

test.describe("欄位預覽表格", () => {
  test("1470: two rows; header key, badge, role and feedback; text is Input, gold_label not used", async ({
    page,
  }) => {
    await arrive(page);

    await upload(page, datasetUpload("cues"));

    const table = page.getByRole("table");
    await expect(table.locator("tbody tr")).toHaveCount(2);
    const header = table.getByRole("columnheader").filter({ hasText: "text" }).first();
    const key = await boxOf(header.getByText("text", { exact: true }));
    const badge = await boxOf(header.locator("[data-slot='badge']"));
    const select = await boxOf(roleOf(page, "text"));
    const feedback = await boxOf(header.getByTestId("field-role-feedback"));
    expect(key.y).toBeLessThan(select.y);
    expect(badge.y).toBeLessThan(select.y);
    expect(select.y).toBeLessThan(feedback.y);
    await expect(roleOf(page, "text")).toHaveValue("input");
    await expect(roleOf(page, "gold_label")).toHaveValue("unused");
    const unusedCell = table.locator("tbody tr").first().locator("td").nth(2);
    const inputCell = table.locator("tbody tr").first().locator("td").nth(0);
    const colours = await Promise.all(
      [unusedCell, inputCell].map((cell) =>
        cell.evaluate((element) => getComputedStyle(element).color),
      ),
    );
    expect(colours[0]).not.toBe(colours[1]);
    await expectNoSideScroll(page);
  });

  test("390: the table scrolls in its container with the keyboard; the page does not", async ({
    page,
  }) => {
    await arrive(page, PHONE);
    await upload(page, datasetUpload("cues"));
    const region = page.getByRole("region", { name: "欄位預覽・指定欄位角色" }).last();

    await region.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");

    await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    await expectNoSideScroll(page);
  });
});

test.describe("表格之下", () => {
  test("1470: the count line, the labeling list preview of 3, then the dialogue section", async ({
    page,
  }) => {
    await arrive(page);
    await upload(page, datasetUpload("dialogue"));
    await page.getByRole("radio", { name: "單一項目" }).click();
    await roleOf(page, "turns").selectOption("input");
    await roleOf(page, "id").selectOption("input");

    const count = await boxOf(page.getByTestId("input-count-error"));
    const preview = page.getByTestId("list-title-preview");
    const dialogue = page.getByTestId("dialogue-fields-block");
    const table = await boxOf(page.getByRole("table"));
    expect(table.y + table.height).toBeLessThanOrEqual(count.y);
    expect(count.y).toBeLessThan((await boxOf(preview)).y);
    expect((await boxOf(preview)).y).toBeLessThan((await boxOf(dialogue)).y);
    await expect(preview.getByTestId("list-title-preview-item")).toHaveCount(3);

    await roleOf(page, "id").selectOption("unused");
    const toggle = dialogue.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" });
    await expect(toggle).toBeChecked();
    await expect(dialogue.getByRole("combobox", { name: "文字欄位" })).toHaveValue("text");
    await expect(dialogue.getByRole("combobox", { name: "發言者欄位" })).toHaveValue("speaker");
    await expect(dialogue.getByRole("combobox", { name: "回覆對象欄位" })).toHaveValue("");

    await toggle.uncheck();

    for (const select of await dialogue.getByRole("combobox").all())
      await expect(select).toBeDisabled();
  });

  test("390: both boxes stacked below the table, each dialogue select on its own line", async ({
    page,
  }) => {
    await arrive(page, PHONE);
    await upload(page, datasetUpload("dialogue"));
    await roleOf(page, "turns").selectOption("input");

    const table = await boxOf(page.getByRole("table"));
    const preview = await boxOf(page.getByTestId("list-title-preview"));
    const dialogue = page.getByTestId("dialogue-fields-block");
    expect(table.y + table.height).toBeLessThanOrEqual(preview.y);
    expect(preview.y + preview.height).toBeLessThanOrEqual((await boxOf(dialogue)).y);
    const selects = await Promise.all((await dialogue.getByRole("combobox").all()).map(boxOf));
    expect(new Set(selects.map((box) => Math.round(box.y))).size).toBe(selects.length);
  });
});

test.describe("三組選擇", () => {
  test("1470: three titled boxes, plain names, the prompt, grouped outputs, nothing hidden by 項目對", async ({
    page,
  }) => {
    await arrive(page);

    await expect(page.getByText("任務類型")).toHaveCount(0);
    await expect(page.getByText("大分類（可多選）")).toBeVisible();
    await expect(page.getByText("輸入類型（單選）")).toBeVisible();
    await expect(page.getByText("輸出類型", { exact: true })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "分類", exact: true })).toBeVisible();
    await expect(page.getByText(/Classification|（Classification）/)).toHaveCount(0);
    await expect(page.getByText("請先選擇大分類")).toBeVisible();

    await page.getByRole("checkbox", { name: "分類" }).click();
    await page.getByRole("checkbox", { name: "序列" }).click();
    await expect(page.getByTestId("output-type-subtitle")).toHaveText(["分類", "序列"]);
    await page.getByRole("checkbox", { name: "生成" }).click();
    await page.getByRole("radio", { name: "項目對" }).click();

    await expect(page.getByRole("checkbox", { name: "序列標註" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "自由文字" })).toBeVisible();
  });

  test("390: stacked full-width boxes whose chips wrap without side scrolling", async ({
    page,
  }) => {
    await arrive(page, PHONE);

    for (const name of ["分類", "回歸", "序列", "生成"]) {
      await page.getByRole("checkbox", { name }).click();
    }

    const card = await boxOf(page.getByRole("heading", { level: 2, name: "基本資料" }));
    const category = await boxOf(page.getByRole("group", { name: "大分類（可多選）" }));
    expect(category.x + category.width).toBeLessThanOrEqual(card.x + card.width);
    await expectNoSideScroll(page);
  });
});

test.describe("操作列", () => {
  test("1470: Cancel left, Next right; a disabled Next ignores Enter; the classification adds Back", async ({
    page,
  }) => {
    await arrive(page);
    await expect(action(page, "上一步")).toHaveCount(0);
    const cancel = await boxOf(action(page, "取消"));
    const next = await boxOf(action(page, "下一步"));
    expect(cancel.x).toBeLessThan(next.x);
    await expect(action(page, "下一步")).toBeDisabled();
    await action(page, "取消").focus();
    await page.keyboard.press("Tab");
    await expect(action(page, "下一步")).not.toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 2, name: "基本資料" })).toBeVisible();

    await fillStepOne(page, datasetUpload("twoRecords"));
    await action(page, "下一步").click();

    const back = await boxOf(action(page, "上一步"));
    expect(back.x).toBeLessThan((await boxOf(action(page, "下一步"))).x);
    await expect(action(page, "下一步")).toBeDisabled();
    await completeClassification(page);
    await action(page, "下一步").click();
    await expect(action(page, "下一步")).toBeEnabled();
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeFocused();
    await expect(action(page, "下一步")).toBeDisabled();
  });

  test("390: Cancel stays left and the buttons stay inside the bar", async ({ page }) => {
    await arrive(page, PHONE);
    await fillStepOne(page, datasetUpload("twoRecords"));
    await action(page, "下一步").click();

    const cancel = await boxOf(action(page, "取消"));
    const back = await boxOf(action(page, "上一步"));
    const next = await boxOf(action(page, "下一步"));
    expect(cancel.x).toBeLessThan(back.x);
    expect(next.x + next.width).toBeLessThanOrEqual(PHONE.width);
    await expectNoSideScroll(page);
  });
});

test.describe("啟動設定", () => {
  test("1470: the label settings pass on the defaults; the card, its count held at 0 for two records, and Back returns to them", async ({
    page,
  }) => {
    await arrive(page);
    await fillStepOne(page, datasetUpload("twoRecords"));
    await toLabelConfig(page);
    await action(page, "下一步").click();

    const title = page.getByRole("heading", { level: 2, name: "啟動設定" });
    await expect(title).toBeFocused();
    await expect(page.getByText("完成任務建立後，再邀請標記員與審核員加入任務。")).toBeVisible();
    await expect(page.getByRole("spinbutton", { name: "每回合抽樣筆數" })).toHaveValue("0");
    await expect(page.getByRole("switch", { name: "資料隔離" })).toBeChecked();
    await expect(stepItems(page).nth(3)).toHaveAttribute("aria-current", "step");
    await expect(action(page, "下一步")).toBeDisabled();
    await action(page, "上一步").click();

    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
    await action(page, "上一步").click();
    await action(page, "上一步").click();
    await expect(nameField(page)).toHaveValue("情感分類");
    await expect(fileRows(page)).toHaveCount(1);
  });

  test("390: the card below the steps, and Back can be pressed", async ({ page }) => {
    await arrive(page, PHONE);
    await fillStepOne(page, datasetUpload("twoRecords"));
    await toLabelConfig(page);
    await action(page, "下一步").click();

    const title = await boxOf(page.getByRole("heading", { level: 2, name: "啟動設定" }));
    expect((await boxOf(steps(page))).y).toBeLessThan(title.y);
    await expectNoSideScroll(page);
    await action(page, "上一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeVisible();
  });
});

test.describe("預覽視窗", () => {
  test("1470: about 1280 wide and centred, title and close at both ends, wrapped JSON, closes outside", async ({
    page,
  }) => {
    await arrive(page);
    await upload(page, datasetUpload("longTitle"));

    await page.getByRole("button", { name: "預覽資料集" }).click();

    const dialog = page.getByRole("dialog", { name: "資料集預覽" });
    const box = await boxOf(dialog);
    expect(Math.abs(box.width - 1280)).toBeLessThan(2);
    expect(Math.abs(box.x + box.width / 2 - DESKTOP.width / 2)).toBeLessThan(2);
    const title = await boxOf(dialog.getByRole("heading", { name: "資料集預覽" }));
    const close = await boxOf(dialog.getByRole("button", { name: "關閉" }));
    expect(close.x).toBeGreaterThan(title.x + title.width);
    const json = page.getByTestId("dataset-preview-json");
    expect(await json.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.mouse.click(5, DESKTOP.height - 5);
    await expect(dialog).toHaveCount(0);
  });

  test("390: nearly the full width, its content scrolling inside", async ({ page }) => {
    await arrive(page, PHONE);
    await upload(page, datasetUpload("array"));

    await page.getByRole("button", { name: "預覽資料集" }).click();

    const box = await boxOf(page.getByRole("dialog", { name: "資料集預覽" }));
    expect(box.width).toBeGreaterThan(PHONE.width * 0.9);
    expect(box.height).toBeLessThanOrEqual(PHONE.height * 0.88 + 1);
    const json = page.getByTestId("dataset-preview-json");
    await expect(json).toHaveCSS("overflow-y", "auto");
  });
});

test.describe("點取消→確認", () => {
  test("1470: Cancel asks; Keep editing stays with focus back; Leave lands on the list without the tab", async ({
    page,
  }) => {
    await arrive(page);
    await nameField(page).fill("情感分類");

    await action(page, "取消").click();
    const dialog = page.getByRole("dialog", { name: "離開此頁面？" });
    await expect(dialog.getByRole("button", { name: "繼續編輯" })).toBeFocused();
    const keep = await boxOf(dialog.getByRole("button", { name: "繼續編輯" }));
    const leave = await boxOf(dialog.getByRole("button", { name: "離開" }));
    expect(leave.x).toBeGreaterThan(keep.x);
    await expect(dialog.getByRole("button", { name: "離開" })).toHaveAttribute(
      "data-variant",
      "destructive",
    );
    await dialog.getByRole("button", { name: "繼續編輯" }).click();
    await expect(action(page, "取消")).toBeFocused();
    await expect(nameField(page)).toHaveValue("情感分類");

    await action(page, "取消").click();
    await page.getByRole("button", { name: "離開" }).click();

    await expect(page).toHaveURL(pathIs(LIST_PATH));
    await expect(page.getByRole("tab", { name: "新增任務" })).toHaveCount(0);
  });

  test("1470: Cancel with nothing changed goes straight to the list", async ({ page }) => {
    await arrive(page);

    await action(page, "取消").click();

    await expect(page).toHaveURL(pathIs(LIST_PATH));
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("390: Cancel on the left; the dialog fits with both buttons in view", async ({ page }) => {
    await arrive(page, PHONE);
    await nameField(page).fill("情感分類");
    const cancel = await boxOf(action(page, "取消"));
    expect(cancel.x).toBeLessThan(PHONE.width / 2);

    await action(page, "取消").click();

    const dialog = page.getByRole("dialog", { name: "離開此頁面？" });
    const box = await boxOf(dialog);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    await expect(dialog.getByRole("button", { name: "繼續編輯" })).toBeInViewport();
    await expect(dialog.getByRole("button", { name: "離開" })).toBeInViewport();
  });
});

test.describe("整頁骨架與載入失敗", () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  for (const viewport of [DESKTOP, PHONE]) {
    test(`${String(viewport.width)}: the skeleton without steps or actions, then the retry panel`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await signIn(page, member());
      const gate = { open: (): void => undefined };
      const held = new Promise<void>((resolve) => {
        gate.open = resolve;
      });
      await page.route("**/api/v1/task-creation-options", async (route) => {
        await held;
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            code: "DATABASE_UNAVAILABLE",
            message: "unavailable",
            data: null,
            timestamp: "2026-12-12T08:00:00.000Z",
            traceId: "0e1f2a3b-4c5d-4e6f-8a7b-8c9d0e1f2a3b",
            errors: null,
          }),
        });
      });

      await page.goto(NEW_PATH);

      const skeleton = page.getByTestId("task-new-skeleton");
      await expect(skeleton).toBeVisible();
      await expect(steps(page)).toHaveCount(0);
      await expect(action(page, "下一步")).toHaveCount(0);
      const card = await boxOf(skeleton.locator("[data-slot='card']"));
      const content = await boxOf(page.getByRole("tabpanel"));
      expect(card.width).toBeGreaterThan(content.width * 0.8);
      gate.open();

      await expect(page.getByText("新增任務載入失敗")).toBeVisible();
      await expect(nameField(page)).toHaveCount(0);
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await page.getByRole("button", { name: "重試" }).click();
      await expect(nameField(page)).toBeVisible();
    });
  }
});
