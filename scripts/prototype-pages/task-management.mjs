// task-management.mjs — the task list and the steps of New Task (#1105).
//
// Both sides show the same made-up data: the product gets the tasks the
// prototype's list draws, and both read the same files of docs/product/example-data.

import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { buildSampleTasks } from "../sample-tasks/transform.mjs";
import { known, open } from "./task-management.differences.mjs";

const REPO = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, REPO), "utf8");
const LIST = {
  prototype: "pages/task-management/task-list.html",
  frontend: "/task-management/task-list",
};
const NEW = {
  prototype: "pages/task-management/task-new.html",
  frontend: "/task-management/task-new",
};
const TASKS_API = "**/api/v1/tasks?**";
// The prototype's own names of two output types.
const PRODUCT_KEYS = { single_dim: "single_dimension", multi_dim: "multi_dimension" };

/** The tasks the prototype's list draws, read from the prototype itself. */
export function prototypeTasks() {
  const window = {};
  runInNewContext(read("design/prototype/pages/task-management/task-list.data.js"), { window });
  return window.LabelSuiteTaskListData.tasks;
}

async function seed(stack) {
  const main = await stack.account("王小明");
  const empty = await stack.account("林小華");
  const barred = await stack.account("陳小美", "super_admin");
  for (const task of prototypeTasks()) {
    const outputs = task.outputTypes.map((type) => PRODUCT_KEYS[type] ?? type);
    await stack.taskDb(
      ...["add", "--creator", main.email, "--name", task.nameZh, "--status", task.status],
      ...["--outputs", outputs.join(","), "--updated-at", `${task.updatedAt}T12:00:00+08:00`],
      ...["--member", `${main.email}:project_leader`],
    );
  }
  return { main, empty, barred };
}

// ---- The task list ----

// A state of the list: the query on each side (the prototype also needs to know
// who looks at it) and the steps on each side.
function list(name, { query = "", state = "", prototype = [], frontend = [], ...view }) {
  const role = "?task_role=project_leader";
  const [mine, theirs] = [query, state].map((part) => (part === "" ? "" : `&${part}`));
  return {
    name: `list-${name}`,
    ...view,
    prototype: { url: `${LIST.prototype}${role}${mine}${theirs}`, steps: prototype },
    frontend: { url: `${LIST.frontend}${query === "" ? "" : `?${query}`}`, steps: frontend },
  };
}

const TRIGGER = (nth) => `role=search >> [data-slot=filter-trigger] >> nth=${nth}`;
const both = (...steps) => ({ prototype: steps, frontend: steps });
const same = (selector) => ({ prototype: selector, frontend: selector });
const button = (name) => `role=button[name="${name}"]`;
const DRAFT = "醫療文本情感分類";
const DELETE = [
  { click: `tr:has-text("${DRAFT}") >> role=button[name="刪除"]` },
  { see: "role=heading[name=/刪除任務/]" },
];
const CONFIRM = { click: '[role$=dialog] >> role=button[name="刪除"]' };

const LIST_ELEMENTS = [
  { name: "title", prototype: "#pageTitle", frontend: "main >> h1" },
  { name: "new task button", prototype: "#newTaskBtn", frontend: "main >> text=新增任務" },
  { name: "head", prototype: "#thStatus", frontend: "main >> th >> nth=3" },
  {
    name: "edit button",
    prototype: ".mini-btn-primary >> nth=0",
    frontend: "main >> td >> text=編輯 >> nth=0",
  },
  {
    name: "delete button",
    prototype: ".mini-btn-danger >> nth=0",
    frontend: "main >> td >> text=刪除 >> nth=0",
  },
  {
    name: "current page number",
    prototype: "#paginationControls .page-btn.active",
    frontend: "main >> [aria-current=page]",
  },
];

