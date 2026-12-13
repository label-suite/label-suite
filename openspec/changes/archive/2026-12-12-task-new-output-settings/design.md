# Design

## Context

動機見 `proposal.md` §Why；行為見本 change 的三份 spec delta（`task-label-config`、`task-creation`、`component-gallery`）。這份只寫實作要先決定的做法，下列已寫過的不重寫：

- 後端的宣告、載入驗證、`validate_output_settings` 與分層：`system-design.md` §第二步要後端做什麼、§元件清單、§分層與類別、§欄位種類、限制與規則、§載入時的驗證。
- 回應形狀、八種宣告的值、檢查代碼：`api-contract.md` §getTaskCreationOptions、§八種輸出類型的宣告、§共用的檢查規則。
- 元件位置、狀態、文案與 token：`ui-design.md` §元件樹、§狀態管理、§文案、§元件與 design token、§版面與控制項對照。
- 裁定：`clarification.md` Q1–Q16、P1–P6。

現況的限制：

- #759 的第二步是 `frontend/src/features/task-management/task-new/step-two-skeleton.tsx`；`task-new-draft-store.ts` 的 `setStep` 只收 `1 | 2`。
- 第一步 Worker 的摘要（`dataset/record-views.ts`、`dataset/summary-budget.ts`、`dataset/field-profile.ts` 的 `SourceSummary`）為第一步的表格與清單標題設計，上限與預算不夠第二步用（api-contract §預覽的資料不經 API）。
- 本單動到 `frontend/src/components/`，依 `AGENTS.md` Dispatch 不和其他產品程式單並行。

## Goals / Non-Goals

**Goals:**

- 一套檢查規則、三個入口共用，前後端判斷一致。
- 第二步的面板與預覽只讀宣告，新增一種沿用既有欄位種類與互動種類的輸出類型不改前端程式。
- 預覽讀到的資料與「真的是空的」分得開，S154 的負向規則不會被截斷誤觸。
- #761、#762 接手時不必改本單的資料形狀或檢查規則。

**Non-Goals:**

- 設定內容區、上傳、範本、整合預覽、階層樹、無法判定的預覽行為、自動帶入（#761）。
- 第三步以後、建立任務與它的後端重驗端點、F5 還原（#762）。
- 標記工作區讀同一份宣告的端點（#778）。

## Decisions

### D1. 一套規則、三個入口

規則參數只在宣告一份（system-design §為什麼宣告放在後端的設定），實作分兩份：後端 `backend/app/modules/task/output_settings.py` 的 `validate_output_settings`，前端 `label-config/validate-label-config.ts`。三個入口是本單第二步的「下一步」、#761 的設定內容區與上傳、#762 建立前的重驗（03-03 任務詳情沿用前端那一份）。

兩份實作用同一份**案例清單**鎖住：

- 清單是一份 JSON，放模組的測試目錄 `backend/tests/unit/task/output_settings_cases.json`。每一筆是 `{ name, outputType, declaration, settings, expected: [{ path, code }] }`，含每一種 `kind` 的每一條規則各一正一反，加上 `unknown_key`、`rejected_key`、`retired_key`、路徑與排序。
- `declaration` 只帶檢查會用到的屬性，不帶 `label`、`hint`、`addLabel`、`placeholder`、`default`、`message`、`preview` 與四個呈現宣告：

  ```json
  {
    "fields": [
      { "key": "dimensions", "kind": "dimension_list", "required": true, "minItems": 1 },
      { "key": "allow_bypass", "kind": "boolean", "required": false }
    ],
    "rejectedKeys": ["allow_overlapping"],
    "retiredKeys": []
  }
  ```

  欄位種類多出的檢查參數照 api-contract §TaskSettingField 的名稱（`maxLength`、`minimum`、`integer`、`minItems`、`dimensionKeys`；`choice` 的 `options` 只寫 `value` 字串陣列）。共通欄位 `allow_bypass` **寫在 `fields` 最後**，也就是回應裡已經附加好的樣子，不另外帶 `commonFields`。

