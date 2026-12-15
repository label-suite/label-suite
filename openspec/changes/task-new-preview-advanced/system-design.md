# System Design

本 change 實作規格 03-02 新增任務第二步的六個小節（整合預覽、階層標籤、無法判定、從資料集帶入、項目對名稱、設定檔工具）與 #760 移交的六條畫面那一半，共 67 條驗收；範圍、需求矛盾 M1–M4 與待決問題 1–13 以 `system-analysis.md` 為準。那 13 題與 M1–M4 都還沒決議，本文**不替它們選邊**：「依賴的待決問題」一節逐題寫出設計怎麼讓兩種答案都放得進去，答案只改設定檔的內容或前端的一個純函式，不改分層。

結論先講：**這一單大部分在瀏覽器，後端只擴充宣告與檢查規則，不新增端點**。

- 不新增端點：`GET /api/v1/task-creation-options`（`getTaskCreationOptions`）的回應再多帶五樣宣告，全部是**純新增欄位**（`label_tree` 的三個上限、每一種輸出類型的 `templates`、`prefill`、`entitySource`，以及輸入類型的 `itemNameFallbacks`），不是 BREAKING。
- 共用檢查規則多四條階層樹的規則，另加一個檢查**整份設定**的純函式 `validate_task_config`；設定內容區的儲存、上傳、從資料集帶入與手動編輯三個入口在前端呼叫同一套規則，後端的同一套規則留給建立任務（#762）重驗，兩邊以共用案例清單對齊。
- **資料集仍然不送到後端**。從資料集帶入需要讀所有紀錄與完整原文，做法是在瀏覽器新增一種 Web Worker 工作「帶入」，從使用者給的 `File` 重新讀、只取用途是輸出的欄位、只回有上限的彙總；彙總只在新增任務的記憶體 store，跟著頁籤清除（見「從資料集帶入的資料從哪裡來」）。
- 沒有新表、沒有 migration、不動 `app/core/`、沒有跨模組取用、沒有稽核寫入。

## 這一單要後端做什麼

| #   | 需求                                                                                                                                    | 設計                                                                                                                                                                                                                                                          | 依據                                                                               |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------- |
| 1   | 階層樹的三個上限（8 層、500 節點、識別碼與名稱各 100 字），加上空值、識別碼重複、子節點無效、沒有根節點、分支設顏色，三個入口同一套規則 | 上限寫進 `output_settings.json` 的 `label_tree` 欄位（`maxDepth`、`maxNodes`、`maxTextLength`），回應帶出；`validate_output_settings` 對 `label_tree` 多四條規則（`too_deep`、`too_many_nodes`、`branch_color`、識別碼與名稱的 `too_long`）；不先正規化再驗證 | §階層標籤 第 2、4、11、12 條；S103、S112、S160；Ready gate 落差 3                  |
| 2   | 每一種已選輸出類型都有預設範本                                                                                                          | 每一種輸出類型的宣告多 `templates`（key、依語言的名稱、一份設定片段）；載入時每份範本在每一種語言下都要通過 `validate_output_settings`。範本**以輸出類型為鍵**，新增一種類型只加設定                                                                          | §設定檔工具 第 2 條；Q8；S183；Hard Rule 5；Ready gate 落差 1                      |
| 3   | 從資料集帶入時「依資料形狀對應到形狀相符的輸出類型」，以及哪一個設定欄位被資料種出來                                                    | 每一種輸出類型的宣告多 `prefill`：接受的資料形狀（封閉集合 `PrefillShape`）與要種出的欄位 key；種法依「形狀 × 欄位種類」實作，不依輸出類型                                                                                                                    | §從資料集帶入 第 1–3、5、6、10 條；S131–S134；Hard Rule 5；Ready gate 落差 5       |
| 4   | 整合模式記下「實體從實體辨識來」；只選關係識別時不記                                                                                    | 關係識別的宣告多 `entitySource`：來源的輸出類型、記錄寫在片段的哪個鍵（`source_output`）、單獨使用時可以當唯讀實體的資料形狀；`validate_output_settings` 認得這個鍵，`validate_task_config` 檢查記錄與實際的選擇一致                                          | §整合預覽 第 4、5、7 條；S97、S98、S100；Hard Rule 5                               |
| 5   | 項目對名稱：預設是兩個輸入欄位的原始名稱，取不到時退回「句子 A」「句子 B」；設定內容裡不是兩個文字時不套用                              | 輸入類型在 `creation_options.json` 多 `itemNames`（每一個輸入欄位依語言的退回名稱），回應是 `itemNameFallbacks`；整份設定的 `item_names` 由 `validate_task_config` 檢查                                                                                       | §項目對名稱 第 3、4、7、8 條；S136、S161、S168；Hard Rule 5                        |
| 6   | 設定內容區顯示並接受**整份設定**，結構錯誤要指得出位置                                                                                  | 新的 `validate_task_config` 檢查整份設定，問題的路徑從整份設定的根開始；它包住既有的 `validate_output_settings`                                                                                                                                               | §設定檔工具 第 4–6 條；S74、S75、S161；Ready gate 落差 6                           |
| 7   | 建立任務前要再驗證一次所有設定，涵蓋本單新增的樹、無法判定、項目對名稱、實體來源                                                        | `validate_task_config` 就是那一次重驗要呼叫的函式；本單只實作與測試它，呼叫它的端點屬 #762                                                                                                                                                                    | §什麼時候才能離開第二步 補充條；Hard Rule 9                                        |
| 8   | 整合預覽、無法判定的預覽勾選、階層選擇器、帶入、項目對名稱卡、設定內容區、格式切換、語言切換                                            | **不經後端**：都在瀏覽器依宣告完成；本單不發任何新的請求                                                                                                                                                                                                      | §四個步驟 補充條；#759 決議 4、5、10；capability `workspace-tabs`、`task-creation` |
| 9   | 進第二步的權限                                                                                                                          | 不變：沿用進頁時的 `require_permission(task.create)`                                                                                                                                                                                                          | PRD §權限矩陣「03 新增任務」；#759 決議 6                                          |

### 為什麼宣告與整份設定的檢查都放在後端

- **Hard Rule 5**：範本、帶入的形狀對應、實體來源與項目對的退回名稱，原型都寫死在前端、以輸出類型或任務類型為鍵（`renderTemplateBtns`、`getPrefillColumnValue`、`source_output` 寫在 `OUTPUT_TYPE_REGISTRY`）。放進 `task` 模組既有的宣告檔，新增一種沿用既有形狀與欄位種類的輸出類型仍然只改 JSON。
- **一套規則、三個入口加一次重驗**：§階層標籤 第 12 條要求手動編輯、設定內容、從資料集帶入用同一套規則；建立任務（#762）也要在後端重驗。規則參數（上限、拒收的鍵、範本內容）只有後端宣告一份，前後端的規則實作以同一份案例清單鎖住，做法與 #760 的 `validate_output_settings` 相同。
- **範本在啟動時就驗過**：範本內容寫錯（例如多標籤範本超過 8 層、分支帶顏色）在服務啟動時就失敗，不會等到建立者點了範本才發現。

代價：`validate_task_config` 在本單沒有端點呼叫它，只由案例清單的測試執行，直到 #762 接上；見「技術待決問題與風險」第 1 列。

## 從資料集帶入的資料從哪裡來

這是本單唯一新的資料流，規則有兩條要同時守住：第一步規定**資料集不送出、本頁內容只在記憶體**（`task-creation`「新增任務的內容只在記憶體並在離開時清掉」、#759 決議 10）；而帶入有幾條要讀**所有紀錄**（S131 出現過的值、S132 所有紀錄的合併、S133 依實際資料推斷範圍、S134 出現過的類型、S157–S159 指出哪一列），預標記位置的檢查（S162）要對照**完整原文**。#760 的第一筆檢視（`FirstRecordView`）每欄只留 500 字，不夠用。

候選做法：

