// task-management.differences.mjs — the differences of the task list and New Task
// that were seen before (#1105). `known` holds what a ruling accepts, `open` what
// waits for the maintainer; the known ones are tried first. The reasons and what
// the spec says are in docs/development/workflow/prototype-comparison-report.mdx.
//
// `match` lists whole lines of the report. A value that is not exactly the one
// that was looked at, or ruled on, is a NEW difference, so nothing is covered here
// that only looks like it. A pattern is for lines that differ in one listed word.

const issue = (number, comment) =>
  `https://github.com/label-suite/label-suite/issues/${number}#issuecomment-${comment}`;
const SPEC_NEW = "docs/specs/03-task-management/02-task-new.mdx";
const NEW = /^new-/;
const BASICS = /^new-(basics|leave)-/;
const CONFIG = /^new-config-/;
const ENGLISH = /^new-basics-blank-english$/;
const MEDICAL = /^new-config-medical-ner-re(-dark)?$/;
const RELATIONS = /^new-config-(relation-identification|medical-ner-re(-dark)?)$/;

const mine = (line) => `only in the prototype: ${line}`;
const theirs = (line) => `only in the product: ${line}`;
const oneOf = (words) =>
  `(${words.map((word) => word.replace(/[()[\]{}+.*?$^|\\]/g, "\\$&")).join("|")})`;
const pattern = (source) => new RegExp(`^${source}$`);

// The marked places of the example data, as the prototype writes them.
const ENTITY_PLACES = [
  [2, 3],
  [5, 9],
  [10, 12],
  [14, 18],
  [20, 21],
  [24, 27],
  [28, 29],
];
const MEDICAL_PLACES = [
  [1, 3],
  [6, 8],
  [30, 31],
  [36, 38],
  [42, 43],
  [47, 48],
  [50, 51],
  [56, 57],
  [61, 62],
  [69, 71],
  [75, 79],
];
const places = [...ENTITY_PLACES, ...MEDICAL_PLACES].flatMap(([start, end]) => [
  mine(`(${start}, ${end})`),
  theirs(`(${start}, ${end + 1})`),
]);

// The relation types only the product brings in, of the two example files.
const TYPES = [
  "causes",
  ...["treats", "located_in", "diagnoses", "prevents"],
  ...["bodyLocation", "adverseOutcome", "typicalTest", "diagnosis", "possibleTreatment"],
];
// The parts of the prefilled triples: a side with its place, and the trigger.
const TRIPLE_PARTS = [
  ...["高血壓 (0,3)", "動脈硬化 (14,18)", "冠狀動脈心臟病 (23,30)", "腦中風 (31,34)"],
  ...["Amlodipine (45,55)", "導致", "引發", "控制"],
  ...["左心耳 (1,4)", "左心房 (6,9)", "淤滯 (42,44)", "血栓 (47,49)", "血栓 (50,52)"],
  ...["腦部 (56,58)", "器官 (61,63)", "腦中風 (69,72)", "全身性栓塞 (75,80)"],
  ...["位於", "產生", "形成", "流至", "造成"],
];

const OUTPUT_TYPES = [
  ...["單一標籤", "多標籤", "單維度", "多維度"],
  ...["序列標註", "實體辨識", "關係識別", "自由文字"],
];
const SETTINGS = '"YAML / JSON 設定"';
const COUNT = 'spinbutton "每回合抽樣筆數"';

