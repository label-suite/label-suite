/**
 * MSW fixtures for `getTaskCreationOptions` (task-new-basics api-contract.md),
 * built with the generated types so a renamed field fails type checking. They
 * only drive the screen states; who may read the options is verified by the
 * backend integration tests. The category, input type and output type names
 * live here, in test code, because the app takes them only from the backend
 * (Hard Rule 5). The settings declarations copy
 * `backend/app/modules/task/output_settings.json` in each language, and the
 * agreement metrics copy `output_types.json` next to it. No dataset or answer
 * data (Hard Rule 6).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  BooleanField,
  ErrorResponse,
  LabelListField,
  PrefillShape,
  TaskCreationOptionsData,
  TaskCreationOptionsDataResponse,
  TaskCreationOutputType,
  TaskOutputSettings,
} from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

/** GET of the creation options. */
export const OPTIONS_URL = `${TEST_API_BASE_URL}/api/v1/task-creation-options`;

const AUTO_INPUT_GUESS = {
  cues: ["text", "content", "sentence", "passage", "document", "body", "context"],
  limitWithoutInputType: 1,
};

const LIMITS = {
  taskNameMaxLength: 100,
  datasetFileMaxBytes: 209715200,
  datasetMinRecords: 2,
  configFileMaxBytes: 1048576,
  itemNameMaxLength: 100,
  prefillDistinctValuesMax: 500,
  guidelineTextMaxLength: 10000,
  guidelineAttachmentsMaxCount: 10,
  guidelineAttachmentMaxBytes: 20971520,
  datasetFilesMaxCount: 10,
  datasetTotalMaxBytes: 419_430_400,
  datasetMaxRecords: 200_000,
  datasetRecordMaxBytes: 1_048_576,
  datasetMaxColumns: 1_000,
  reviewBasisMaxLength: 500,
};

/** The step-two declarations without the fields, as `output_settings.json` declares them. */
type Advanced = Pick<TaskOutputSettings, "template" | "prefill" | "entitySource">;

const prefill = (
  shapes: PrefillShape[],
  seeds: string | null = null,
  selectionLimit: string | null = null,
): Advanced["prefill"] => ({ shapes, seeds, selectionLimit });

/** Every output type's template, prefill shapes and entity source in `locale`. */
function advanced(locale: Locale): Record<string, Advanced> {
  const none = { template: null, entitySource: null };
  return {
    sequence_tagging: {
      template: {
        entities: [
          { name: "PER", color: "#6366F1" },
          { name: "ORG", color: "#10B981" },
          { name: "LOC", color: "#F59E0B" },
        ],
        snap_unit: "character",
        allow_bypass: true,
      },
      prefill: prefill(["spans"]),
      entitySource: null,
    },
    entity_recognition: {
      template: {
        entities: [
          { name: "target", color: "#EC4899" },
          { name: "aspect", color: "#14B8A6" },
          { name: "opinion", color: "#0EA5E9" },
        ],
        snap_unit: "character",
        allow_overlapping: true,
        allow_bypass: true,
      },
      prefill: prefill(["spans"]),
      entitySource: null,
    },
    relation_identification: {
      template: {
        relation_types: ["has_aspect", "has_opinion", "sentiment_of"],
        allow_bypass: true,
      },
      prefill: prefill(["triples"], "relation_types"),
      entitySource: { key: "source_output", outputType: "entity_recognition" },
    },
    single_label: { ...none, prefill: prefill(["label"], "label_options") },
    multi_label: {
      ...none,
      prefill: prefill(["label_list", "label_paths"], "label_options", "max_selections"),
    },
    single_dimension: { ...none, prefill: prefill(["number"]) },
    multi_dimension: {
      template: {
        dimensions: [
          { name: "valence", min: 1, max: 9, step: 1 },
          { name: "arousal", min: 1, max: 9, step: 1 },
        ],
        allow_bypass: true,
      },
      prefill: prefill(["number_map"], "dimensions"),
      entitySource: null,
    },
    free_text: {
      template: {
        input_instruction: word(["請閱讀以下內容", "Read the following content"], locale),
        output_instruction: word(["請輸入回答", "Enter your response"], locale),
        max_length: 512,
        allow_bypass: true,
      },
      prefill: prefill(["text"]),
      entitySource: null,
    },
  };
}