| 做法                                                           | 守得住「不送出」 | 守得住「只在記憶體」 | 讀得到所有紀錄與完整原文 | 結論                                                                                       |
| :------------------------------------------------------------- | :--------------- | :------------------- | :----------------------- | :----------------------------------------------------------------------------------------- |
| 把資料集送到後端，由後端算                                     | 否               | 否（要暫存）         | 是                       | 不採用：違反第一步的規則，也讓建立前就有資料集進後端                                       |
| 第一步讀檔時順便把所有紀錄留在 store                           | 是               | 是                   | 是                       | 不採用：#759 已定 store 只留 `File` 與有上限的彙總，留下整份資料會讓 200 MB 的檔案常駐頁面 |
| 擴大 `FirstRecordView` 的上限                                  | 是               | 是                   | 只有第一筆               | 不夠：S131–S134、S157–S159 要所有紀錄                                                      |
| **新增 Worker 工作「帶入」，從 `File` 重讀、只回有上限的彙總** | 是               | 是                   | 是                       | **採用**：沿用 #759 的「每個工作一個 Worker、讀完就終止、頁面只收彙總」                    |

做法：

1. **觸發**：進第二步時，若第一步有用途是輸出的欄位、而且「帶入的依據」（檔案 id 的清單、資料列來源、輸出欄位與輸入欄位的清單）還沒有帶過，就為**每一個檔案**排一個 `prefill` 工作，依檔案順序跑在既有的佇列裡（一次一個）。「已帶過」記在 store 的 `prefill.basis`；依據改變時要不要重做由待決 10 決定，兩種答案都只改「什麼時候清掉 `basis`」。
2. **Worker 讀什麼**：請求帶目前的資料列來源、**輸出欄位的名稱清單**與**輸入欄位的名稱清單**。Worker 從 `File` 重新讀，逐筆只取輸出欄位的值；輸入欄位只取**字串長度**（給位置檢查），不取內容。用途是背景、不使用的欄位**不讀進任何彙總**（Hard Rule 6；負向測試見「前端要遵守的技術約束」第 6 條）。
3. **Worker 回什麼**：每一個輸出欄位一份 `PrefillColumnSummary`，全部有上限：
   - `shape`：辨識出的形狀（`PrefillShape` 之一），或 `mixed`、`unknown`；
   - 依形狀的彙總：`label` 的不重複值（出現順序）、`label_list` 與 `label_paths` 合併出的樹（出現順序、合併共同前綴；走訪時套 `maxDepth`、`maxNodes`、`maxTextLength`，超過即停並記錯誤）、`number_map` 每個鍵的最小值、最大值與有沒有小數（鍵的順序取第一筆）、`triples` 的不重複語意類型（出現順序）；
   - `selectionCounts`：每一列選了幾個節點時，「選了至少 c 個的第一列」的陣列（長度不超過 `maxNodes`），讓 S157 在建立者改「最多可選數量」之後**不必重讀檔案**就能指出是哪一列；
   - `errors`：資料錯誤，每一筆是 `{ row, column, code }`，`row` 是這個檔案在資料列來源下的第幾筆（從 1 起算），每個檔案最多留前 `PREFILL_ERRORS_MAX` 筆，另回總數；
   - `firstRecord`：只對第一個檔案的第一筆，回每一個輸出欄位的**完整預標記**（span 與三元組的位置、標籤、文字；作答框的文字依 `max_length` 截斷），以及用**完整原文長度**檢查過的結果：超出原文的 span 或三元組放進 `rejected`，其餘照常（S162）。
4. **合併**：主執行緒以純函式 `mergePrefillSummaries(files)` 依檔案順序合併：列號加上前面檔案在同一個資料列來源下的筆數（彙總裡已有），所以跨檔連續編號；樹、不重複值與語意類型依檔案順序接續出現順序。合併的結果與一次讀完所有紀錄相同。
5. **對應與種出**：純函式 `planPrefill(columns, chosen)` 依每一種已選輸出類型宣告的 `prefill.shapes` 把欄位對到類型（多個相符時的規則見待決 11），再依「形狀 × 欄位種類」把彙總種進 `prefill.seeds` 指的那個欄位，最後**以 `validate_task_config` 檢查種出來的整份設定**；有任何問題就整份不套用、保留原來的設定，錯誤以列與欄顯示（§階層標籤 第 12 條、S112、S158、S159）。
6. **生命週期**：彙總與帶入結果放在新增任務的記憶體 store，和第一步的彙總一樣不寫 `sessionStorage`、`localStorage` 或 IndexedDB，`clearTaskNewDraft()` 時一併清除並終止還在跑的 Worker；換資料集、換資料列來源或改欄位用途時取消還在跑的帶入工作（沿用 `cancelJob`），舊的結果不會晚到。

## 元件清單

### 後端

全部在 `backend/app/modules/task/`；不新增模組、不動 `app/core/`。

| 層                | 元件                                                                                                                                                                                                                              | 職責                                                                                                                                                                                              | 新增或沿用 |
| :---------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------- |
| Router            | `router.py` 的 `get_task_creation_options`                                                                                                                                                                                        | 不變：授權依賴、語言、`Cache-Control: private, no-store`、`Vary: Accept-Language`、`ok()`                                                                                                         | 沿用       |
| Service           | `service/creation.py` 的 `TaskCreationService`                                                                                                                                                                                    | 組 `TaskOutputSettings` 時多帶 `templates`（設定片段的 `text` 值取 locale 那一份）、`prefill`、`entity_source`；組 `TaskInputTypeOption` 時多帶 `item_name_fallbacks`                             | 修改       |
| 設定              | `output_settings.py` 的 `OutputSettingsCatalog`、`OutputSettingsError`                                                                                                                                                            | 載入時多讀並驗證三樣宣告與 `label_tree` 的三個上限（見「載入時多加的驗證」）                                                                                                                      | 修改       |
| 設定              | `output_settings_parts.py`（新）的 `TemplateEntry`、`PrefillEntry`、`EntitySourceEntry` 與它們的讀取函式                                                                                                                          | 從 `output_settings.py` 分出：讀範本、帶入形狀與實體來源，收集問題交回 `_Reader`；`output_settings.py` 已 420 行，不再往裡加                                                                      | 新增       |
| 設定              | `output_settings_rules.py` 的 `OutputSettingsEntry`、`FieldEntry`、`ProblemCode`、`validate_output_settings`                                                                                                                      | `OutputSettingsEntry` 多 `templates`、`prefill`、`entity_source`；`ProblemCode` 多 `too_deep`、`too_many_nodes`、`branch_color`；`label_tree` 改呼叫 `label_tree_rules`；認得 `entity_source.key` | 修改       |
| 設定              | `label_tree_rules.py`（新）的 `validate_label_tree`                                                                                                                                                                               | 從 `output_settings_rules.py` 分出：逐層走訪、識別碼唯一、三個上限、分支不帶顏色；走訪數到 `maxNodes + 1` 就停                                                                                    | 新增       |
| 設定              | `task_config_rules.py`（新）的 `validate_task_config`、`ConfigProblem`、`ConfigProblemCode`                                                                                                                                       | 檢查整份設定，問題的路徑從根開始；純函式、不改輸入、不丟例外                                                                                                                                      | 新增       |
| 設定              | `creation_options.py` 的 `InputTypeEntry`、`TaskCreationOptions`                                                                                                                                                                  | `InputTypeEntry` 多 `item_name_fallbacks`（依語言）；載入時驗證個數等於 `inputFieldCount`、每一種語言都有字                                                                                       | 修改       |
| 設定資料          | `output_settings.json`、`creation_options.json`                                                                                                                                                                                   | 加上述宣告；範本的內容待決 4 決議後才寫                                                                                                                                                           | 修改       |
| Schemas           | `schemas.py` 的 `LabelTreeField`、`TaskOutputSettings`、`TaskInputTypeOption`                                                                                                                                                     | 多欄位（見類別圖）                                                                                                                                                                                | 修改       |
| Schemas           | `schemas.py` 的 `TaskSettingsTemplate`、`TaskPrefillDeclaration`、`TaskEntitySource`、`PrefillShape`                                                                                                                              | 回應的新子型別與封閉集合                                                                                                                                                                          | 新增       |
| Repository／Model | —                                                                                                                                                                                                                                 | 不讀也不寫任何表                                                                                                                                                                                  | 無         |
| 測試資料          | `backend/tests/unit/task/output_settings_cases.json`                                                                                                                                                                              | 加階層樹的四條規則、`source_output` 的兩條，與 `validate_task_config` 的整份設定案例（另一組清單，見技術待決第 2 列）                                                                             | 修改       |
| 沿用              | `app/core/authz.py` 的 `require_permission`、`AccessGrant`；`app/core/envelope.py` 的 `ok`；`app/core/schemas.py` 的 `ApiResponse`、`ResponseModel`；`app/core/i18n.py` 的 `MessageCatalog.effective_locale`、`SUPPORTED_LOCALES` | 授權第 1–3 步、回應外層、請求語言、每一段字都要有每一種支援的語言                                                                                                                                 | 沿用       |