- 兩邊各有一個轉換輔助，把片段補成自己的輸入，補的值都不影響檢查：
  - 後端 `backend/tests/unit/task/output_settings_case_support.py` 的 `entry_from_case(output_type, declaration) -> tuple[OutputSettingsEntry, tuple[FieldEntry, ...]]`：最後一個 `allow_bypass` 拆成共通欄位，其餘成為 `OutputSettingsEntry.fields`；`labels` 以 key 填兩種語言，`preview` 等呈現宣告填固定值。
  - 前端 `label-config/validation-cases.test-helper.ts` 的 `declarationFromCase(declaration): TaskOutputSettings`：`label` 填 key、`hint` 填 `null`，`rejectedKeys` 的 `message` 填 key，呈現宣告填固定值。
- 缺值的判定（兩邊相同，api-contract §共用的檢查規則 由 sd 對齊）：
  - 必填欄位的鍵**不存在**或值是 **`null`** → `required`。
  - 必填的清單是空陣列 → `required`；但 `dimension_list` 的空陣列**只回** `too_few_items`，不另回 `required`，S146 的訊息因此只有「多維度至少要有一個維度」。
  - `text` 與維度名稱是 `""` 或只有空白 → `blank_text`，不是 `required`。
  - `choice` 是 `""` → `not_an_option`。
  - 選填欄位的鍵不存在 → 沒有問題；選填 `number` 的 `null` → 沒有問題。
- 後端 `backend/tests/unit/task/test_output_settings_cases.py` 讀它並以 pytest parametrize 展開；前端 `label-config/validate-label-config.test.ts` 以相對路徑 import 同一個檔，再以 Vitest `each` 展開。兩種做法都有前例：後端 unit 讀已提交的檔案（`backend/tests/unit/test_openapi.py` 讀 `pyproject.toml`），前端測試 import 後端檔案（`task-new/limits-copy.test.ts` 以 `?raw` 讀 `creation_options.py`）。
- 前端另有一個測試以 `?raw` 讀 `backend/app/modules/task/output_settings.json`，核對前端測試替身用的宣告（`task-new-fixtures.test-helper.ts`）與正式宣告一致。

替代方案：前端以產生的型別加 Zod 重寫一份 schema。沒採用：規則會變成第三份，而且 Zod 的錯誤路徑與排序要再對一次。

`min_not_below_max` 的 `path` 指向最小值那一格（單維度 `["min"]`、多維度 `["dimensions", i, "min"]`），因為阻擋訊息叫建立者改的是最小值；api-contract 只給了 `step` 的例子，這裡補定。`blank_text` 指向那一欄，`too_few_items` 指向清單本身（`["dimensions"]`）。

路徑 `["dimensions"]` 沒有可輸入的控制項，所以畫面不設 `aria-invalid`：維度卡清單的容器（`role="group"`，以「維度」命名）與「新增維度」鈕各以 `aria-describedby` 連到阻擋訊息。其餘路徑照 ui-design §什麼時候才能離開第二步，`aria-invalid` 與 `aria-describedby` 都設在那個欄位的輸入框。

### D2. 面板依 `fields[].kind` 分派，預覽依 `settings.preview` 查表（Q9）

- `settings/config-field.tsx` 對 `kind` 做窮舉 `switch`，九種各對一個編輯元件；`default` 分支以 `never` 讓型別檢查擋下漏掉的種類。
- `preview/output-preview-registry.ts` 是 `Record<PreviewKind, Component>`，鍵是 `settings.preview`，不是輸出類型 key。`tree_choice` 這次對到一層勾選的 `MultiLabelPreview`（Q3）。
- 程式裡不出現 `outputType === "free_text"` 這類分支：通用輸入區塊看 `rendersInput`，背景看 `rendersEvidence`，卡片標題看 `showsPreviewTitle`。「自由文字和實體辨識一起選時不畫輸入內容卡」照規格第 10 條的字面：自由文字預覽看已選的其他類型裡有沒有 `preview === "entity_spans"` 的，有才不畫（Q18）。判斷的是互動種類，不是輸出類型 key；互動種類屬於程式（Q9），所以這不算寫死任務組合。和序列標註、關係識別或其他類型一起選時輸入內容卡照常。
- 關係識別預覽元件的既有實體由 props 傳入（Q17）。這次沒有實體來源，第二步傳空陣列，畫空的建構器；S101、S102 由元件測試以固定實體與一列三元組驗，不在產品畫面另造示範實體。
- 「依賴：實體辨識」那一行是關係識別面板自己的版面（ui-design §設定面板），這次照原型寫在 `relation_triples` 那一種預覽與面板的組合裡；#761 的整合預覽會接手，宣告不另加欄位。

