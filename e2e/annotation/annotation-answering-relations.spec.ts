/**
 * Building relations in the workspace (annotation-answering 10.4; spec 04-02
 * §關係識別, §整合模式), in a real browser against the real back end: in order,
 * without two of the same, with the keyboard alone, and what goes with a
 * deleted entity. Waits are web-first assertions; there is no fixed sleep.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import {
  OUTPUTS,
  PREFILLS,
  answeringTask,
  questions,
  type AnsweringTask,
} from "../shared/annotation-answering.ts";
import { DESKTOP, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  TRIPLE_STEPS,
  annotationCard,
  dragOver,
  keyOver,
  markRows,
  pressIn,
  readOwnItems,
  tripleRows,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member } from "../shared/task-list-page.ts";

/** The words of the two languages the journeys look for. */
const WORDS = {
  "zh-TW": {
    add: "新增",
    remove: "刪除",
    type: "類型",
    empty: ["E1：—", "Rel：—", "E2：—"],
    duplicate: "這一筆已經在清單裡",
    cascade: (count: number) => `已一併刪除用到它的 ${String(count)} 筆三元組`,
  },
  en: {
    add: "Add",
    remove: "Del",
    type: "type",
    empty: ["E1: —", "Rel: —", "E2: —"],
    duplicate: "This triple is already in the list",
    cascade: (count: number) => `Triples deleted because they used it: ${String(count)}`,
  },
} as const;
type Language = keyof typeof WORDS;

/** The places of 「台積電」, 「董事長」 and 「魏哲家」 in the sentence. */
const PLACES = { company: [1, 4], role: [4, 7], person: [7, 10] } as const;
const ENDS = [PLACES.company, PLACES.role, PLACES.person] as const;
const ROW = /台積電.*\(1,4\).*董事長.*\(4,7\).*魏哲家.*\(7,10\)/;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("關係負責人"));
});

/** Makes the task and opens its first item as an annotator. */
async function openTask(
  browser: Browser,
  leaderPage: Page,
  task: Pick<AnsweringTask, "outputs" | "records" | "outputColumns">,
): Promise<Page> {
  const { task: made, team } = await answeringTask(leaderPage, { name: "關係", ...task });
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  const [item] = await readOwnItems(page, { taskId: made.id });
  await page.goto(workspaceAddress({ taskId: made.id }, item!.datasetItemId));
  await expect(annotationCard(page)).toBeVisible();
  return page;
}

/** Starts the item over in a language: the answers live on the page only. */
async function startOver(page: Page, language: Language): Promise<void> {
  if (language === "en") await switchLanguage(page, "en");
  await page.reload();
  await expect(annotationCard(page)).toBeVisible();
}

/** The text to select in; the only text box of the card, also where there are relations alone. */
function sourceText(card: Locator): Locator {
  return card.getByRole("textbox");
}

/** Fills the three slots in order with the mouse, and leaves 「新增」 to the journey. */
async function fill(card: Locator, places: readonly (readonly [number, number])[] = ENDS) {
  for (const [index, [start, end]] of places.entries()) {
    await dragOver(sourceText(card), start, end);
    await pressIn(card, TRIPLE_STEPS[index]!);
  }
}

/** Gives the triple at `index` a type out of its menu. */
async function giveType(card: Locator, index: number, language: Language, type: string) {
  await pressIn(tripleRows(card).nth(index), WORDS[language].type);
  const menu = card.page().getByRole("dialog", { name: WORDS[language].type, exact: true });
  await menu.getByRole("button", { name: type, exact: true }).click();
  await card.page().keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
}