### 前端（給 design 與 tasks；畫面與文案以 ui-design 為準）

全部在 `frontend/src/features/task-management/task-new/`；不動共用層。

| 元件                                                                                               | 職責                                                                                                                                | 新增或修改 |
| :------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| `dataset/dataset-worker.ts`、`dataset-worker-client.ts`、`worker-messages.ts`、`message-guards.ts` | 多一種工作 `{ kind: "prefill", sourcePath, outputColumns, inputColumns }` 與它的訊息；Worker 回的訊息照既有做法逐欄驗證             | 修改       |
| `dataset/prefill-scan.ts`（新）                                                                    | Worker 內：形狀辨識、彙總、資料錯誤與 `selectionCounts`，全部有上限                                                                 | 新增       |
| `label-config/prefill/merge-prefill.ts`、`plan-prefill.ts`（新）                                   | 主執行緒：跨檔合併、對應到輸出類型、依「形狀 × 欄位種類」種出設定                                                                   | 新增       |
| `label-config/validate-label-config.ts`                                                            | 跟後端一起多四條階層樹規則與 `source_output`                                                                                        | 修改       |
| `label-config/validate-task-config.ts`（新）                                                       | `validate_task_config` 的前端實作；設定內容區的儲存、上傳、帶入與第二步的離開條件都呼叫它                                           | 新增       |
| `label-config/config-document.ts`（新）                                                            | 整份設定與 store 之間的轉換：`toConfigDocument(draft)`、`fromConfigDocument(document)`；兩種格式的序列化與解析（見技術待決第 4 列） | 新增       |
| `label-config/step-two-conditions.ts`                                                              | 離開條件第 2、3 條從替身 `NO_SETTINGS_EDITOR` 改接設定內容區的狀態                                                                  | 修改       |
| `task-new-draft-store.ts`、`draft-settings.ts`                                                     | store 多 `configEditor`、`prefill`、`bypass`、`itemNames`；設定內容區有未儲存改動時 `isTaskNewDirty()` 為真                         | 修改       |
| 預覽元件與設定元件                                                                                 | 整合預覽、階層樹編輯器、階層選擇器、無法判定勾選、項目對名稱卡、設定檔工具卡；元件拆分由 ui-design 與 design 定                     | 新增或修改 |

### 搜過的既有元件（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）

- **`validate_output_settings` 直接擴充成整份設定的檢查**：它的輸入是一種輸出類型的片段，問題的路徑從片段開始，#760 的前後端都已依這個介面寫好；整份設定多了 `input_type`、`item_names`、`outputs[]` 與跨片段的實體來源規則。新的 `validate_task_config` 包住它並把路徑接上 `("outputs", i, "config")`，既有呼叫端不必改。
- **把樹的規則留在 `output_settings_rules.py`**：那份檔案已 392 行，加上四條規則會超過專案守的 400 行；#760 已用同一個理由分出它，本單照樣分出 `label_tree_rules.py`。
- **範本另放一份 JSON**：範本是某一種輸出類型的設定片段，要用它的欄位宣告驗證；放在同一份宣告裡、以 key 對到輸出類型，和 `default` 是同一種東西，不另開檔案與載入器。
- **`creation_options.json` 的輸入類型已有 `inputFieldCount`**：項目對名稱的退回名稱屬於輸入類型，放在同一筆裡；不另開設定檔。
- **前端的 `FirstRecordView`、`previewDatasetPage`**：前者每欄只留 500 字、只有第一筆；後者是單檔預覽的整筆原始 JSON 分頁，給人看的，不辨識形狀。帶入另開一種 Worker 工作，重用 `read-dataset-stream.ts`、`record-source.ts` 的讀檔與取紀錄，不重寫。
- **`app/core/` 沒有可用的元件**：宣告、規則與整份設定都只屬於 `task`，不放 `core`。

## 分層與類別

這次新增或修改的後端類別。Pydantic 類別只畫欄位；不可變的宣告類別是 dataclass。

```mermaid
classDiagram
  direction LR
  class TaskRouter {
    <<router 既有，不變>>
    +get_task_creation_options(request Request, response Response, grant AccessGrant, service TaskCreationService) ApiResponse~TaskCreationOptionsData~
  }
  class TaskCreationService {
    <<service creation.py 修改>>
    +options(locale str) TaskCreationOptionsData
    -_settings(key str, locale str) TaskOutputSettings
    -_templates(entry OutputSettingsEntry, locale str) list~TaskSettingsTemplate~
    -_input_type(entry InputTypeEntry, locale str) TaskInputTypeOption
  }
  class OutputSettingsCatalog {
    <<config output_settings.py 修改>>
    +load(path Path, catalog OutputTypeCatalog) OutputSettingsCatalog$
    +from_data(data Any, catalog OutputTypeCatalog) OutputSettingsCatalog$
    +declaration(key str) OutputSettingsEntry
    +common_fields() tuple~FieldEntry~
  }
  class OutputSettingsEntry {
    <<config 不可變 dataclass 修改>>
    +key str
    +preview PreviewKind
    +fields tuple~FieldEntry~
    +rejected_keys tuple~RejectedKeyEntry~
    +retired_keys tuple~str~
    +templates tuple~TemplateEntry~
    +prefill PrefillEntry | None
    +entity_source EntitySourceEntry | None
  }
  class TemplateEntry {
    <<config output_settings_parts.py 新增>>
    +key str
    +names Mapping~str, str~
    +settings Mapping~str, Any~
    +settings_for(locale str) dict~str, Any~
  }
  class PrefillEntry {
    <<config output_settings_parts.py 新增>>
    +shapes tuple~PrefillShape~
    +seeds str | None
  }
  class EntitySourceEntry {
    <<config output_settings_parts.py 新增>>
    +key str
    +output_type str
    +dataset_shapes tuple~PrefillShape~
  }
  class validate_output_settings {
    <<function output_settings_rules.py 修改>>
    +validate_output_settings(entry OutputSettingsEntry, common tuple~FieldEntry~, settings object) list~SettingsProblem~
  }
  class validate_label_tree {
    <<function label_tree_rules.py 新增>>
    +validate_label_tree(field FieldEntry, path SettingsPath, value object) list
  }
  class validate_task_config {
    <<function task_config_rules.py 新增>>
    +validate_task_config(document object, *, input_type str, output_types tuple~str~, options TaskCreationOptions, settings OutputSettingsCatalog) list~ConfigProblem~
  }
  class ConfigProblem {
    <<config 不可變 dataclass 新增>>
    +path tuple~str | int~
    +code ConfigProblemCode | ProblemCode
    +output_type str | None
  }
  class TaskCreationOptions {
    <<config creation_options.py 修改>>
    +input_types() tuple~InputTypeEntry~
    +input_type(key str) InputTypeEntry
  }
  class InputTypeEntry {
    <<config 不可變 dataclass 修改>>
    +key str
    +input_field_count int
    +item_name_fallbacks tuple | None
  }
  class LabelTreeField {
    <<schema 修改>>
    +max_depth int
    +max_nodes int
    +max_text_length int
  }
  class TaskOutputSettings {
    <<schema 修改>>
    +templates list~TaskSettingsTemplate~
    +prefill TaskPrefillDeclaration | None
    +entity_source TaskEntitySource | None
  }
  class TaskSettingsTemplate {
    <<schema 新增>>
    +key str
    +name str
    +settings dict~str, Any~
  }
  class TaskPrefillDeclaration {
    <<schema 新增>>
    +shapes list~PrefillShape~
    +seeds str | None
  }
  class TaskEntitySource {
    <<schema 新增>>
    +key str
    +output_type str
    +dataset_shapes list~PrefillShape~
  }
  class TaskInputTypeOption {
    <<schema 修改>>
    +item_name_fallbacks list~str~ | None
  }
  class require_permission {
    <<core.authz 沿用>>
    +require_permission(key PermissionKey) Callable
  }
  TaskRouter ..> require_permission : task.create
  TaskRouter --> TaskCreationService
  TaskCreationService --> OutputSettingsCatalog
  TaskCreationService --> TaskCreationOptions
  OutputSettingsCatalog *-- OutputSettingsEntry
  OutputSettingsEntry *-- TemplateEntry
  OutputSettingsEntry *-- PrefillEntry
  OutputSettingsEntry *-- EntitySourceEntry
  TaskCreationOptions *-- InputTypeEntry
  OutputSettingsCatalog ..> validate_output_settings : 載入時驗預設值與每份範本
  validate_output_settings ..> validate_label_tree : label_tree 欄位
  validate_task_config ..> validate_output_settings : 逐一檢查 outputs[].config
  validate_task_config ..> TaskCreationOptions : 輸入類型與退回名稱
  validate_task_config ..> ConfigProblem : 回傳
  TaskCreationService ..> TaskOutputSettings : 組出
  TaskOutputSettings *-- TaskSettingsTemplate
  TaskOutputSettings *-- TaskPrefillDeclaration
  TaskOutputSettings *-- TaskEntitySource
```

