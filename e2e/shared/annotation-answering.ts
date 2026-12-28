/**
 * The tasks the answering journeys open (annotation-answering task 10.1): the
 * eight output types, an item pair, and columns that prefill, that miss one
 * record or that have empty lists. A task is made the way the product makes
 * it, with a real dataset, a team and a trial round really published; only a
 * declared prefill column, which no page can set yet, is written into the
 * draft. The content is made up. What a prefill holds is meant for the
 * annotator (spec 04-02 §預填 第 8 條); a ground truth is never among it (Hard
 * Rule 6), only marks in a protected column, to look for.
 */
import type { Page } from "@playwright/test";

import type {
  AnnotationAnswerData,
  ItemFieldData,
} from "../../frontend/src/api/generated/label-suite.schemas.ts";

import type { PublishedTask } from "./annotation-list-page.ts";
import {
  apiOrigin,
  createDatasetTask,
  dataOf,
  type ProtectedColumns,
  type TaskPayload,
} from "./task-settings.ts";
import { runHelper, type TestTask } from "./tasks.ts";
import { addTeam, publishRound, type Team, type TeamOptions } from "./trial-rounds.ts";

/** The question of a single item: a person, an organisation, a place and an emoji. */
export const SENTENCE = "😀台積電董事長魏哲家今天出席台北產業論壇";
/** The two texts of a pair; the second begins with an emoji made of two parts. */
export const PAIR = { premise: "咖啡廳裡有三個人在聊天", hypothesis: "👍🏽有人在喝咖啡" } as const;
/** The background of every record that has one. */
export const EVIDENCE = "這一段是背景參考的範例文字。";

/** One output type with its settings. */
export interface OutputSetting {
  /** The output type's key. */
  type: string;
  /** Its settings (snake_case keys). */
  config: Record<string, unknown>;
}

const TYPES = [
  { name: "PER", color: "#6366F1" },
  { name: "ORG", color: "#10B981" },
  { name: "LOC", color: "#F59E0B" },
];

/** The eight output types, 「無法判定」 allowed in each. */
export const OUTPUTS = {
  singleLabel: {
    type: "single_label",
    config: {
      label_options: [
        { name: "positive", color: "#10B981" },
        { name: "neutral", color: "#F59E0B" },
        { name: "negative", color: "#EC4899" },
      ],
      allow_bypass: true,
    },
  },
  multiLabel: {
    type: "multi_label",
    config: {
      label_options: [
        {
          id: "emotion",
          name: "emotion",
          color: null,
          children: [
            { id: "joy", name: "joy", color: "#10B981", children: [] },
            { id: "sadness", name: "sadness", color: "#6366F1", children: [] },
          ],
        },
        { id: "surprise", name: "surprise", color: "#F59E0B", children: [] },
        { id: "neutral", name: "neutral", color: "#0EA5E9", children: [] },
      ],
      max_selections: 3,
      allow_bypass: true,
    },
  },
  singleDimension: {
    type: "single_dimension",
    config: { dimension_name: "score", min: 1, max: 5, step: 1, allow_bypass: true },
  },
  multiDimension: {
    type: "multi_dimension",
    config: {
      dimensions: [
        { name: "流暢度", min: 1, max: 9, step: 1 },
        { name: "忠實度", min: 1, max: 9, step: 1 },
      ],
      allow_bypass: true,
    },
  },
  sequence: {
    type: "sequence_tagging",
    config: { entities: TYPES, snap_unit: "character", allow_bypass: true },
  },
  entity: {
    type: "entity_recognition",
    config: {
      entities: TYPES,
      snap_unit: "character",
      allow_overlapping: false,
      allow_bypass: true,
    },
  },
  relation: {
    type: "relation_identification",
    config: { relation_types: ["works_for", "located_in"], allow_bypass: true },
  },
  freeText: {
    type: "free_text",
    config: {
      input_instruction: "請閱讀以下內容",
      output_instruction: "請用一句話摘要",
      max_length: 20,
      allow_bypass: true,
    },
  },
} satisfies Record<string, OutputSetting>;

/**
 * Six of them in one task, in an order in which the two that become one block
 * stand apart; the product takes one kind of label and one kind of score only.
 */
export const SIX_OUTPUTS: readonly OutputSetting[] = [
  OUTPUTS.singleLabel,
  OUTPUTS.relation,
  OUTPUTS.singleDimension,
  OUTPUTS.entity,
  OUTPUTS.sequence,
  OUTPUTS.freeText,
];

/** Values an output column may have, one for each shape a dataset can prefill. */
export const PREFILLS = {
  label: "positive",
  paths: [["emotion", "joy"], ["surprise"]],
  number: 3.4,
  numberMap: { 流暢度: 7, 忠實度: 4 },
  spans: [{ start: 1, end: 4, label: "ORG" }],
  triples: [
    {
      e1: { text: "台積電", start: 1, end: 4 },
      rel: "董事長",
      e2: { text: "魏哲家", start: 7, end: 10 },
      relation_type: "works_for",
    },
  ],
  text: "台積電董事長出席論壇",
} as const;

