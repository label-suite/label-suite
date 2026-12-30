/**
 * Tasks and locators the settings tab journeys share (task-settings-edit tasks
 * 6.1; design D16). The settings tab needs a real stored configuration (field
 * roles, a dialogue mapping, a label tree, item names), so a draft task is
 * created through the real `createTask` API by the signed-in project leader,
 * with the CSRF header, as e2e/public-entry/task-create-upload.spec.ts does.
 * A status other than draft is written afterwards with `setTaskStatus`
 * (shared/tasks.ts). The content is made up and holds no ground-truth answer
 * (Hard Rule 6); a column whose role is output is named only, never filled.
 * Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import { randomUUID } from "node:crypto";

import type { APIResponse, Locator, Page } from "@playwright/test";

import { expect } from "./fixtures/index.ts";
import { detailHref, panelOf, title } from "./task-detail-page.ts";
import { journeyTag, type TestTask } from "./tasks.ts";

const CSRF_COOKIE = "__Host-ls_csrf";
const TASKS_API = "/api/v1/tasks";

/** The five sections in their fixed order. */
export const SECTIONS = ["基本資料", "標記設定", "標記說明", "抽樣設定", "審核設定"] as const;

/** One section's name. */
export type SectionName = (typeof SECTIONS)[number];

/** Each section's `section` value in the address; the basics have none. */
export const SECTION_VALUES: Record<SectionName, string | null> = {
  基本資料: null,
  標記設定: "labeling",
  標記說明: "guideline",
  抽樣設定: "sampling",
  審核設定: "review",
};

export const LEAVE_TITLE = "放棄未儲存的變更？";
export const NOT_DRAFT_REASON = "任務已離開草稿狀態";
export const REVIEWER_REASON = "只有專案負責人能編輯";
export const NO_PERMISSION_REASON = "你沒有編輯任務設定的權限";
export const NOT_OPEN_REASON = "這個區塊尚未開放";
export const UNAPPLIED_NOTICE = "設定內容改過還沒套用，請先按「套用」再按「儲存」。";
export const APPLIED_NOTICE = "已套用至 Visual，請按儲存送出";
export const FORMAT_LOCKED = "設定內容改過還沒套用，先按「套用」才能切換寫法。";
export const SAMPLE_TEXT = "這是一段範例文本，請依目前設定完成標記。";
/** The sample the previews that mark spans use instead. */
export const SPAN_SAMPLE_TEXT = "台積電董事長魏哲家今天出席台北產業論壇";
export const SAVED_BASIC = "基本資料已更新";
export const SAVED_LABELING = "標記設定已更新";
export const CONFLICT_LINE =
  "這個區塊在你編輯時已經被更新，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。";
export const NOT_DRAFT_NOTICE = "任務已經不是草稿，這個區塊不能再改，這次的變更沒有儲存。";
export const TAB_ERROR_TITLE = "這個分頁載入失敗";
export const TAB_ERROR_DESCRIPTION = "其他分頁仍然可以使用。重試會重新載入整個頁面。";

/** A column whose role is output: its name may show, its values never do (S115). */
export const OUTPUT_COLUMN = "answer_gold";

/** The `createTask` payload, as the New Task page sends it (api-contract §createTask). */
export interface TaskPayload {
  /** The task name; the helper appends the journey's tag. */
  name: string;
  /** Category keys. */
  categories: string[];
  /** The input type key. */
  inputType: string;
  /** Output type keys, in order. */
  outputTypes: string[];
  /** The whole label configuration (snake_case keys). */
  config: Record<string, unknown>;
  /** Each column's role. */
  fieldRoles: Record<string, "unused" | "evidence" | "input" | "output">;
  /** The list title column, or null for automatic. */
  listTitle: string | null;
  /** The dialogue mapping, or null for none. */
  threadFields: {
    column: string;
    text: string;
    speaker: string | null;
    turnId: string | null;
    replyTo: string | null;
  } | null;
  /** The record source path. */
  rowSource: string[];
  /** The declared record count, and how many records the made-up dataset has. */
  datasetRecordCount: number;
  /** Records per trial round. */
  samplingValue: number;
  /** Data isolation. */
  isolationEnabled: boolean;
  /** The annotators' guideline. */
  annotatorGuidelineText: string;
  /** The reviewers' guideline. */
  reviewerGuidelineText: string;
  /** Show the guideline before annotating. */
  forceGuideline: boolean;
}

