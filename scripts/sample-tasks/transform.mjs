// transform.mjs — turns the docs/product/ snapshots into the 16 sample tasks `createTask` accepts today (#1104).
//
// The snapshots in docs/product/task-configs/ and docs/product/example-data/ come from the original
// project and are never edited: this module reads them and returns transformed copies, which
// seed.mjs writes to the gitignored scripts/sample-tasks/out/ on every run.
//
// What changes, and why (each item is one line of #1104):
// - configs: drop task_category and typical_tasks (all 16), and absa-va's input_format and
//   cross_utterance, which the whole-configuration check rejects as unknown keys;
// - the output types take their current keys: single_dim -> single_dimension, multi_dim -> multi_dimension;
// - multi-label gains each label's id and children; multi-label-hierarchical gains its leaves' children;
// - nli gains item_names; free-text and mrc gain the two instructions; medical-ner-re and absa-va gain snap_unit;
// - absa-va's data gains a second record, since step one needs at least two;
// - entity-recognition, medical-ner-re and relation-identification: an entity's type becomes label,
//   a triple becomes { e1, rel, e2, relation_type }, and every end turns from inclusive to exclusive.
//
// The first step's choices (categories, output types, input type) are derived from the backend's own
// catalogs, so a renamed category or output type is picked up here without a code change.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const CONFIG_DIR = join(ROOT, "docs/product/task-configs");
export const DATA_DIR = join(ROOT, "docs/product/example-data");
const TASK_MODULE = join(ROOT, "backend/app/modules/task");

/** Output type keys the snapshots still use, and their current names. */
export const RENAMED_OUTPUT_TYPES = {
  single_dim: "single_dimension",
  multi_dim: "multi_dimension",
};

/** Root keys the current whole-configuration check does not accept. */
const RETIRED_ROOT_KEYS = ["task_category", "typical_tasks", "input_format", "cross_utterance"];

/** What each sample adds that the snapshot lacks, by file name. */
const ADDED_FIELDS = {
  nli: { root: { item_names: ["前提", "假設"] } },
  "free-text": {
    free_text: {
      input_instruction: "請閱讀以下文章",
      output_instruction: "請用一兩句話摘要文章重點",
    },
  },
  mrc: {
    free_text: {
      input_instruction: "請閱讀病患的問題與背景知識",
      output_instruction: "請根據背景知識回答病患的問題",
    },
  },
  "medical-ner-re": { entity_recognition: { snap_unit: "character" } },
  "absa-va": { entity_recognition: { snap_unit: "character" } },
};

/**
 * Each sample's column roles. Exactly one input column for 單一項目 and two for 項目對; every
 * column not named stays 未使用. Answer columns get no role at all (Hard Rule 6): they are sent as
 * protected ground truth, and only a public column may have a role.
 */
export const COLUMN_ROLES = {
  "absa-va": { text: "input" },
  "entity-recognition": { text: "input" },
  "free-text": { text: "input" },
  "medical-ner-re": { text: "input" },
  mrc: { question: "input", background: "evidence" },
  "multi-dim": { translation: "input", source: "evidence" },
  "multi-label-hierarchical": { text: "input" },
  "multi-label": { text: "input" },
  nli: { Premise: "input", Hypothesis: "input" },
  "relation-identification": { text: "input" },
  "review-flow-dry-run": { text: "input" },
  "review-flow-official-multi": { text: "input" },
  "review-flow-official-single": { text: "input" },
  "sequence-tagging": { text: "input" },
  "single-dim": { text: "input" },
  "single-label": { text: "input" },
};

/**
 * Each dataset's columns by kind; every column has to be in one of the two lists. The answers are
 * the columns docs/product/README.md lists, together with what gives an answer away: free-text's
 * second summary, absa-va's list of unfinished annotations and the passage nli's label rests on.
 */
const COLUMN_KINDS = {
  "absa-va": {
    public: ["id", "utterances", "text"],
    answer: ["gold_triplets", "incomplete_annotations"],
  },
  "entity-recognition": { public: ["id", "text"], answer: ["gold_entities"] },
  "free-text": { public: ["id", "text"], answer: ["reference", "gold_answer"] },
  "medical-ner-re": {
    public: ["id", "text"],
    answer: ["entities", "relation_types", "triples"],
  },
  mrc: {
    public: ["article_id", "angle", "instruction", "background", "question"],
    answer: ["answer"],
  },
  "multi-dim": { public: ["id", "source", "translation"], answer: ["gold_scores"] },
  "multi-label-hierarchical": { public: ["id", "text"], answer: ["gold_labels"] },
  "multi-label": { public: ["id", "text"], answer: ["gold_labels"] },
  nli: {
    public: ["ID", "Title", "Premise", "Hypothesis", "Source ID", "Source URL"],
    answer: ["Label", "Evidence"],
  },
  "relation-identification": {
    public: ["id", "text"],
    answer: ["entities", "relation_types", "triples"],
  },
  "review-flow-dry-run": { public: ["id", "text"], answer: ["gold_label"] },
  "review-flow-official-multi": { public: ["id", "text"], answer: ["gold_label"] },
  "review-flow-official-single": { public: ["id", "text"], answer: ["gold_label"] },
  "sequence-tagging": { public: ["id", "text"], answer: ["spans"] },
  "single-dim": { public: ["id", "text"], answer: ["gold_score"] },
  "single-label": { public: ["id", "text"], answer: ["gold_label"] },
};