type Locale = "zh-TW" | "en";
type Words = readonly [zh: string, en: string];

const word = (words: Words, locale: Locale): string => (locale === "en" ? words[1] : words[0]);

const SNAP_HINT: Words = [
  "只影響拖曳圈選的落點，不影響儲存的字元 offset；切換不會使既有標記失效。",
  "Affects only where a drag selection lands, never the stored character offsets; switching never invalidates existing spans.",
];
const DIMENSION_LABEL: Words = ["維度設定", "Dimension settings"];
const COLORS = ["#EC4899", "#14B8A6", "#0EA5E9"];

/** The output types whose 「允許無法判定」 the platform keeps on. */
const BYPASS_ALWAYS_ON = ["sequence_tagging", "entity_recognition", "relation_identification"];

function bypass(locale: Locale, alwaysOn: boolean): BooleanField {
  const label: Words = ["允許無法判定 (Bypass)", 'Allow "Unable to determine (Bypass)"'];
  return {
    key: "allow_bypass",
    kind: "boolean",
    label: word(label, locale),
    required: false,
    hint: null,
    default: true,
    alwaysOn,
  };
}

function labels(locale: Locale, label: Words, add: Words, names: string[]): LabelListField {
  return {
    key: "entities",
    kind: "label_list",
    label: word(label, locale),
    required: true,
    hint: null,
    addLabel: word(add, locale),
    default: names.map((name, i) => ({ name, color: COLORS[i] ?? "#000000" })),
  };
}

function snap(locale: Locale): TaskOutputSettings["fields"][number] {
  return {
    key: "snap_unit",
    kind: "choice",
    label: word(["選取吸附", "Selection snapping"], locale),
    required: true,
    hint: word(SNAP_HINT, locale),
    options: [
      { value: "character", label: word(["字元（Character）", "Character"], locale) },
      { value: "word", label: word(["詞（Word）", "Word"], locale) },
    ],
    default: "character",
  };
}

function instruction(
  locale: Locale,
  key: string,
  label: Words,
  hint: Words,
  value: Words,
): TaskOutputSettings["fields"][number] {
  return {
    key,
    kind: "text",
    label: word(label, locale),
    required: true,
    hint: word(hint, locale),
    maxLength: 100,
    default: word(value, locale),
  };
}

const FLAGS = { rendersInput: false, rendersEvidence: false, showsPreviewTitle: true };

