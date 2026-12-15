# System Design

本 change 實作規格 03-02 新增任務第二步的六個小節（整合預覽、階層標籤、無法判定、從資料集帶入、項目對名稱、設定檔工具）與 #760 移交的六條畫面那一半，共 67 條驗收；範圍與需求矛盾以 `system-analysis.md` 為準。system-analysis 的待決 1–13、M1–M4 與本文原本的技術待決已由 `clarification.md`（2026-12-15）的 Q1–Q19 決議，本文照決議寫；「依賴的決議」一節逐題標出對應的 Q，「技術決定」一節列出本文自己的技術選擇，只有 clarification 交給 design 的三件事留在「交給 design」。

結論先講：**這一單大部分在瀏覽器，後端只擴充宣告與檢查規則，不新增端點**。

- 不新增端點：`GET /api/v1/task-creation-options`（`getTaskCreationOptions`）的回應再多帶五樣宣告，全部是**純新增欄位**（`label_tree` 的三個上限、每一種輸出類型的 `template`、`prefill`、`entitySource`、輸入類型的 `itemNameFallbacks`，以及 `limits` 的三個新上限），不是 BREAKING。
- 共用檢查規則多四條階層樹的規則，另加一個檢查**整份設定**的純函式 `validate_task_config`；設定內容區的儲存、上傳、從資料集帶入與手動編輯三個入口在前端呼叫同一套規則，後端的同一套規則留給建立任務（#762）重驗，兩邊以共用案例清單對齊。
- **資料集仍然不送到後端**。從資料集帶入需要讀所有紀錄與完整原文，做法是在瀏覽器新增一種 Web Worker 工作「帶入」，從使用者給的 `File` 重新讀、只取用途是輸出的欄位、只回有上限的彙總；彙總只在新增任務的記憶體 store，跟著頁籤清除（見「從資料集帶入的資料從哪裡來」）。
- 沒有新表、沒有 migration、不動 `app/core/`、沒有跨模組取用、沒有稽核寫入。

## 這一單要後端做什麼

| #   | 需求                                                                                                                                    | 設計                                                                                                                                                                                                                                                          | 依據                                                                                 |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------- |
| 1   | 階層樹的三個上限（8 層、500 節點、識別碼與名稱各 100 字），加上空值、識別碼重複、子節點無效、沒有根節點、分支設顏色，三個入口同一套規則 | 上限寫進 `output_settings.json` 的 `label_tree` 欄位（`maxDepth`、`maxNodes`、`maxTextLength`），回應帶出；`validate_output_settings` 對 `label_tree` 多四條規則（`too_deep`、`too_many_nodes`、`branch_color`、識別碼與名稱的 `too_long`）；不先正規化再驗證 | §階層標籤 第 2、4、11、12 條；S103、S112、S160；Ready gate 落差 3                    |
| 2   | 每一種已選輸出類型都有預設範本                                                                                                          | 每一種輸出類型的宣告多 `template`（0 或 1 份設定片段，Q6）；沒有寫範本的類型，範本就是它的預設設定；載入時範本在每一種語言下都要通過 `validate_output_settings`。範本**以輸出類型為鍵**，不保留組合範本（Q6），新增一種類型只加設定                           | §設定檔工具 第 2 條；規格 Q8；S183；clarification Q6；Hard Rule 5；Ready gate 落差 1 |
| 3   | 從資料集帶入時「依資料形狀對應到形狀相符的輸出類型」，以及哪一個設定欄位被資料種出來                                                    | 每一種輸出類型的宣告多 `prefill`：接受的資料形狀（封閉集合 `PrefillShape`）與要種出的欄位 key；種法依「形狀 × 欄位種類」實作，不依輸出類型                                                                                                                    | §從資料集帶入 第 1–3、5、6、10 條；S131–S134；Hard Rule 5；Ready gate 落差 5         |
| 4   | 整合模式記下「實體從實體辨識來」；只選關係識別時不記                                                                                    | 關係識別的宣告多 `entitySource`：來源的輸出類型與記錄寫在片段的哪個鍵（`source_output`）；單獨使用時的既有實體只取它自己那一欄三元組的兩端（Q2）；`validate_output_settings` 認得這個鍵，`validate_task_config` 檢查記錄與實際的選擇一致                      | §整合預覽 第 4、5、7 條；S97、S98、S100；Hard Rule 5                                 |
| 5   | 項目對名稱：預設是兩個輸入欄位的原始名稱，取不到時退回「句子 A」「句子 B」；設定內容裡不是兩個文字時不套用                              | 輸入類型在 `creation_options.json` 多 `itemNames`（每一個輸入欄位依語言的退回名稱），回應是 `itemNameFallbacks`；整份設定的 `item_names` 由 `validate_task_config` 檢查，每個最多 100 字（Q17）                                                               | §項目對名稱 第 3、4、7、8 條；S136、S161、S168；Hard Rule 5                          |
| 6   | 設定內容區顯示並接受**整份設定**，結構錯誤要指得出位置                                                                                  | 新的 `validate_task_config` 檢查整份設定，問題的路徑從整份設定的根開始；它包住既有的 `validate_output_settings`                                                                                                                                               | §設定檔工具 第 4–6 條；S74、S75、S161；Ready gate 落差 6                             |
| 7   | 建立任務前要再驗證一次所有設定，涵蓋本單新增的樹、無法判定、項目對名稱、實體來源                                                        | `validate_task_config` 就是那一次重驗要呼叫的函式；本單只實作與測試它，呼叫它的端點屬 #762                                                                                                                                                                    | §什麼時候才能離開第二步 補充條；Hard Rule 9                                          |
| 8   | 整合預覽、無法判定的預覽勾選、階層選擇器、帶入、項目對名稱卡、設定內容區、格式切換、語言切換                                            | **不經後端**：都在瀏覽器依宣告完成；本單不發任何新的請求                                                                                                                                                                                                      | §四個步驟 補充條；#759 決議 4、5、10；capability `workspace-tabs`、`task-creation`   |
| 10  | 上傳設定檔最多 1 MB（Q15）、項目對名稱最多 100 字（Q17）、單一標籤從資料帶入最多 500 個不重複值（Q18）                                  | 三個常數放在 `creation_options.py`，與既有的三個上限一起經 `limits` 回傳（`configFileMaxBytes`、`itemNameMaxLength`、`prefillDistinctValuesMax`），前端與 #762 的重驗用同一份值                                                                               | clarification Q15、Q17、Q18                                                          |
| 9   | 進第二步的權限                                                                                                                          | 不變：沿用進頁時的 `require_permission(task.create)`                                                                                                                                                                                                          | PRD §權限矩陣「03 新增任務」；#759 決議 6                                            |

### 為什麼宣告與整份設定的檢查都放在後端