/** Every column of `records`, in first-seen order. */
export function columnsOf(records) {
  return [...new Set(records.flatMap((record) => Object.keys(record)))];
}

/**
 * The classification sent with one dataset, as `createTask` takes it.
 *
 * @param {string} name the file name without `.json`
 * @param {object[]} records the transformed records
 * @returns {{ public: string[], answer: string[], split: string[], other: string[] }}
 * @throws {Error} when a column is in neither list, so a new column is never sent as public
 */
export function classificationFor(name, records) {
  const kinds = COLUMN_KINDS[name];
  const columns = columnsOf(records);
  const unknown = columns.filter(
    (column) => !kinds.public.includes(column) && !kinds.answer.includes(column),
  );
  if (unknown.length > 0) {
    throw new Error(`${name}: ${unknown.join(", ")}: neither public nor an answer`);
  }
  const of = (list) => list.filter((column) => columns.includes(column));
  return { public: of(kinds.public), answer: of(kinds.answer), split: [], other: [] };
}

/**
 * absa-va's second record, written for these samples: a short self-authored YouTube-style thread
 * like the first. It holds only the input fields task creation reads, never an answer field, so
 * no answer is written into this script (Hard Rule 6).
 */
const ABSA_SECOND_RECORD = {
  id: "absa-002",
  utterances: [
    { utt_id: 0, speaker: "commenter-a", text: "這台吸塵器吸力很強，但是噪音有點大" },
    { utt_id: 1, speaker: "commenter-b", text: "我家那台也是，晚上用會吵到鄰居" },
  ],
  text: "@commenter-a: 這台吸塵器吸力很強，但是噪音有點大\n@commenter-b: 我家那台也是，晚上用會吵到鄰居",
};

/** A deep copy of plain JSON. */
function clone(value) {
  return structuredClone(value);
}

/** A multi_label option tree with an id on every node and children on every leaf. */
function completeLabelTree(options) {
  return options.map((option) => {
    const node = { id: option.id ?? option.name, ...option };
    node.children = Array.isArray(option.children) ? completeLabelTree(option.children) : [];
    return node;
  });
}

/**
 * The current form of one snapshot configuration.
 *
 * @param {string} name the file name without `.json`, e.g. `absa-va`
 * @param {object} snapshot the parsed snapshot; not changed
 * @returns {object} a new configuration
 */
export function transformConfig(name, snapshot) {
  const config = clone(snapshot);
  for (const key of RETIRED_ROOT_KEYS) delete config[key];
  const added = ADDED_FIELDS[name] ?? {};
  Object.assign(config, clone(added.root ?? {}));
  config.outputs = config.outputs.map((output) => {
    const type = RENAMED_OUTPUT_TYPES[output.type] ?? output.type;
    const settings = { ...output.config, ...clone(added[type] ?? {}) };
    if (type === "multi_label") settings.label_options = completeLabelTree(settings.label_options);
    return { type, config: settings };
  });
  return config;
}

/** An end of a span or triple with an exclusive end. */
function exclusive({ text, start, end }) {
  return { text, start, end: end + 1 };
}

/** An entity `{ text, type, start, end }` (end inclusive) as `{ text, label, start, end }` (end exclusive). */
function entity({ text, type, start, end }) {
  return { text, label: type, start, end: end + 1 };
}

/** A snapshot triple as `{ e1, rel, e2, relation_type }`, ends exclusive. */
function triple(item) {
  return {
    e1: exclusive(item.entity1),
    rel: item.relation.text,
    e2: exclusive(item.entity2),
    relation_type: item.relation_type,
  };
}

/** One snapshot record in the current shape. */
function transformRecord(name, record) {
  const next = clone(record);
  if (name === "entity-recognition") next.gold_entities = record.gold_entities.map(entity);
  if (name === "medical-ner-re" || name === "relation-identification") {
    next.entities = record.entities.map(entity);
    next.triples = record.triples.map(triple);
  }
  return next;
}

/**
 * The current form of one snapshot dataset.
 *
 * @param {string} name the file name without `.json`
 * @param {object[]} records the parsed snapshot; not changed
 * @returns {object[]} new records
 */
