// task-management.differences.mjs — the differences of the task list and New Task
// that were seen before (#1105). `known` holds what a ruling accepts, `open` what
// waits for the maintainer; each `match` is tried on one line of the report, the
// known ones first. The reasons and what the spec says are in
// docs/development/workflow/prototype-comparison-report.mdx.

const issue = (number, comment) =>
  `https://github.com/label-suite/label-suite/issues/${number}${comment ? `#issuecomment-${comment}` : ""}`;
const SPEC_NEW = "docs/specs/03-task-management/02-task-new.mdx";
const NEW = /^new-/;

const BUTTONS =
  "(new task|edit|cancel|next|back|create|save|upload settings|.* format) button.*|dialog .*";

export const known = [
  {
    id: "K01",
    what: "The page title is 24px, the nearest step of the type scale to 28px",
    ruling: issue(1115, 7938831220),
    match: /^title font-size: 28px -> 24px$/,
  },
  {
    id: "K02",
    what: "Borders, sizes and the ground of the shared buttons",
    ruling: issue(1164, 7940685949),
    in: "style",
    match: new RegExp(
      `^(?!edit button (border-color|background))(${BUTTONS}) (border-|padding|background-color)`,
    ),
  },
  {
    id: "K03",
    what: "A fifth step, 欄位分類, which the frozen page does not have",
    ruling: issue(1384, 8013324176),
    views: NEW,
    match:
      /(四|五)個步驟|(four|five) steps|product: (欄位分類|Column classification|5)$|prototype: [2-4]$/,
  },
  {
    id: "K04",
    what: "Step one: no title 任務類型, no （可多選）, no English beside a category",
    ruling: issue(759, 7622856848),
    match:
      /任務類型 \*|Task type \*|: (輸出類型|Output type)( ?（可多選）| \(multi-select\))?$|checkbox "(分類|回歸|序列|生成)(（[A-Z][a-z]+）)?"/,
  },
  {
    id: "K05",
    what: "The English title is New Task",
    ruling: issue(759, 7622856848),
    match: /: New [Tt]ask$/,
  },
  {
    id: "K06",
    what: "The name of an uploaded file opens its preview too",
    ruling: issue(759, 7622856848),
    match: /(button "[\w-]+\.json"|prototype: [\w-]+\.json)$/,
  },
  {
    id: "K07",
    what: "Step one says at once what is missing, and names the refused file",
    ruling: issue(759, 7626507412),
    match: /請先選擇輸入類型|不支援此格式|資料集至少要 2 筆/,
  },
  {
    id: "K08",
    what: "One template button for each chosen output type",
    ruling: issue(761, 7686847213),
    match: /button "套用(預設)?範本：/,
  },
  {
    id: "K09",
    what: "A place in the text ends after its last character",
    ruling: `${SPEC_NEW}#已確認決議 (Q50)`,
    in: "words",
    match: /: \(\d+, \d+\)$/,
  },
  {
    id: "K10",
    what: "Three output types always allow 無法判定, and say why",
    ruling: issue(1392, 8013324939),
    match: /switch "允許無法判定 \(Bypass\)" \(disabled, on\)|這種輸出類型一律允許無法判定/,
  },
  {
    id: "K11",
    what: "Every output column fills in the type its shape fits; the prototype reads the first only",
    ruling: issue(761, 7686847213),
    views: /relation|ner-re/,
    // The words are the made-up records' own: their triggers and relation types.
    match:
      /尚無三元組|類型|button "刪除"|YAML \/ JSON|button "移除( \w+)?"|: \S+ \(\d+,\d+\)$|: (located_in|diagnoses|prevents|typicalTest|diagnosis|possibleTreatment|導致|引發|控制|位於|產生|形成|流至|造成)$/,
  },
  {
    id: "K12",
    what: "The sample count follows the uploaded records, and what is wrong is said at once",
    ruling: issue(762, 7754063396),
    match: /spinbutton "每回合抽樣筆數"|每回合抽樣筆數[要（（]|請輸入每回合抽樣筆數/,
  },
  {
    id: "K13",
    what: "下一步 cannot be pressed while the sample count is wrong",
    ruling: issue(762, 7754063396),
    views: /startup/,
    match: /button "下一步" -> button "下一步" \(disabled\)/,
  },
  {
    id: "K14",
    what: "A refused attachment is named, and its remove button names the file",
    ruling: issue(762, 7754063396),
    views: /guidelines/,
    match: /不是支援的格式，沒有加入|button "移除(「.*」)?"$|prototype: PDF · PNG/,
  },
  {
    id: "K15",
    what: "How a disabled button looks",
    ruling: issue(760, 7668410361),
    match: /^save button, nothing to save color/,
  },
  {
    id: "K16",
    what: "The product's keys of the two regression types and its order of keys in the settings text",
    ruling: "openspec/changes/archive/2026-12-12-task-new-output-settings/clarification.md (Q13)",
    views: /config-(single-dim|multi-dim|multi-label)/,
    match: /textbox "YAML \/ JSON 設定"/,
  },
  {
    id: "K17",
    what: "A size without a token takes the nearest step",
    ruling: issue(1115, 7938831220),
    match: /^(chip|chosen chip|use of a column|option name|code) font-size/,
  },
  {
    id: "K18",
    what: "The remove buttons keep the frame and the size of the shared button",
    ruling: issue(1164, 7940685949),
    match: /^remove file button (font-|border-width|padding)/,
  },
];