- **Hard Rule 5**：範本、帶入的形狀對應、實體來源與項目對的退回名稱，原型都寫死在前端、以輸出類型或任務類型為鍵（`renderTemplateBtns`、`getPrefillColumnValue`、`source_output` 寫在 `OUTPUT_TYPE_REGISTRY`）。放進 `task` 模組既有的宣告檔，新增一種沿用既有形狀與欄位種類的輸出類型仍然只改 JSON。
- **一套規則、三個入口加一次重驗**：§階層標籤 第 12 條要求手動編輯、設定內容、從資料集帶入用同一套規則；建立任務（#762）也要在後端重驗。規則參數（上限、拒收的鍵、範本內容）只有後端宣告一份，前後端的規則實作以同一份案例清單鎖住，做法與 #760 的 `validate_output_settings` 相同。
- **範本在啟動時就驗過**：範本內容寫錯（例如多標籤範本超過 8 層、分支帶顏色）在服務啟動時就失敗，不會等到建立者點了範本才發現。

代價：`validate_task_config` 在本單沒有端點呼叫它，只由案例清單的測試執行，直到 #762 接上；clarification「交給後續產出」已定本單實作、#762 在建立端點呼叫（見「技術決定」第 1 列）。

## 從資料集帶入的資料從哪裡來

這是本單唯一新的資料流，規則有兩條要同時守住：第一步規定**資料集不送出、本頁內容只在記憶體**（`task-creation`「新增任務的內容只在記憶體並在離開時清掉」、#759 決議 10）；而帶入有幾條要讀**所有紀錄**（S131 出現過的值、S132 所有紀錄的合併、S133 依實際資料推斷範圍、S134 出現過的類型、S157–S159 指出哪一列），預標記位置的檢查（S162）要對照**完整原文長度**。#760 的第一筆檢視（`FirstRecordView`）只有第一筆、每欄只留 500 字（項目對每塊 300 字），不夠讀所有紀錄；但它的文字格已帶**完整長度** `length`（#760 design D4 為 S162 預留），位置檢查用它就夠，不必再讀輸入欄位。

候選做法：

| 做法                                                           | 守得住「不送出」 | 守得住「只在記憶體」 | 讀得到所有紀錄與完整原文 | 結論                                                                                       |
| :------------------------------------------------------------- | :--------------- | :------------------- | :----------------------- | :----------------------------------------------------------------------------------------- |
| 把資料集送到後端，由後端算                                     | 否               | 否（要暫存）         | 是                       | 不採用：違反第一步的規則，也讓建立前就有資料集進後端                                       |
| 第一步讀檔時順便把所有紀錄留在 store                           | 是               | 是                   | 是                       | 不採用：#759 已定 store 只留 `File` 與有上限的彙總，留下整份資料會讓 200 MB 的檔案常駐頁面 |
| 擴大 `FirstRecordView` 的上限                                  | 是               | 是                   | 只有第一筆               | 不夠：S131–S134、S157–S159 要所有紀錄                                                      |
| **新增 Worker 工作「帶入」，從 `File` 重讀、只回有上限的彙總** | 是               | 是                   | 是                       | **採用**：沿用 #759 的「每個工作一個 Worker、讀完就終止、頁面只收彙總」                    |

做法：

1. **觸發**：進第二步時，若第一步有用途是輸出的欄位、而且「帶入的依據」（檔案 id 的清單、資料列來源、輸出欄位與輸入欄位的清單）還沒有帶過，就為**每一個檔案**排一個 `prefill` 工作，依檔案順序跑在既有的佇列裡（一次一個）。「已帶過」記在 store 的 `prefill.basis`。換資料集、資料列來源或欄位用途時清掉 `basis`，下一次進第二步就對新資料重新帶入，覆蓋上次帶入的值；「只做一次」指同一份資料只帶一次（Q4）。
2. **Worker 讀什麼**：請求帶目前的資料列來源與**輸出欄位的名稱清單**。Worker 從 `File` 重新讀，逐筆只取輸出欄位的值；輸入欄位不讀（位置檢查用 #760 第一筆檢視的 `length`，見第 3 條）。用途是背景、不使用的欄位**不讀進任何彙總**（Hard Rule 6；負向測試見「前端要遵守的技術約束」第 6 條）。
3. **Worker 回什麼**：每一個輸出欄位一份 `PrefillColumnSummary`，全部有上限：
   - `shape`：辨識出的形狀（`PrefillShape` 之一），或 `mixed`（混用）、`unknown`（有值但認不出）、`empty`（這個檔案在這一欄完全沒有值）。`empty` 與 `unknown` 分開，跨檔合併時「沒有值」不會蓋掉另一個檔案認得出的形狀，「認不出」才會；
   - 依形狀的彙總：`label` 的不重複值（出現順序；超過 `prefillDistinctValuesMax`（500）就停，記一筆資料錯誤，列號是第 501 個值第一次出現的那一列，Q18）、`label_list` 與 `label_paths` 合併出的樹（出現順序、合併共同前綴；走訪時套 `maxDepth`、`maxNodes`、`maxTextLength`，超過即停並記錯誤）、`number_map` 每個鍵的最小值、最大值與有沒有小數（鍵的順序取第一筆，最多 `PREFILL_KEYS_MAX`（1,000）個鍵）、`triples` 的不重複語意類型（出現順序）；
   - `selectionCounts`：每一列選了幾個節點時，「選了至少 c 個的第一列」的陣列（長度不超過 `maxNodes`），讓 S157 在建立者改「最多可選數量」之後**不必重讀檔案**就能指出是哪一列；
   - `errors`：資料錯誤，每一筆是 `{ row, column, code }`，`row` 是這個檔案在資料列來源下的第幾筆（從 1 起算，合併後跨檔連續，Q7），路徑段不是字串（含數字）判資料錯誤，每個檔案最多留前 `PREFILL_ERRORS_MAX` 筆，另回總數；代碼見下方「資料錯誤的代碼」；
   - `firstRecord`：**每個檔案**都回自己在目前資料列來源下的第一筆（沒有紀錄時是 `null`），內容是每一個輸出欄位的**完整預標記**（span 與三元組的位置、標籤、文字）；字串最多 `PREFILL_TEXT_MAX`（10,000）字，作答框依 `max_length` 截斷是在畫面做，不在 Worker。請求裡沒有「你是第一個檔案」的旗標，所以由頁面以 `firstPrefillRecord(files)` 依檔案順序取第一個不是 `null` 的，那就是 #760 D4 的「第一筆」（檔案清單裡第一個取得出紀錄的檔案）。Worker 不檢查位置。
   - 位置檢查在主執行緒以純函式 `checkPrefillPositions(firstRecord, firstRecordView)` 做：原文長度 L 取 #760 `FirstRecordView` 裡**第一個輸入欄位**那一格（項目對時也只看第一個輸入欄位，維護者 2026-12-15 裁定，規格缺口記在 #1079），依那一格的種類（照 design D7）：`text` → L 是它的 `length`；`empty` → L 是 0；`raw`（不論有沒有 `turns`，含對話串與未確認的物件）、`omitted`，或整個 `firstRecord` 檢視是 `null` → 沒有 L，**只略過 `end > L` 這一條**。不論哪一種，`start`、`end` 不是整數、`start < 0` 或 `start >= end` 都一律拒絕。被拒的 span 或三元組放進 `rejected`，其餘照常。位置檢查只做這一筆，其餘紀錄不檢查位置（S162、Q12）。