const listViews = [
  list("default", { elements: LIST_ELEMENTS }),
  list("default-dark", { theme: "dark", elements: LIST_ELEMENTS }),
  list("default-english", { language: "en" }),
  list("default-phone", { width: 390 }),
  list("filter-open", {
    prototype: [{ click: "#statusFilter .filter-btn" }],
    frontend: [{ click: TRIGGER(2) }],
  }),
  list("filter-chosen", {
    prototype: [
      { click: "#statusFilter .filter-btn" },
      { click: '#statusFilter >> role=option[name="草稿"]' },
    ],
    frontend: [{ click: TRIGGER(2) }, { click: 'role=option[name="草稿"]' }],
  }),
  list("filter-cleared", {
    query: "status=draft",
    prototype: [{ click: "#clearFiltersBtn" }],
    frontend: [{ click: "[data-slot=list-toolbar-clear]" }],
  }),
  list(
    "search-found",
    both({ fill: ["role=searchbox", "醫療"] }, { press: ["role=searchbox", "Enter"] }),
  ),
  list("search-nothing", {
    ...both({ fill: ["role=searchbox", "沒有這個任務"] }, { see: "text=找不到符合條件的任務" }),
    elements: [{ name: "clear all filters", ...same(button("清除所有篩選")) }],
  }),
  list("sorted-by-name", both({ click: "th >> nth=0 >> button" })),
  list("delete-asked", {
    ...both(...DELETE),
    elements: [
      {
        name: "dialog title",
        prototype: "#deleteTaskModalTitle",
        frontend: "[role$=dialog] >> h2",
      },
      { name: "dialog cancel", ...same('[role$=dialog] >> role=button[name="取消"]') },
      { name: "dialog delete", ...same('[role$=dialog] >> role=button[name="刪除"]') },
    ],
  }),
  list(
    "delete-cancelled",
    both(...DELETE, { click: '[role$=dialog] >> role=button[name="取消"]' }),
  ),
  list("delete-failed", {
    state: "sim_delete_error=1",
    answers: [{ url: "**/api/v1/tasks/*", status: 500 }],
    elements: [{ name: "error notice", prototype: "#toast", frontend: "[data-slot=toast]" }],
    ...both(...DELETE, CONFIRM),
  }),
  list("empty", { state: "view=empty", as: "empty" }),
  list("load-failed", { state: "view=error", answers: [{ url: TASKS_API, status: 500 }] }),
  list("loading", { state: "view=skeleton", answers: [{ url: TASKS_API, status: "never" }] }),
  list("no-permission", {
    state: "view=denied&keyword=醫療",
    as: "barred",
    // The page is open when the permission goes; the next search is refused.
    without: [["super_admin", "task.list.view"]],
    frontend: [{ fill: ["role=searchbox", "醫療"] }, { see: "text=無法開啟任務列表" }],
  }),
  // The last of the list, because it takes a task away.
  list("deleted", both(...DELETE, CONFIRM, { see: "text=任務已移至封存" })),
];

// ---- New Task ----

const NEXT = { click: button("下一步") };

// The example data a kind of task uses, its choices of step one and the use of
// each column (every other column is not used).
const KINDS = {
  "single-label": [["分類", "單一標籤"], { text: "Input", gold_label: "Output" }],
  "multi-label-hierarchical": [["分類", "多標籤"], { text: "Input", gold_labels: "Output" }],
  "single-dim": [["回歸", "單維度"], { text: "Input", gold_score: "Output" }],
  "multi-dim": [
    ["回歸", "多維度"],
    { source: "Evidence", translation: "Input", gold_scores: "Output" },
  ],
  "sequence-tagging": [["序列", "序列標註"], { text: "Input", spans: "Output" }],
  "entity-recognition": [["序列", "實體辨識"], { text: "Input", gold_entities: "Output" }],
  "relation-identification": [
    ["序列", "關係識別"],
    { text: "Input", entities: "Output", triples: "Output" },
  ],
  "medical-ner-re": [
    ["序列", "實體辨識", "關係識別"],
    { text: "Input", entities: "Output", triples: "Output" },
  ],
  "free-text": [["生成", "自由文字"], { text: "Input", gold_answer: "Output" }],
};
const ROLES = { Input: "Input（輸入）", Output: "Output（輸出）", Evidence: "Evidence（背景）" };

// The product reads a marked place as spec 03-02 writes it (the end is not in it,
// `label`), the prototype as its own example files do; the records are the same.
const samples = new Map(buildSampleTasks().map(({ name, records }) => [name, records]));
const exampleFile = (side, kind) => ({
  name: `${kind}.json`,
  mimeType: "application/json",
  text:
    side === "prototype"
      ? read(`docs/product/example-data/${kind}.json`)
      : `${JSON.stringify(samples.get(kind), null, 2)}\n`,
});
const columnsOf = (kind) => Object.keys(samples.get(kind)[0]);

const FILE_INPUT = { prototype: "#datasetFileInput", frontend: 'input[type="file"]' };
const NAME_FIELD = { prototype: "#taskNameInput", frontend: 'role=textbox[name="任務名稱"]' };
const uploaded = (side, kind) => [
  { upload: [FILE_INPUT[side], exampleFile(side, kind)] },
  { see: side === "prototype" ? "#inlineDatasetPreview table" : "role=combobox >> nth=0" },
];