沒有 Repository 與 Model。`TaskCreationService` 依然同步、不讀資料庫；依賴工廠 `get_task_creation_service` 不變。`validate_task_config` 在本單沒有 Router 或 Service 呼叫它（見技術待決第 1 列）。

### 封閉集合

| 集合                      | 值                                                                                                                                                | 誰依它分支                                                                     |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------- |
| `PrefillShape`（新）      | `label`、`label_list`、`label_paths`、`spans`、`triples`、`number`、`number_map`、`text`                                                          | 前端 Worker 的形狀辨識與主執行緒的種法；後端只在載入時驗證宣告用的是集合裡的值 |
| `ProblemCode`（加值）     | 既有 16 個，加 `too_deep`、`too_many_nodes`、`branch_color`，排在 `duplicate_id` 之後                                                             | 前後端的 `validate_output_settings`                                            |
| `ConfigProblemCode`（新） | `wrong_type`、`required`、`unknown_key`、`unknown_output_type`、`duplicate_output`、`selection_mismatch`、`item_names_invalid`、`source_mismatch` | 前後端的 `validate_task_config`                                                |

新增一種形狀或一種問題代碼是程式工作（S7 例外）；前端以產生的型別對 `PrefillShape` 做窮舉檢查。

### 帶入的種法（形狀 × 欄位種類）

種法只依形狀與被種欄位的種類，不依輸出類型。載入時擋下不在下表的組合。

| 形狀          | 資料長相（以待決 11 與技術待決第 6 列定案的格式為準） | 可以種的欄位種類 | 種法                                                                     | 預覽的初始化（只用第一筆）     |
| :------------ | :---------------------------------------------------- | :--------------- | :----------------------------------------------------------------------- | :----------------------------- |
| `label`       | 字串                                                  | `label_list`     | 所有紀錄出現過的值依出現順序去重，顏色依調色盤順序                       | 預選對應的那一個               |
| `label_list`  | 字串的清單                                            | `label_tree`     | 一層的樹，識別碼取值本身                                                 | 選取第一筆的那些節點           |
| `label_paths` | 字串路徑的清單                                        | `label_tree`     | 依所有紀錄第一次出現的順序合併共同前綴；資料錯誤見 §從資料集帶入 第 4 條 | 選取第一筆的路徑終點           |
| `spans`       | 位置、標籤                                            | —                | 不種設定                                                                 | 依位置落位，超出原文的拒那一筆 |
| `triples`     | 兩端的位置與文字、關係、選填的語意類型                | `tag_list`       | 出現過的語意類型依出現順序去重；認不出就維持空的                         | 帶入三元組，超出原文的拒那一筆 |
| `number`      | 數字                                                  | —                | 不種設定                                                                 | 滑桿設到那個值                 |
| `number_map`  | 物件、值都是數字                                      | `dimension_list` | 鍵取第一筆的順序；每個鍵的範圍依所有紀錄的最小、最大值與有沒有小數推斷   | 每條滑桿設到第一筆的值         |
| `text`        | 字串                                                  | —                | 不種設定                                                                 | 作答框預填                     |

每一種輸出類型的宣告（值在實作時寫進 `output_settings.json`）：序列標註與實體辨識 `spans`、關係識別 `triples`（種 `relation_types`）、單一標籤 `label`（種 `label_options`）、多標籤 `label_list` 與 `label_paths`（種 `label_options`）、單維度 `number`、多維度 `number_map`（種 `dimensions`）、自由文字 `text`。

### `validate_output_settings` 對 `label_tree` 的規則

| 規則                                                 | 代碼             | 路徑                                                    | 依據                       |
| :--------------------------------------------------- | :--------------- | :------------------------------------------------------ | :------------------------- |
| 識別碼或名稱去空白後為空                             | `blank_item`     | `(..., i, "id")` 或 `(..., i, "name")`                  | §階層標籤 第 12 條「空值」 |
| 識別碼在整棵樹裡重複                                 | `duplicate_id`   | 第二次出現的那個節點的 `id`                             | 第 2 條                    |
| 識別碼或名稱超過 `maxTextLength`（以 code point 計） | `too_long`       | 那個節點的 `id` 或 `name`                               | 第 11 條                   |
| 節點在第 `maxDepth + 1` 層                           | `too_deep`       | 那個節點；同一條分支只回最淺的那一個                    | 第 11 條                   |
| 節點總數超過 `maxNodes`                              | `too_many_nodes` | 欄位本身（例 `("label_options",)`），只回一次，走訪停止 | 第 11 條                   |
| 有子節點的節點帶顏色                                 | `branch_color`   | 那個節點的 `color`                                      | 第 4 條；S160              |
| `children` 不是清單                                  | `wrong_type`     | 那個節點的 `children`                                   | 第 12 條「子節點無效」     |
| 必填而樹是空的                                       | `required`       | 欄位本身                                                | S160「沒有根節點」         |

不先正規化：分支帶顏色判錯，不默默拿掉；`children` 無效判錯，不當成葉節點（Ready gate 落差 3）。手動編輯「加第一個子節點時移除顏色」（第 4 條）是編輯動作本身的結果，不是檢查前的正規化。

### `validate_task_config` 的規則

整份設定的形狀（與原型相同，見技術待決第 3 列）：

```json
{
  "input_type": "item_pair",
  "item_names": ["premise", "hypothesis"],
  "outputs": [
    {
      "type": "entity_recognition",
      "config": {
        "entities": [],
        "snap_unit": "character",
        "allow_overlapping": false,
        "allow_bypass": true
      }
    },
    {
      "type": "relation_identification",
      "config": {
        "relation_types": [],
        "allow_bypass": true,
        "source_output": "entity_recognition"
      }
    }
  ]
}
```