/** The fields every fixed payload shares: a dataset of 100 records, 12 per round, no guideline. */
const BASE = {
  listTitle: null,
  threadFields: null,
  rowSource: [],
  datasetRecordCount: 100,
  samplingValue: 12,
  isolationEnabled: true,
  annotatorGuidelineText: "",
  reviewerGuidelineText: "",
  forceGuideline: false,
} satisfies Partial<TaskPayload>;

/** One output type, 單一標籤, with the flat labels 退款 and 物流; one column is an output. */
export const SINGLE_OUTPUT: TaskPayload = {
  ...BASE,
  name: "客服對話意圖標記",
  categories: ["classification"],
  inputType: "single_item",
  outputTypes: ["single_label"],
  config: {
    input_type: "single_item",
    outputs: [
      {
        type: "single_label",
        config: {
          label_options: [
            { name: "退款", color: "#10B981" },
            { name: "物流", color: "#F59E0B" },
          ],
          allow_bypass: true,
        },
      },
    ],
  },
  fieldRoles: { message: "input", channel: "evidence", [OUTPUT_COLUMN]: "output" },
};

/** Two output types, 多標籤 with the three-level tree 情緒 › 負向 › 悲傷, and 自由文字. */
export const TWO_OUTPUTS: TaskPayload = {
  ...BASE,
  name: "情緒與摘要標記",
  categories: ["classification", "generation"],
  inputType: "single_item",
  outputTypes: ["multi_label", "free_text"],
  config: {
    input_type: "single_item",
    outputs: [
      {
        type: "multi_label",
        config: {
          label_options: [
            {
              id: "emotion",
              name: "情緒",
              color: null,
              children: [
                {
                  id: "negative",
                  name: "負向",
                  color: null,
                  children: [{ id: "sad", name: "悲傷", color: "#0EA5E9", children: [] }],
                },
              ],
            },
            { id: "other", name: "其他", color: "#F59E0B", children: [] },
          ],
          max_selections: 0,
          allow_bypass: true,
        },
      },
      {
        type: "free_text",
        config: {
          input_instruction: "請閱讀以下內容",
          output_instruction: "請輸入回答",
          max_length: 512,
          allow_bypass: true,
        },
      },
    ],
  },
  fieldRoles: { message: "input", [OUTPUT_COLUMN]: "output" },
};

/**
 * Two output types, 單一標籤 with a required field and 關係識別 whose only field
 * is optional, so only the first summary row carries the required star.
 */
export const REQUIRED_AND_OPTIONAL: TaskPayload = {
  ...BASE,
  name: "必填與選填輸出類型標記",
  categories: ["classification", "sequence"],
  inputType: "single_item",
  outputTypes: ["single_label", "relation_identification"],
  config: {
    input_type: "single_item",
    outputs: [
      {
        type: "single_label",
        config: {
          label_options: [
            { name: "退款", color: "#10B981" },
            { name: "物流", color: "#F59E0B" },
          ],
          allow_bypass: true,
        },
      },
      {
        type: "relation_identification",
        config: { relation_types: ["causes"], allow_bypass: true },
      },
    ],
  },
  fieldRoles: { message: "input", [OUTPUT_COLUMN]: "output" },
};

/** One output type with a stored dialogue mapping on the column `turns`. */
export const DIALOGUE: TaskPayload = {
  ...SINGLE_OUTPUT,
  name: "客服對話串標記",
  fieldRoles: { text: "input", turns: "evidence", who: "evidence", turn_no: "evidence" },
  threadFields: { column: "turns", text: "text", speaker: "who", turnId: "turn_no", replyTo: null },
};