### D3. 面板順序與預覽順序分開（Q8、Q16）

| 對象             | 依據                                   | 實作                                                           |
| :--------------- | :------------------------------------- | :------------------------------------------------------------- |
| 面板的順序與序號 | 第一步的勾選順序（Q16）                | store 的 `outputTypeKeys` 原本就依勾選順序累加；面板直接照它排 |
| 預覽的順序       | `settings.previewOrder` 由小到大（Q8） | `label-config/preview-order.ts` 只排已選的那幾種，不讀勾選順序 |

`previewOrder` 的值（api-contract §八種輸出類型的宣告）：

| 輸出類型                  | `previewOrder` |
| :------------------------ | :------------- |
| `sequence_tagging`        | 10             |
| `entity_recognition`      | 20             |
| `relation_identification` | 30             |
| `single_label`            | 40             |
| `multi_label`             | 50             |
| `single_dimension`        | 60             |
| `multi_dimension`         | 70             |
| `free_text`               | 90             |

數值留間隔，之後插一種新類型只改設定。載入時檢查不重複（system-design §載入時的驗證 第 6 條）。

### D4. Worker 的「第一筆預覽」檢視（P1）

在 `dataset/record-views.ts` 加一個檢視，Worker 為每個檔案、每個資料列來源產生一份，放進 `SourceSummary` 的新欄位 `firstRecord: FirstRecordView | null`：

```ts
interface FirstRecordView {
  cells: FirstRecordCell[]; // 與 SourceSummary.columns 一一對應、同順序；欄名不重複帶
}
type FirstRecordCell =
  | { kind: "text"; text: string; length: number; truncated: boolean } // 字串值，最多 500 字
  | {
      kind: "raw";
      json: string;
      length: number;
      truncated: boolean;
      turns: FirstRecordTurns | null;
    }
  | { kind: "empty" } // 第一筆沒有這個鍵或是 null：資料本身是空的
  | { kind: "omitted" }; // 預算放不下：不是空的，只是沒有帶回來
interface FirstRecordTurns {
  count: number; // 這一欄的總則數
  turns: [string, string | null][][]; // 最多前 PREVIEW_TURNS_MAX 則，每則是 [子欄位, 值] 的清單
  truncated: boolean; // 有任何一則的子欄位或字數被截
}
```

