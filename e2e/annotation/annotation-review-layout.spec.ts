/**
 * The review of a unit at every width, in a real browser with a real back end
 * (annotation-review-unit task 9.4; spec 04-02 §三向決策, §修正與無法裁決要附理由;
 * ui-design §響應式與 a11y): the three buttons, the two groups of the card of
 * two output types, and that all of it can be done. Every place is measured.
 */
import type { Locator, Page } from "@playwright/test";

import { OUTPUTS, type OutputSetting } from "../shared/annotation-answering.ts";
import { DESKTOP, PHONE, TABLET } from "../shared/annotation-list-page.ts";
import {
  LANGUAGES,
  decisionButton,
  decisionGroup,
  expectDecision,
  expectUnit,
  openUnit,
  reviewCards,
  reviewTask,
  savedDecisions,
  unitAt,
  unitCrumb,
} from "../shared/annotation-review.ts";
import { answersTo, withBypass } from "../shared/annotation-submission.ts";
import { nextButton } from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member } from "../shared/task-list-page.ts";

test.describe.configure({ timeout: 60_000 });

const WIDTHS = [
  ["375", PHONE],
  ["768", TABLET],
  ["1440", DESKTOP],
] as const;
const NAMES = {
  "zh-TW": { entity: "實體辨識", relation: "關係識別" },
  en: { entity: "Entity Recognition", relation: "Relation Identification" },
} as const;
const DECISIONS = ["approve", "modify", "bypass"] as const;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("審核版面負責人"));
});

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

/** Where parts are on the screen, all read at the same moment. */
async function boxesOf(parts: readonly Locator[]): Promise<Box[]> {
  const handles = await Promise.all(parts.map((part) => part.elementHandle()));
  return parts[0]!.page().evaluate(
    (elements) =>
      elements.map((element) => {
        if (element === null) throw new Error("it is not drawn");
        const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
        return { x, y, width, height, right, bottom };
      }),
    handles,
  );
}

/** Expects the page to have no sideways scrollbar. */
async function expectNoSideScroll(page: Page): Promise<void> {
  const over = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(over).toBeLessThanOrEqual(0);
}

/**
 * Expects the three buttons of a group on one line and as wide as the row, each
 * as high as the others and high enough, with its words whole inside it.
 * Up to a window of 768 the column is narrow: they are higher and the icon is above the words.
 */