export const known = [
  {
    id: "K01",
    what: "The page title is 24px, the nearest step of the type scale to 28px",
    ruling: issue(1115, 7938831220),
    in: "style",
    match: ["title font-size: 28px -> 24px"],
  },
  {
    id: "K02",
    what: "Borders, sizes and the ground of the shared buttons",
    ruling: issue(1164, 7940685949),
    in: "style",
    match: [
      pattern(
        "(new task|cancel|next|create|(chosen|other) format) button border-width: 0px -> 1px",
      ),
      ...[
        "cancel button padding: 8px 12px -> 0px 16px",
        "back button padding: 10px 20px -> 0px 12px",
      ],
      ...[
        "next button padding: 10px 20px -> 0px 12px",
        "create button padding: 10px 20px -> 0px 16px",
      ],
      pattern("(chosen|other) format button padding: 6px 12px -> 0px 10px"),
      "save button, nothing to save padding: 10px 20px -> 0px 16px",
      "upload settings button padding: 5px 12px -> 0px 10px",
      ...[
        "dialog cancel padding: 10px 20px -> 0px 16px",
        "dialog delete padding: 10px 20px -> 0px 12px",
      ],
      pattern(
        "(back button|dialog cancel) border-color: rgb\\(226 232 240\\) -> rgb\\(199 210 254\\)",
      ),
      pattern("(back button|dialog cancel) background-color: transparent -> rgb\\(255 255 255\\)"),
    ],
  },
  {
    id: "K03",
    what: "A fifth step, 欄位分類, which the frozen page does not have",
    ruling: issue(1384, 8013324176),
    views: NEW,
    in: "words",
    match: [
      mine("依序完成四個步驟以建立標記任務"),
      theirs("依序完成五個步驟以建立標記任務"),
      ...[theirs("欄位分類"), theirs("5")],
    ],
  },
  {
    id: "K03-english",
    what: "The same in English",
    ruling: issue(1384, 8013324176),
    views: ENGLISH,
    in: "words",
    match: [
      mine("Complete four steps to create an annotation task"),
      theirs("Complete five steps to create an annotation task"),
      theirs("Column classification"),
    ],
  },
  // The number of the step one is on: the product is one further.
  ...[
    ["2", CONFIG],
    ["3", /^new-(startup|back-to-startup)/],
    ["4", /^new-guidelines/],
  ].map(([step, views]) => ({
    id: `K03-step${step}`,
    what: `The same, on the prototype's step ${step}`,
    ruling: issue(1384, 8013324176),
    views,
    in: "words",
    match: [mine(step)],
  })),
  {
    id: "K04",
    what: "Step one: no title 任務類型, no （可多選）, no English beside a category",
    ruling: issue(759, 7622856848),
    views: BASICS,
    match: [
      ...[mine("任務類型 *"), mine("Task type *")],
      ...[mine("輸出類型（可多選）"), theirs("輸出類型")],
      ...[mine("Output type (multi-select)"), theirs("Output type")],
      ...[mine('checkbox "回歸（Regression）"'), theirs('checkbox "回歸"')],
      ...[mine('checkbox "序列（Sequence）"'), theirs('checkbox "序列"')],
      ...[mine('checkbox "生成（Generation）"'), theirs('checkbox "生成"')],
    ],
  },
  {
    id: "K04-off",
    what: "The same for 分類 while it is not chosen",
    ruling: issue(759, 7622856848),
    views: /^new-(leave-|basics-(?!filled))/,
    match: [mine('checkbox "分類（Classification）"'), theirs('checkbox "分類"')],
  },
  {
    id: "K04-on",
    what: "The same for 分類 while it is chosen",
    ruling: issue(759, 7622856848),
    views: /^new-basics-filled/,
    match: [mine('checkbox "分類（Classification）" (on)'), theirs('checkbox "分類" (on)')],
  },
  {
    id: "K05",
    what: "The English title is New Task",
    ruling: issue(759, 7622856848),
    views: ENGLISH,
    match: [mine("New task"), theirs("New Task")],
  },
  {
    id: "K06",
    what: "The name of an uploaded file opens its preview too",
    ruling: issue(759, 7622856848),
    views: BASICS,
    match: ["single-label.json", "one.json"].flatMap((file) => [
      mine(file),
      theirs(`button "${file}"`),
    ]),
  },
  ...[
    ["input", /^new-basics-(uploaded|dataset-preview|one-record)$/, [theirs("請先選擇輸入類型")]],
    ["one-record", /^new-basics-one-record$/, [theirs("資料集至少要 2 筆資料，目前只有 1 筆")]],
    [
      "wrong-file",
      /^new-basics-wrong-file$/,
      [
        mine("不支援此格式，請上傳 JSON 檔案（.json）"),
        theirs("「notes.txt」：不支援此格式，請上傳 JSON 檔案（.json）"),
      ],
    ],
  ].map(([part, views, match]) => ({
    id: `K07-${part}`,
    what: "Step one says at once what is missing, and names the refused file",
    ruling: issue(759, 7626507412),
    views,
    match,
  })),
  // Only the button of a type the view has chosen.
  ...[
    ["single-label", /^new-config-single-label(-phone)?$/, ["單一標籤"]],
    ["multi-label", /^new-config-multi-label-hierarchical$/, ["多標籤"]],
    ["single-dim", /^new-config-single-dim$/, ["單維度"]],
    ["multi-dim", /^new-config-multi-dim$/, ["多維度"]],
    ["sequence", /^new-config-sequence-tagging$/, ["序列標註"]],
    ["entity", /^new-config-entity-recognition$/, ["實體辨識"]],
    ["relation", /^new-config-relation-identification$/, ["關係識別"]],
    ["both", MEDICAL, ["實體辨識", "關係識別"]],
    ["free-text", /^new-config-free-text$/, ["自由文字"]],
  ].map(([part, views, types]) => ({
    id: `K08-${part}`,
    what: "One template button for each chosen output type",
    ruling: issue(761, 7686847213),
    views,
    match: types.map((type) => theirs(`button "套用預設範本：${type}"`)),
  })),
  {
    id: "K08-absa",
    what: "No template button for the two types together",
    ruling: issue(761, 7686847213),
    views: MEDICAL,
    match: [mine('button "套用範本：ABSA（實體辨識 + 關係識別）"')],
  },
  {
    id: "K09",
    what: "A place in the text ends after its last character",
    ruling: `${SPEC_NEW}#已確認決議 (Q50)`,
    views: /^new-config-(entity-recognition|medical-ner-re(-dark)?)$/,
    in: "words",
    match: places,
  },
  {
    id: "K10",
    what: "Three output types always allow 無法判定, and say why",
    ruling: issue(1392, 8013324939),
    views:
      /^new-config-(sequence-tagging|entity-recognition|relation-identification|medical-ner-re(-dark)?)$/,
    match: [
      theirs('switch "允許無法判定 (Bypass)" (disabled, on)'),
      theirs("這種輸出類型一律允許無法判定：文字裡可能沒有東西可標，標記員要有辦法送出。"),
    ],
  },
  {
    id: "K11",
    what: "The relation types come from the column their shape fits; the prototype reads the first only",
    ruling: issue(761, 7686847213),
    views: RELATIONS,
    match: [
      pattern(`only in the product: ${oneOf(TYPES)}`),
      pattern(`only in the product: button "移除 ${oneOf(TYPES)}"`),
      pattern(`${SETTINGS} only in the product: +- ${oneOf(TYPES)}`),
    ],
  },
  {
    id: "K12",
    what: "The sample count follows the uploaded records, and what is wrong is said at once",
    ruling: issue(762, 7754063396),
    views: /^new-startup/,
    match: [
      `differs: ${COUNT} (value 1200) -> ${COUNT} (value 1)`,
      `differs: ${COUNT} (value ) -> ${COUNT} (invalid, value )`,
      `differs: ${COUNT} (value 5) -> ${COUNT} (invalid, value 5)`,
      theirs("請輸入每回合抽樣筆數（整數）。"),
      theirs("每回合抽樣筆數要小於資料集總筆數 5 筆，請改成 4 筆以下。"),
    ],
  },
  {
    id: "K13",
    what: "下一步 cannot be pressed while the sample count is wrong",
    ruling: issue(762, 7754063396),
    views: /^new-startup-too-many$/,
    match: ['differs: button "下一步" -> button "下一步" (disabled)'],
  },
  {
    id: "K14",
    what: "A refused attachment is named, and its remove button names the file",
    ruling: issue(762, 7754063396),
    views: /^new-guidelines-/,
    match: [
      ...[mine('button "移除"'), theirs('button "移除「guide.pdf」"')],
      mine("PDF · PNG / JPG / JPEG / WEBP · Markdown"),
      theirs(
        "「notes.txt」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。",
      ),
    ],
  },
  {
    id: "K15",
    what: "How a disabled button looks",
    ruling: issue(760, 7668410361),
    in: "style",
    match: [
      "save button, nothing to save color: rgb(79 70 229) -> rgb(94 107 127)",
      "save button, nothing to save background-color: transparent -> rgb(248 250 252)",
    ],
  },
  {
    id: "K16",
    what: "The product's keys of the two regression types",
    ruling: "openspec/changes/archive/2026-12-12-task-new-output-settings/clarification.md (Q13)",
    views: /^new-config-(single|multi)-dim$/,
    in: "text",
    match: [
      `${SETTINGS} only in the prototype:   - type: single_dim`,
      `${SETTINGS} only in the product:   - type: single_dimension`,
      `${SETTINGS} only in the prototype:   - type: multi_dim`,
      `${SETTINGS} only in the product:   - type: multi_dimension`,
    ],
  },
  {
    id: "K17",
    what: "A size without a token, 11px, takes the nearest step",
    ruling: issue(1115, 7938831220),
    in: "style",
    match: ["use of a column font-size: 11px -> 12px"],
  },
  {
    id: "K18",
    what: "The remove buttons keep the frame and the size of the shared button",
    ruling: issue(1164, 7940685949),
    in: "style",
    match: [
      ...[
        "remove file button font-size: 16px -> 14px",
        "remove file button font-weight: 400 -> 500",
      ],
      ...[
        "remove file button border-width: 0px -> 1px",
        "remove file button padding: 0px -> 0px 10px",
      ],
    ],
  },
];