- **依欄產生、不依用途**：第一步改欄位用途時不必重讀檔案；用途在畫面端由 `preview-text.ts` 套上。
- **非字串的值一律帶原始 JSON**（`kind: "raw"`）：Worker 取 `JSON.stringify(value, null, 2)` 的前 `PREVIEW_TEXT_MAX = 500` 字與 `truncated`，但不產生整段 JSON：`dataset/bounded-json.ts` 依序寫出縮排 JSON，寫滿 501 字就停，很大的巢狀值也不會耗盡 Worker 的記憶體。所以 `raw` 的 `length` 在沒被截斷時是整段 JSON 的長度，被截斷時只是「至少這麼長」（501）；需要原文位置的是字串值，`text` 的 `length` 仍是原長度。沒有確認成對話串的物件陣列、偵測不到對話串的物件陣列、物件、數字、布林，畫面都顯示這段 JSON 加「…」（規格 §對話串欄位 第 4 條與補充條、ui-design §預覽的共通規則），**不從物件硬取字串**。
- **對話串**：值是非空物件陣列時，`raw` 另帶 `turns`：`count` 是總則數；`turns` 最多取前 `PREVIEW_TURNS_MAX = 50` 則，每則帶值是字串、數字、`null` 的子欄位（數字轉成字串；鍵數本來就受 `TURN_KEYS_MAX = 100` 限制），每個值最多 `PREVIEW_TURN_TEXT_MAX = 500` 字。這些正是規格 §對話串欄位 第 1、8 條四個對應的候選，所以畫面依第一步確認的對應一定挑得到要的子欄位。`count` 大於實際帶回的則數時，畫面顯示「…還有 {n} 則發言未顯示」（`n = count − 帶回的則數`；一般情況就是 `count − 50`，ui-design §文案）。
- **預算**：`firstRecord` **不屬於必要部分**，只用剩下的預算，所以永遠不會讓檔案變成讀不出來。`summary-budget.ts` 的填入順序變成（前四步就是 #759 的順序，不動）：
  1. 必要部分（剖析資料與表格的列），不變；放不下就是讀不出來，和 #759 相同。
  2. 清單標題的列（#759 的第 2 步），不變。
  3. 對話串偵測的列（#759 的第 3 步），不變。
  4. 清單標題的自動文字（#759 的第 4 步），不變。
  5. **`firstRecord`，排在最後**：只用前四步之後剩下的預算，再以 `FIRST_RECORD_BUDGET = 1_000_000` 為上限：
     1. 先放 `cells` 的骨架：每一欄一個 `{ kind: "omitted" }`。連骨架都放不下時 `firstRecord` 是 `null`，畫面把每一欄都當成 `omitted`。
     2. 依欄位順序把每一格換成實際內容（`text`、`raw.json`、`empty`，不含 `turns`）。放不下的那一格與之後的格子都留 `omitted`。
     3. 依欄位順序填各欄的 `turns`，一則一則填，放不下的那一則與之後的都不放；`turns` 只留已放的、`truncated: true`，`count` 照實。
- **`omitted` 與 `empty` 分開**：資料本身是空的有兩種：`empty`（第一筆沒有這個鍵或是 `null`）與 `text` 而 `text` 是空字串，兩者在預覽上都呈現成空的，S154 的「取不到就是空的」指的就是這兩種；`omitted` 不是空的，`omitted` 的格子在預覽上顯示明確的說明「這一欄內容太大，無法預覽」（字面由 ui-design §文案 定），不顯示成空的，也不換成範例文字。`turns` 被預算截掉時照上一條顯示「…還有 {n} 則發言未顯示」。沒有任何東西被默默截掉。
- **代價**：第一步的四項輸出（剖析資料與表格、清單標題的列、對話串偵測的列、清單標題的自動文字）和 #759 交付的**逐位元相同**，第一步不在這個 change 的範圍，不得退步。預算不夠時由第二步承擔：很寬的檔案裡 `firstRecord` 會有 `omitted` 的格子或整個是 `null`，畫面明說無法預覽；`turns` 少帶的則數照實計數。這是刻意的降級，不是靜默截斷。

- **多檔**：預覽用合併後的第一筆，也就是檔案清單裡第一個取得出紀錄的檔案、在目前資料列來源下的 `firstRecord`。換資料列來源或移除檔案時跟著換。
- **截斷**：畫面在 500 字（項目對每塊 300 字）加「…」；`length` 留給 #761 的 S162 判斷預標記位置。
- 不送後端、不進頁籤層，清除時機與其他摘要相同：確認離開、關掉頁籤、登入狀態結束時與第二步的設定一起清掉（`task-creation`「確認離開後第二步的設定與預覽資料一起清掉」）。

替代方案：預覽時再開一個 Worker 依用途讀第一筆。沒採用：換步或改用途都要重讀檔案，大檔時預覽會延遲。

### D5. store 的擴充與第三步骨架

`task-new-draft-store.ts`：

- 多一個 `outputSettings: Record<string, OutputSettingsValue>`，鍵是輸出類型 key。
- `setOutputTypeKeys` 時，新加的類型以宣告 `default` 深拷貝建一份（`label-config/output-config.ts` 的 `defaultSettings`）；被取消的那一份刪掉；保留的不動。
- 文字預設值取**進第二步當時**的語言；換語言不改已建立的值（system-design §前端要遵守的技術約束 第 7 條）。
- `setStep` 改收 `1 | 2 | 3`；第三步只在第二步三個條件都成立時可進。
- `isTaskNewDirty` 不必改：進第二步代表第一步已經不是空白。
- 試標不進 store：放在各預覽元件的本地 state，換步或切回頁籤時重新初始化（ui-design §狀態管理）。