| 規則                                                                                               | 代碼                              | 路徑                                 |
| :------------------------------------------------------------------------------------------------- | :-------------------------------- | :----------------------------------- |
| 根不是物件；`outputs` 不是清單；某一項不是物件或 `config` 不是物件                                 | `wrong_type`                      | 那一層                               |
| 缺 `input_type` 或 `outputs`                                                                       | `required`                        | 那個鍵                               |
| 根或某一項帶了以外的鍵                                                                             | `unknown_key`                     | 那個鍵                               |
| `type` 不在輸出類型名單                                                                            | `unknown_output_type`             | `("outputs", i, "type")`             |
| 同一種輸出類型出現兩次（v1 限制）                                                                  | `duplicate_output`                | 第二次的 `("outputs", i, "type")`    |
| `input_type` 或輸出類型的集合與第一步的選擇不同                                                    | `selection_mismatch`              | `("input_type",)` 或 `("outputs",)`  |
| 輸入類型有退回名稱時，`item_names` 不是恰好那幾個字串；沒有退回名稱的輸入類型帶了 `item_names`     | `item_names_invalid`              | `("item_names",)` 或它的第幾個       |
| 宣告了 `entitySource` 的輸出類型：來源也在 `outputs` 裡卻沒有記錄，或記錄了但來源不在 `outputs` 裡 | `source_mismatch`                 | `("outputs", i, "config", key)`      |
| 每一項的 `config`                                                                                  | `validate_output_settings` 的代碼 | 接在 `("outputs", i, "config")` 之後 |

`selection_mismatch` 的處理方式（擋下，或讓設定內容區改第一步的選擇）是技術待決第 3 列；`item_names` 去空白後為空**不是錯誤**，顯示時退回預設（§項目對名稱 第 6 條）。`outputs[]` 的順序不檢查，以第一步的勾選順序為準。

### 載入時多加的驗證

`OutputSettingsCatalog.from_data` 在 #760 的七條之外再收集這些問題，一起丟 `OutputSettingsError`，服務起不來：

1. `label_tree` 欄位帶 `maxDepth`、`maxNodes`、`maxTextLength`，都是正整數；預設值與範本都通過這三個上限
2. `templates` 是清單（可以空）；範本 key 在同一種輸出類型裡不重複、格式同欄位 key；每一份範本的名稱每一種語言都有；範本片段**在每一種語言下**通過 `validate_output_settings`，沒有任何問題
3. `prefill` 沒有或是物件：`shapes` 非空、值都在 `PrefillShape`、不重複；`seeds` 沒有，或是這種輸出類型自己的欄位 key，而且每一個形狀與那個欄位的種類都在「帶入的種法」表裡
4. `entitySource` 沒有或是物件：`outputType` 在名單裡而且不是自己、那一種也宣告了 `spans` 形狀；`key` 不與自己的欄位、共通欄位、`rejectedKeys`、`retiredKeys` 撞名；`datasetShapes` 的值都在 `PrefillShape`
5. 同一種形狀被多種輸出類型宣告**不算錯**（序列標註與實體辨識都是 `spans`）；多個相符時怎麼對應是前端 `planPrefill` 的規則（待決 11）

`TaskCreationOptions.from_data` 多一條：`itemNames` 沒有，或是長度等於 `inputFieldCount` 的清單、每一項每一種語言都有非空的字；`inputFieldCount` 大於 1 的輸入類型一定要有 `itemNames`。

## 關鍵情境

後端只在兩件事上出場：進頁時回傳宣告（第二步不另發請求），以及服務啟動時驗證宣告。其餘 Scenario 都在瀏覽器完成、不發任何請求；下面另畫三張**瀏覽器內**的流程（從資料集帶入、三個入口一起擋、整合模式的記錄），參與者到 store 寫回為止，不含畫面。沒有畫圖的 Scenario（S73–S76、S78、S94、S95、S99–S111、S113、S114、S121–S130、S133–S142、S150–S156、S158–S161、S163–S174、S182）依賴的宣告都來自第一張圖的同一個回應，行為由前端的純函式與元件完成。

### Scenario: 每一種已選輸出類型都有範本按鈕

S183；S136、S139、S168 的退回名稱與 S103、S112 的上限也來自這個回應。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.create)
  participant Router as TaskRouter
  participant Service as TaskCreationService
  participant Settings as OutputSettingsCatalog
  participant Options as TaskCreationOptions
  participant DB

  Client->>Auth: GET /api/v1/task-creation-options（cookie，Accept-Language）
  alt 沒有有效登入狀態或帳號已停用
    Auth-->>Client: 401 AUTH_REQUIRED
  else 登入有效
    Auth->>Perm: Principal（角色取自資料庫）
    Perm->>DB: 讀矩陣版本與這個系統角色的 task.create 格（只讀，不快取）
    alt 格缺漏、關閉或版本列缺漏
      Perm-->>Client: 403 PERMISSION_DENIED
    else 格開啟
      Perm->>Router: AccessGrant
      Router->>Router: locale = MessageCatalog.effective_locale(request.state.locale)
      Router->>Service: options(locale)
      loop 每一種輸出類型
        Service->>Settings: declaration(key)
        Settings-->>Service: OutputSettingsEntry（含 templates、prefill、entity_source）
        Service->>Service: 欄位（label_tree 帶三個上限）、範本名稱與範本片段的 text 值取 locale 那一份
      end
      loop 每一種輸入類型
        Service->>Options: input_types()
        Service->>Service: item_name_fallbacks 取 locale 那一份（單一項目是 null）
      end
      Service-->>Router: TaskCreationOptionsData
      Router-->>Client: 200 envelope，Cache-Control private, no-store，Vary Accept-Language
    end
  end
  Note over Client: 範本按鈕依每一種已選輸出類型的 templates 畫出；templates 是空的時候怎麼辦見待決 4
```

### Scenario: 超過上限時三個入口一起擋

S112；S160、S75、S161 由同一個檢查擋下。三個入口都在瀏覽器，呼叫同一個 `validateTaskConfig`；後端的 `validate_task_config` 以共用案例清單和它對齊，給 #762 重驗。

```mermaid
sequenceDiagram
  participant Entry as 入口（手動編輯／設定內容區儲存／從資料集帶入）
  participant Doc as config-document
  participant Check as validateTaskConfig
  participant Store as 新增任務 store

  Entry->>Doc: 候選的整份設定（手動編輯：目前設定套上這次動作；設定內容區：解析 YAML 或 JSON；帶入：planPrefill 種出的設定）
  alt 解析失敗（只有設定內容區）
    Doc-->>Entry: 語法錯誤與行、字
    Entry->>Store: configEditor.problems = 語法錯誤；文字與未儲存旗標保留
  else 解析成功
    Doc->>Check: validateTaskConfig(候選, 第一步的選擇, 宣告)
    Check-->>Doc: ConfigProblem[]（路徑從根開始，不先正規化）
    alt 有任何問題（例：第 9 層、第 501 個節點、名稱 101 字、分支帶顏色）
      Doc-->>Entry: 問題清單
      Entry->>Store: 不寫設定；保留最後一份有效的設定；錯誤交給入口顯示並播報
    else 沒有問題
      Doc->>Store: 整份寫回（設定欄位、項目對名稱、實體來源記錄）
      Store->>Store: configEditor 重新序列化、未儲存旗標清掉
    end
  end
```

### Scenario: 多標籤依資料形狀帶入

S132；S131、S133、S134、S158、S159 走同一條路。瀏覽器內，沒有後端參與。

```mermaid
sequenceDiagram
  participant Page as 第二步
  participant Store as 新增任務 store
  participant Reader as DatasetReader（佇列）
  participant Worker as Dataset Worker（prefill 工作）
  participant Plan as mergePrefillSummaries／planPrefill
  participant Check as validateTaskConfig

  Page->>Store: 進第二步
  Store->>Store: 有輸出欄位，而且 prefill.basis 不等於目前的（檔案、資料列來源、欄位用途）
  loop 每一個檔案（依上傳順序）
    Store->>Reader: enqueue(fileId, { kind: prefill, sourcePath, outputColumns, inputColumns })
    Reader->>Worker: 新的 Worker，帶 request id
    Worker->>Worker: 從 File 重讀；逐筆只取輸出欄位的值與輸入欄位的長度
    Worker->>Worker: 辨識形狀；合併路徑樹（套 maxDepth、maxNodes、maxTextLength）；記錯誤的列與欄（上限內）
    Worker-->>Reader: PrefillFileSummary（有上限，無任何背景或未使用欄位的值）
    Reader->>Reader: 終止 Worker
    Reader-->>Store: 彙總
  end
  Store->>Plan: 依檔案順序合併（列號跨檔連續），再依宣告的 prefill.shapes 對到輸出類型並種出設定
  alt 有資料錯誤（混用兩種形狀、路徑段不是字串、識別碼在不同上層、路徑沒有從根開始、對不上既有路徑）
    Plan-->>Store: 不套用；prefill.errors（列、欄、原因）
  else 沒有資料錯誤
    Plan->>Check: validateTaskConfig(種出的整份設定)
    alt 有問題（例：超過 500 個節點）
      Check-->>Store: 不套用；保留原設定；錯誤
    else 通過
      Check-->>Store: 寫入設定；預覽的選取只用第一筆；prefill.basis = 目前的依據
    end
  end
  Note over Store: 彙總與結果只在記憶體；換檔案、換來源或改用途時 cancelJob 取消還在跑的工作