export const open = [
  {
    id: "U18",
    what: "Marks brought in from the data get no colour when their type is not in the settings",
    spec: `${SPEC_NEW}#從資料集帶入預設值 says nothing; 04-02 leaves such a mark out`,
    match: /button "(BODY|SYMP|DISE)"/,
  },
  {
    id: "U01",
    what: "The fields of a dimension are not marked as required",
    spec: `${SPEC_NEW}#每一種輸出類型的設定欄位: all four are required`,
    views: /config-(single|multi)-dim$/,
    match: /: (維度名稱|最小值|最大值|間距)( \*)?$/,
  },
  {
    id: "U02",
    what: "No 「?」 beside 標籤選項 of a multi-label task",
    spec: "not in the spec",
    match: /button "說明：標籤選項"/,
  },
  {
    id: "U03",
    what: "The primary small button and the current page are a darker indigo",
    spec: "not in the spec; design/system/components/button.md calls it 近似 without a ruling",
    in: "style",
    match: /^(edit button|current page number) (border-color|background-color)/,
  },
  {
    id: "U04",
    what: "Buttons are written at weight 500, not 600",
    spec: "not in the spec; W1 of archive/2026-12-23-trial-rounds waits for the same answer",
    in: "style",
    match: /(button|cancel|delete|to save) font-weight: 600 -> 500$/,
  },
  {
    id: "U05",
    what: "The current page number is thinner and has no side padding",
    spec: "not in the spec",
    match: /^current page number (font-weight|padding)/,
  },
  {
    id: "U06",
    what: "The panel and the preview say 單維度 and 多維度, not 單維度回歸 and 多維度回歸",
    spec: `${SPEC_NEW}#每一種輸出類型的設定欄位: 單維度, 多維度`,
    match: /[單多]維度(回歸)?"?( \(expanded\))?$/,
  },
  {
    id: "U07",
    what: "The hint of 選取吸附 is always on the page",
    spec: "the spec gives the rule, not that the page says it",
    match: /只影響拖曳圈選的落點/,
  },
  {
    id: "U08",
    what: "The two instructions of a free text have no placeholder",
    spec: "not in the spec",
    match: /textbox "(輸入區說明|作答區說明)"/,
  },
  {
    id: "U09",
    what: "The English example of a task name ends in labeling, not classification",
    spec: "the spec gives the Chinese example only",
    match: /textbox "Task name"/,
  },
  {
    id: "U10",
    what: "The focus moves to the title of the step after 下一步 and 上一步",
    spec: "not in the spec",
    in: "result",
    match: /^focus: button "(上一步|下一步|建立任務)" -> heading/,
  },
  {
    id: "U11",
    what: "The focus goes back to 刪除 or on to 新增任務 after a delete",
    spec: "not in the spec",
    in: "result",
    match: /^focus: none -> (button "刪除"|link "新增任務")/,
  },
  {
    id: "U12",
    what: "What a screen reader hears: names of fields, switches and chosen buttons",
    spec: "not in the spec",
    in: "control",
    match:
      /"\d\.? |"實體名稱"|"(標籤選項|標籤類型|實體類型) \d"|(checkbox|switch) "(允許|資料隔離|開始標記前強制顯示|" )|(checkbox|spinbutton|combobox|textbox) ""|"(選取吸附|最大字數|語意類型標籤|最多可選數量.*)"|\(on\)$|"(提供給.*：)?上傳檔案|color "/,
  },
  {
    id: "U13",
    what: "A chosen path is read with › between its parts, not /",
    spec: "not in the spec",
    match: /button "移除 \w+ [/›] /,
  },
  {
    id: "U14",
    what: "The buttons YAML and JSON are ink, not indigo",
    spec: "not in the spec",
    match: /format button color/,
  },
  {
    id: "U15",
    what: "The inner distance and the corners of fields, selects and chips",
    spec: "not in the spec",
    in: "style",
    match:
      /^(name field|sample count|guideline text|option name|code|use of a column|chosen chip|chip|remove file button) (padding|border-|font-weight)/,
  },
  {
    id: "U16",
    what: "The notice of a failure is pale red with red text, not solid red with white text",
    spec: "not in the spec",
    in: "style",
    match: /^error notice /,
  },
  {
    id: "U17",
    what: "清除所有篩選 of the empty result is indigo with a pale indigo frame, not grey",
    spec: "not in the spec",
    in: "style",
    match: /^clear all filters /,
  },
];