4. **合併**：主執行緒以純函式 `mergePrefillSummaries(files)` 依檔案順序合併：列號加上前面檔案在同一個資料列來源下的筆數（彙總裡已有），所以跨檔連續編號；樹、不重複值與語意類型依檔案順序接續出現順序。沒有資料錯誤時，合併結果與一次讀完所有紀錄**相同**；有資料錯誤時，**第一筆錯誤的列號與代碼相同**，之後各檔的錯誤可能不同（每個檔案各自在自己的上限停下），畫面只顯示第一筆，所以不影響使用者看到的內容。
   - **彙總超過預算**：頁面照 `summary-budget.ts` 的做法檢查每份彙總，超出就拒收，整次帶入當成「讀不出」（Q25：改用預設設定、不擋前進），**不是**資料錯誤，因為拿不到列號。樹的節點與層數、不重複值、`number_map` 的鍵數與錯誤筆數都有上限，正常資料碰不到。
5. **對應與種出**：純函式 `planPrefill(columns, chosen)` 依每一種已選輸出類型宣告的 `prefill.shapes` 把欄位對到類型：一欄只在形狀**恰好對到一種**已選類型時帶入；對不上或對到多種就不帶入那一欄，也不顯示錯誤；兩欄對到同一種類型時兩欄都不帶入（Q11）。再依「形狀 × 欄位種類」把彙總種進 `prefill.seeds` 指的那個欄位，最後**以 `validate_task_config` 檢查種出來的整份設定**；有任何問題就整份不套用、保留原來的設定。資料錯誤（S157–S159）併進第二步的問題清單，排在設定問題之後，「下一步」因此不能點、原因顯示在設定面板最下方（Q1）；文字是「第 {列} 列「{欄名}」：{原因}」（Q7）。讀不出檔案或被取消不算資料錯誤，不擋前進（Q25）（§階層標籤 第 12 條、S112、S158、S159）。
6. **生命週期**：彙總與帶入結果放在新增任務的記憶體 store，和第一步的彙總一樣不寫 `sessionStorage`、`localStorage` 或 IndexedDB，`clearTaskNewDraft()` 時一併清除並終止還在跑的 Worker；換資料集、換資料列來源或改欄位用途時取消還在跑的帶入工作（沿用 `cancelJob`），舊的結果不會晚到。

## 元件清單

### 後端

全部在 `backend/app/modules/task/`；不新增模組、不動 `app/core/`。

| 層                | 元件                                                                                                                                                                                                                              | 職責                                                                                                                                                                                                                             | 新增或沿用 |
| :---------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| Router            | `router.py` 的 `get_task_creation_options`                                                                                                                                                                                        | 不變：授權依賴、語言、`Cache-Control: private, no-store`、`Vary: Accept-Language`、`ok()`                                                                                                                                        | 沿用       |
| Service           | `service/creation.py` 的 `TaskCreationService`                                                                                                                                                                                    | 組 `TaskOutputSettings` 時多帶 `template`（設定片段的 `text` 值取 locale 那一份）、`prefill`、`entity_source`；組 `TaskInputTypeOption` 時多帶 `item_name_fallbacks`；`limits` 多三個常數                                        | 修改       |
| 設定              | `output_settings.py` 的 `OutputSettingsCatalog`、`OutputSettingsError`                                                                                                                                                            | 載入時多讀並驗證三樣宣告與 `label_tree` 的三個上限（見「載入時多加的驗證」）                                                                                                                                                     | 修改       |
| 設定              | `output_settings_parts.py`（新）的 `TemplateEntry`、`PrefillEntry`、`EntitySourceEntry` 與它們的讀取函式                                                                                                                          | 從 `output_settings.py` 分出：讀範本、帶入形狀與實體來源，收集問題交回 `_Reader`；`output_settings.py` 已 420 行，不再往裡加                                                                                                     | 新增       |
| 設定              | `output_settings_rules.py` 的 `OutputSettingsEntry`、`FieldEntry`、`ProblemCode`、`validate_output_settings`                                                                                                                      | `OutputSettingsEntry` 多 `template`、`prefill`、`entity_source`；`ProblemCode` 多 `too_deep`、`too_many_nodes`、`branch_color`；`label_tree` 改呼叫 `label_tree_rules`；認得 `entity_source.key`                                 | 修改       |
| 設定              | `label_tree_rules.py`（新）的 `validate_label_tree`                                                                                                                                                                               | 從 `output_settings_rules.py` 分出：逐層走訪、識別碼唯一、三個上限、分支不帶顏色；走訪數到 `maxNodes + 1` 就停                                                                                                                   | 新增       |
| 設定              | `task_config_rules.py`（新）的 `validate_task_config`、`ConfigProblem`、`ConfigProblemCode`                                                                                                                                       | 檢查整份設定，問題的路徑從根開始；純函式、不改輸入、不丟例外                                                                                                                                                                     | 新增       |
| 設定              | `creation_options.py` 的 `InputTypeEntry`、`TaskCreationOptions`                                                                                                                                                                  | `InputTypeEntry` 多 `item_name_fallbacks`（依語言）；載入時驗證個數等於 `inputFieldCount`、每一種語言都有字；多三個上限常數 `CONFIG_FILE_MAX_BYTES`（1 MB）、`ITEM_NAME_MAX_LENGTH`（100）、`PREFILL_DISTINCT_VALUES_MAX`（500） | 修改       |
| 設定資料          | `output_settings.json`、`creation_options.json`                                                                                                                                                                                   | 加上述宣告；範本照 Q6：原型既有的範本改以輸出類型為鍵寫進對得上的那一種，對不上的類型不寫 `template`（範本就是預設設定）                                                                                                         | 修改       |
| Schemas           | `schemas.py` 的 `LabelTreeField`、`TaskOutputSettings`、`TaskInputTypeOption`、`TaskCreationLimits`                                                                                                                               | 多欄位（見類別圖）                                                                                                                                                                                                               | 修改       |
| Schemas           | `schemas.py` 的 `TaskPrefillDeclaration`、`TaskEntitySource`、`PrefillShape`                                                                                                                                                      | 回應的新子型別與封閉集合                                                                                                                                                                                                         | 新增       |
| Repository／Model | —                                                                                                                                                                                                                                 | 不讀也不寫任何表                                                                                                                                                                                                                 | 無         |
| 測試資料          | `backend/tests/unit/task/output_settings_cases.json`                                                                                                                                                                              | 加階層樹的四條規則、`source_output` 的兩條；整份設定的案例另開 `task_config_cases.json`（見「技術決定」第 2 列）                                                                                                                 | 修改       |
| 沿用              | `app/core/authz.py` 的 `require_permission`、`AccessGrant`；`app/core/envelope.py` 的 `ok`；`app/core/schemas.py` 的 `ApiResponse`、`ResponseModel`；`app/core/i18n.py` 的 `MessageCatalog.effective_locale`、`SUPPORTED_LOCALES` | 授權第 1–3 步、回應外層、請求語言、每一段字都要有每一種支援的語言                                                                                                                                                                | 沿用       |