/** An item pair whose two items are named 問句 and 答句. */
export const ITEM_PAIR: TaskPayload = {
  ...SINGLE_OUTPUT,
  name: "問答配對標記",
  inputType: "item_pair",
  config: {
    input_type: "item_pair",
    item_names: ["問句", "答句"],
    outputs: [
      {
        type: "single_label",
        config: {
          label_options: [
            { name: "相符", color: "#10B981" },
            { name: "不符", color: "#EC4899" },
          ],
          allow_bypass: true,
        },
      },
    ],
  },
  fieldRoles: { question: "input", answer: "input" },
};

/** The output `type` of `payload`'s configuration, as a list of one. */
function outputsOf(payload: TaskPayload, type: string): unknown[] {
  const { outputs } = payload.config;
  if (!Array.isArray(outputs)) throw new Error("the payload has no outputs");
  return outputs.filter((output: { type?: unknown }) => output.type === type);
}

/** The settings a preview configuration below shares: one type of `outputs`, 無法判定 allowed. */
function previewPayload(
  name: string,
  outputs: { type: string; config: Record<string, unknown> }[],
): TaskPayload {
  return {
    ...BASE,
    name,
    categories: ["sequence"],
    inputType: "single_item",
    outputTypes: outputs.map((output) => output.type),
    config: {
      input_type: "single_item",
      outputs: outputs.map(({ type, config }) => ({
        type,
        config: { ...config, allow_bypass: true },
      })),
    },
    fieldRoles: { message: "input", [OUTPUT_COLUMN]: "output" },
  };
}

/** The palette's first colours, so a type's data colour is `var(--data-entity-N)`. */
const PREVIEW_TYPES = [
  { name: "PER", color: "#6366F1" },
  { name: "ORG", color: "#10B981" },
  { name: "PRODUCT", color: "#F59E0B" },
  { name: "LOCATION", color: "#EC4899" },
  { name: "EVENT", color: "#8B5CF6" },
  { name: "MONEY", color: "#0EA5E9" },
];
/** The type names of the preview configurations, in order. */
export const PREVIEW_TYPE_NAMES = PREVIEW_TYPES.map((type) => type.name);

const ENTITY_OUTPUT = {
  type: "entity_recognition",
  config: { entities: PREVIEW_TYPES, allow_overlapping: false, snap_unit: "character" },
};

/** 序列標註 alone, with enough types to wrap on a phone. */
export const SEQUENCE_PREVIEW = previewPayload("序列標註預覽", [
  { type: "sequence_tagging", config: { entities: PREVIEW_TYPES, snap_unit: "character" } },
]);

/** 實體辨識 alone. */
export const ENTITY_PREVIEW = previewPayload("實體辨識預覽", [ENTITY_OUTPUT]);

/** 關係識別 alone. */
export const RELATION_PREVIEW = previewPayload("關係識別預覽", [
  { type: "relation_identification", config: { relation_types: ["causes"] } },
]);

/** 實體辨識 and 關係識別 together, which draw the unified preview. */
export const UNIFIED_PREVIEW = previewPayload("整合預覽", [
  ENTITY_OUTPUT,
  {
    type: "relation_identification",
    config: { relation_types: ["causes"], source_output: "entity_recognition" },
  },
]);

/** 多標籤 alone, with the three-level tree of {@link TWO_OUTPUTS}. */
export const TREE_PREVIEW: TaskPayload = {
  ...TWO_OUTPUTS,
  name: "階層標籤預覽",
  categories: ["classification"],
  outputTypes: ["multi_label"],
  config: { input_type: "single_item", outputs: outputsOf(TWO_OUTPUTS, "multi_label") },
};

/** 自由文字 alone. */
export const FREE_TEXT_PREVIEW: TaskPayload = {
  ...TWO_OUTPUTS,
  name: "自由文字預覽",
  categories: ["generation"],
  outputTypes: ["free_text"],
  config: { input_type: "single_item", outputs: outputsOf(TWO_OUTPUTS, "free_text") },
};