export const open = [
  {
    id: "U18",
    what: "Marks brought in from the data get no colour when their type is not in the settings",
    spec: `${SPEC_NEW}#從資料集帶入預設值 says nothing; 04-02 leaves such a mark out`,
    views: RELATIONS,
    match: ["BODY", "SYMP", "DISE"].map((type) => mine(`button "${type}"`)),
  },
  {
    id: "U01",
    what: "The fields of a dimension are not marked as required",
    spec: `${SPEC_NEW}#每一種輸出類型的設定欄位: all four are required`,
    views: /^new-config-(single|multi)-dim$/,
    in: "words",
    match: ["維度名稱", "最小值", "最大值", "間距"].flatMap((name) => [
      mine(`${name} *`),
      theirs(name),
    ]),
  },
  {
    id: "U02",
    what: "No 「?」 beside 標籤選項 of a multi-label task",
    spec: "not in the spec",
    match: [mine('button "說明：標籤選項"')],
  },
  {
    id: "U03",
    what: "The primary small button and the current page are a darker indigo",
    spec: "not in the spec; design/system/components/button.md calls it 近似 without a ruling",
    in: "style",
    match: [
      pattern(
        "(edit button|current page number) background-color: rgb\\((99 102 241\\) -> rgb\\(79 70 229|129 140 248\\) -> rgb\\(165 180 252)\\)",
      ),
      pattern(
        "current page number border-color: rgb\\((99 102 241\\) -> rgb\\(79 70 229|129 140 248\\) -> rgb\\(165 180 252)\\)",
      ),
      pattern("edit button border-color: rgb\\((99 102 241|129 140 248)\\) -> transparent"),
    ],
  },
  {
    id: "U04",
    what: "Buttons are written at weight 500, not 600",
    spec: "not in the spec; W1 of archive/2026-12-23-trial-rounds waits for the same answer",
    in: "style",
    match: [
      pattern(
        "((back|create|new task|next) button|dialog (cancel|delete)|save button, nothing to save) font-weight: 600 -> 500",
      ),
    ],
  },
  {
    id: "U05",
    what: "The current page number is thinner and has no side padding",
    spec: "not in the spec",
    in: "style",
    match: [
      "current page number font-weight: 500 -> 400",
      "current page number padding: 0px 8px -> 0px",
    ],
  },
  {
    id: "U06",
    what: "The panel and the preview say 單維度 and 多維度, not 單維度回歸 and 多維度回歸",
    spec: `${SPEC_NEW}#每一種輸出類型的設定欄位: 單維度, 多維度`,
    views: /^new-config-(single|multi)-dim$/,
    match: ["單維度", "多維度"].flatMap((name) => [
      ...[mine(`${name}回歸`), theirs(name)],
      ...[mine(`button "1 ${name}回歸" (expanded)`), theirs(`button "1. ${name}" (expanded)`)],
    ]),
  },
  {
    id: "U07",
    what: "The hint of 選取吸附 is always on the page",
    spec: "the spec gives the rule, not that the page says it",
    match: [theirs("只影響拖曳圈選的落點，不影響儲存的字元 offset；切換不會使既有標記失效。")],
  },
  {
    id: "U08",
    what: "The two instructions of a free text have no placeholder",
    spec: "not in the spec",
    match: [
      ["輸入區說明", "請閱讀以下內容"],
      ["作答區說明", "請輸入回答"],
    ].map(
      ([name, value]) =>
        `differs: textbox "${name}" (value ${value}, placeholder ${name}) -> textbox "${name}" (value ${value})`,
    ),
  },
  {
    id: "U09",
    what: "The English example of a task name ends in labeling, not classification",
    spec: "the spec gives the Chinese example only",
    match: [
      'differs: textbox "Task name" (value , placeholder Example: News headline sentiment classification) -> textbox "Task name" (value , placeholder Example: News headline sentiment labeling)',
    ],
  },
  {
    id: "U10",
    what: "The focus moves to the title of the step after 下一步 and 上一步",
    spec: "not in the spec",
    in: "result",
    match: [
      'focus: button "下一步" -> heading "標記設定檔"',
      'focus: button "下一步" -> heading "啟動設定"',
      'focus: button "上一步" -> heading "啟動設定"',
      'focus: button "建立任務" -> heading "標記說明"',
    ],
  },
  {
    id: "U11",
    what: "The focus goes back to 刪除 or on to 新增任務 after a delete",
    spec: "not in the spec",
    in: "result",
    views: /^list-delete/,
    match: ['focus: none -> button "刪除"', 'focus: none -> link "新增任務"'],
  },
  {
    id: "U12",
    what: "What a screen reader hears: names of fields, switches and chosen buttons",
    spec: "not in the spec",
    in: "control",
    views: /^new-(config|startup|guidelines|back)/,
    match: [
      ...["YAML", "positive"].map((name) => `differs: button "${name}" -> button "${name}" (on)`),
      pattern(
        `only in the (prototype: button "1|product: button "1\\.) ${oneOf(OUTPUT_TYPES.filter((type) => !type.endsWith("維度")))}" \\(expanded\\)`,
      ),
      mine('button "2 關係識別 依賴：實體辨識" (expanded)'),
      theirs('button "2. 關係識別 依賴：實體辨識" (expanded)'),
      ...["標籤選項", "標籤類型", "實體類型"].flatMap((list, i) =>
        [
          ["positive", "negative", "neutral"],
          ["PER", "ORG", "LOC"],
          ["target", "aspect", "opinion"],
        ][i].flatMap((value, n) => [
          mine(`textbox "實體名稱" (value ${value}, placeholder 實體名稱)`),
          theirs(`textbox "${list} ${n + 1}" (value ${value}, placeholder 實體名稱)`),
        ]),
      ),
      ...[
        mine('checkbox "允許無法判定 (Bypass) 已啟用" (on)'),
        theirs('switch "允許無法判定 (Bypass)" (on)'),
      ],
      ...[mine('checkbox "允許重疊標記 已停用"'), theirs('switch "允許重疊標記"')],
      ...[mine('checkbox "" (on)'), theirs('switch "資料隔離" (on)')],
      ...[mine('checkbox ""'), theirs('switch "開始標記前強制顯示"')],
      mine('combobox "" (value 字元（Character）)'),
      theirs('combobox "選取吸附" (value 字元（Character）)'),
      ...[
        mine('spinbutton "" (value 0)'),
        theirs('spinbutton "最多可選數量（0 = 不限）" (value 0)'),
      ],
      ...[mine('spinbutton "" (value 512)'), theirs('spinbutton "最大字數" (value 512)')],
      ...[mine('textbox "" (value )'), theirs('textbox "語意類型標籤" (value )')],
      mine('button "上傳檔案 PDF · PNG / JPG / JPEG / WEBP · Markdown"'),
      ...[theirs('button "提供給標記員：上傳檔案"'), theirs('button "提供給審核員：上傳檔案"')],
    ],
  },
  {
    id: "U12-tags",
    what: "The same for the remove buttons of the relation types, all named 移除 in the prototype",
    spec: "not in the spec",
    views: RELATIONS,
    match: [mine('button "移除"')],
  },
  {
    id: "U13",
    what: "A chosen path is read with › between its parts, not /",
    spec: "not in the spec",
    match: [
      ["emotion", "negative", "sad"],
      ["care_context", "clinical", "urgent"],
    ].flatMap((path) => [
      mine(`button "移除 ${path.join(" / ")}"`),
      theirs(`button "移除 ${path.join(" › ")}"`),
    ]),
  },
  {
    id: "U14",
    what: "The buttons YAML and JSON are ink, not indigo",
    spec: "not in the spec",
    in: "style",
    match: [pattern("(chosen|other) format button color: rgb\\(79 70 229\\) -> rgb\\(30 27 75\\)")],
  },
  {
    id: "U15",
    what: "The size of the text, the inner distance and the corners of fields, selects and chips",
    spec: "not in the spec; 13px has a token, so the rule of the nearest step does not cover it",
    in: "style",
    match: [
      pattern("(chip|chosen chip|option name|code) font-size: 13px -> 14px"),
      pattern("(chip|chosen chip) border-width: 1\\.5px -> 1px"),
      pattern("(name field|sample count) padding: 9px 12px -> 0px 12px"),
      "guideline text padding: 9px 12px -> 12px",
      "option name padding: 6px 10px -> 0px 12px",
      "code padding: 16px -> 12px",
      pattern("(remove file button|use of a column) border-radius: 4px -> 8px"),
      "use of a column font-weight: 600 -> 400",
      "use of a column padding: 2px 4px -> 0px 28px 0px 10px",
    ],
  },
  {
    id: "U16",
    what: "The notice of a failure is pale red with red text, not solid red with white text",
    spec: "not in the spec",
    in: "style",
    match: [
      "error notice background-color: rgb(185 28 28) -> rgb(254 242 242)",
      "error notice color: rgb(255 255 255) -> rgb(185 28 28)",
      ...["error notice border-radius: 12px -> 8px", "error notice border-width: 0px -> 1px"],
      ...["error notice font-weight: 500 -> 400", "error notice padding: 12px 16px -> 8px 16px"],
    ],
  },
  {
    id: "U17",
    what: "清除所有篩選 of the empty result is indigo with a pale indigo frame, not grey",
    spec: "not in the spec",
    in: "style",
    match: [
      "clear all filters border-color: rgb(226 232 240) -> rgb(199 210 254)",
      "clear all filters color: rgb(94 107 127) -> rgb(79 70 229)",
      "clear all filters font-size: 13px -> 14px",
      "clear all filters padding: 8px 12px -> 0px 12px",
    ],
  },
  {
    id: "U27",
    what: "The settings text of a label tree writes the empty keys too",
    spec: `${SPEC_NEW}#設定檔工具範本上傳與設定內容: nothing may be lost on the way; not which keys are written`,
    views: /^new-config-multi-label-hierarchical$/,
    in: "text",
    match: [
      `${SETTINGS} only in the product: ${" ".repeat(10)}color: null`,
      `${SETTINGS} only in the product: ${" ".repeat(14)}color: null`,
      `${SETTINGS} only in the product: ${" ".repeat(18)}children: []`,
    ],
  },
  {
    id: "U28",
    what: "Prefilled triples are listed; the prototype brings none in",
    spec: `${SPEC_NEW}#從資料集帶入預設值 (1, 10): the real triples, from the column their shape fits`,
    views: RELATIONS,
    match: [
      mine("（尚無三元組，請從上方新增）"),
      ...TRIPLE_PARTS.map(theirs),
      pattern(`only in the product: 類型：${oneOf(TYPES)}`),
      ...[theirs('button "類型"'), theirs('button "刪除"')],
    ],
  },
];