### 前端（給 design 與 tasks；畫面與文案以 ui-design 為準）

全部在 `frontend/src/features/task-management/task-new/`；不動共用層。

| 元件                                                                                               | 職責                                                                                                                                       | 新增或修改 |
| :------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| `dataset/dataset-worker.ts`、`dataset-worker-client.ts`、`worker-messages.ts`、`message-guards.ts` | 多一種工作 `{ kind: "prefill", sourcePath, outputColumns }` 與它的訊息；Worker 回的訊息照既有做法逐欄驗證                                  | 修改       |
| `dataset/prefill-scan.ts`（新）                                                                    | Worker 內：形狀辨識、彙總、資料錯誤與 `selectionCounts`，全部有上限                                                                        | 新增       |
| `label-config/prefill/merge-prefill.ts`、`plan-prefill.ts`（新）                                   | 主執行緒：跨檔合併、對應到輸出類型、依「形狀 × 欄位種類」種出設定                                                                          | 新增       |
| `label-config/validate-label-config.ts`                                                            | 跟後端一起多四條階層樹規則與 `source_output`                                                                                               | 修改       |
| `label-config/validate-task-config.ts`（新）                                                       | `validate_task_config` 的前端實作；設定內容區的儲存、上傳、帶入與第二步的離開條件都呼叫它                                                  | 新增       |
| `label-config/config-document.ts`（新）                                                            | 整份設定與 store 之間的轉換：`toConfigDocument(draft)`、`fromConfigDocument(document)`；兩種格式的序列化與解析（見「交給 design」第 4 列） | 新增       |
| `label-config/step-two-conditions.ts`                                                              | 離開條件第 2、3 條從替身 `NO_SETTINGS_EDITOR` 改接設定內容區的狀態                                                                         | 修改       |
| `task-new-draft-store.ts`、`draft-settings.ts`                                                     | store 多 `configEditor`、`prefill`、`bypass`、`itemNames`；設定內容區有未儲存改動時 `isTaskNewDirty()` 為真                                | 修改       |
| 預覽元件與設定元件                                                                                 | 整合預覽、階層樹編輯器、階層選擇器、無法判定勾選、項目對名稱卡、設定檔工具卡；元件拆分由 ui-design 與 design 定                            | 新增或修改 |

### 搜過的既有元件（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）