/** 單維度 alone, from 1 to 9. */
export const DIMENSION_PREVIEW: TaskPayload = {
  ...previewPayload("單維度預覽", [
    { type: "single_dimension", config: { dimension_name: "score", min: 1, max: 9, step: 1 } },
  ]),
  categories: ["regression"],
};

/** 多維度 alone, two dimensions from 1 to 9. */
export const DIMENSIONS_PREVIEW: TaskPayload = {
  ...previewPayload("多維度預覽", [
    {
      type: "multi_dimension",
      config: {
        dimensions: [
          { name: "valence", min: 1, max: 9, step: 1 },
          { name: "arousal", min: 1, max: 9, step: 1 },
        ],
      },
    },
  ]),
  categories: ["regression"],
};

/** The unified preview of an item pair whose two items are named 問句 and 答句. */
export const PAIR_UNIFIED_PREVIEW: TaskPayload = {
  ...UNIFIED_PREVIEW,
  name: "項目對整合預覽",
  inputType: "item_pair",
  config: { ...UNIFIED_PREVIEW.config, input_type: "item_pair", item_names: ["問句", "答句"] },
  fieldRoles: { question: "input", answer: "input" },
};

/** Where the API answers, learned from the page's own requests. */
const origins = new WeakMap<Page, string>();

/**
 * The API origin of `page`'s session, learned once from the first API request a
 * fresh load of the landing page sends: the address lives only in the config.
 */
export async function apiOrigin(page: Page): Promise<string> {
  const known = origins.get(page);
  if (known !== undefined) return known;
  const request = page.waitForRequest((each) =>
    new URL(each.url()).pathname.startsWith("/api/v1/"),
  );
  await page.goto("/dashboard/dashboard");
  const origin = new URL((await request).url()).origin;
  origins.set(page, origin);
  return origin;
}

/** Tells where the API answers for a page that has not loaded anything. */
export function useOrigin(page: Page, origin: string): void {
  origins.set(page, origin);
}

/** The CSRF token of `page`'s session. */
export async function csrfOf(page: Page): Promise<string> {
  const cookie = (await page.context().cookies()).find((each) => each.name === CSRF_COOKIE);
  if (cookie === undefined) throw new Error("The session did not issue a CSRF cookie.");
  return cookie.value;
}

/** Reads `data` of an envelope answered with `status`. */
export async function dataOf(response: APIResponse, status = 200): Promise<unknown> {
  expect(response.status(), await response.text()).toBe(status);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("data" in body)) {
    throw new Error("The answer is not an envelope.");
  }
  return body.data;
}

/** One file part of a multipart request. */
export interface FilePart {
  /** The file name as uploaded. */
  name: string;
  /** Its media type. */
  mimeType: string;
  /** Its bytes. */
  buffer: Buffer;
}

/** A small PDF named `name`, `size` bytes long, that starts like a PDF. */
export function pdfFile(name: string, size = 2048): FilePart {
  const header = Buffer.from("%PDF-1.7\n");
  return {
    name,
    mimeType: "application/pdf",
    buffer: Buffer.concat([header, Buffer.alloc(size - header.length, 0x20)]),
  };
}

/** The multipart parts of a small made-up dataset, to spread into a create request. */
export interface DatasetParts {
  /** The declarations: every column public, reviewed as holding nothing sensitive. */
  dataset: { files: Record<string, unknown>[] };
  /** The one source file. */
  datasetFiles: FilePart;
}

/** The columns a made-up dataset protects, by what each is; every other one is public. */
export interface ProtectedColumns {
  /** The ground truth. */
  answer?: string;
  /** The data split. */
  split?: string;
  /** Personal or other data. */
  other?: string;
}

/** A dataset of `records` in one file, at `rowSource` inside it. */
export function partsOf(
  records: readonly Record<string, unknown>[],
  rowSource: readonly string[],
  { answer, split, other }: ProtectedColumns = {},
  fileName = "made-up.json",
): DatasetParts {
  const columns = [...new Set(records.flatMap((record) => Object.keys(record)))];
  const content = rowSource.reduceRight<unknown>((inner, key) => ({ [key]: inner }), records);
  return {
    dataset: {
      files: [
        {
          classification: {
            public: columns.filter((column) => ![answer, split, other].includes(column)),
            answer: answer === undefined ? [] : [answer],
            split: split === undefined ? [] : [split],
            other: other === undefined ? [] : [other],
          },
          review: {
            outcome: other === undefined ? "no_sensitive_content" : "sensitive_fields_protected",
            basis: "The records are made up.",
            evidenceIndex: null,
          },
        },
      ],
    },
    datasetFiles: {
      name: fileName,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(content)),
    },
  };
}