離開第二步的三個條件寫成 `label-config/step-two-conditions.ts` 的純函式：輸入是檢查結果與設定內容區的狀態 `{ hasError: boolean; hasUnsaved: boolean }`。本單沒有設定內容區，呼叫端固定傳 `{ hasError: false, hasUnsaved: false }`；S76 與「設定內容有錯」兩個 Scenario 以這個函式的單元測試與元件測試的替身狀態驗（Q2）。#761 只要把真的狀態接進來。

第三步骨架是 `frontend/src/features/task-management/task-new/step-three-skeleton.tsx`，比照 #759 刪掉前的 `step-two-skeleton.tsx`：卡片標題「啟動設定」，`WizardActionBar` 的「下一步」固定停用。#762 換成真的第三步時刪掉它。

### D6. 讀進舊設定的整理放在前端（S153 規則那一半）

`output-config.ts` 的 `normalizeLoadedSettings(declaration, settings, locale)`：

1. 移除 `retiredKeys` 列的鍵。
2. 只為**缺少**的欄位補宣告的預設值（`text` 取 locale 那一份）；存在但空白的不補，照樣以 `blank_text` 擋下。
3. 不碰 `rejectedKeys`：留給檢查判為 `rejected_key`（S150）。

本單只有單元測試呼叫它；#761 的上傳與設定內容區接上。後端不做整理，只在 #762 重驗時把殘留的舊鍵判為 `retired_key`（system-design 技術待決第 6 列）。

### D7. 共用原語與元件展示頁

- 四個原語照 ui-design §共用層異動。Accordion、Tooltip 以既有 `radix-ui` 的 shadcn 元件為底，不新增套件。
- 元件展示頁新增 Color Dot、Accordion、Tooltip 三個區塊，Textarea 放在 Input 區塊（`input.md` 的 `.input-textarea` 是 Input 規格的多行形態）；`completeness.test.tsx` 的 `PRIMITIVE_SECTIONS` 把 `textarea.tsx` 對到 `input`。區塊順序見 spec `component-gallery`：Color Dot 接在 Chip 後（同是小型展示元件）、Accordion 接在 Separator 後、Tooltip 接在 Toast 後。這樣既有的「Metric 在 Card 與 Separator 之間」「Popover 與 Toast 相鄰」兩個 Scenario 不必改。共二十六個區塊、二十六個目錄連結；`gallery-nav.test.tsx` 的 `toHaveLength(23)` 跟著改。
- `design/system/` 的七個檔案依 clarification Q15 更正補登：`MASTER.md` 規格與實作對照、`accordion.md`、`color-dot.md`、`tooltip.md`、`input.md` 的「程式實作」、`design-gaps.md` 新增 `--color-danger*` 缺口、`button.md` 的五列對照。`design/prototype/` 與 `design/system/tokens/` 不動。

### D8. 測試分層與驗收 ID

依 testing-agent-rules T1：

| 層               | 位置                                                                                                                      | 驗什麼                                         |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------- |
| 後端 unit        | `backend/tests/unit/task/test_output_settings.py`、`test_output_settings_cases.py`                                        | 宣告載入驗證、案例清單                         |
| 後端 integration | `backend/tests/integration/task/test_task_creation_options.py`（擴充）、`test_task_creation_options_isolation.py`（擴充） | `settings` 形狀、語言、宣告不帶參考答案鍵      |
| 前端 unit／元件  | 與原始碼同目錄                                                                                                            | 規則、預覽文字、相交、吸附、順序、各面板與預覽 |
| 前端頁面         | `frontend/src/app/task-new-page.step-two.test.tsx`                                                                        | 經真 router 的換步、保留、切回                 |
| E2E              | `e2e/task-management/task-new-step-two.spec.ts`                                                                           | 第一步到第三步骨架的旅程、瀏覽器儲存、不送出   |