/** Presses Tab until `target` has the focus, as somebody without a mouse does. */
async function tabTo(target: Locator): Promise<void> {
  const page = target.page();
  for (let presses = 0; presses < 40; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

test("[04-02-S107] 循序建構器的順序: in order, never twice, not twice by a type, and with the keyboard alone, in both languages", async ({
  browser,
  page: leaderPage,
}) => {
  test.slow();
  // The entities come with the prefilled triple, which is deleted first: the list is empty then.
  const page = await openTask(browser, leaderPage, {
    outputs: [OUTPUTS.relation],
    outputColumns: ["known"],
    records: questions(2, () => ({ known: PREFILLS.triples })),
  });
  const card = annotationCard(page);
  const rows = tripleRows(card);

  for (const language of ["zh-TW", "en"] as const) {
    const words = WORDS[language];
    const step = (name: string) => card.getByRole("button", { name, exact: true });
    const said = card.getByText(words.duplicate, { exact: true });
    const slots = card.getByText(/^(E1|Rel|E2)[：:] ?—$/);

    await test.step(`(1) in order, ${language}`, async () => {
      await startOver(page, language);
      await pressIn(rows, words.remove);
      await expect(rows).toHaveCount(0);
      await expect(slots).toHaveText([...words.empty]);
      await expect(step(TRIPLE_STEPS[0])).toBeEnabled();
      for (const later of [TRIPLE_STEPS[1], TRIPLE_STEPS[2], words.add])
        await expect(step(later)).toBeDisabled();
      await fill(card);
      await expect(slots).toHaveCount(0);
      await pressIn(card, words.add);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(ROW);
      await expect(slots).toHaveText([...words.empty]);
      await expect(said).toHaveCount(0);
    });

    await test.step(`(2) the same once more, ${language}`, async () => {
      await fill(card);
      await pressIn(card, words.add);
      await expect(said).toBeVisible();
      await expect(rows).toHaveCount(1);
      // What was filled in stays, so it can be changed.
      await expect(slots).toHaveCount(0);
    });

    await test.step(`(3) two that differ by their type only, ${language}`, async () => {
      await giveType(card, 0, language, "works_for");
      await pressIn(card, words.add);
      await expect(rows).toHaveCount(2);
      await giveType(card, 1, language, "located_in");
      await expect(said).toHaveCount(0);
      await giveType(card, 1, language, "works_for");
      await expect(rows.nth(1)).toContainText(words.duplicate);
      await expect(rows.nth(1)).toContainText("located_in");
      await expect(rows.nth(0)).toContainText("works_for");
    });

    await test.step(`(4) with the keyboard alone, ${language}`, async () => {
      await page.reload();
      await expect(card).toBeVisible();
      await tabTo(rows.getByRole("button", { name: words.remove, exact: true }));
      await page.keyboard.press("Enter");
      await expect(rows).toHaveCount(0);
      for (const [index, [start, end]] of ENDS.entries()) {
        await keyOver(sourceText(card), start, end);
        await tabTo(step(TRIPLE_STEPS[index]!));
        await page.keyboard.press("Enter");
      }
      await tabTo(step(words.add));
      await page.keyboard.press("Enter");
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(ROW);
      // The focus is still on the button, not at the start of the page.
      await expect(step(words.add)).toBeFocused();
    });
  }
});

test("刪除實體連帶刪三元組: the ones that use it go and are counted, the others stay, in both languages", async ({
  browser,
  page: leaderPage,
}) => {
  test.slow();
  const page = await openTask(browser, leaderPage, {
    outputs: [OUTPUTS.entity, OUTPUTS.relation],
    outputColumns: ["marks"],
    records: questions(2, () => ({
      marks: [
        { start: 1, end: 4, label: "ORG" },
        { start: 7, end: 10, label: "PER" },
        { start: 14, end: 16, label: "LOC" },
      ],
    })),
  });
  const card = annotationCard(page);
  const rows = tripleRows(card);
  const place = [14, 16] as const;
  const removeEntity = (index: number, language: Language) =>
    pressIn(markRows(card).nth(index), WORDS[language].remove);

  for (const language of ["zh-TW", "en"] as const) {
    const words = WORDS[language];
    await startOver(page, language);
    await expect(markRows(card)).toHaveCount(3);
    for (const places of [
      ENDS,
      [place, PLACES.role, PLACES.company],
      [PLACES.person, PLACES.role, place],
    ]) {
      await fill(card, places);
      await pressIn(card, words.add);
    }
    await expect(rows).toHaveCount(3);
    // The company is in the draft as well, which is not a triple yet.
    await dragOver(sourceText(card), ...PLACES.company);
    await pressIn(card, TRIPLE_STEPS[0]);
    await expect(card.getByText(/^E1[：:] ?台積電/)).toBeVisible();

    await removeEntity(0, language);

    await expect(markRows(card)).toHaveCount(2);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("魏哲家");
    await expect(card.getByText(words.cascade(2), { exact: true })).toBeVisible();
    await expect(card.getByText(words.empty[0], { exact: true })).toBeVisible();

    // One that no triple uses says nothing about triples, and the sentence before is gone.
    await pressIn(rows, words.remove);
    await removeEntity(0, language);
    await expect(markRows(card)).toHaveCount(1);
    await expect(card.getByText(words.cascade(2), { exact: true })).toHaveCount(0);
    await expect(card.getByText(/已一併刪除|Triples deleted/)).toHaveCount(0);
  }
});