/** The part of a payload a made-up dataset has to fit. */
type DatasetShape = Pick<
  TaskPayload,
  "fieldRoles" | "threadFields" | "rowSource" | "datasetRecordCount"
>;

/**
 * A made-up dataset that fits `payload` (dataset-classify design D11): as many
 * records as it declares, with a text in every column, turns in the dialogue's
 * column, and nothing in a column whose role is output (Hard Rule 6).
 */
export function madeUpDataset(payload: DatasetShape): DatasetParts {
  const { fieldRoles, threadFields, rowSource, datasetRecordCount } = payload;
  const turnsOf = (n: number) => {
    if (threadFields === null) return null;
    const { text, speaker, turnId, replyTo } = threadFields;
    return [1, 2].map((turn) => ({
      [text]: `第 ${String(n)} 段第 ${String(turn)} 句`,
      ...(speaker === null ? {} : { [speaker]: turn === 1 ? "A" : "B" }),
      ...(turnId === null ? {} : { [turnId]: String(turn) }),
      ...(replyTo === null ? {} : { [replyTo]: turn === 1 ? null : "1" }),
    }));
  };
  const records = Array.from({ length: datasetRecordCount }, (_, index) => {
    const n = index + 1;
    const valueOf = (column: string) => {
      if (column === threadFields?.column) return turnsOf(n);
      return fieldRoles[column] === "output" ? null : `第 ${String(n)} 筆範例內容`;
    };
    const columns = new Set([
      ...Object.keys(fieldRoles),
      ...(threadFields === null ? [] : [threadFields.column]),
    ]);
    return Object.fromEntries([...columns].map((column) => [column, valueOf(column)]));
  });
  return partsOf(records, rowSource);
}

/** The multipart body of a create request; one field may come several times. */
export function createForm(
  payload: Record<string, unknown>,
  datasetFiles: FilePart,
  annotatorFiles: readonly FilePart[] = [],
): FormData {
  const form = new FormData();
  form.append("payload", JSON.stringify(payload));
  const append = (field: string, { name, mimeType, buffer }: FilePart) => {
    form.append(field, new File([new Uint8Array(buffer)], name, { type: mimeType }));
  };
  append("datasetFiles", datasetFiles);
  for (const file of annotatorFiles) append("annotatorAttachments", file);
  return form;
}

/** Sends the create request with its dataset and the annotators' attachments, in order. */
async function sendTask(
  page: Page,
  payload: TaskPayload,
  { dataset, datasetFiles }: DatasetParts,
  annotatorFiles: readonly FilePart[] = [],
): Promise<TestTask> {
  const origin = await apiOrigin(page);
  const name = `${payload.name} ${journeyTag()}`;
  const parts = createForm({ ...payload, name, dataset }, datasetFiles, annotatorFiles);
  const response = await page.context().request.post(`${origin}${TASKS_API}`, {
    headers: { "X-CSRF-Token": await csrfOf(page), "Idempotency-Key": randomUUID() },
    multipart: parts,
  });
  const data = await dataOf(response, 201);
  if (typeof data !== "object" || data === null || !("taskId" in data)) {
    throw new Error("The create response is missing its task ID.");
  }
  return { id: String(data.taskId), name };
}

/**
 * Creates a draft task from `payload` as the project leader signed in on
 * `page`, through `createTask` with the CSRF header; the name gets the
 * journey's tag. Its dataset is `madeUpDataset(payload)`. `annotatorFiles` are
 * uploaded as the annotators' guideline attachments, as the last step of New
 * Task sends them. Returns the task's id and full name.
 */