async function measureThree(group: Locator): Promise<void> {
  const buttons = DECISIONS.map((each) => group.getByTestId(`ws-decision-${each}`));
  const row = group.locator("xpath=ancestor::*[@data-testid='ws-decision-row']");
  const [line, whole, ...three] = await boxesOf([group, row, ...buttons]);
  const [first, second, third] = three;
  expect(Math.abs(line!.width - whole!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(first!.x - line!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(third!.right - line!.right)).toBeLessThanOrEqual(1);
  expect(first!.right).toBeLessThan(second!.x);
  expect(second!.right).toBeLessThan(third!.x);
  const isNarrow = group.page().viewportSize()!.width <= TABLET.width;
  for (const box of three) {
    expect(Math.abs(box.y - first!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.height - first!.height)).toBeLessThanOrEqual(1);
    expect(box.height).toBeGreaterThanOrEqual(isNarrow ? 72 : 44);
  }
  for (const button of buttons) {
    if (isNarrow) {
      const [icon, text] = await boxesOf([button.locator("svg"), button.locator("span")]);
      expect(icon!.bottom).toBeLessThanOrEqual(text!.y);
    }
    const words = await button.evaluate((element) => {
      const range = document.createRange();
      const text = element.querySelector("span")!;
      range.selectNodeContents(text);
      const inner = range.getBoundingClientRect();
      const outer = element.getBoundingClientRect();
      return {
        text: text.textContent,
        lines: Math.round(inner.height / Number.parseFloat(getComputedStyle(text).lineHeight)),
        isInside:
          inner.left >= outer.left &&
          inner.right <= outer.right &&
          inner.top >= outer.top &&
          inner.bottom <= outer.bottom,
      };
    });
    expect(words.isInside, `「${words.text}」 is inside its button`).toBe(true);
    expect(words.lines, `「${words.text}」`).toBeLessThanOrEqual(2);
  }
}

/** {@link measureThree}, once the page has settled in a window of another size. */
async function expectThree(group: Locator): Promise<void> {
  await expect(() => measureThree(group)).toPass({ timeout: 5_000 });
}

/** The usual labels, or five, so that with 「無法判定」 there are three or six. */
function labels(count: 2 | 5): OutputSetting {
  const label_options = Array.from({ length: count }, (_, index) => ({
    name: index === 0 ? "neutral" : `label-${String(index)}`,
    color: "#10B981",
  }));
  return { type: OUTPUTS.singleLabel.type, config: { label_options, allow_bypass: true } };
}

test("[04-02-S202] 決策列與答案值分區: apart from the answer, across the row, and not smaller than three labels", async ({
  browser,
  page: leader,
}) => {
  const heights = new Map<string, number>();
  for (const count of [2, 5] as const) {
    const { page, task, units } = await reviewTask(browser, leader, {
      name: `標籤 ${String(count)}`,
      outputs: [labels(count)],
    });
    for (const [width, size] of WIDTHS) {
      await test.step(`${String(count + 1)} labels at ${width}`, async () => {
        await page.setViewportSize(size);
        await openUnit(page, task.id, unitAt(units, 1));
        const group = decisionGroup(page, "單一標籤");
        await expectThree(group);

        const answer = page.getByTestId("ws-correction");
        const bypass = answer.getByRole("button", { name: "無法判定 (Bypass)" });
        await expect(bypass).toBeVisible();
        await expect(page.getByTestId("ws-decision-row").getByText("無法判定")).toHaveCount(0);
        const buttons = DECISIONS.map((each) => decisionButton(page, "單一標籤", each));
        const three = await boxesOf(buttons);
        if (count === 5) {
          expect(three[0]!.height).toBe(heights.get(width));
          return;
        }
        heights.set(width, three[0]!.height);
        const options = await boxesOf(
          await answer.getByRole("button", { name: /^(neutral|label-1)$/ }).all(),
        );
        expect(options).toHaveLength(2);
        const areaOf = (boxes: readonly Box[]) =>
          boxes.reduce((sum, box) => sum + box.width * box.height, 0);
        const labelArea = areaOf([...options, ...(await boxesOf([bypass]))]);
        expect(areaOf(three)).toBeGreaterThanOrEqual(labelArea);
      });
    }
    await page.context().close();
  }
});

test("很長的無法判定理由在框裡捲: at every width, in both languages, with the keyboard too", async ({
  browser,
  page: leader,
}) => {
  const { type } = OUTPUTS.singleLabel;
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "很長的理由",
    outputs: [OUTPUTS.singleLabel],
    answers: () => withBypass(answersTo([OUTPUTS.singleLabel]), type, "這一句看不出來".repeat(63)),
  });
  await openUnit(page, task.id, unitAt(units, 1));
  for (const language of LANGUAGES) {
    if (language === "en") await switchLanguage(page, language);
    for (const [width, size] of WIDTHS) {
      await test.step(`${language} at ${width}`, async () => {
        await page.setViewportSize(size);
        const reason = page.getByTestId("ws-original-reason");
        await expect
          .poll(async () => (await reason.boundingBox())?.height)
          .toBeLessThanOrEqual(161);
        await expect(reason).toHaveAccessibleName(/標記員原答案|original answer/);
        await reason.evaluate((box) => {
          box.scrollTop = 0;
        });
        await reason.focus();
        await page.keyboard.press("End");
        await expect
          .poll(() => reason.evaluate((b) => b.scrollHeight - b.clientHeight - b.scrollTop))
          .toBeLessThanOrEqual(1);
        expect(await reason.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
        await expectNoSideScroll(page);
      });
    }
  }
});

test("[04-02-S213] 合併列各有一個理由欄: one group under the other, each with its own field", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "合併列",
    outputs: [OUTPUTS.entity, OUTPUTS.relation],
  });
  await openUnit(page, task.id, unitAt(units, 1));
  await decisionButton(page, NAMES["zh-TW"].entity, "modify").click();
  await decisionButton(page, NAMES["zh-TW"].relation, "modify").click();
  for (const language of LANGUAGES) {
    if (language === "en") await switchLanguage(page, language);
    // Between a phone's 375 and 430 the buttons go from words under the icon to words beside it.
    const phones = [390, 430].map((width) => [String(width), { width, height: 844 }] as const);
    for (const [width, size] of [...WIDTHS, ...phones]) {
      await test.step(`${language} at ${width}`, async () => {
        await page.setViewportSize(size);
        const groups = [
          decisionGroup(page, NAMES[language].entity),
          decisionGroup(page, NAMES[language].relation),
        ] as const;
        for (const group of groups) await expectThree(group);
        const reasons = page.getByTestId("ws-review-reason");
        await expect(reasons).toHaveCount(2);
        const boxes = await boxesOf([groups[0], reasons.nth(0), groups[1], reasons.nth(1)]);
        for (const [index, box] of boxes.entries()) {
          if (index > 0) expect(boxes[index - 1]!.bottom).toBeLessThanOrEqual(box.y);
        }
        await expect(page.getByTestId("ws-reason-visible")).toHaveCount(2);
        await expectNoSideScroll(page);
      });
    }
  }
});

test("三種寬度都審得完: decide, write a reason, look at the way and go on, also at 1024", async ({
  browser,
  page: leader,
}) => {
  const name = "名字很長很長很長很長很長很長很長的標記員小姐";
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "審得完",
    outputs: [OUTPUTS.entity, OUTPUTS.relation, OUTPUTS.singleLabel],
    items: 4,
    team: { names: [name, "王小明"] },
  });
  const sizes = [...WIDTHS, ["1024", { width: 1024, height: 768 }]] as const;
  for (const [index, [width, size]] of sizes.entries()) {
    await test.step(width, async () => {
      const unit = unitAt(units, index + 1);
      const after = unitAt(units, index + 2);
      await page.setViewportSize(size);
      await openUnit(page, task.id, unit);
      await expect(reviewCards(page)).toHaveCount(2);
      await expect(unitCrumb(page)).toContainText(unit.annotator.name!);
      await expectNoSideScroll(page);

      await page.getByTestId("ws-flow-trigger").click();
      const flow = page.getByRole("dialog");
      await expect(flow.locator("[aria-current=step]")).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Escape");
      await expect(flow).toHaveCount(0);
      await expect(page.getByTestId("ws-flow-trigger")).toBeFocused();

      await decisionButton(page, "實體辨識", "approve").click();
      await decisionButton(page, "關係識別", "bypass").click();
      await page.getByTestId("ws-review-reason").getByRole("textbox").fill("看不出來");
      await decisionButton(page, "單一標籤", "modify").click();
      await expectNoSideScroll(page);
      await nextButton(page).click();
      await expectUnit(page, after);
      await expectDecision(page, "實體辨識", null);
      await expect
        .poll(() => savedDecisions(page, task.id, unit.unitId))
        .toEqual({
          entity_recognition: "accept",
          relation_identification: "bypass",
          single_label: "modify",
        });
      await expectNoSideScroll(page);
    });
  }
});