/** What a task is made of. */
export interface AnsweringTask {
  /** Its name; the journey's tag is added. */
  name: string;
  /** The output types with their settings, in order. */
  outputs: readonly OutputSetting[];
  /**
   * Its records, two or more; `questions` makes them. The round lists all but
   * one that the platform picks, so a journey finds an item by what it holds.
   */
  records: readonly Record<string, unknown>[];
  /** The columns whose role is output, which prefill what their shape fits. */
  outputColumns?: readonly string[];
  /** More columns' roles; `message`, `premise`, `hypothesis` and `source` have theirs. */
  roles?: TaskPayload["fieldRoles"];
  /** The names of a pair's two texts; the task is a pair when they are given, even blank. */
  itemNames?: readonly [string, string];
  /**
   * The column each output type is declared to be prefilled from. It is sent
   * without a use and becomes a background column with the declaration, because
   * a record without a value in a background column is refused at creation.
   */
  declared?: Readonly<Record<string, string>>;
  /** The column that holds a dialogue, and what its parts are called; absent, there is none. */
  thread?: TaskPayload["threadFields"];
  /** The columns imported as protected. */
  kept?: ProtectedColumns;
  /** The team; two annotators, a reviewer and an arbiter by default. */
  team?: TeamOptions;
  /** Done once the team is there and before the round is published, such as adding one more annotator. */
  beforeRound?: (task: TestTask, team: Team) => Promise<void>;
}

/**
 * Records that each hold a question, with `more` for the one at an index.
 *
 * @param count How many.
 * @param more The other columns of the record at an index, from 0.
 * @param question The columns of the question; `message` with the sentence by default.
 */
export function questions(
  count: number,
  more: (index: number) => Record<string, unknown> = () => ({}),
  question: Readonly<Record<string, string>> = { message: SENTENCE },
): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, index) => ({ ...question, ...more(index) }));
}

const KNOWN_ROLES: TaskPayload["fieldRoles"] = {
  message: "input",
  premise: "input",
  hypothesis: "input",
  source: "evidence",
};

/** The settings as New Task sends them: a relation beside entities names them as its source. */
function configured(outputs: readonly OutputSetting[]): OutputSetting[] {
  const source = OUTPUTS.entity.type;
  if (!outputs.some(({ type }) => type === source)) return [...outputs];
  return outputs.map((output) =>
    output.type === OUTPUTS.relation.type
      ? { ...output, config: { ...output.config, source_output: source } }
      : output,
  );
}

/** The create payload of a task; its categories are not what these journeys look at. */
function payloadOf(task: AnsweringTask): TaskPayload {
  const { name, outputs, records, outputColumns = [], itemNames, kept = {} } = task;
  const declared = Object.fromEntries(
    Object.values(task.declared ?? {}).map((column) => [column, "unused" as const]),
  );
  const inputType = itemNames === undefined ? "single_item" : "item_pair";
  const present = new Set(records.flatMap((record) => Object.keys(record)));
  for (const column of [kept.answer, kept.split, kept.other]) {
    if (column !== undefined) present.delete(column);
  }
  const known = { ...KNOWN_ROLES, ...task.roles, ...declared };
  const fieldRoles = Object.fromEntries(
    [...present].map((column) => [
      column,
      outputColumns.includes(column) ? ("output" as const) : (known[column] ?? "unused"),
    ]),
  );
  return {
    name,
    categories: ["classification", "regression", "sequence", "generation"],
    inputType,
    outputTypes: outputs.map(({ type }) => type),
    config: {
      input_type: inputType,
      ...(itemNames === undefined ? {} : { item_names: itemNames }),
      outputs: configured(outputs),
    },
    fieldRoles,
    listTitle: null,
    threadFields: task.thread ?? null,
    rowSource: [],
    datasetRecordCount: records.length,
    samplingValue: records.length - 1,
    isolationEnabled: true,
    annotatorGuidelineText: "",
    reviewerGuidelineText: "",
    forceGuideline: false,
  };
}

/** Declares the background column an output type of a draft is prefilled from; no page does it yet. */
export function declarePrefill(taskId: string, outputType: string, column: string): void {
  runHelper(["declare-prefill", "--task", taskId, "--output-type", outputType, "--column", column]);
}

/** Makes the task and publishes its first round, which lists all records but one, as the leader. */
export async function answeringTask(leaderPage: Page, task: AnsweringTask): Promise<PublishedTask> {
  const made = await createDatasetTask(leaderPage, payloadOf(task), task.records, task.kept);
  for (const [outputType, column] of Object.entries(task.declared ?? {})) {
    declarePrefill(made.id, outputType, column);
  }
  const team = await addTeam(leaderPage, made.id, task.team);
  await task.beforeRound?.(made, team);
  await publishRound(leaderPage, made.id);
  return { task: made, team };
}

/** One item as `getAnnotationWorkspaceItem` answers `page`'s person. */
export interface ItemContent {
  /** The platform id of the item. */
  datasetItemId: string;
  /** Its texts; `turns` where the text is a dialogue. */
  fields: ItemFieldData[];
  /** What each output type starts with. */
  prefills: { outputType: string; value: { shape: string; value: unknown } }[];
  /** The person's own answer. */
  answer: AnnotationAnswerData;
}

/** Reads an item of the trial round as `page`'s person. */
export async function readItem(page: Page, taskId: string, itemId: string): Promise<ItemContent> {
  const response = await page
    .context()
    .request.get(
      `${await apiOrigin(page)}/api/v1/tasks/${taskId}/acting-roles/annotator/annotation-workspace-items/${itemId}?runType=dry_run`,
    );
  return (await dataOf(response)) as ItemContent;
}