export async function createConfiguredTask(
  page: Page,
  payload: TaskPayload,
  annotatorFiles: FilePart | readonly FilePart[] = [],
): Promise<TestTask> {
  const files = [annotatorFiles].flat();
  return sendTask(page, payload, madeUpDataset(payload), files);
}

/**
 * Creates a draft task as {@link createConfiguredTask} does, with `records` as
 * its dataset; the platform counts them, whatever the payload declares. The
 * columns in `kept` are imported as protected, from a file named `fileName`.
 */
export async function createDatasetTask(
  page: Page,
  payload: TaskPayload,
  records: readonly Record<string, unknown>[],
  kept: ProtectedColumns = {},
  fileName?: string,
): Promise<TestTask> {
  return sendTask(page, payload, partsOf(records, payload.rowSource, kept, fileName));
}

/**
 * Creates a task from `payload` whose records hold `text` in every column but
 * the outputs', so the label preview, which draws the first record, shows a
 * text the look and the marks can be measured on.
 */
export async function createPreviewTask(
  page: Page,
  payload: TaskPayload,
  text: string,
): Promise<TestTask> {
  const record = Object.fromEntries(
    Object.entries(payload.fieldRoles).map(([name, role]) => [
      name,
      role === "output" ? null : text,
    ]),
  );
  const records = Array.from({ length: payload.datasetRecordCount }, () => record);
  return createDatasetTask(page, payload, records);
}

/** The path of one of the five settings endpoints of `taskId`. */
export function settingsApi(
  taskId: string,
  endpoint:
    | "task-settings-detail"
    | "task-settings-options"
    | "task-basic-info-impacts"
    | "task-basic-info"
    | "task-label-config"
    | "task-guideline"
    | "task-sampling"
    | "task-review-roster"
    | "task-dataset"
    | "task-dataset-impacts"
    | "task-label-preview",
): string {
  return `${TASKS_API}/${taskId}/${endpoint}`;
}

/** The stored settings of `taskId`, as `getTaskSettingsDetail` reads them with `page`'s session. */
export async function readSettings(page: Page, taskId: string): Promise<Record<string, unknown>> {
  const origin = await apiOrigin(page);
  const response = await page
    .context()
    .request.get(`${origin}${settingsApi(taskId, "task-settings-detail")}`);
  const data = await dataOf(response);
  if (typeof data !== "object" || data === null) throw new Error("No settings were read.");
  return { ...data };
}

/**
 * Stores `fileName` as the task's config file name through
 * `updateTaskLabelConfig`, keeping the stored configuration.
 */
export async function storeConfigFileName(
  page: Page,
  taskId: string,
  fileName: string,
): Promise<void> {
  const stored = await readSettings(page, taskId);
  const origin = await apiOrigin(page);
  const response = await page
    .context()
    .request.put(`${origin}${settingsApi(taskId, "task-label-config")}`, {
      headers: { "X-CSRF-Token": await csrfOf(page) },
      data: { revision: stored.revision, config: stored.config, configFileName: fileName },
    });
  await dataOf(response);
}

/** The address of the settings tab of `taskId` at `section`. */
export function settingsHref(taskId: string, section: SectionName = "基本資料"): string {
  const value = SECTION_VALUES[section];
  return detailHref(taskId, `&tab=settings${value === null ? "" : `&section=${value}`}`);
}

/** The settings tab's panel. */
export function settingsPanel(page: Page): Locator {
  return panelOf(page, "設定");
}

/** The section navigation. */
export function sectionNav(page: Page): Locator {
  return page.getByRole("tablist", { name: "設定區塊" });
}

/** The navigation item of `section`. */
export function sectionItem(page: Page, section: SectionName): Locator {
  return sectionNav(page).getByRole("tab", { name: section, exact: true });
}

/** The section card shown, named by its navigation item. */
export function sectionCard(page: Page, section?: SectionName): Locator {
  return section === undefined
    ? settingsPanel(page).getByRole("tabpanel")
    : settingsPanel(page).getByRole("tabpanel", { name: section, exact: true });
}