// Step one filled in, on one side.
function basics(side, kind) {
  const [chips, roles] = KINDS[kind];
  const chip = (name) =>
    side === "prototype"
      ? `.task-type-chip:has-text("${name}") >> nth=0`
      : `[role=checkbox]:text-is("${name}"), [role=radio]:text-is("${name}"), label:text-is("${name}") >> nth=0`;
  const role = (column) =>
    side === "prototype"
      ? `#inlineDatasetPreview th:has(.inline-preview-col-label:text-is("${column}")) select`
      : `role=combobox[name="角色：${column}"]`;
  return [
    { fill: [NAME_FIELD[side], "示範任務"] },
    ...uploaded(side, kind),
    ...[...chips, "單一項目"].map((name) => ({ click: chip(name) })),
    ...columnsOf(kind).map((column) => ({
      select: [role(column), ROLES[roles[column]] ?? "— 不使用 —"],
    })),
  ];
}

// The product's step 欄位分類, which the frozen prototype does not have.
const classified = (kind) => [
  NEXT,
  ...columnsOf(kind).map((column) => ({
    select: [`role=combobox[name="${column} 的分類"]`, "可公開"],
  })),
  { click: 'role=radio[name="有，上傳前已經去識別化"]' },
  { fill: ['role=textbox[name="審查依據"]', "編造的資料，沒有真實個資。"] },
];

const LABEL_CONFIG = { prototype: "#s2CardTitle", frontend: 'role=heading[name="標記設定檔"]' };
const toLabelConfig = (side, kind) => [
  ...basics(side, kind),
  ...(side === "frontend" ? classified(kind) : []),
  NEXT,
  { see: LABEL_CONFIG[side] },
];
const COUNT = 'role=spinbutton[name="每回合抽樣筆數"]';
const toStartup = (side) => [...toLabelConfig(side, "single-label"), NEXT, { see: COUNT }];
const toGuidelines = (side) => [
  ...toStartup(side),
  { fill: [COUNT, "2"] },
  NEXT,
  { see: 'role=textbox[name="標記說明內容"]' },
];

// A state of New Task: `steps` gives the steps of one side.
function create(name, steps, view = {}) {
  const { path = {}, ...rest } = view;
  const side = (which) => ({
    url: NEW[which],
    steps: steps(which),
    ...(path[which] ? { path: path[which] } : {}),
  });
  return { name: `new-${name}`, ...rest, prototype: side("prototype"), frontend: side("frontend") };
}

const jsonFile = (name, text) => ({ name, mimeType: "application/json", text });
const leave = [{ click: button("取消") }, { see: "text=離開此頁面？" }];
const PDF = { name: "guide.pdf", mimeType: "application/pdf", text: "%PDF-1.4\n% made up\n" };
const PICKER = {
  prototype: "#annotatorGuidelineFileInput",
  frontend: 'role=region[name="提供給標記員"] >> input[type="file"]',
};
const NEW_ELEMENTS = [
  { name: "title", prototype: "#pageTitle", frontend: "main >> h1" },
  {
    name: "card title",
    prototype: "#s1CardTitle",
    frontend: 'main >> role=heading[name="基本資料"]',
  },
  { name: "name field", ...NAME_FIELD },
  { name: "cancel button", prototype: "#cancelBtn", frontend: button("取消") },
];

const CONFIG_ELEMENTS = [
  {
    name: "option name",
    prototype: "#schemaFields input[type=text] >> nth=0",
    frontend: 'role=textbox[name="標籤選項 1"]',
  },
  { name: "chosen format button", ...same(button("YAML")) },
  { name: "other format button", ...same(button("JSON")) },
  { name: "code", ...same('role=textbox[name="YAML / JSON 設定"]') },
  { name: "save button, nothing to save", ...same(button("儲存")) },
  { name: "upload settings button", ...same(button("上傳設定檔（YAML / JSON）")) },
];