```

### Scenario: 預標記超過最多可選數量時擋下

S157。阻擋的方式（下一步不能點，或點了被擋）待決 1；兩種答案都用同一個判斷。

```mermaid
sequenceDiagram
  participant Page as 第二步
  participant Store as 新增任務 store
  participant Cond as stepTwoConditions

  Page->>Store: 建立者改了多標籤的 max_selections（或帶入剛完成）
  Store->>Cond: stepTwoConditions(draft)
  Cond->>Cond: k = max_selections；k 為 0 或比可選節點總數大時視同不限
  alt 不限，或 selectionCounts 的最大值不超過 k
    Cond-->>Store: 沒有資料問題
  else 超過
    Cond->>Cond: row = selectionCounts[k + 1]（選了至少 k+1 個的第一列），column = 那個輸出欄位
    Cond-->>Store: 資料問題 { row, column, code: too_many_selected }；不裁掉預標記
  end
  Note over Cond: 不重讀檔案；selectionCounts 是帶入時 Worker 一次算好的
```

### Scenario: 預標記位置超出原文只拒那一筆

S162。檢查範圍（只看第一筆，或所有紀錄）待決 12；下圖是只看第一筆的情形，所有紀錄時 Worker 對每一筆做同一件事，錯誤清單同樣有上限。

```mermaid
sequenceDiagram
  participant Worker as Dataset Worker（prefill 工作）
  participant Store as 新增任務 store
  participant Preview as 預覽元件

  Worker->>Worker: 第一個檔案的第一筆：輸入欄位的完整長度 L（不是預覽的 500 字）
  loop 每一個 span 或三元組的每一端
    alt 0 ≤ start < end ≤ L
      Worker->>Worker: 放進 firstRecord.accepted
    else 超出原文
      Worker->>Worker: 放進 firstRecord.rejected（位置、欄）
    end
  end
  Worker-->>Store: firstRecord
  Store->>Preview: accepted 落位；rejected 列在預覽的錯誤清單
  Note over Preview: rejected 不算阻擋，可以繼續前進；落在 500 字之外但合法的位置見技術待決第 7 列
```

### Scenario: 整合模式記下實體的來源

S97；S98、S100 是同一個規則的另外兩面。瀏覽器內，依宣告判斷，不寫死兩種輸出類型。

```mermaid
sequenceDiagram
  participant Step1 as 第一步的勾選
  participant Store as 新增任務 store
  participant Decl as 宣告（entitySource）

  Step1->>Store: 已選的輸出類型改變
  loop 每一種已選、宣告了 entitySource 的輸出類型 A
    Store->>Decl: A.entitySource（key、outputType = B）
    alt B 也在已選裡
      Store->>Store: A 的設定寫入 key = B；預覽進整合模式（A 與 B 共用一段文字）
    else B 沒有選
      Store->>Store: A 的設定移除 key；預覽回單獨模式；A 的三元組與其餘設定保留
    end
  end
  Note over Store: 這個鍵由選擇推得；設定內容區手改成不一致時 validateTaskConfig 回 source_mismatch
```

## 狀態

### 設定內容區

```mermaid
stateDiagram-v2
  [*] --> 同步: 進第二步
  同步 --> 同步: 設定欄位改變（內容即時重新序列化）／切換格式／語言切換時換預設字
  同步 --> 未儲存: 在內容區打字／上傳設定檔（載入、切到對應格式）／點範本（待決 5）
  未儲存 --> 未儲存: 繼續打字；切換格式被擋；語言切換不覆寫
  未儲存 --> 有錯誤: 點儲存，解析或 validateTaskConfig 有問題
  有錯誤 --> 有錯誤: 再打字（錯誤保留到下一次儲存）
  有錯誤 --> 同步: 點儲存且通過
  未儲存 --> 同步: 點儲存且通過（整份寫回設定）
  同步 --> [*]: 清除新增任務的內容
```

離開第二步的條件第 2 條是「不在有錯誤」，第 3 條是「不在未儲存或有錯誤」（有錯誤時內容也沒有儲存）；未儲存與有錯誤都讓 `isTaskNewDirty()` 為真。範本與上傳在「未儲存」時要不要擋或確認是待決 5，只影響進入「未儲存」的那兩條邊。

### 從資料集帶入

```mermaid
stateDiagram-v2
  [*] --> 未帶入
  未帶入 --> 讀取中: 進第二步，有輸出欄位，basis 不同
  讀取中 --> 已帶入: 全部檔案回來、沒有錯誤且通過檢查
  讀取中 --> 帶入失敗: 資料錯誤或檢查不通過（設定不變）
  讀取中 --> 未帶入: 換檔案、換來源或改用途（取消工作）
  已帶入 --> 已帶入: 再進第二步（只做一次）
  帶入失敗 --> 帶入失敗: 再進第二步（同一份資料不重試）
  已帶入 --> 未帶入: basis 改變時（待決 10 決定要不要走這條）
  帶入失敗 --> 未帶入: basis 改變