/** Every output type's settings declaration in `locale`, as the backend sends it. */
function outputSettings(locale: Locale): Record<string, TaskOutputSettings> {
  const own: Record<string, Omit<TaskOutputSettings, keyof Advanced>> = {
    sequence_tagging: {
      preview: "span_tagging",
      rendersInput: true,
      rendersEvidence: false,
      showsPreviewTitle: false,
      previewOrder: 10,
      fields: [
        labels(
          locale,
          ["標籤類型", "Label types"],
          ["新增標籤類型", "Add label type"],
          ["PER", "ORG", "LOC"],
        ),
        snap(locale),
      ],
      rejectedKeys: [
        {
          key: "allow_overlapping",
          message: word(
            [
              "序列標註永遠不重疊，不接受「允許重疊標記」，請移除這個設定。",
              "Sequence tagging never overlaps and does not accept allow_overlapping. Remove the key.",
            ],
            locale,
          ),
        },
      ],
      retiredKeys: [],
    },
    entity_recognition: {
      preview: "entity_spans",
      ...FLAGS,
      rendersInput: true,
      previewOrder: 20,
      fields: [
        labels(
          locale,
          ["實體類型", "Entity types"],
          ["新增實體類型", "Add entity type"],
          ["target", "aspect", "opinion"],
        ),
        snap(locale),
        {
          key: "allow_overlapping",
          kind: "boolean",
          label: word(["允許重疊標記", "Allow overlapping spans"], locale),
          required: false,
          hint: null,
          default: false,
          alwaysOn: false,
        },
      ],
      rejectedKeys: [],
      retiredKeys: [],
    },
    relation_identification: {
      preview: "relation_triples",
      ...FLAGS,
      rendersInput: true,
      previewOrder: 30,
      fields: [
        {
          key: "relation_types",
          kind: "tag_list",
          label: word(["語意類型標籤", "Semantic relation types"], locale),
          required: false,
          hint: word(
            [
              "輸入語意類型（如 causes、bodyLocation）後按 Enter",
              "Type semantic relation type (e.g. causes, bodyLocation) and press Enter",
            ],
            locale,
          ),
          placeholder: null,
          default: [],
        },
      ],
      rejectedKeys: [],
      retiredKeys: [],
    },
    single_label: {
      preview: "single_choice",
      ...FLAGS,
      previewOrder: 40,
      fields: [
        {
          key: "label_options",
          kind: "label_list",
          label: word(["標籤選項", "Label options"], locale),
          required: true,
          hint: null,
          addLabel: word(["新增標籤", "Add label"], locale),
          default: [
            { name: "positive", color: "#10B981" },
            { name: "neutral", color: "#F59E0B" },
            { name: "negative", color: "#EC4899" },
          ],
        },
      ],
      rejectedKeys: [],
      retiredKeys: [],
    },
    multi_label: {
      preview: "tree_choice",
      ...FLAGS,
      previewOrder: 50,
      fields: [
        {
          key: "label_options",
          kind: "label_tree",
          label: word(["標籤選項", "Label options"], locale),
          required: true,
          hint: null,
          addLabel: word(["新增根標籤", "Add root label"], locale),
          maxDepth: 8,
          maxNodes: 500,
          maxTextLength: 100,
          default: [
            { id: "emotion", name: "emotion", color: null, children: [] },
            { id: "surprise", name: "surprise", color: "#F59E0B", children: [] },
          ],
        },
        {
          key: "max_selections",
          kind: "number",
          label: word(["最多可選數量（0 = 不限）", "Max selections (0 = unlimited)"], locale),
          required: false,
          hint: null,
          minimum: 0,
          integer: true,
          default: 0,
        },
      ],
      rejectedKeys: [],
      retiredKeys: [],
    },
    single_dimension: {
      preview: "slider",
      ...FLAGS,
      previewOrder: 60,
      fields: [
        {
          key: "dimension",
          kind: "dimension",
          label: word(DIMENSION_LABEL, locale),
          required: true,
          hint: null,
          dimensionKeys: { name: "dimension_name", min: "min", max: "max", step: "step" },
          default: { name: "score", min: 1, max: 5, step: 1 },
        },
      ],
      rejectedKeys: [],
      retiredKeys: [],
    },
    multi_dimension: {
      preview: "slider_list",
      ...FLAGS,
      previewOrder: 70,
      fields: [
        {
          key: "dimensions",
          kind: "dimension_list",
          label: word(DIMENSION_LABEL, locale),
          required: true,
          hint: null,
          minItems: 1,
          default: [
            { name: "valence", min: 1, max: 9, step: 1 },
            { name: "arousal", min: 1, max: 9, step: 1 },
          ],
        },
      ],
      rejectedKeys: [],
      retiredKeys: [],
    },
    free_text: {
      preview: "free_text",
      rendersInput: true,
      rendersEvidence: true,
      showsPreviewTitle: false,
      previewOrder: 90,
      fields: [
        instruction(
          locale,
          "input_instruction",
          ["輸入區說明", "Input section instruction"],
          [
            "顯示在輸入內容上方，告訴標記員要閱讀或處理什麼。例：請閱讀以下文章",
            "Shown above the input content to explain what annotators should read or process. Example: Read the following article",
          ],
          ["請閱讀以下內容", "Read the following content"],
        ),
        instruction(
          locale,
          "output_instruction",
          ["作答區說明", "Response section instruction"],
          [
            "顯示在自由文字欄位上方，告訴標記員要輸入什麼。例：請用一句話摘要文章重點",
            "Shown above the free-text field to explain what annotators should enter. Example: Summarize the article in one sentence",
          ],
          ["請輸入回答", "Enter your response"],
        ),
        {
          key: "max_length",
          kind: "number",
          label: word(["最大字數", "Max length"], locale),
          required: false,
          hint: null,
          minimum: 1,
          integer: true,
          default: 512,
        },
      ],
      rejectedKeys: [],
      retiredKeys: ["show_reference", "show_reference_to_annotator"],
    },
  };
  const declared = advanced(locale);
  return Object.fromEntries(
    Object.entries(own).map(([key, entry]) => {
      const extra = declared[key];
      if (extra === undefined) throw new Error(`no stand-in advanced declaration for ${key}`);
      const shared = bypass(locale, BYPASS_ALWAYS_ON.includes(key));
      return [key, { ...entry, fields: [...entry.fields, shared], ...extra }];
    }),
  );
}

