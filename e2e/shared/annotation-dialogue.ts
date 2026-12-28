/**
 * The dialogues the workspace journeys mark (dialogue-answering task 10.1): a
 * long one, one record of the same task that is a plain text, and a task whose
 * dialogue fields nobody has set. They are made and published the way the
 * product makes them; the content is made up and holds no answer (Hard Rule 6).
 */
import type { Locator, Page } from "@playwright/test";

import { answeringTask, readItem, type AnsweringTask } from "./annotation-answering.ts";
import type { PublishedTask } from "./annotation-list-page.ts";
import { openToAnswer, readOwnItems, workspaceAddress } from "./annotation-workspace-page.ts";
import type { TaskPayload } from "./task-settings.ts";

/** The column of the dialogue. */
export const TALK_COLUMN = "talk";
/** What the settings call the parts of a turn; the data has one more, `source_note`. */
export const THREAD: NonNullable<TaskPayload["threadFields"]> = {
  column: TALK_COLUMN,
  text: "say",
  speaker: "who",
  turnId: "turn_no",
  replyTo: "reply_to",
};
/** The part of a turn no setting names: its name and value may not reach an annotator. */
export const UNNAMED_PART = { name: "source_note", value: "CANARY-備註甲" } as const;

/** One turn as the dataset writes it. */
export interface TalkTurn {
  say?: string;
  who?: string | null;
  turn_no?: string | number;
  reply_to?: string | number | null;
}

const SPEAKERS = ["王小明", "Lin", "陳大文", "客服"];

/**
 * Twenty-five turns of four speakers. The second has two lines and names a
 * speaker without replying to him; the fifth replies to itself, the sixth and
 * the seventh to each other; the ninth and the tenth have the same number.
 */
export const LONG_TALK: readonly TalkTurn[] = Array.from({ length: 25 }, (_, index) => {
  const place = index + 1;
  const replies: Record<number, string> = { 5: "5", 6: "7", 7: "6", 12: "11" };
  return {
    who: SPEAKERS[index % SPEAKERS.length]!,
    turn_no: String(place === 10 ? 9 : place),
    reply_to: replies[place] ?? null,
    say:
      place === 2
        ? "@王小明 台積電在台北\n第二行說到高雄"
        : `第${String(place)}則：台積電在台北開會`,
  };
});

/** A record of a dialogue task whose value is one text. */
export const PLAIN_TALK = "這一筆是一段文字，不是對話串";

/** A dialogue task of {@link dialogueTask}. */
export interface DialogueTask extends Omit<AnsweringTask, "records" | "thread" | "name"> {
  /** What the records are; the journey's tag is added to the name. */
  name?: string;
  /** What its records hold in the dialogue's column. */
  talks: readonly (readonly TalkTurn[] | string)[];
  /** More columns of the record at an index of `talks`. */
  more?: (index: number) => Record<string, unknown>;
  /** The parts of a turn; null for a task whose dialogue fields are not set. */
  thread?: AnsweringTask["thread"];
}

/**
 * Makes and publishes a task of dialogues. The platform leaves one record out
 * of a round, so each is there twice and {@link openTalk} always finds one.
 */
export function dialogueTask(leaderPage: Page, task: DialogueTask): Promise<PublishedTask> {
  const { talks, more = () => ({}), thread = THREAD, name = "對話串", ...rest } = task;
  const records = talks.map((talk, index) => ({
    ...more(index),
    [TALK_COLUMN]:
      typeof talk === "string"
        ? talk
        : talk.map((turn) => ({ ...turn, [UNNAMED_PART.name]: UNNAMED_PART.value })),
  }));
  return answeringTask(leaderPage, {
    ...rest,
    name,
    thread,
    records: [...records, ...records],
    roles: { ...rest.roles, [TALK_COLUMN]: "input" },
  });
}

/** Opens an item of the person's own whose dialogue says `words`, and returns its id. */
export async function openTalk(page: Page, taskId: string, words: string): Promise<string> {
  for (const { datasetItemId } of await readOwnItems(page, { taskId })) {
    const { fields } = await readItem(page, taskId, datasetItemId);
    const says = fields.some(
      ({ text, turns }) =>
        text.includes(words) || turns?.some((turn) => turn.text.includes(words)) === true,
    );
    if (!says) continue;
    await openToAnswer(page, workspaceAddress({ taskId }, datasetItemId));
    return datasetItemId;
  }
  throw new Error(`no item says ${words}`);
}

/** The row of a turn, from 1, in a block or on the question's card. */
export function turnRow(block: Locator, place: number): Locator {
  return block.getByTestId("dialogue-thread-row").nth(place - 1);
}

/** The text of a turn, from 1. */
export function turnText(block: Locator, place: number): Locator {
  return turnRow(block, place).getByTestId("dialogue-text");
}