- **`validate_output_settings` 直接擴充成整份設定的檢查**：它的輸入是一種輸出類型的片段，問題的路徑從片段開始，#760 的前後端都已依這個介面寫好；整份設定多了 `input_type`、`item_names`、`outputs[]` 與跨片段的實體來源規則。新的 `validate_task_config` 包住它並把路徑接上 `("outputs", i, "config")`，既有呼叫端不必改。
- **把樹的規則留在 `output_settings_rules.py`**：那份檔案已 392 行，加上四條規則會超過專案守的 400 行；#760 已用同一個理由分出它，本單照樣分出 `label_tree_rules.py`。
- **範本另放一份 JSON**：範本是某一種輸出類型的設定片段，要用它的欄位宣告驗證；放在同一份宣告裡、以 key 對到輸出類型，和 `default` 是同一種東西，不另開檔案與載入器。每種最多一份（Q6），所以是單一的 `template`，不是清單。
- **`creation_options.json` 的輸入類型已有 `inputFieldCount`**：項目對名稱的退回名稱屬於輸入類型，放在同一筆裡；不另開設定檔。三個新上限照既有的 `TASK_NAME_MAX_LENGTH` 等常數放在 `creation_options.py`，經 `TaskCreationLimits` 回傳。
- **前端的 `FirstRecordView`、`previewDatasetPage`**：前者只有第一筆、每欄只留 500 字（項目對每塊 300 字），讀不到所有紀錄，但它的 `length` 是完整長度，S162 的位置檢查直接用它；後者是單檔預覽的整筆原始 JSON 分頁，給人看的，不辨識形狀。帶入另開一種 Worker 工作，重用 `read-dataset-stream.ts`、`record-source.ts` 的讀檔與取紀錄，不重寫。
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
    -_template(entry OutputSettingsEntry, locale str) dict | None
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
    +template TemplateEntry | None
    +prefill PrefillEntry | None
    +entity_source EntitySourceEntry | None
  }
  class TemplateEntry {
    <<config output_settings_parts.py 新增>>
    +settings Mapping~str, Any~
    +settings_for(locale str) dict~str, Any~
  }
  class PrefillEntry {
    <<config output_settings_parts.py 新增>>
    +shapes tuple~PrefillShape~
    +seeds str | None
    +selection_limit str | None
  }
  class EntitySourceEntry {
    <<config output_settings_parts.py 新增>>
    +key str
    +output_type str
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
    +template dict | None
    +prefill TaskPrefillDeclaration | None
    +entity_source TaskEntitySource | None
  }
  class TaskCreationLimits {
    <<schema 修改>>
    +config_file_max_bytes int
    +item_name_max_length int
    +prefill_distinct_values_max int
  }
  class TaskPrefillDeclaration {
    <<schema 新增>>
    +shapes list~PrefillShape~
    +seeds str | None
    +selection_limit str | None
  }
  class TaskEntitySource {
    <<schema 新增>>
    +key str
    +output_type str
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
  OutputSettingsCatalog ..> validate_output_settings : 載入時驗預設值與範本
  validate_output_settings ..> validate_label_tree : label_tree 欄位
  validate_task_config ..> validate_output_settings : 逐一檢查 outputs[].config
  validate_task_config ..> TaskCreationOptions : 輸入類型與退回名稱
  validate_task_config ..> ConfigProblem : 回傳
  TaskCreationService ..> TaskOutputSettings : 組出
  TaskOutputSettings *-- TaskPrefillDeclaration
  TaskOutputSettings *-- TaskEntitySource
```

沒有 Repository 與 Model。`TaskCreationService` 依然同步、不讀資料庫；依賴工廠 `get_task_creation_service` 不變。`validate_task_config` 在本單沒有 Router 或 Service 呼叫它（見「技術決定」第 1 列）。

### 封閉集合

| 集合                      | 值                                                                                                                                                | 誰依它分支                                                                     |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------- |
| `PrefillShape`（新）      | `label`、`label_list`、`label_paths`、`spans`、`triples`、`number`、`number_map`、`text`                                                          | 前端 Worker 的形狀辨識與主執行緒的種法；後端只在載入時驗證宣告用的是集合裡的值 |
| `ProblemCode`（加值）     | 既有 16 個，加 `too_deep`、`too_many_nodes`、`branch_color`，排在 `duplicate_id` 之後                                                             | 前後端的 `validate_output_settings`                                            |
| `ConfigProblemCode`（新） | `wrong_type`、`required`、`unknown_key`、`unknown_output_type`、`duplicate_output`、`selection_mismatch`、`item_names_invalid`、`source_mismatch` | 前後端的 `validate_task_config`                                                |

新增一種形狀或一種問題代碼是程式工作（S7 例外）；前端以產生的型別對 `PrefillShape` 做窮舉檢查。

### 帶入的種法（形狀 × 欄位種類）

種法只依形狀與被種欄位的種類，不依輸出類型。載入時擋下不在下表的組合。

| 形狀          | 資料長相（鍵名照 Q16，由 design 列表） | 可以種的欄位種類 | 種法                                                                                                 | 預覽的初始化（只用第一筆）     |
| :------------ | :------------------------------------- | :--------------- | :--------------------------------------------------------------------------------------------------- | :----------------------------- |
| `label`       | 字串                                   | `label_list`     | 所有紀錄出現過的值依出現順序去重，顏色依調色盤順序                                                   | 預選對應的那一個               |
| `label_list`  | 字串的清單                             | `label_tree`     | 一層的樹，識別碼取值本身                                                                             | 選取第一筆的那些節點           |
| `label_paths` | 字串路徑的清單                         | `label_tree`     | 依所有紀錄第一次出現的順序合併共同前綴；資料錯誤見 §從資料集帶入 第 4 條                             | 選取第一筆的路徑終點           |
| `spans`       | 位置、標籤                             | —                | 不種設定                                                                                             | 依位置落位，超出原文的拒那一筆 |
| `triples`     | 兩端的位置與文字、關係、選填的語意類型 | `tag_list`       | 出現過的語意類型依出現順序去重；認不出就維持空的                                                     | 帶入三元組，超出原文的拒那一筆 |
| `number`      | 數字                                   | —                | 不種設定                                                                                             | 滑桿設到那個值                 |
| `number_map`  | 物件、值都是數字                       | `dimension_list` | 鍵取第一筆的順序；每個鍵的範圍依所有紀錄的最小、最大值與有沒有小數推斷，規則見下方「維度範圍的推斷」 | 每條滑桿設到第一筆的值         |
| `text`        | 字串                                   | —                | 不種設定                                                                                             | 作答框預填                     |

### 維度範圍的推斷（S133）

§從資料集帶入 第 5 條只給方向（0 到 1 用小數間距、有負值對稱擴展、值很大就放大上限），實作定的規則如下（主 session 依授權採用，與規格方向一致）。設某一個鍵所有紀錄的值：

1. 全部在 0 到 1 之間 → 範圍 0 到 1，間距 0.01
2. 有任何負值 → 對稱範圍 ±M，M = max(ceil(1.5 × 最大絕對值), 5)
3. 其他 → 下限：最小值小於 1 時是 0，否則是 1；上限：最大值大於 5 時是 ceil(1.5 × 最大值)，否則是 5
4. 第 2、3 條的間距：有任何小數就是 0.1，否則 1

### 資料錯誤的代碼

Worker 回的 `errors[].code`，前端自己的封閉集合（不經 API）。訊息照 Q7 組成「第 {列} 列「{欄名}」：{原因}」。

| 代碼                 | 觸發條件                                                                                                                                                                                                                                                              | 原因文字（ui-design §文案「資料錯誤的原因」）                                                   |
| :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| `mixed_shapes`       | 同一欄混用兩種形狀（例如扁平與階層）                                                                                                                                                                                                                                  | 混用扁平與階層標籤格式／mixes flat and hierarchical label formats                               |
| `non_string_segment` | 路徑裡有不是字串的段（含數字，Ready gate 落差 4）                                                                                                                                                                                                                     | 路徑裡有不是字串的段／has a path segment that is not a string                                   |
| `other_parent`       | 同一個識別碼出現在不同上層之下                                                                                                                                                                                                                                        | 同一個識別碼出現在不同上層之下／has the same ID under different parents                         |
| `not_from_root`      | 路徑只是某一條完整路徑的後段，沒有從根開始（例：別列有 `[emotion, joy]`，這一列是 `[joy]`）；S158 的「沒有從根開始」與 S159 的「對不上任何一條完整路徑」都是這一條（維護者 2026-12-15 裁定）。停在分支節點的路徑是選了那個分支，**不算錯誤**（§階層標籤 第 4、15 條） | 路徑沒有從根開始，對不上任何一條完整路徑／path doesn't start at a root and matches no full path |
| `too_many_values`    | 單一標籤的不重複值超過 `prefillDistinctValuesMax`（500）；列號是第 501 個值第一次出現的那一列                                                                                                                                                                         | 不重複的值超過 500 個／has more than 500 distinct values                                        |

S157 的「超過最多可選數量」不是 Worker 的代碼：頁面以 `selectionCounts` 與 `prefill.selectionLimit` 指的欄位值算出，文字是 ui-design §文案「超過最多可選數量」那一列。

每一種輸出類型的宣告（值在實作時寫進 `output_settings.json`）：序列標註與實體辨識 `spans`、關係識別 `triples`（種 `relation_types`）、單一標籤 `label`（種 `label_options`）、多標籤 `label_list` 與 `label_paths`（種 `label_options`，`selectionLimit` 是 `max_selections`）、單維度 `number`、多維度 `number_map`（種 `dimensions`）、自由文字 `text`。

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

整份設定的形狀（與原型相同，Q14）：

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

| 規則                                                                                                                | 代碼                              | 路徑                                 |
| :------------------------------------------------------------------------------------------------------------------ | :-------------------------------- | :----------------------------------- |
| 根不是物件；`outputs` 不是清單；某一項不是物件或 `config` 不是物件                                                  | `wrong_type`                      | 那一層                               |
| 缺 `input_type` 或 `outputs`                                                                                        | `required`                        | 那個鍵                               |
| 根或某一項帶了以外的鍵                                                                                              | `unknown_key`                     | 那個鍵                               |
| `type` 不在輸出類型名單                                                                                             | `unknown_output_type`             | `("outputs", i, "type")`             |
| 同一種輸出類型出現兩次（v1 限制）                                                                                   | `duplicate_output`                | 第二次的 `("outputs", i, "type")`    |
| `input_type` 或輸出類型的集合與第一步的選擇不同                                                                     | `selection_mismatch`              | `("input_type",)` 或 `("outputs",)`  |
| 輸入類型有退回名稱時，`item_names` 不是恰好那幾個字串，或任一個超過 100 字；沒有退回名稱的輸入類型帶了 `item_names` | `item_names_invalid`              | `("item_names",)` 或它的第幾個       |
| 宣告了 `entitySource` 的輸出類型：來源也在 `outputs` 裡卻沒有記錄，或記錄了但來源不在 `outputs` 裡                  | `source_mismatch`                 | `("outputs", i, "config", key)`      |
| 每一項的 `config`                                                                                                   | `validate_output_settings` 的代碼 | 接在 `("outputs", i, "config")` 之後 |

`input_type` 與輸出類型的集合是第一步的鏡像，設定內容區改了就以 `selection_mismatch` 擋下並指出位置，不反過來改第一步（Q14）；`item_names` 任一個超過 `itemNameMaxLength`（100）判 `item_names_invalid`（Q17）；`item_names` 去空白後為空**不是錯誤**，顯示時退回預設（§項目對名稱 第 6 條）。`outputs[]` 的順序不檢查，以第一步的勾選順序為準。

### 載入時多加的驗證

`OutputSettingsCatalog.from_data` 在 #760 的七條之外再收集這些問題，一起丟 `OutputSettingsError`，服務起不來：

1. `label_tree` 欄位帶 `maxDepth`、`maxNodes`、`maxTextLength`，都是正整數；預設值與範本都通過這三個上限
2. `template` 沒有或是物件；範本片段**在每一種語言下**通過 `validate_output_settings`，沒有任何問題
3. `prefill` 沒有或是物件：`shapes` 非空、值都在 `PrefillShape`、不重複；`seeds` 沒有，或是這種輸出類型自己的欄位 key，而且每一個形狀與那個欄位的種類都在「帶入的種法」表裡；`selectionLimit` 沒有或是 `null`，或是這種輸出類型自己一個 `kind` 為 `number` 的欄位 key，而且只有 `shapes` 含 `label_list` 或 `label_paths` 時才能有值
4. `entitySource` 沒有或是物件：`outputType` 在名單裡而且不是自己、那一種也宣告了 `spans` 形狀；`key` 不與自己的欄位、共通欄位、`rejectedKeys`、`retiredKeys` 撞名；宣告 `entitySource` 的那一種自己的 `prefill.shapes` 要有 `triples`（單獨使用時的既有實體取自它，Q2）
5. 同一種形狀被多種輸出類型宣告**不算錯**（序列標註與實體辨識都是 `spans`）；多個相符時怎麼對應是前端 `planPrefill` 的規則（Q11）

`TaskCreationOptions.from_data` 多一條（三個新上限是常數，不在 JSON）：`itemNames` 沒有，或是長度等於 `inputFieldCount` 的清單、每一項每一種語言都有非空的字；`inputFieldCount` 大於 1 的輸入類型一定要有 `itemNames`。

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
        Settings-->>Service: OutputSettingsEntry（含 template、prefill、entity_source）
        Service->>Service: 欄位（label_tree 帶三個上限）、範本片段的 text 值取 locale 那一份
      end
      loop 每一種輸入類型
        Service->>Options: input_types()
        Service->>Service: item_name_fallbacks 取 locale 那一份（單一項目是 null）；limits 多三個常數
      end
      Service-->>Router: TaskCreationOptionsData
      Router-->>Client: 200 envelope，Cache-Control private, no-store，Vary Accept-Language
    end
  end
  Note over Client: 每一種已選輸出類型一顆範本按鈕；template 是 null 時以 fields 的 default 組出（Q6）；點了只載入設定內容區，按儲存才套用（Q3）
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
    Store->>Reader: enqueue(fileId, { kind: prefill, sourcePath, outputColumns })
    Reader->>Worker: 新的 Worker，帶 request id
    Worker->>Worker: 從 File 重讀；逐筆只取輸出欄位的值
    Worker->>Worker: 辨識形狀；合併路徑樹（套 maxDepth、maxNodes、maxTextLength）；記錯誤的列與欄（上限內）
    Worker-->>Reader: PrefillFileSummary（有上限，無任何背景或未使用欄位的值）
    Reader->>Reader: 終止 Worker
    Reader-->>Store: 彙總
  end
  Store->>Plan: 依檔案順序合併（列號跨檔連續），再依宣告的 prefill.shapes 對到輸出類型並種出設定
  alt 有資料錯誤（混用兩種形狀、路徑段不是字串、識別碼在不同上層、路徑沒有從根開始、對不上既有路徑）
    Plan-->>Store: 不套用；prefill.errors（列、欄、原因）併進第二步的問題清單，排在設定問題之後（Q1）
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

S157。照 Q1：資料問題併進第二步的問題清單、排在設定問題之後，「下一步」不能點，原因即時顯示在設定面板最下方（只顯示第一筆，沿用 #760 Q1）。

```mermaid
sequenceDiagram
  participant Page as 第二步
  participant Store as 新增任務 store
  participant Cond as stepTwoConditions

  Page->>Store: 建立者改了多標籤的 max_selections（或帶入剛完成）
  Store->>Cond: stepTwoConditions(draft)
  Cond->>Cond: k = prefill.selectionLimit 指的欄位值（多標籤是 max_selections）；k 為 0 或比可選節點總數大時視同不限
  alt 不限，或 selectionCounts 的最大值不超過 k
    Cond-->>Store: 沒有資料問題
  else 超過
    Cond->>Cond: row = selectionCounts[k + 1]（選了至少 k+1 個的第一列），column = 那個輸出欄位
    Cond-->>Store: 資料問題 { row, column, code: too_many_selected }；不裁掉預標記
  end
  Store->>Store: problems = 設定問題 ＋ 資料問題（設定先）；有任何一筆，下一步不能點
  Note over Cond: 不重讀檔案；selectionCounts 是帶入時 Worker 一次算好的
```

### Scenario: 預標記位置超出原文只拒那一筆

S162。照 Q12：只檢查預覽用的那一筆（#760 D4 的第一筆）；錯誤清單文字「預標記 offset ({起}, {迄}) 超出文本範圍，已略過該筆。」。

```mermaid
sequenceDiagram
  participant Worker as Dataset Worker（prefill 工作）
  participant Store as 新增任務 store
  participant Check as checkPrefillPositions
  participant Preview as 預覽元件

  Worker-->>Store: firstRecord（預覽那一筆的完整預標記，未檢查位置）
  Store->>Check: firstRecord、#760 的 FirstRecordView
  Check->>Check: 取第一個輸入欄位那一格（項目對也只看第一個）
  alt text
    Check->>Check: L = 那一格的 length（完整長度，不是畫面上的 500 字或項目對的 300 字）
  else empty
    Check->>Check: L = 0
  else raw（含對話串與未確認的物件）、omitted，或整個檢視是 null
    Check->>Check: 沒有 L，略過 end > L
  end
  loop 每一個 span 或三元組的每一端
    alt start、end 不是整數，或 start < 0，或 start >= end
      Check->>Check: 放進 rejected（一律，不看格子種類）
    else 有 L 而且 end > L
      Check->>Check: 放進 rejected（位置、欄）
    else
      Check->>Check: 放進 accepted
    end
  end
  Check-->>Store: accepted、rejected
  Store->>Preview: accepted 落位；rejected 列在預覽的錯誤清單
  Note over Preview: rejected 不算阻擋，可以繼續前進；合法但落在畫面截斷之外的位置見「技術決定」第 7 列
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
  同步 --> 未儲存: 在內容區打字／上傳設定檔（載入、切到對應格式）／點範本（載入）
  未儲存 --> 未儲存: 繼續打字；上傳或點範本直接取代草稿、不另確認；切換格式被擋；語言切換不覆寫
  未儲存 --> 有錯誤: 點儲存，解析或 validateTaskConfig 有問題
  有錯誤 --> 有錯誤: 再打字（錯誤保留到下一次儲存）
  有錯誤 --> 同步: 點儲存且通過
  未儲存 --> 同步: 點儲存且通過（整份寫回設定）
  同步 --> [*]: 清除新增任務的內容
```

離開第二步的條件第 2 條是「不在有錯誤」，第 3 條是「不在未儲存或有錯誤」（有錯誤時內容也沒有儲存）；未儲存與有錯誤都讓 `isTaskNewDirty()` 為真。範本與上傳都只載入設定內容區，按「儲存」才套用；已有未儲存改動時不另確認，直接取代草稿並維持「未儲存」（Q3）。上傳先檢查副檔名（`.yaml`、`.yml`、`.json`）與 `configFileMaxBytes`（1 MB），不合就不讀、狀態不變並提示（Q15）。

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
  已帶入 --> 未帶入: basis 改變（換資料集、資料列來源或欄位用途；Q4）
  帶入失敗 --> 未帶入: basis 改變（Q4）
  讀取中 --> 讀不出: 檔案讀不出（不擋前進，Q25）
  讀不出 --> 未帶入: basis 改變
```

## 前端要遵守的技術約束

給 ui-design、design 與前端實作；畫面、版面與文案以 ui-design 為準。#760 的七條照舊，以下是本單多的。

1. **依宣告，不依 key**：範本按鈕依 `template`（`null` 時用預設設定）；帶入依 `prefill.shapes`、`prefill.seeds` 與 `prefill.selectionLimit`（S157 的上限讀哪個欄位，不找「第一個 `number` 欄位」）；整合模式依 `entitySource`；項目對名稱卡依輸入類型的 `itemNameFallbacks` 是不是 `null`；階層樹的上限讀 `maxDepth`、`maxNodes`、`maxTextLength`。程式裡不出現 `outputType === "relation_identification"` 或 `inputType === "item_pair"` 這類分支。整合預覽元件以「宣告了 `entitySource` 的類型的 `preview`」加「來源類型的 `preview`」組出，不以輸出類型的 key 登錄。
2. **一套檢查、不先正規化**：三個入口與離開條件都呼叫 `validateTaskConfig`；它與後端以共用案例清單對齊。入口拿到的原始內容先檢查，通過才寫回；任何入口都不在檢查前改寫內容。
3. **整份寫回、不寫一半**：檢查不通過時 store 一個欄位都不改（§階層標籤 第 12 條「不會只建出一半的樹」）。
4. **識別碼穩定**：改節點名稱不改 `id`；新增節點的 `id` 由前端產生、在樹裡唯一；兩種格式的序列化保留節點順序、`id`、名稱、葉節點顏色與 `max_selections`，以 `fromConfigDocument(parse(serialize(x)))` 等於 `x` 的性質測試鎖住 S171（YAML 一律以核心 schema 序列化，`"001"`、`"yes"` 這類值加引號）。
5. **YAML 解析的安全**：只用核心 schema、不接受自訂 tag、重複的鍵判錯、限制 alias 展開的數量；解析器見「交給 design」第 1 列。
6. **答案不外流**：帶入的 Worker 請求只列輸出欄位，輸入欄位也不讀；位置檢查用的長度來自 #760 已有的第一筆檢視。負向測試：一份資料集的背景欄位與未使用欄位放了可辨識的值，帶入的彙總、種出的設定與預覽裡都找不到它（Hard Rule 6；system-analysis「給後續角色的注意事項」planner 一條）。單獨使用關係識別時，唯讀實體只取它自己那一欄（用途是輸出）三元組的兩端，不讀其他欄位（Q2）；資料集裡沒有任何三元組時就是 Q7 的提示情形（S182）。
7. **記憶體與取消**：帶入彙總、設定內容區的文字與錯誤、無法判定的勾選狀態都只在記憶體 store；上傳的設定檔以 `File.text()` 讀進內容區後不保留 `File`。
8. **語言切換**：切換語言時前端保留切換前的建立選項，對照上一個語言的預設字（欄位預設與範本），逐欄判斷：某一欄仍等於上一個語言的預設值才換成新語言的預設，帶入的值不換（Q13）；設定內容區在「未儲存」或「有錯誤」時一律不換。
9. **錯誤的位置**：語法錯誤「第 {行} 行第 {字} 字：{原因}」，結構錯誤由 `ConfigProblem.path` 組成「{輸出類型名稱} › {欄位路徑}：{原因}」，樹節點以識別碼指出；一次只顯示第一筆，內容保留（Q8）。

## 依賴的決議

system-analysis 的待決 1–13 與 M1–M4 都已由 clarification 決議；下表是決議後的寫法。

| system-analysis 待決        | 本設計                                                                                                       | 決議    |
| :-------------------------- | :----------------------------------------------------------------------------------------------------------- | :------ |
| 1（S157 的阻擋方式；M1）    | 資料問題併進第二步的問題清單、設定問題在前；「下一步」不能點，原因顯示在設定面板最下方                       | Q1      |
| 2（Q7 提示）                | 判斷：單獨使用關係識別，而它那一欄沒有任何三元組；位置與文字照 ui-design                                     | Q5      |
| 3（既有實體的來源；M2）     | 只取關係識別那一欄三元組的兩端；`entitySource` 只宣告來源與鍵名；不讀用途不是輸出的欄位                      | Q2      |
| 4（範本）                   | 每種 0 或 1 份 `template`；沒有寫範本的類型以預設設定當範本；不保留組合範本                                  | Q6      |
| 5（範本與上傳怎麼套用；M3） | 兩者都只載入設定內容區，按「儲存」才套用；有未儲存改動時不確認、直接取代草稿                                 | Q3      |
| 6（資料錯誤的列號）         | 從 1 起算、跨檔連續；`mergePrefillSummaries` 加上前面檔案的筆數；路徑段不是字串判資料錯誤                    | Q7      |
| 7（設定內容錯誤的位置）     | 語法錯誤給行與字；結構錯誤由 `ConfigProblem.path` 組成輸出類型名稱加欄位路徑，節點以識別碼指出；只顯示第一筆 | Q8      |
| 8、9（焦點、播報）          | 前端元件的行為，與後端無關                                                                                   | Q9、Q10 |
| 10（換資料後重新帶入；M4）  | 換資料集、資料列來源或欄位用途時清掉 `prefill.basis`，再進第二步重新帶入並覆蓋上次帶入的值                   | Q4      |
| 11（形狀對到多種類型）      | `planPrefill`：恰好對到一種才帶入；對不上或多種都不帶入、不顯示錯誤；兩欄對到同一種時都不帶入                | Q11     |
| 12（位置檢查的範圍）        | 只檢查預覽用的那一筆（`firstRecord`）                                                                        | Q12     |
| 13（語言切換的單位）        | 逐欄判斷；帶入的值不換                                                                                       | Q13     |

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

| 節                    | 異動     | 摘要                                                                                                                                                                                                                                                                                                              |
| :-------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §預定模組與資料表歸屬 | 修改     | `task` 列的現況加上第二步的進階宣告與整份設定的檢查（規劃中）                                                                                                                                                                                                                                                     |
| §task                 | 修改     | 分層表多一列：`output_settings_parts.py`、`label_tree_rules.py`、`task_config_rules.py`（規劃中）                                                                                                                                                                                                                 |
| §03-02 新增任務       | 修改     | 加「第二步的進階宣告與整份設定的檢查（規劃中）」一條（樹的上限與四條規則、每種 0 或 1 份範本、帶入形狀、實體來源、項目對的退回名稱、`limits` 的三個新上限、`validate_task_config`）；Schemas 列寫出多的欄位；Class 圖加 `validate_label_tree` 與 `validate_task_config`；Sequence 圖的 service 步驟註明多帶的宣告 |
| §決策紀錄             | 新增一列 | 2026-12-15，規劃，待實作後依程式校正                                                                                                                                                                                                                                                                              |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 由 api-contract 那一步判斷；本設計沒有新端點、新錯誤碼，也不改授權。另有一處給實作階段：`docs/development/architecture.mdx` §任務設定 的片段表在 2026-12-12 拿掉了關係識別的 `source_output`，本單依 §整合預覽 第 4 條把它以 `entitySource` 宣告加回，那張表要由 technical-writer 在實作階段補回並註明「只在整合模式」。

## 資料模型異動

本次無資料模型異動。不建表、不加欄位、沒有 Alembic migration；字典與 ER 不動，`pnpm check:er` 不受影響。本單新增的設定（階層樹、無法判定、項目對名稱、實體來源記錄）在建立任務（#762）時才寫進 `task_config_version` 的設定欄位（SQLite JSON、PostgreSQL JSONB），形狀就是本文的整份設定；樹最多 500 個節點、8 層，單一任務設定的大小有上限，兩種資料庫都存得下，雙資料庫差異由 #762 處理。

## 給使用者的介面說明

本次無共用元件異動。

## 技術決定

原本列為技術待決的各列，已決議或屬於技術選擇的，改成下表。

| #   | 題目                                        | 決定                                                                                                                                                                                                                                                                             | 依據                                         |
| :-- | :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------- |
| 1   | `validate_task_config` 在本單沒有端點呼叫它 | 本單實作並以案例清單測試；#762 在建立端點呼叫它                                                                                                                                                                                                                                  | clarification「交給後續產出」design          |
| 2   | 共用案例清單的擴充                          | `output_settings_cases.json` 加階層樹與 `source_output` 的案例；整份設定另開 `task_config_cases.json`（每一條 `ConfigProblemCode` 一正一反，加上包住的片段問題與路徑），前端以 Vitest `each` 讀同一份                                                                            | 技術選擇                                     |
| 3   | 整份設定的形狀與內容區能不能改第一步        | 形狀 `{ input_type, item_names?, outputs: [{ type, config }] }`；`input_type` 與輸出類型集合是第一步的鏡像，改了就以 `selection_mismatch` 擋下                                                                                                                                   | Q14                                          |
| 5   | 上傳設定檔的副檔名與上限                    | `.yaml`、`.yml`、`.json`；1 MB（`configFileMaxBytes`），超過不讀並提示                                                                                                                                                                                                           | Q15                                          |
| 7   | 合法但落在預覽截斷之外的預標記              | 畫面上單一項目截在 500 字、項目對每塊截在 300 字，位置仍以完整長度 `length` 檢查；合法但落在截斷之外的保留在設定與預覽狀態裡、不算拒絕，要不要另外說明由 ui-design 定                                                                                                            | 技術選擇                                     |
| 8   | 項目對名稱的字數上限                        | 100 字（`itemNameMaxLength`），超過以 `item_names_invalid` 擋下                                                                                                                                                                                                                  | Q17                                          |
| 9   | 單一標籤帶入的不重複值上限                  | 500（`prefillDistinctValuesMax`），超過判資料錯誤、不帶入，指出第 501 個值出現的列                                                                                                                                                                                               | Q18                                          |
| 10  | 帶入要重讀整份資料集                        | 沿用一次一個 Worker 的佇列與進度；讀取中「下一步」不能點；讀不出或取消不影響手動設定、不擋前進                                                                                                                                                                                   | Q25；技術選擇                                |
| 11  | span 位置的單位                             | 沿用 #760 預覽的 JavaScript 字串索引，Worker 的完整長度也以同一種單位算；#762 的後端重驗照同一種單位                                                                                                                                                                             | 技術選擇；#762                               |
| 13  | 帶入的錯誤清單與彙總的大小                  | 每個檔案的錯誤最多 `PREFILL_ERRORS_MAX`（100）筆並回總數；樹在 `maxNodes` 加一時停止；不重複值在 500 加一時停止；`number_map` 最多 1,000 個鍵；`firstRecord` 的字串最多 10,000 字；彙總照 `summary-budget.ts` 檢查，超出就拒收、整次帶入當成「讀不出」（不是資料錯誤，沒有列號） | 技術選擇；Q18                                |
| 14  | 階層樹的檢查與 #762 的請求解析              | 規則以迴圈走訪、數到上限就停；#762 的請求 body 以 `dict` 接設定、交給 `validate_task_config`，不以遞迴的 Pydantic 類別解析                                                                                                                                                       | 技術選擇；#762                               |
| 15  | S157 的「最多可選數量」讀哪個欄位           | **宣告**：`prefill.selectionLimit` 指向這種輸出類型自己的一個 `number` 欄位（多標籤是 `max_selections`），載入時檢查；不用「第一個 `number` 欄位」的推測，新增類型時欄位順序改變也不會讀錯                                                                                       | Hard Rule 5；技術選擇                        |
| 16  | 維度範圍的推斷                              | 照上方「維度範圍的推斷」四條                                                                                                                                                                                                                                                     | §從資料集帶入 第 5 條；主 session 依授權採用 |

## 交給 design

clarification 交給 design 的三件事；列號沿用原本的技術待決。

| #   | 題目                             | 要寫什麼                                                                                                                                                                                       | 依據                          |
| :-- | :------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- |
| 4   | 前端的 YAML 與 JSON 解析器       | 寫明新增相依套件 `yaml`（`pnpm add yaml`，eemeli/yaml）與解析選項：核心 schema、`uniqueKeys`、`maxAliasCount`；JSON 用同一套件的 JSON 相容模式或 `JSON.parse` 加自行換算行與字，由 design 選定 | clarification「交給後續產出」 |
| 6   | 資料集裡 span 與三元組的鍵名     | 列出鍵名表：span `{ start, end, label }`；三元組 `{ e1, rel, e2, relation_type? }`（各端帶 `start`、`end`、`text`）與 `{ subj, rel, obj }`；各寫一正一反的 Scenario                            | Q16                           |
| 12  | 項目對任務的 span 對到哪一段輸入 | 只對第一個輸入欄位（維護者 2026-12-15 裁定；規格缺口記在 #1079）；位置檢查與預覽落位都照這一條，design 寫明並引用 #760 項目對預覽的出處                                                        | Q19；維護者 2026-12-15        |

session 生命週期與交易：這個端點不開交易、不寫資料庫，只有授權依賴經 `get_db` 讀矩陣（API 的 async session）；沒有 worker 工作。宣告在模組匯入時載入一次、之後不可變，跨請求共用沒有並發問題。瀏覽器的 Web Worker 與後端的 Celery worker 無關。