export function transformRecords(name, records) {
  const next = records.map((record) => transformRecord(name, record));
  if (name === "absa-va" && next.length < 2) next.push(clone(ABSA_SECOND_RECORD));
  return next;
}

/** Every `{ start, end }` object in `value`, with the path that leads to it. */
function* positioned(value, path) {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) yield* positioned(item, [...path, index]);
    return;
  }
  if (value === null || typeof value !== "object") return;
  if (Number.isInteger(value.start) && Number.isInteger(value.end)) yield { path, span: value };
  for (const [key, item] of Object.entries(value)) yield* positioned(item, [...path, key]);
}

/**
 * Checks every positioned value of every record against the record's `text`: the range is
 * `0 <= start < end <= text.length`, and where the value names its text, `text.slice(start, end)`
 * equals it. Positions are JavaScript string indices, which for these files are code points.
 *
 * @param {object[]} records transformed records
 * @returns {{ checked: number, problems: string[] }}
 */
export function checkPositions(records) {
  const problems = [];
  let checked = 0;
  for (const [row, record] of records.entries()) {
    const source = record.text;
    for (const { path, span } of positioned(record, [])) {
      checked += 1;
      const where = `record ${String(row + 1)} ${path.join(".")}`;
      if (typeof source !== "string") {
        problems.push(`${where}: the record has no text to check against`);
        continue;
      }
      const { start, end } = span;
      if (start < 0 || start >= end || end > source.length) {
        problems.push(`${where}: [${String(start)}, ${String(end)}) is outside the text`);
      } else if (typeof span.text === "string" && source.slice(start, end) !== span.text) {
        problems.push(
          `${where}: text[${String(start)}:${String(end)}] is "${source.slice(start, end)}", not "${span.text}"`,
        );
      }
    }
  }
  return { checked, problems };
}

/** The backend's creation options and output-type catalog. */
export function loadCatalogs(taskModule = TASK_MODULE) {
  const read = (file) => JSON.parse(readFileSync(join(taskModule, file), "utf8"));
  return { options: read("creation_options.json"), outputTypes: read("output_types.json") };
}

/**
 * What the first step of New Task must choose for `config`, with the zh-TW names the page shows.
 *
 * @param {object} config a transformed configuration
 * @param {{ options: object, outputTypes: object[] }} catalogs from `loadCatalogs`
 * @returns {{ inputType: { key: string, name: string }, categories: { key: string, name: string, outputs: { key: string, name: string }[], control: "radio" | "checkbox" }[] }}
 */
export function selectionFor(config, catalogs) {
  const inputType = catalogs.options.inputTypes.find((entry) => entry.key === config.input_type);
  if (inputType === undefined) throw new Error(`unknown input type ${String(config.input_type)}`);
  const categories = [];
  for (const output of config.outputs) {
    const category = catalogs.options.categories.find((entry) =>
      entry.outputTypes.includes(output.type),
    );
    const type = catalogs.outputTypes.find((entry) => entry.key === output.type);
    if (category === undefined || type === undefined) {
      throw new Error(`output type ${String(output.type)} is in no category`);
    }
    let chosen = categories.find((entry) => entry.key === category.key);
    if (chosen === undefined) {
      chosen = {
        key: category.key,
        name: category.name["zh-TW"],
        control: category.selection === "single" ? "radio" : "checkbox",
        outputs: [],
      };
      categories.push(chosen);
    }
    chosen.outputs.push({ key: type.key, name: type.name["zh-TW"] });
  }
  return { inputType: { key: inputType.key, name: inputType.name["zh-TW"] }, categories };
}

/** The task name each sample is created under; reruns find existing tasks by it. */
export function taskNameFor(name) {
  return `[範例] ${name}`;
}

/**
 * Every sample: a configuration file paired with the data file of the same name. A data file
 * without a configuration (review-flow-iaa-failed) is left out.
 *
 * @returns {{ name: string, taskName: string, config: object, records: object[], roles: Record<string, string>, classification: ReturnType<typeof classificationFor>, selection: ReturnType<typeof selectionFor> }[]}
 */
export function buildSampleTasks({
  configDir = CONFIG_DIR,
  dataDir = DATA_DIR,
  catalogs = loadCatalogs(),
  names = Object.keys(COLUMN_ROLES),
} = {}) {
  return names.map((name) => {
    const read = (dir) => JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"));
    const config = transformConfig(name, read(configDir));
    const records = transformRecords(name, read(dataDir));
    return {
      name,
      taskName: taskNameFor(name),
      config,
      records,
      roles: COLUMN_ROLES[name],
      classification: classificationFor(name, records),
      selection: selectionFor(config, catalogs),
    };
  });
}