```

## 前端要遵守的技術約束

給 ui-design、design 與前端實作；畫面、版面與文案以 ui-design 為準。#760 的七條照舊，以下是本單多的。

1. **依宣告，不依 key**：範本按鈕依 `templates`；帶入依 `prefill.shapes` 與 `prefill.seeds`；整合模式依 `entitySource`；項目對名稱卡依輸入類型的 `itemNameFallbacks` 是不是 `null`；階層樹的上限讀 `maxDepth`、`maxNodes`、`maxTextLength`。程式裡不出現 `outputType === "relation_identification"` 或 `inputType === "item_pair"` 這類分支。整合預覽元件以「宣告了 `entitySource` 的類型的 `preview`」加「來源類型的 `preview`」組出，不以輸出類型的 key 登錄。
2. **一套檢查、不先正規化**：三個入口與離開條件都呼叫 `validateTaskConfig`；它與後端以共用案例清單對齊。入口拿到的原始內容先檢查，通過才寫回；任何入口都不在檢查前改寫內容。
3. **整份寫回、不寫一半**：檢查不通過時 store 一個欄位都不改（§階層標籤 第 12 條「不會只建出一半的樹」）。
4. **識別碼穩定**：改節點名稱不改 `id`；新增節點的 `id` 由前端產生、在樹裡唯一；兩種格式的序列化保留節點順序、`id`、名稱、葉節點顏色與 `max_selections`，以 `fromConfigDocument(parse(serialize(x)))` 等於 `x` 的性質測試鎖住 S171（YAML 一律以核心 schema 序列化，`"001"`、`"yes"` 這類值加引號）。
5. **YAML 解析的安全**：只用核心 schema、不接受自訂 tag、重複的鍵判錯、限制 alias 展開的數量；解析器的選擇見技術待決第 4 列。
6. **答案不外流**：帶入的 Worker 請求只列輸出欄位與輸入欄位；Worker 對輸入欄位只回長度。負向測試：一份資料集的背景欄位與未使用欄位放了可辨識的值，帶入的彙總、種出的設定與預覽裡都找不到它（Hard Rule 6；system-analysis「給後續角色的注意事項」planner 一條）。唯讀實體的來源只看 `entitySource.datasetShapes` 列的形狀，而且只從用途是輸出的欄位取（待決 3 若選 c 要回來改這一條）。
7. **記憶體與取消**：帶入彙總、設定內容區的文字與錯誤、無法判定的勾選狀態都只在記憶體 store；上傳的設定檔以 `File.text()` 讀進內容區後不保留 `File`。
8. **語言切換**：切換語言時前端保留切換前的建立選項，對照上一個語言的預設字（欄位預設與範本），決定哪些值要換（逐欄或整份，待決 13）；設定內容區在「未儲存」或「有錯誤」時一律不換。

## 依賴的待決問題

sa 的 13 題與 M1–M4 都**維持待決**，由 clarification 在停點一次問完。下表寫設計怎麼讓不同答案都放得進去。

| system-analysis 待決                      | 本設計怎麼接                                                                                                                                                                                                                                                           | 答案影響哪裡                                                      |
| :---------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| 1（S157 的阻擋方式；M1）                  | 判斷只有一個（`stepTwoConditions` 的資料問題，見 S157 的圖）；「不能點並在面板下方列原因」或「點了才擋」只差在畫面讀它的時機                                                                                                                                           | 前端的離開條件與 ui-design；後端不受影響                          |
| 2（Q7 的提示位置與文案）                  | 「沒有既有實體」的判斷是：宣告了 `entitySource` 的類型被選、來源類型沒被選、而且帶入的彙總裡沒有任何 `datasetShapes` 形狀的實體                                                                                                                                        | ui-design；判斷本身不受答案影響                                   |
| 3（單獨使用時既有實體的來源；M2）         | `entitySource.datasetShapes` 宣告哪些形狀可以當唯讀實體：選 a 是 `["triples"]`（三元組的兩端）、選 b 是 `["triples", "spans"]`；兩者都只讀輸出欄位，只改 JSON。選 c（非輸出欄位）要在第一步多一種欄位指定方式，超出本單範圍，而且與 Hard Rule 6 的界線衝突，設計不預留 | `output_settings.json` 的一個值；選 c 時是範圍與規格問題          |
| 4（範本的內容、數量、組合範本、按鈕字）   | 宣告的 `templates` 允許每種 0 到多份。選「範本等於預設設定」時 `templates` 留空、前端在空的時候以宣告的 `default` 當那一份；選「另寫」時寫進 JSON，載入時驗證。保留組合範本時另需一個跨輸出類型的範本宣告（根層 `combinedTemplates`，含輸出類型清單），本文不預先加    | `output_settings.json` 的內容；保留組合範本時多一個宣告與它的驗證 |
| 5（範本與上傳是直接套用還是要按儲存；M3） | 兩者都經設定內容區的同一個狀態機：「直接套用」走「整份寫回」那條路（仍經 `validateTaskConfig`）、「要按儲存」走「同步 → 未儲存」；有未儲存改動時要不要確認只多一個確認步驟                                                                                             | 狀態機的兩條邊與 ui-design                                        |
| 6（資料錯誤的列號）                       | 列號是資料列來源下的第幾筆，從 1 起算，跨檔連續（合併時加上前面檔案的筆數）；改成「第幾個檔案的第幾筆」只改合併函式回的格式。路徑段是數字判資料錯誤（Ready gate 落差 4）                                                                                               | `mergePrefillSummaries` 與文案                                    |
| 7（設定內容錯誤的位置寫法）               | 語法錯誤由解析器給行與字；結構錯誤由 `ConfigProblem.path` 給「從根開始的路徑」，前端可把路徑轉成輸出類型名稱加欄位名稱加節點識別碼，也可以用解析器的節點位置查到行號                                                                                                   | 前端的錯誤組字；後端不受影響                                      |
| 8（刪除第一個根節點後的焦點）             | 前端元件的焦點規則，與後端無關                                                                                                                                                                                                                                         | ui-design                                                         |
| 9（讀螢幕的播報文案）                     | 同上                                                                                                                                                                                                                                                                   | ui-design                                                         |
| 10（換資料集後帶入要不要重做；M4）        | 「已帶過」綁在 `prefill.basis`（檔案、資料列來源、欄位用途）；要重做就在 basis 改變時清掉它（狀態圖上標著待決 10 的那條邊），不重做就只在新增任務清除時清掉。重做時會不會蓋掉手改的設定另由答案定，種法是同一個                                                        | store 的一個轉移                                                  |
| 11（多種類型形狀相同時怎麼對應）          | 宣告只說「這種類型接受哪些形狀」，對應規則全在前端純函式 `planPrefill`：可以是「依 `previewOrder` 對第一個還沒對到的類型」「全部相符的都套」或「對不出唯一答案就不套並提示」，三種都不改宣告                                                                           | `planPrefill` 與它的 Scenario                                     |
| 12（位置檢查只看第一筆還是全部）          | Worker 對每一筆都拿得到完整原文長度；只看第一筆時只回 `firstRecord.rejected`，看全部時多回一份有上限的錯誤清單（列、欄）                                                                                                                                               | Worker 的彙總多一個欄位                                           |
| 13（語言切換逐欄還是整份）                | 前端保留切換前的建立選項，比對每一個欄位與上一個語言的預設；整份的話是「全部欄位都等於預設才換」，同一份比對結果                                                                                                                                                       | 前端的一個純函式                                                  |

## 權限檢查點

| 檢查點         | 做法                                                                                                                                                                                                                                                                                                           | 依據                                                                    |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------- |
| 第 1、2 步     | 不變：`get_current_principal` 只認 httpOnly cookie，角色與帳號狀態取自資料庫                                                                                                                                                                                                                                   | security-agent-rules S1、S3                                             |
| 第 3 步        | 不變：`require_permission(PermissionKey.TASK_CREATE)`                                                                                                                                                                                                                                                          | PRD §權限矩陣「03 新增任務」平台成員 `C`、系統管理員 `C`；ADR-004 D6    |
| 第 4 步        | 沒有附加條件                                                                                                                                                                                                                                                                                                   | —                                                                       |
| 每次請求都重看 | 不變；第二步不另發請求                                                                                                                                                                                                                                                                                         | §卡控機制「權限每一次請求都重新看一次」                                 |
| 遮蔽           | 無：回應只多了平台的宣告（上限、範本、形狀、實體來源、退回名稱），沒有任何使用者、任務或資料集的資料                                                                                                                                                                                                           | —                                                                       |
| 測試集答案隔離 | **端點無風險**：不讀資料集、不讀答案；範本是平台寫的預設設定，不含答案，而且載入時以 `validate_output_settings` 擋下 `retiredKeys`（例如「顯示參考答案給標記者」）。**瀏覽器內的帶入**只讀建立者指定為輸出的欄位，背景與未使用欄位不進任何彙總；那些值是建立者要公開給標記員的預標記，不是標準答案，也不經後端 | Hard Rule 6；ADR-006 D4；§從資料集帶入 警示框；規格 04-02 §預填 第 5 條 |

權限沒有超出 PRD §權限矩陣：只用「03 新增任務」那一列。

跨模組取用：無。`task` 不 import 其他業務模組，沒有新增的 `ignore_imports`；不寫稽核（只讀設定）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                    | 異動     | 摘要                                                                                                                                                                                                                                                                         |
| :-------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §預定模組與資料表歸屬 | 修改     | `task` 列的現況加上第二步的進階宣告與整份設定的檢查（規劃中）                                                                                                                                                                                                                |
| §task                 | 修改     | 分層表多一列：`output_settings_parts.py`、`label_tree_rules.py`、`task_config_rules.py`（規劃中）                                                                                                                                                                            |
| §03-02 新增任務       | 修改     | 加「第二步的進階宣告與整份設定的檢查（規劃中）」一條（樹的上限與四條規則、範本、帶入形狀、實體來源、項目對的退回名稱、`validate_task_config`）；Schemas 列寫出多的欄位；Class 圖加 `validate_label_tree` 與 `validate_task_config`；Sequence 圖的 service 步驟註明多帶的宣告 |
| §決策紀錄             | 新增一列 | 2026-12-15，規劃，待實作後依程式校正                                                                                                                                                                                                                                         |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 由 api-contract 那一步判斷；本設計沒有新端點、新錯誤碼，也不改授權。另有一處給實作階段：`docs/development/architecture.mdx` §任務設定 的片段表在 2026-12-12 拿掉了關係識別的 `source_output`，本單依 §整合預覽 第 4 條把它以 `entitySource` 宣告加回，那張表要由 technical-writer 在實作階段補回並註明「只在整合模式」。

## 資料模型異動

本次無資料模型異動。不建表、不加欄位、沒有 Alembic migration；字典與 ER 不動，`pnpm check:er` 不受影響。本單新增的設定（階層樹、無法判定、項目對名稱、實體來源記錄）在建立任務（#762）時才寫進 `task_config_version` 的設定欄位（SQLite JSON、PostgreSQL JSONB），形狀就是本文的整份設定；樹最多 500 個節點、8 層，單一任務設定的大小有上限，兩種資料庫都存得下，雙資料庫差異由 #762 處理。

## 給使用者的介面說明

本次無共用元件異動。

## 技術待決問題與風險

不是 sa 的 13 題；多數是交給下游的技術約束，第 3、5、8、9 列會讓使用者看得到差別，建議由 clarification 一併問。

| #   | 問題                                                                                  | 影響                                                                              | 提案                                                                                                                                                                                                                                                                                                                     | 交給                         |
| :-- | :------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------- |
| 1   | `validate_task_config` 在本單沒有端點呼叫它                                           | 後端多一個只被測試執行的函式，直到 #762                                           | 仍在本單實作：它是三個入口與建立重驗共用的那一套規則，案例清單要同時鎖前後端才有意義；#762 只要在建立端點呼叫它。替代做法是本單只寫前端、案例清單先只跑前端，#762 再補後端，代價是兩邊的規則有一段時間沒有對齊的保證                                                                                                     | design、tasks；#762          |
| 2   | 共用案例清單的擴充                                                                    | 既有清單是單一輸出類型的片段                                                      | `output_settings_cases.json` 加階層樹與 `source_output` 的案例；整份設定另開 `task_config_cases.json`（每一條 `ConfigProblemCode` 一正一反，加上包住的片段問題與路徑），前端照樣以 Vitest `each` 讀同一份                                                                                                                | design、tasks                |
| 3   | 設定內容區顯示的「整份設定」包含哪些鍵；`input_type` 與輸出類型的集合在內容區能不能改 | 使用者在內容區改了輸入類型或加刪輸出類型時的行為；S73 的「等價內容」              | 形狀照原型 `{ input_type, item_names?, outputs: [{ type, config }] }`（`architecture.mdx` §任務設定 的 `input_type` 加 `outputs[]`）。`input_type` 與輸出類型的集合是第一步的鏡像：內容區改了就以 `selection_mismatch` 擋下並指出位置，不反過來改第一步（規格沒有寫內容區能改第一步的選擇）。**建議 clarification 確認** | clarification、ui-design     |
| 4   | 前端的 YAML 與 JSON 解析器                                                            | 語法錯誤要有行與字（待決 7）、S171 來回不失真、解析不安全的 YAML                  | 以 `pnpm add yaml`（eemeli/yaml，無相依套件）解析與序列化 YAML，用核心 schema、`uniqueKeys`、`maxAliasCount`；JSON 以同一套件的 JSON 相容模式或 `JSON.parse` 加自行換算位置，由 design 選定。新增相依套件要在 design 寫明                                                                                                | design                       |
| 5   | 上傳設定檔的副檔名與大小上限                                                          | 規格只寫「YAML / JSON」，沒有上限；過大的檔案會卡住主執行緒                       | 收 `.yaml`、`.yml`、`.json`；上限 1 MB（500 個節點的樹遠小於此），超過就不讀並提示。**上限是使用者看得到的規則，建議 clarification 確認**                                                                                                                                                                                | clarification、ui-design     |
| 6   | 各形狀在資料集裡的確切格式（span 與三元組的鍵名）                                     | 規格只寫「依位置落位」「實際的三元組」，沒有訂鍵名；Worker 的形狀辨識要有確切規則 | 沿用原型接受的格式：span `{ start, end, label }`（ADR-006 D3 的半開區間）；三元組 `{ e1, rel, e2, relation_type? }` 各端帶 `start`、`end`、`text`，與原型的 `{ subj, rel, obj }`；planner 在 design 列成表並各寫一正一反的 Scenario                                                                                      | design；clarification 若要改 |
| 7   | 合法但落在預覽 500 字之外的預標記                                                     | 位置檢查以完整原文為準（S162），但預覽只畫前 500 字，那些 span 不會被畫出         | 保留在設定與預覽狀態裡、不算拒絕；預覽的原文被截斷時已有截斷標示（#760），由 ui-design 決定要不要另外說明「有 n 個預標記在截斷的部分」                                                                                                                                                                                   | ui-design                    |
| 8   | 項目對名稱的字數上限                                                                  | 規格沒有上限；設定內容區可以貼任意長的字串                                        | 提案 100 字（與任務名稱、階層樹名稱一致），超過以 `item_names_invalid` 擋下。**這是業務規則，建議 clarification 確認**；不設上限也只改一個參數                                                                                                                                                                           | clarification                |
| 9   | 單一標籤從資料帶入的不重複值數量上限                                                  | 規格沒有上限；一欄若有上萬個不同的字串，Worker 彙總與設定面板都會變大             | 提案與樹的節點上限相同（500），超過就判資料錯誤、不帶入，指出第 501 個值出現的列。**這是業務規則，建議 clarification 確認**                                                                                                                                                                                              | clarification                |
| 10  | 帶入要重讀整份資料集                                                                  | 多個 200 MB 的檔案時，進第二步會再花一次第一步的讀檔時間                          | 可接受：沿用一次一個 Worker 的佇列與進度；讀取中下一步不能點（帶入結果可能擋下前進）。帶入失敗或取消不影響手動設定                                                                                                                                                                                                       | design、ui-design            |
| 11  | span 位置的單位                                                                       | 預覽、Worker 檢查與後端之後的評分要用同一種單位                                   | 沿用 #760 預覽的做法（JavaScript 字串索引），Worker 的完整長度也以同一種單位算；#762 的後端重驗要照同一種單位，在 design 寫明                                                                                                                                                                                            | design；#762                 |
| 12  | 項目對任務的 span 位置對到哪一段輸入                                                  | 兩段輸入時，span 與三元組的位置對到哪一段，規格與 ADR-006 D3 都沒寫               | 先照 #760 預覽在項目對時的呈現方式定；若 #760 沒有涵蓋，列成 clarification 的一題                                                                                                                                                                                                                                        | design；clarification        |
| 13  | 帶入的錯誤清單與 Worker 彙總的大小                                                    | 錯誤很多或樹很大時，訊息超過 #759 的彙總預算                                      | 每個檔案的錯誤最多 `PREFILL_ERRORS_MAX`（提案 100）筆並回總數；樹在 `maxNodes` 加一時停止；不重複值同第 9 列；彙總照 `summary-budget.ts` 的做法檢查，超出就整份判為資料錯誤                                                                                                                                              | design                       |
| 14  | 階層樹的檢查與 #762 的請求解析                                                        | 建立任務時請求帶進一棵很深的樹，Pydantic 的遞迴型別可能先撞到遞迴上限             | 本單的規則以迴圈走訪、數到上限就停；#762 的請求 body 以 `dict` 接設定、交給 `validate_task_config`，不以遞迴的 Pydantic 類別解析；請求大小另有上限                                                                                                                                                                       | #762                         |

session 生命週期與交易：這個端點不開交易、不寫資料庫，只有授權依賴經 `get_db` 讀矩陣（API 的 async session）；沒有 worker 工作。宣告在模組匯入時載入一次、之後不可變，跨請求共用沒有並發問題。瀏覽器的 Web Worker 與後端的 Celery worker 無關。