/** The card's rows as 「label」「value」 pairs. */
export async function rowsOf(card: Locator): Promise<{ label: string; value: string }[]> {
  return card.getByTestId("settings-row").evaluateAll((rows) =>
    rows.map((row) => ({
      label: (row.querySelector("[data-testid='settings-row-label']")?.textContent ?? "").trim(),
      value: (row.querySelector("[data-testid='settings-row-value']")?.textContent ?? "").trim(),
    })),
  );
}

/** The row of `card` labelled `label`, with or without the required star. */
export function rowOf(card: Locator, label: string): Locator {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return card.getByTestId("settings-row").filter({
    has: card
      .page()
      .getByTestId("settings-row-label")
      .filter({ hasText: new RegExp(`^${escaped}(\\*必填)?$`) }),
  });
}

/** The 「編輯」 button of `section`. */
export function editButton(page: Page, section: SectionName): Locator {
  return page.getByRole("button", { name: `編輯${section}`, exact: true });
}

/** A title-row button of the card in edit. */
export function cardButton(page: Page, name: "取消" | "儲存" | "儲存中…"): Locator {
  return sectionCard(page).getByRole("button", { name, exact: true });
}

/** The leave question. */
export function leaveDialog(page: Page): Locator {
  return page.getByRole("alertdialog", { name: LEAVE_TITLE });
}

/** The impact question, by its title. */
export function impactDialog(page: Page, name: string): Locator {
  return page.getByRole("alertdialog", { name });
}

/** The task name field of the basics editor. */
export function nameField(page: Page): Locator {
  return sectionCard(page).getByRole("textbox", { name: /任務名稱/ });
}

/** The config text box of the label settings editor. */
export function configText(page: Page): Locator {
  return page.getByRole("textbox", { name: "YAML / JSON 設定" });
}

/** The config tool card. */
export function configTools(page: Page): Locator {
  return page.getByTestId("settings-config-tools");
}

/** The config error line. */
export function configError(page: Page): Locator {
  return page.getByTestId("config-error");
}

/** The 「套用」 button. */
export function applyButton(page: Page): Locator {
  return configTools(page).getByRole("button", { name: "套用", exact: true });
}

/** Opens the settings tab of `taskId` at `section` and waits until its card is drawn. */
export async function openSettings(
  page: Page,
  task: TestTask,
  section: SectionName = "基本資料",
): Promise<void> {
  await page.goto(settingsHref(task.id, section));
  await expect(title(page)).toHaveText(task.name);
  await expect(sectionCard(page, section)).toBeVisible();
}

/** Clicks the navigation item of `section` and waits for its card. */
export async function chooseSection(page: Page, section: SectionName): Promise<void> {
  await sectionItem(page, section).click();
  await expect(sectionCard(page, section)).toBeVisible();
}

/** Presses 「編輯」 of `section` and waits for 「儲存」. */
export async function startEdit(page: Page, section: SectionName): Promise<void> {
  await editButton(page, section).click();
  await expect(cardButton(page, "儲存")).toBeVisible();
}

/** Switches the config text box to JSON and returns the parsed document. */
export async function configJson(page: Page): Promise<{
  outputs: { type: string; config: Record<string, unknown> }[];
}> {
  await configTools(page).getByRole("button", { name: "JSON", exact: true }).click();
  await expect(
    configTools(page).getByRole("button", { name: "JSON", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  return JSON.parse(await configText(page).inputValue()) as {
    outputs: { type: string; config: Record<string, unknown> }[];
  };
}

/** Counts, from now on, the requests `page` sends with `method` to `endpoint` of `taskId`. */
export function countWrites(
  page: Page,
  taskId: string,
  method: "POST" | "PUT",
  endpoint: "task-basic-info-impacts" | "task-basic-info" | "task-label-config" | "task-dataset",
): () => number {
  let sent = 0;
  page.on("request", (request) => {
    if (
      request.method() === method &&
      new URL(request.url()).pathname === settingsApi(taskId, endpoint)
    ) {
      sent += 1;
    }
  });
  return () => sent;
}