const SETTINGS: Record<Locale, Record<string, TaskOutputSettings>> = {
  "zh-TW": outputSettings("zh-TW"),
  en: outputSettings("en"),
};

/** Every output type's agreement metric; `null` when it never has an automatic one. */
const METRICS: Record<string, { name: Words; defaultThreshold: number | null } | null> = {
  single_label: {
    name: ["Krippendorff's Alpha（nominal）", "Krippendorff's Alpha (nominal)"],
    defaultThreshold: 0.8,
  },
  multi_label: {
    name: ["Krippendorff's Alpha（nominal）", "Krippendorff's Alpha (nominal)"],
    defaultThreshold: 0.8,
  },
  single_dimension: {
    name: [
      "ICC（2,1）（Intraclass Correlation Coefficient）",
      "ICC(2,1) (Intraclass Correlation Coefficient)",
    ],
    defaultThreshold: 0.75,
  },
  multi_dimension: {
    name: ["ICC（Intraclass Correlation Coefficient）", "ICC (Intraclass Correlation Coefficient)"],
    defaultThreshold: 0.8,
  },
  sequence_tagging: {
    name: ["Krippendorff 單位化 u-α", "Krippendorff's Unitizing u-α"],
    defaultThreshold: null,
  },
  entity_recognition: {
    name: ["Pairwise Entity-level F1（strict）", "Pairwise Entity-level F1 (strict)"],
    defaultThreshold: 0.8,
  },
  relation_identification: {
    name: ["Pairwise Triple-level F1", "Pairwise Triple-level F1"],
    defaultThreshold: 0.75,
  },
  free_text: null,
};

/** One output type with its name, shipped settings declaration and metric in `locale`. */
function outputType(key: string, name: string, locale: Locale): TaskCreationOutputType {
  const settings = SETTINGS[locale][key];
  if (settings === undefined) throw new Error(`no stand-in settings for ${key}`);
  const metric = METRICS[key];
  if (metric === undefined) throw new Error(`no stand-in agreement metric for ${key}`);
  const agreementMetric = metric && { ...metric, name: word(metric.name, locale) };
  return { key, name, settings, agreementMetric };
}

