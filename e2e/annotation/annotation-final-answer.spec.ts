/**
 * Who also reviews or manages a task cannot change an answer once it is
 * submitted (annotation-submission task 9.4; spec 04-02 §作答被鎖住的兩種情況,
 * Q83). Real roles, given and taken by member management while the journey
 * runs, and a real answer. Waits are web-first assertions; there is no fixed
 * sleep.
 */
import type { Browser, Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { OUTPUTS, answeringTask, questions } from "../shared/annotation-answering.ts";
import { DESKTOP, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  FREE_TEXT,
  addRole,
  addSecondLeader,
  answersTo,
  disableRole,
  readAnswer,
  removeRole,
  submitAnswer,
} from "../shared/annotation-submission.ts";
import {
  SAVED_AT,
  actionNote,
  annotationCard,
  dragOver,
  openToAnswer,
  readOwnItems,
  saveButton,
  saveState,
  selectedText,
  submitButton,
  unsavedDialog,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member } from "../shared/task-list-page.ts";
import { storeRoster } from "../shared/trial-rounds.ts";
import { closeTab, tab } from "../shared/workspace-tabs.ts";

const HERE = [OUTPUTS.singleLabel, OUTPUTS.entity, OUTPUTS.freeText];
const LANGUAGES = ["zh-TW", "en"] as const;
const FINAL = {
  "zh-TW":
    "這一筆已經送出，不能再改，因為你在這個任務看得到或看過其他人的答案。有錯會在審核時修正。",
  en: "This item has been submitted and can't be changed, because you can see, or have seen, other people's answers in this task. Any mistake is corrected in review.",
};
const AHEAD = {
  "zh-TW": "你在這個任務也負責審核或管理，這一筆送出之後就不能再改。",
  en: "You also review or manage this task, so you can't change this item after you submit it.",
};

/** What a second role is changed with. */
interface Change {
  browser: Browser;
  /** The page of the task's leader. */
  leaderPage: Page;
  /** The leader's own account. */
  leader: TestAccount;
  taskId: string;
  /** The person the journey is about. */
  person: TestAccount;
}

/** Another role of the person, besides annotating. */
interface SecondRole {
  /** It is the person who made the task. */
  leads?: boolean;
  /** Done while the task is a draft. */
  before?: (change: Change) => Promise<void>;
  /** Done after the round was published, and in 04-02-S412 after he submitted. */
  after?: (change: Change) => Promise<void>;
}

const review = ({ leaderPage, taskId, person }: Change) =>
  addRole(leaderPage, taskId, person, "reviewer");
const stopReview = ({ leaderPage, taskId, person }: Change) =>
  disableRole(leaderPage, taskId, person, "reviewer");

/** A task with a person of that second role; `page` is the person's own, signed in. */
async function openAs(
  browser: Browser,
  leaderPage: Page,
  role: SecondRole,
): Promise<{ page: Page; itemId: string; name: string; change: Change }> {
  const leader = member("定稿任務負責人");
  await leaderPage.setViewportSize(DESKTOP);
  await signIn(leaderPage, leader);
  const changeOf = (taskId: string, annotators: TestAccount[]): Change => ({
    browser,
    leaderPage,
    leader,
    taskId,
    person: role.leads === true ? leader : annotators[0]!,
  });
  const { task, team } = await answeringTask(leaderPage, {
    name: "定稿",
    outputs: HERE,
    records: questions(3),
    beforeRound: async ({ id }, { annotators }) => {
      if (role.leads === true) await addRole(leaderPage, id, leader, "annotator");
      await role.before?.(changeOf(id, annotators));
    },
  });
  const change = changeOf(task.id, team.annotators);
  const page =
    role.leads === true ? leaderPage : (await signedInPerson(browser, change.person)).page;
  const [item] = await readOwnItems(page, { taskId: task.id });
  return { page, itemId: item!.datasetItemId, name: task.name, change };
}

const FINAL_ROLES: Readonly<Record<string, SecondRole>> = {
  "a reviewer": { before: review },
  "a reviewer who arbitrates": {
    before: async (change) => {
      await review(change);
      await storeRoster(change.leaderPage, change.taskId, [change.person]);
    },
  },
  "the project leader": { leads: true },
  "a reviewer only since he submitted": { after: review },
  "a reviewer disabled since he submitted": { before: review, after: stopReview },
  "a project leader removed since he submitted": {
    leads: true,
    after: async ({ browser, taskId, leader }) => {
      const second = member("第二位負責人");
      addSecondLeader(taskId, second);
      const { page, context } = await signedInPerson(browser, second);
      await removeRole(page, taskId, leader, "project_leader");
      await context.close();
    },
  },
};

for (const [who, role] of Object.entries(FINAL_ROLES)) {
  test(`[04-02-S412] 也負責審核或管理的人送出後不能再改: ${who}`, async ({
    browser,
    page: leaderPage,
  }) => {
    const { page, itemId, name, change } = await openAs(browser, leaderPage, role);
    const context = { taskId: change.taskId };
    await submitAnswer(page, context, itemId, answersTo(HERE));
    const submitted = await readAnswer(page, context, itemId);
    await role.after?.(change);
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PUT") writes.push(request.url());
    });

    await openToAnswer(page, workspaceAddress(context, itemId));
    const card = annotationCard(page);
    for (const language of [...LANGUAGES].reverse()) {
      if (language !== (await page.locator("html").getAttribute("lang")))
        await switchLanguage(page, language);
      await expect(actionNote(page)).toHaveText(FINAL[language]);
      for (const button of [saveButton(page), submitButton(page)]) {
        await expect(button).toBeInViewport();
        await expect(button).toHaveAttribute("aria-disabled", "true");
        await button.click({ force: true });
      }

      // His answer is all there, with nothing to press in it.
      await expect(card.getByText("neutral", { exact: false }).first()).toContainText(
        language === "en" ? "Selected" : "已選取",
      );
      await expect(card.getByTestId("sequence-span")).toHaveText(["台積電", "魏哲家"]);
      await expect(card.getByTestId("generation-answer-input")).toHaveValue(FREE_TEXT);
      await expect(card.getByRole("button")).toHaveCount(0);

      // The words can be taken along, of the question and of the answer; typing changes nothing.
      await dragOver(card.getByTestId("sequence-source-text"), 1, 10);
      expect(await selectedText(page)).toBe("台積電董事長魏哲家");
      await card.getByText("neutral", { exact: false }).first().dblclick();
      expect((await selectedText(page)).trim()).toBe("neutral");
      await card.getByTestId("generation-answer-input").click();
      await page.keyboard.type("x");
      await expect(card.getByTestId("generation-answer-input")).toHaveValue(FREE_TEXT);
      await page.keyboard.press("ControlOrMeta+s");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(card.getByTestId("sequence-span")).toHaveCount(2);
    }
    await expect(saveState(page)).toHaveText(SAVED_AT);

    // The tab has nothing unsaved: it closes without a question.
    await closeTab(page, `標記 ${name}`);
    await expect(tab(page, `標記 ${name}`)).toHaveCount(0);
    await expect(unsavedDialog(page)).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(await readAnswer(page, context, itemId)).toMatchObject({
      revision: submitted.revision,
      savedAt: submitted.savedAt,
      outputs: submitted.outputs,
      changeableAfterSubmission: false,
    });
  });
}