- 完整驗證某條驗收標準 Then 的測試，標題開頭帶 `[03-02-S<n>]`；兩層都完整驗同一個 ID 時在 `scenario-ledger.json` 加 `owner`。
- S76、S150、S152、S153 只驗規則那一半，測試照樣帶 ID；ledger 的 `partial` 由 ops 在驗收後加（clarification §移出本次的驗收標準）。
- S79 只以元件測試驗（Q10），E2E 不驗。

## Risks / Trade-offs

- [前後端兩份規則實作判斷不同] → D1 的共用案例清單；任何一邊新增規則都要先加案例，另一邊的測試會紅。
- [宣告寫錯讓服務起不來] → 載入時一次列出全部問題（system-design §載入時的驗證）；正式設定由 unit 測試在 CI 先載入一次，不會等到部署。
- [多檔資料集的第一筆來自哪個檔] → D4 固定為檔案清單第一個取得出紀錄的檔案；E2E 以兩個檔案驗一次。
- [`Intl.Segmenter` 的詞界依瀏覽器而不同] → 只影響落點，存下來的一律是半開字元 offset（ADR-006 D3）；沒有時退回不吸附且不改設定值（S93），測試以移除 `Intl.Segmenter` 模擬。
- [多標籤這次存成深度 1 的樹（`label_tree`）而編輯器只有一層] → #761 擴成樹時不轉換資料；`hint` 是 `null`，避免一層清單出現講父子節點的提示（api-contract §八種輸出類型的宣告）。
- [回應每次進頁多數 KB] → 可接受，宣告固定大小（system-design 技術待決第 7 列）。
- [很寬或對話串很長的檔案，剩下的預算放不下 `firstRecord`] → 放不下的格子是 `omitted`、畫面明說無法預覽；`turns` 依序填、`count` 照實、畫面註明未顯示的則數；檔案本身照樣讀得出來（D4）。
- [很寬的檔案在第二步看不到部分欄位的預覽] → 那些欄位明說無法預覽（`omitted`），第一步的輸出不受影響（D4 §代價）；3.4 以 #759 讀得出來的最寬檔案驗證第一步輸出前後逐位元相同。

## Migration Plan

- 沒有資料表、欄位或 Alembic migration；不寫任何資料。
- 回應只新增欄位，前端與後端同一個 PR 合併；舊前端讀新回應只是多一個沒用到的欄位。
- 回滾：還原這個 PR 即可，沒有資料要清。還原後第二步回到 #759 的骨架。

## #761、#762 的銜接點

| 接手                      | 接在哪裡                                                                                                      | 本單留下的                                                                                         |
| :------------------------ | :------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------- |
| #761 設定檔工具           | `step-two-conditions.ts` 的 `{ hasError, hasUnsaved }`；`normalizeLoadedSettings`；`validate-label-config.ts` | 規則與整理都已有測試，只接畫面（Q2）                                                               |
| #761 階層標籤             | `label_tree` 的資料形狀、`tree_choice` 的登錄表項目                                                           | 一層清單就是根層，換編輯器與預覽元件即可（Q3）                                                     |
| #761 整合預覽             | `preview-order.ts` 與登錄表                                                                                   | 實體辨識與關係識別目前是兩塊，依 `previewOrder` 相鄰（Q4）                                         |
| #761 無法判定             | 每一種的 `allow_bypass` 值                                                                                    | 開關與值已存在，預覽底部的勾選另加（Q5）                                                           |
| #761 關係識別的實體來源   | 關係識別預覽元件的實體 props                                                                                  | 元件已以固定實體驗過 S101、S102；接上預填的實體即可，S95 的「選到不是既有實體」在那時一起做（Q17） |
| #761 自動帶入、項目對名稱 | `preview-text.ts`、`FirstRecordView`                                                                          | 自由文字已預填第一筆輸出值；項目對小標用欄位原名（Q6）                                             |
| #762 第三步               | `step-three-skeleton.tsx`、`setStep(3)`                                                                       | 刪掉骨架換成真的第三步，第二步不用改（Q7）                                                         |
| #762 建立前重驗           | `validate_output_settings`、`SettingsProblem`                                                                 | 錯誤回應沿用 api-contract §共用的檢查規則 的形狀                                                   |
| #762 F5 還原              | `outputSettings`                                                                                              | 跟第一步內容一起持久化                                                                             |
