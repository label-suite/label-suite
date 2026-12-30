/**
 * What only a real browser shows of the label selector and the scores in the
 * workspace (annotation-answering 10.2; spec 04-02 §多選階層標籤, §單一維度評分):
 * what the open selector covers, the four ways to close it, and how fast a
 * dragged slider is told. Real back end; waits are web-first assertions.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import {
  OUTPUTS,
  answeringTask,
  questions,
  type OutputSetting,
} from "../shared/annotation-answering.ts";
import { DESKTOP, PHONE, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  annotationCard,
  answerBlock,
  bypassTick,
  progressText,
  readOwnItems,
  slideTo,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { member } from "../shared/task-list-page.ts";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("作答控制項負責人"));
});

/** The first item of a task with `output` alone, open for an annotator. */
async function openAlone(browser: Browser, leaderPage: Page, output: OutputSetting): Promise<Page> {
  const { task, team } = await answeringTask(leaderPage, {
    name: "作答控制項",
    outputs: [output],
    records: questions(2),
  });
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  const [item] = await readOwnItems(page, { taskId: task.id });
  await page.goto(workspaceAddress({ taskId: task.id }, item!.datasetItemId));
  await expect(annotationCard(page)).toBeVisible();
  return page;
}

const trigger = (page: Page) => page.getByTestId("taxonomy-selector-trigger");
const panel = (page: Page) => page.getByRole("dialog", { name: /選擇階層標籤$/ });

/** What a press at five places of `target` would hit: itself, the panel or something else. */
function hits(target: Locator): Promise<string[]> {
  return target.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const open = document.querySelector("[role=dialog]");
    return [
      [0.5, 0.5],
      [0.1, 0.2],
      [0.9, 0.2],
      [0.1, 0.8],
      [0.9, 0.8],
    ].map(([x = 0, y = 0]) => {
      const hit = document.elementFromPoint(left + width * x, top + height * y);
      if (open?.contains(hit) === true) return "panel";
      return element.contains(hit) ? "itself" : "else";
    });
  });
}

test("[04-02-S83] 選擇器完整遮蓋後方: the panel lies whole over 無法判定, and nothing shows through", async ({
  browser,
  page,
}) => {
  const answering = await openAlone(browser, page, OUTPUTS.multiLabel);
  const tick = bypassTick(annotationCard(answering));
  await trigger(answering).scrollIntoViewIfNeeded();
  expect(new Set(await hits(tick))).toEqual(new Set(["itself"]));
  await trigger(answering).click();
  await expect(panel(answering)).toBeVisible();

  await expect.poll(() => hits(tick)).toEqual(Array(5).fill("panel"));
  const look = await panel(answering).evaluate((element) => {
    const { backgroundColor, opacity } = getComputedStyle(element);
    return { backgroundColor, opacity };
  });
  expect(look.opacity).toBe("1");
  // An opaque colour is written without a fourth number.
  expect(look.backgroundColor).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
});

// On a phone the panel opens upwards, over the question, so outside is above it.
const WAYS: readonly [string, (page: Page) => Promise<void>][] = [
  ["the close button", (page) => page.getByRole("button", { name: "關閉標籤選擇器" }).click()],
  ["Esc", (page) => page.keyboard.press("Escape")],
  ["the trigger again", (page) => trigger(page).click()],
  ["a press outside", (page) => progressText(page).click()],
];

test("[04-02-S84] 四種關閉途徑: each closes it at 1440 and at 375, and only then 無法判定 can be pressed", async ({
  browser,
  page,
}) => {
  const answering = await openAlone(browser, page, OUTPUTS.multiLabel);
  const tick = bypassTick(annotationCard(answering));
  for (const size of [DESKTOP, PHONE]) {
    await answering.setViewportSize(size);
    for (const [way, close] of WAYS) {
      await test.step(`${String(size.width)}: ${way}`, async () => {
        await trigger(answering).scrollIntoViewIfNeeded();
        await trigger(answering).click();
        await expect(panel(answering)).toBeVisible();

        await close(answering);
        await expect(panel(answering)).toBeHidden();

        await tick.click();
        await expect(tick).toHaveAttribute("aria-pressed", "true");
        await tick.click();
        await expect(tick).toHaveAttribute("aria-pressed", "false");
      });
    }
  }
});

/** How often the slider is dragged; the quickest drag is the one that is judged. */
const DRAGS = 5;

test("[04-02-S86] 評分三者同步: the label and the box follow a dragged slider within 100 ms", async ({
  browser,
  page,
}) => {
  const answering = await openAlone(browser, page, OUTPUTS.singleDimension);
  const block = answerBlock(answering, "單維度");
  const slider = block.getByRole("slider", { name: "score" });
  await slider.evaluate((element) => {
    if (!(element instanceof HTMLInputElement)) throw new Error("no slider");
    const label = element.parentElement?.querySelector("output");
    const box = element.closest("[data-testid=multi-dim-control]")?.querySelector("[type=number]");
    if (label == null || !(box instanceof HTMLInputElement)) throw new Error("no label or box");
    const steps: (number | null)[] = [];
    Object.assign(window, { steps });
    element.addEventListener("input", () => {
      const moved = performance.now();
      const step = steps.push(null) - 1;
      const look = () => {
        if (label.textContent === element.value && box.value === element.value)
          steps[step] = performance.now() - moved;
        else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
  });
  /** What each step of the last drag took, once both have followed every one of them. */
  const lagsOfDrag = async (): Promise<number[]> => {
    const steps = () =>
      answering.evaluate(() => [...(Reflect.get(window, "steps") as (number | null)[])]);
    await expect.poll(async () => (await steps()).length).toBeGreaterThan(0);
    await expect.poll(steps).not.toContain(null);
    return answering.evaluate(
      () => (Reflect.get(window, "steps") as (number | null)[]).splice(0) as number[],
    );
  };

  // A busy machine draws a frame late now and then, which says nothing of the product. A product
  // that lags does so in every drag, so there has to be one drag whose every step was in time.
  const slowest: number[] = [];
  for (let drag = 0; drag < DRAGS; drag += 1) {
    const [share, value] = drag % 2 === 0 ? ([1, "5"] as const) : ([0, "1"] as const);
    await slideTo(slider, share);

    await expect(slider).toHaveValue(value);
    await expect(block.getByRole("status")).toHaveText(value);
    await expect(block.getByRole("spinbutton")).toHaveValue(value);
    slowest.push(Math.max(...(await lagsOfDrag())));
  }
  expect(Math.min(...slowest), `the slowest step of each drag: ${slowest.join(", ")}`).toBeLessThan(
    100,
  );
});