/** The options in Traditional Chinese, in the backend's configuration order. */
export const OPTIONS_ZH: TaskCreationOptionsData = {
  categories: [
    {
      key: "classification",
      name: "分類",
      selection: "single",
      dryRunSampleRatio: 0.12,
      outputTypes: [
        outputType("single_label", "單一標籤", "zh-TW"),
        outputType("multi_label", "多標籤", "zh-TW"),
      ],
    },
    {
      key: "regression",
      name: "回歸",
      selection: "single",
      dryRunSampleRatio: 0.15,
      outputTypes: [
        outputType("single_dimension", "單維度", "zh-TW"),
        outputType("multi_dimension", "多維度", "zh-TW"),
      ],
    },
    {
      key: "sequence",
      name: "序列",
      selection: "multiple",
      dryRunSampleRatio: 0.15,
      outputTypes: [
        outputType("sequence_tagging", "序列標註", "zh-TW"),
        outputType("entity_recognition", "實體辨識", "zh-TW"),
        outputType("relation_identification", "關係識別", "zh-TW"),
      ],
    },
    {
      key: "generation",
      name: "生成",
      selection: "multiple",
      dryRunSampleRatio: 0.18,
      outputTypes: [outputType("free_text", "自由文字", "zh-TW")],
    },
  ],
  inputTypes: [
    { key: "single_item", name: "單一項目", inputFieldCount: 1, itemNameFallbacks: null },
    {
      key: "item_pair",
      name: "項目對",
      inputFieldCount: 2,
      itemNameFallbacks: ["句子 A", "句子 B"],
    },
  ],
  autoInputGuess: AUTO_INPUT_GUESS,
  limits: LIMITS,
};

/** The options in English. */
export const OPTIONS_EN: TaskCreationOptionsData = {
  categories: [
    {
      key: "classification",
      name: "Classification",
      selection: "single",
      dryRunSampleRatio: 0.12,
      outputTypes: [
        outputType("single_label", "Single Label", "en"),
        outputType("multi_label", "Multi-Label", "en"),
      ],
    },
    {
      key: "regression",
      name: "Regression",
      selection: "single",
      dryRunSampleRatio: 0.15,
      outputTypes: [
        outputType("single_dimension", "Single Dimension", "en"),
        outputType("multi_dimension", "Multi-Dimension", "en"),
      ],
    },
    {
      key: "sequence",
      name: "Sequence",
      selection: "multiple",
      dryRunSampleRatio: 0.15,
      outputTypes: [
        outputType("sequence_tagging", "Sequence Tagging", "en"),
        outputType("entity_recognition", "Entity Recognition", "en"),
        outputType("relation_identification", "Relation Identification", "en"),
      ],
    },
    {
      key: "generation",
      name: "Generation",
      selection: "multiple",
      dryRunSampleRatio: 0.18,
      outputTypes: [outputType("free_text", "Free Text", "en")],
    },
  ],
  inputTypes: [
    { key: "single_item", name: "Single item", inputFieldCount: 1, itemNameFallbacks: null },
    {
      key: "item_pair",
      name: "Item pair",
      inputFieldCount: 2,
      itemNameFallbacks: ["Sentence A", "Sentence B"],
    },
  ],
  autoInputGuess: AUTO_INPUT_GUESS,
  limits: LIMITS,
};

/** A success envelope for the options. */
export function optionsBody(data: TaskCreationOptionsData): TaskCreationOptionsDataResponse {
  return {
    success: true,
    code: "OK",
    message: "Success",
    timestamp: "2026-12-12T08:00:00.000Z",
    traceId: "8c9d0e1f-2a3b-4c4d-8e5f-6a7b8c9d0e1f",
    data,
  };
}

/** The language a request was sent in. */
export function requestLanguage(request: Request): "zh-TW" | "en" {
  return request.headers.get("Accept-Language") === "en" ? "en" : "zh-TW";
}

/** An error envelope; its message is a marker the screen must never show. */
export function optionsErrorResponse(code: string, status: number): Response {
  const body: ErrorResponse = {
    success: false,
    code,
    message: `backend message of ${code}`,
    data: null,
    timestamp: "2026-12-12T08:00:01.000Z",
    traceId: "9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a",
    errors: null,
  };
  return HttpResponse.json(body, { status });
}

/** Answers GET of the options with `answer(request, n)` for the n-th request (1-based). */
export function optionsHandler(
  answer: (request: Request, n: number) => Response | Promise<Response> = (request) =>
    HttpResponse.json(optionsBody(requestLanguage(request) === "en" ? OPTIONS_EN : OPTIONS_ZH)),
): HttpHandler & { count: () => number } {
  let n = 0;
  const handler = http.get(OPTIONS_URL, ({ request }) => {
    n += 1;
    return answer(request, n);
  });
  return Object.assign(handler, { count: () => n });
}