const newViews = [
  create("basics-blank", () => [], { elements: NEW_ELEMENTS }),
  create("basics-blank-dark", () => [], { theme: "dark", elements: NEW_ELEMENTS }),
  create("basics-blank-english", () => [], { language: "en" }),
  create("basics-blank-phone", () => [], { width: 390 }),
  create("basics-uploaded", (side) => uploaded(side, "single-label")),
  create("basics-filled", (side) => basics(side, "single-label"), {
    elements: [
      { name: "next button", ...same(button("下一步")) },
      {
        name: "chosen chip",
        prototype: '.task-type-chip:has-text("分類") >> nth=0',
        frontend: 'role=checkbox[name="分類"]',
      },
      { name: "chip", ...same('role=radio[name="項目對"]') },
      { name: "use of a column", ...same('role=combobox[name="角色：text"]') },
      { name: "remove file button", ...same(button("移除檔案")) },
    ],
  }),
  create("basics-filled-phone", (side) => basics(side, "single-label"), { width: 390 }),
  create("basics-dataset-preview", (side) => [
    ...uploaded(side, "single-label"),
    { click: side === "prototype" ? "#datasetFileList button >> nth=0" : button("預覽資料集") },
  ]),
  create("basics-dataset-removed", (side) => [
    ...uploaded(side, "single-label"),
    { click: side === "prototype" ? "#datasetFileList button >> nth=1" : button("移除檔案") },
  ]),
  create("basics-wrong-file", (side) => [
    { upload: [FILE_INPUT[side], { name: "notes.txt", mimeType: "text/plain", text: "a" }] },
  ]),
  create("basics-one-record", (side) => [
    { upload: [FILE_INPUT[side], jsonFile("one.json", '[{"text":"一"}]')] },
  ]),
  // Only the product has this step.
  {
    ...create("classification", () => []),
    prototype: undefined,
    frontend: {
      url: NEW.frontend,
      steps: [...basics("frontend", "single-label"), ...classified("single-label")],
    },
  },
  ...Object.keys(KINDS).map((kind) =>
    create(`config-${kind}`, (side) => toLabelConfig(side, kind), {
      elements: kind === "single-label" ? CONFIG_ELEMENTS : [],
    }),
  ),
  create("config-single-label-phone", (side) => toLabelConfig(side, "single-label"), {
    width: 390,
  }),
  create("config-medical-ner-re-dark", (side) => toLabelConfig(side, "medical-ner-re"), {
    theme: "dark",
  }),
  create("startup", toStartup, {
    elements: [
      { name: "sample count", ...same(COUNT) },
      { name: "help button", ...same(button("抽樣筆數規則")) },
      { name: "back button", ...same(button("上一步")) },
    ],
  }),
  create("startup-blank-count", (side) => [...toStartup(side), { fill: [COUNT, ""] }]),
  create("startup-too-many", (side) => [...toStartup(side), { fill: [COUNT, "5"] }]),
  create("startup-phone", toStartup, { width: 390 }),
  create("guidelines", toGuidelines, {
    elements: [
      { name: "guideline text", ...same('role=textbox[name="標記說明內容"]') },
      { name: "create button", ...same(button("建立任務")) },
    ],
  }),
  create("guidelines-phone", toGuidelines, { width: 390 }),
  create("guidelines-file", (side) => [
    ...toGuidelines(side),
    { upload: [PICKER[side], PDF] },
    { see: "text=guide.pdf" },
  ]),
  create("guidelines-wrong-file", (side) => [
    ...toGuidelines(side),
    { upload: [PICKER[side], { name: "notes.txt", mimeType: "text/plain", text: "a" }] },
  ]),
  create("back-to-startup", (side) => [...toGuidelines(side), { click: button("上一步") }]),
  create("cancel-untouched", () => [{ click: button("取消") }], { path: LIST, parts: ["result"] }),
  create("leave-asked", (side) => [{ fill: [NAME_FIELD[side], "示範任務"] }, ...leave], {
    // The safe button of a dialog looks the same in both of them.
    elements: [{ name: "dialog cancel", ...same(`[role$=dialog] >> ${button("繼續編輯")}`) }],
  }),
  create("leave-stayed", (side) => [
    { fill: [NAME_FIELD[side], "示範任務"] },
    ...leave,
    { click: button("繼續編輯") },
  ]),
  create(
    "leave-left",
    (side) => [{ fill: [NAME_FIELD[side], "示範任務"] }, ...leave, { click: button("離開") }],
    { path: LIST, parts: ["result"] },
  ),
  create("leave-escape", (side) => [
    { fill: [NAME_FIELD[side], "示範任務"] },
    ...leave,
    { press: ["body", "Escape"] },
  ]),
  create(
    "created",
    (side) => [
      ...toGuidelines(side),
      { click: button("建立任務") },
      { see: 'role=heading[name="示範任務"]' },
    ],
    {
      parts: ["result"],
      path: {
        prototype: "pages/task-management/task-detail.html",
        frontend: "/task-management/task-detail",
      },
    },
  ),
];

export default {
  seed,
  known,
  open,
  // The shell around the page is another page's comparison.
  ignore: {
    prototype: ["#sharedSidebarMount", ".workspace-tab-bar"],
    frontend: ["header[data-collapsed]", "[data-testid=workspace-tab-bar]"],
  },
  hide: { prototype: [".proto-toggle-bar"] },
  ids: ["task_id"],
  scaffold: ["task_role", "view", "sim_delete_error"],
  views: [...listViews, ...newViews],
};
