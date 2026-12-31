/**
 * Answers of many hundred thousand characters, which the page lays out in parts
 * (leader-rulings system-design §花多少): they are shown and copied as they were
 * written, and nothing moves under who works on the page meanwhile. Every text is
 * made up and says nothing about a ground truth (Hard Rule 6). Waits are web-first
 * assertions or expect.poll; there is no fixed sleep.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import { sendCorrected } from "../shared/annotation-arbitration.ts";
import { OUTPUTS, questions } from "../shared/annotation-answering.ts";
import { reviewTask, unitAddress, type ReviewedTask } from "../shared/annotation-review.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { openRulings, rulingChoice, rulingItems } from "../shared/leader-rulings.ts";
import { member } from "../shared/task-list-page.ts";

// Making a task's team triples it.
test.describe.configure({ timeout: 90_000 });

const TEXT = { ...OUTPUTS.freeText, config: { ...OUTPUTS.freeText.config, max_length: null } };
const PARAGRAPH = "這一段是測試用的回答，有逗號，也有句號。";
/** Every way a line may end, over and over, so that a text is cut at each of them. */
const ENDS = ["\n", "\r\n", "  \n", "\n\n", "\r\n\r\n", "\n\n\n"];
/** A text of about this many characters. */
function long(length: number, side: string): string {
  const rows = Array.from({ length: Math.ceil(length / 63) }, (_, row) => {
    const end = ENDS[row % ENDS.length] ?? "";
    return `${side}第 ${String(row)} 段 café：${PARAGRAPH.repeat(2)}${end}`;
  });
  return `${rows.join("")}${side}的最後一句話`;
}

/** A task in whose first unit the annotator wrote `text`, with her reviewer signed in. */
async function written(browser: Browser, leader: Page, text: string): Promise<ReviewedTask> {
  await signIn(leader, member("長答案負責人"));
  return reviewTask(browser, leader, {
    ...{ name: "很長的答案", outputs: [TEXT], submitting: 1, items: 1, records: questions(2) },
    team: { arbiter: false },
    answers: () => [{ outputType: TEXT.type, value: { text }, bypassed: false, bypassReason: "" }],
  });
}

/** The blocks of a text whose layout still waits. */
const waiting = (inside: Locator): Promise<number> =>
  inside.evaluate(
    (element) =>
      [...element.querySelectorAll("span")].filter(
        (part) => getComputedStyle(part).contentVisibility === "auto",
      ).length,
  );

for (const [name, tail] of [
  ["words at the end", ""],
  ["a break at the very end", "\r\n"],
] as const)
  test(`很長的原答案照寫的樣子顯示與複製: over every cut, however a line ends, with ${name}`, async ({
    browser,
    page: leader,
  }) => {
    const text = `${long(250_000, "標記員")}${tail}`;
    const { page, task, units } = await written(browser, leader, text);
    await page.goto(unitAddress(task.id, units[0]!));
    const box = page.getByTestId("ws-original-answer").locator("[data-part=value]");
    await expect(box).toBeVisible();
    await expect.poll(() => waiting(box)).toBe(0);

    const read = await box.evaluate((element, wanted) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      const copied = String(selection);
      // The same text in one piece: what the browser copies of it is the measure.
      const whole = element.cloneNode() as HTMLElement;
      whole.textContent = wanted;
      element.after(whole);
      range.selectNodeContents(whole);
      selection?.removeAllRanges();
      selection?.addRange(range);
      const heights = [element, whole].map((each) => each.scrollHeight);
      const inOnePiece = String(selection);
      whole.remove();
      return {
        blocks: element.querySelectorAll("span.block").length,
        isWritten: element.textContent === wanted,
        isCopied: copied === wanted.replace(/\r?\n$/, "") || copied === wanted,
        isLikeOnePiece: copied === inOnePiece,
        isAsHigh: heights[0] === heights[1],
      };
    }, text);
    expect(read.blocks).toBeGreaterThan(5);
    expect(read).toMatchObject({
      ...{ isWritten: true, isCopied: true, isLikeOnePiece: true, isAsHigh: true },
    });
  });

test("版面還在排的時候專案負責人可以動手: his place and his words stay, and the button's name ends whole", async ({
  browser,
  page: leader,
}) => {
  const text = long(1_200_000, "標記員");
  const { page: reviewer, task, units } = await written(browser, leader, text);
  const { unitId } = units[0]!;
  await sendCorrected(reviewer, task.id, unitId, {
    free_text: { text: long(1_200_000, "審核員") },
  });
  await openRulings(leader, task.id, unitId);
  const choice = rulingChoice(leader, 0, "annotator");
  const reason = rulingItems(leader).first().getByRole("textbox");
  await reason.focus();
  const placeOf = () =>
    reason.evaluate((box) => [window.scrollY, Math.round(box.getBoundingClientRect().top)]);
  const place = await placeOf();
  expect(await waiting(choice)).toBeGreaterThan(0);
  await leader.keyboard.type("邊排邊寫的理由");

  await expect.poll(() => waiting(choice)).toBe(0);
  await expect.poll(() => waiting(rulingChoice(leader, 0, "reviewer"))).toBe(0);
  await expect(reason).toBeFocused();
  await expect(reason).toHaveValue("邊排邊寫的理由");
  expect(await placeOf()).toEqual(place);

  // What Chromium itself gives a screen reader, and not what the page says of it.
  const session = await leader.context().newCDPSession(leader);
  const { nodes } = (await session.send("Accessibility.getFullAXTree")) as {
    nodes: { ignored: boolean; role?: { value?: string }; name?: { value?: string } }[];
  };
  const names = nodes.flatMap(({ ignored, role, name }) =>
    !ignored && role?.value === "StaticText" ? [name?.value ?? ""] : [],
  );
  for (const side of ["標記員", "審核員"])
    expect(names.some((name) => name.includes(`${side}的最後一句話`))).toBe(true);
  const spoken = names.join("");
  for (const row of [0, 5_000, 10_000]) expect(spoken).toContain(`標記員第 ${String(row)} 段`);
});