const ROLES_AHEAD: Readonly<Record<string, SecondRole & { told: boolean }>> = {
  "a reviewer": { before: review, told: true },
  "the project leader": { leads: true, told: true },
  "a reviewer who is disabled": { before: review, after: stopReview, told: false },
  "nothing else": { told: false },
};

for (const [who, role] of Object.entries(ROLES_AHEAD)) {
  test(`[04-02-S413] 送出之前就說明之後不能改: ${who}`, async ({ browser, page: leaderPage }) => {
    const { page, itemId, change } = await openAs(browser, leaderPage, role);
    await role.after?.(change);
    await openToAnswer(page, workspaceAddress({ taskId: change.taskId }, itemId));

    for (const language of LANGUAGES) {
      if (language === "en") await switchLanguage(page, language);
      if (role.told) await expect(actionNote(page)).toHaveText(AHEAD[language]);
      else await expect(actionNote(page)).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect(saveButton(page)).toHaveAttribute("aria-disabled", "false");
      await expect(submitButton(page)).toHaveAttribute("aria-disabled", "false");
    }

    // Both can be pressed: one saves, the other says what is missing.
    await saveButton(page).click();
    await expect(saveState(page)).toHaveText(/^Last saved at \d{2}\/\d{2} \d{2}:\d{2}$/);
    await submitButton(page).click();
    await expect(page.getByTestId("ws-output-error").first()).toBeVisible();
  });
}
