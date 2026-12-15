# Design

## Context

動機見 `proposal.md` §Why；行為見本 change 的兩份 spec delta（`task-label-config`、`task-creation`）。這份只寫實作前要先定的做法，下列已寫過的不重寫：

- 後端的宣告、載入驗證、`validate_label_tree`、`validate_task_config` 與分層：`system-design.md` §這一單要後端做什麼、§元件清單、§分層與類別、§`validate_output_settings` 對 `label_tree` 的規則、§`validate_task_config` 的規則、§載入時多加的驗證。
- 帶入的資料流、Worker 回什麼、合併與種法：`system-design.md` §從資料集帶入的資料從哪裡來、§帶入的種法、§狀態；訊息契約見 `api-contract.md` §帶入的資料不經 API。
- 回應欄位與檢查代碼：`api-contract.md` §getTaskCreationOptions、§共用的檢查規則。
- 元件位置、文案、狀態與 token：`ui-design.md` §元件樹、§第二步各區塊、§文案、§版面與控制項對照、兩張例外表。
- 裁定：`clarification.md` Q1–Q25、P1–P4。

現況的限制：

- #760 交付的第二步：多標籤的 `label_tree` 欄位只編一層（`settings/label-list-field.tsx`），預覽是一層勾選（`preview/multi-label-preview.tsx`）；實體辨識與關係識別各一塊預覽；關係識別預覽的既有實體由 props 傳入、產品畫面傳空陣列；`label-config/step-two-conditions.ts` 以 `NO_SETTINGS_EDITOR` 當設定內容區的替身。
- `backend/app/modules/task/output_settings.py` 已 420 行、`output_settings_rules.py` 已 392 行，B11 的 400 計數行上限讓新規則必須分檔（system-design §搜過的既有元件）。
- 第一步的 Worker 佇列一次跑一個工作，store 只留 `File` 與有上限的彙總（#759 決議 10）。
- 前端目前沒有 YAML 解析器（`frontend/package.json` 沒有 `yaml`）。

## Goals / Non-Goals

**Goals:**

- 三個入口（手動編輯、設定內容、帶入）與離開條件都只呼叫一套整份設定的檢查，前後端由共用案例清單鎖成同一份結果。
- 設定內容與設定欄位之間的轉換可來回，S171 以性質測試鎖住。
- 帶入只讀用途是輸出的欄位，答案不外流有負向測試。
- #762 建立任務時只要在端點呼叫 `validate_task_config`，不必改本單的資料形狀或規則。

**Non-Goals:**

- 建立任務的端點、它的錯誤回應與 F5 還原（#762）。
- 標記工作區的階層多選器、無法判定理由與預填（#778、#779）；本單的選擇器與勾選留在 `task-new/` 底下（ui-design §元件樹 開頭，F5）。
- 新的共用原語或 design token（ui-design §共用層異動）。

## Decisions

### D1. YAML 與 JSON 都以 `yaml` 套件解析（clarification「交給後續產出」design；system-design §交給 design 第 4 列）

在 `frontend/` 以 `pnpm add yaml`（eemeli/yaml，沒有相依套件）新增唯一的解析器，只在 `label-config/config-document.ts` 使用：

- **YAML**：`parseDocument(text, { schema: "core", uniqueKeys: true, maxAliasCount: 100, customTags: [], prettyErrors: true })`。有 `doc.errors` 時取第一筆的 `linePos[0]`（`{ line, col }`，從 1 起算）組「第 {行} 行第 {字} 字：{原因}」（Q8）；`doc.warnings` 也當錯誤（未知 tag 會落在這裡）。通過後 `doc.toJS({ maxAliasCount: 100 })` 交給 `validateTaskConfig`。
- **序列化**：`stringify(value, { schema: "core" })`，核心 schema 會替 `"001"`、`"true"` 這類在 YAML 1.2 核心 schema 下會被讀成數字或布林的字串加引號；`yes`、`no` 在 YAML 1.2 不是布林，序列化時不加引號，讀回來仍是字串，來回照樣不失真（system-design §前端要遵守的技術約束 第 4 條）。
- **JSON**：同一個 `parseDocument`，`schema: "json"`，其餘選項相同，錯誤位置同上；通過後**再以 `JSON.parse` 確認是 JSON**，`JSON.parse` 失敗而 `yaml` 沒報錯時（例如沒加引號的鍵、尾逗號），位置取 `yaml` 文件裡第一個不符 JSON 的節點的 `range[0]` 換算行與字。序列化用 `JSON.stringify(value, null, 2)`。
- 重複的鍵、alias 炸開、自訂 tag 都在解析時判錯，不進檢查。

替代方案：JSON 只用 `JSON.parse`。沒採用：各瀏覽器的錯誤訊息格式不同，拿不到穩定的行與字，而且 `JSON.parse` 對重複的鍵是後蓋前、不報錯。另一個替代是 `js-yaml`：它的 `load` 預設會接受較寬的型別，重複鍵與 alias 上限的控制不如 `yaml` 完整。

### D2. 整份設定與 store 之間的轉換（system-design §元件清單 前端 `config-document.ts`；Q14）

- `toConfigDocument(draft)` 依第一步的勾選順序組出 `{ input_type, item_names?, outputs: [{ type, config }] }`；`item_names` 只在輸入類型的 `itemNameFallbacks` 不是 `null` 時出現，值是名稱卡**目前輸入框的字**（清空時是 `""`，顯示時才退回預設，§項目對名稱 第 6 條）。整合模式時關係識別的 `config` 依 `entitySource` 加 `source_output`。
- `fromConfigDocument(document)` 是它的反函式，只在 `validateTaskConfig` 回空清單之後呼叫，一次寫回 store 的 `outputSettings`、`itemNames`；任何一個問題都不寫（system-design 約束第 3 條）。讀進自由文字設定時先經 #760 的 `normalizeLoadedSettings` 移除舊鍵並補說明，再進檢查（S153）。
- S171 的來回測試：`frontend/package.json` 沒有 fast-check，本單**不為它新增套件**，改以固定的一組表格（三層樹、識別碼 `001` 與 `yes`、葉節點顏色、`max_selections` 為 0 與 2、項目對名稱、整合模式的 `source_output`）跑 `fromConfigDocument(parse(serialize(x)))` 等於 `x`，YAML 與 JSON 各一次，並做 YAML → JSON → YAML 一輪。

替代方案：store 直接存設定內容的文字、面板讀文字解析。沒採用：每次改面板都要重新序列化與解析，錯誤時面板就沒有可顯示的值。

### D3. 設定內容區的狀態放 store（ui-design §狀態管理；system-design §狀態 設定內容區）

`task-new-draft-store.ts` 多一個 `configEditor`：`{ format: "yaml" | "json", text: string, status: "synced" | "unsaved" | "error", problem: EditorProblem | null }`。

- `synced` 時，store 裡任何設定改變都以 `toConfigDocument` 加目前格式重產 `text`；`unsaved`、`error` 時不重產（S73、§設定檔工具 補充條「不會自動覆寫」）。
- 範本、上傳只改 `text` 並設 `unsaved`，不另確認（Q3）；切換格式只在 `synced` 時做得到（S170、Q22）。
- 「儲存」：解析 → `validateTaskConfig` → 通過就 `fromConfigDocument` 並回 `synced`、`problem: null`，否則 `error` 並記第一筆 `problem`（Q8）。
- `step-two-conditions.ts` 的 `SettingsEditorState` 改由 `configEditor.status` 算出：`hasError = status === "error"`、`hasUnsaved = status !== "synced"`；`NO_SETTINGS_EDITOR` 刪除。
- 語言切換（Q13）：store 保留上一個語言的建立選項，逐欄比對：某一欄的值等於上一個語言的預設（`fields[].default` 或那一種的 `template`）才換成新語言的；帶入種出的欄位在 store 記成「帶入」，不換。`configEditor.status` 不是 `synced` 時整份不換。

### D4. 第二步的問題清單與「下一步」（Q1、Q25；ui-design §設定檔工具卡 第 4 條）

`stepTwoConditions` 改收四樣輸入，回第一筆要顯示的原因，順序固定：

1. 帶入讀取中 → 只顯示「正在從資料集帶入預設值，請稍候」，不列其他（Q25）。
2. 設定問題：`validateTaskConfig(toConfigDocument(draft))` 的結果，依面板順序再依欄位順序（沿用 #760 的排序）。
3. 帶入的資料問題：合併後的 `errors` 與 `selectionCounts` 推出的「超過最多可選數量」，依列號（Q1：設定問題在前）。
4. 設定內容區：`error` 或 `unsaved` 都顯示「請先儲存 Code 內容」（S76）；錯誤的原因由工具卡的錯誤列顯示。

任一項存在時 `canProceed` 為 `false`。帶入讀不出或被取消不是問題（Q25）。

替代方案：把設定內容區的錯誤原因也印在設定面板最下方。沒採用：會與工具卡的錯誤列重複兩次同一句，而 #760 已定面板最下方只列一行。

### D5. 共用案例清單與 `validate_task_config`（system-design §技術決定 第 1、2 列；clarification「交給後續產出」design）

- `backend/tests/unit/task/output_settings_cases.json` 加 `label_tree` 的四條新規則（`too_deep`、`too_many_nodes`、`branch_color`、`too_long`）與 `blank_item`、`required`、`wrong_type` 在樹上的用法，各一正一反；加 `source_output` 的兩條（宣告了 `entitySource` 時不判 `unknown_key`、值不是來源時判 `not_an_option`）。
- 新增 `backend/tests/unit/task/task_config_cases.json`：每一條 `ConfigProblemCode` 一正一反，加上包住片段問題的路徑與排序；每一筆帶 `selection`（第一步的 `inputType` 與輸出類型清單）、`declarations`（只帶檢查用到的屬性，沿用 #760 D1 的縮減形狀）與 `itemNameFallbacks`。
- `validate_task_config` 本單實作、只由案例清單的測試呼叫；#762 在建立端點呼叫它（Q 交給後續產出）。前端 `label-config/validate-task-config.ts` 以相對路徑 import 同一份 JSON，Vitest `each` 展開。
- 「超過上限時三個入口一起擋」三個入口共用的證據就是這兩份清單，加上每個入口一個元件或 store 測試確認它呼叫的是 `validateTaskConfig`。

### D6. 帶入的形狀辨識與資料集鍵名（Q16；system-design §交給 design 第 6 列）

Worker 的 `prefill-scan.ts` 逐欄、逐筆判斷形狀，一欄所有非缺值的紀錄形狀一致才算那種形狀，不一致是 `mixed`（多標籤那兩種回資料錯誤，其餘視同對不上）。一欄所有紀錄都是缺值（沒有這個鍵、`null`）時是 `empty`：它不是 `unknown`，跨檔合併時 `empty` 讓位給另一個檔案辨識出的形狀（同一欄在第一個檔案全是缺值、第二個檔案是 `label` 時，合併結果是 `label`），而 兩個檔案的形狀不同（含一邊是 `unknown`）時合併為 `mixed`：兩邊都是多標籤的清單形狀才回資料錯誤 `mixed_shapes`，其餘 `mixed` 視同對不上、不帶入（`merge-prefill.ts`）。合併後仍是 `empty` 的欄位不對應任何輸出類型、不帶入、不報錯：

| 形狀          | 一筆的值                                                                                                                                                                                    | 反例（判成 `unknown`，對不上、不帶入、不報錯）             |
| :------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------- |
| `label`       | 字串                                                                                                                                                                                        | —（字串一定是 `label` 或 `text`，見下）                    |
| `text`        | 字串                                                                                                                                                                                        | —                                                          |
| `label_list`  | 字串陣列                                                                                                                                                                                    | 陣列裡有非字串（多標籤判資料錯誤「路徑裡有不是字串的段」） |
| `label_paths` | 陣列的陣列，內層是字串                                                                                                                                                                      | 內層有數字（資料錯誤，Ready gate 落差 4）                  |
| `spans`       | 物件陣列，每個 `{ start: 數字, end: 數字, label: 字串 }`（不是整數、負數或 `start >= end` 的那一個由 D7 的檢查拒絕，不影響整欄的形狀）                                                      | `{ begin, finish, tag }` 這類其他鍵名                      |
| `triples`     | 物件陣列，每個是 `{ e1, rel, e2, relation_type? }` 或 `{ subj, rel, obj, relation_type? }`；兩端各是 `{ start: 數字, end: 數字, text: 字串 }`（位置不合法的那一個由 D7 拒絕），`rel` 是字串 | 缺 `rel`、兩端缺 `start` 或 `end`                          |
| `number`      | 數字                                                                                                                                                                                        | 數字字串                                                   |
| `number_map`  | 物件，每個值都是數字                                                                                                                                                                        | 有非數字的值                                               |

字串同時符合 `label` 與 `text`：Worker 回 `label`，`planPrefill` 把 `label` 與 `text` 視為同一個候選集合來對應；選了單一標籤與自由文字、只有一欄字串時就是 Q11 的「對到多種」，兩種都不帶入。`relation_type` 只在是非空字串時算語意類型（§從資料集帶入 第 7 條）。位置是 JavaScript 字串索引、半開區間（system-design 技術決定第 11 列，ADR-006 D3）。

### D7. 預標記位置以預覽那一格的長度檢查，項目對對到第一個輸入欄位（Q19）

**依據**：已交付的 #760 程式。`frontend/src/features/task-management/task-new/label-config/preview/preview-source.ts` 的 `sourceText` 取 `inputBlocks(record)` 的第一塊，也就是 `columnsWithRole(record.columns, record.roles, "input")` 順序的第一個輸入欄位；項目對時 span 預覽只畫這一欄。維護者 2026-12-15 裁定把這個已交付的行為當成 #760 在項目對時的呈現（Q19 的停止條件因此解除）；規格沒有寫項目對的 span 對到哪一段，這個缺口記在 #1079。

本單照它做：

- 序列標註、實體辨識、關係識別（含整合預覽與單獨模式的唯讀實體）的預標記位置，都是**第一個輸入欄位**的 JavaScript 字串索引、半開區間。
- **「第一筆」**沿用 #760 design D4「多檔」那一條：檔案清單裡第一個取得出紀錄的檔案、在目前資料列來源下的第一筆。帶入的 `firstRecord` 必須取自同一筆，不是固定取第一個檔案；第一個檔案在目前資料列來源下沒有紀錄時往下一個檔案找。
- **原文長度 L**：取 #760 第一筆預覽那一格的 `FirstRecordCell.length`（`dataset/record-views.ts` 的 `FirstRecordCell`；#760 design.md「截斷」那一條已把 `length` 保留給 S162）。這是截斷前的完整長度。位置檢查是主執行緒的純函式 `checkPrefillPositions(firstRecord, firstRecordView)`（system-design §從資料集帶入的資料從哪裡來 第 3 條、api-contract §帶入的資料不經 API）：每一個預標記先做**與原文無關的檢查**：`start`、`end` 不是整數、`start < 0` 或 `start >= end` 就放進 `rejected`，格子是哪一種都一樣；再做**與原文有關的檢查** `end > L`，只在格子有可比的 L 時做。其餘照常（S162、Q12；規格 §卡控機制「預標記的位置超出原文長度，或起點不小於終點」）。Worker 不讀輸入欄位、不檢查位置，只回第一筆完整的預標記。
- **各種格子**：
  - `text`：L 是它的 `length`，做 `end > L`。
  - `empty`（第一筆沒有這個鍵或是 `null`）：L 是 0，做 `end > L`，所以所有預標記都超出，逐一拒絕並列在錯誤清單；與 #760 預覽把它畫成空的一致。
  - `raw`（含已確認的對話串）：**跳過 `end > L`**，與原文無關的檢查照做。理由：`raw` 在 #760 預覽上是 JSON 原文，對話串是逐則文字以換行接起來（`preview-source.ts` 的 `dialogue` 分支），都不是資料裡的原文，長度對不上。
  - `omitted`（第一筆預覽放不下）或第一筆預覽整份是 `null`：**跳過 `end > L`**，因為沒有長度可比；與原文無關的檢查照做。
- **截斷之外的合法位置**：畫面上單一項目截在 500 字、項目對每塊截在 300 字（#760）；起訖合法但落在截斷之後的預標記保留在設定與預覽狀態裡、不算拒絕，只列在已標記清單（序列標註的「已標記清單」、實體辨識的「已標記實體」、關係識別的三元組清單），原文上不畫高亮（ui-design §從資料集帶入；system-design 技術決定第 7 列）。

### D8. 整合預覽與無法判定的組成（ui-design §整合預覽、§無法判定勾選；system-design 約束第 1 條）

- `output-preview-registry.ts` 不新增鍵：`LabelPreviewPanel` 在排版時找「宣告了 `entitySource` 而且來源也被選」的那一種，把它與來源合成一個 `EntityRelationPreview`，放在來源的 `previewOrder` 位置；其餘照 #760 依 `preview` 查表。
- 無法判定的勾選是元件本地 state（ui-design §狀態管理），以「輸出類型 key + 帶入結果的版本號」當 React `key`：取消勾選時遞增本地版本號讓那一塊重新掛載，等於第一次載入（S125）；換資料時帶入結果的版本號改變，所有勾選一併重設（S130）。
- 整合預覽的兩個勾選：實體辨識的勾選停用整塊 `EntityRelationPreview`；關係識別的只停用關係區（S128、S129）。

### D9. 測試層與驗收 ID（testing-agent-rules T1；沿用 #760 D8）

- 後端 unit：`backend/tests/unit/task/`；integration：`backend/tests/integration/task/test_task_creation_options*.py`。
- 前端：測試與原始碼同目錄；經真 router 的頁面測試在 `frontend/src/app/task-new-page.step-two.test.tsx`（既有）與新的 `frontend/src/app/task-new-page.config-tools.test.tsx`。
- E2E：既有 `e2e/task-management/task-new-step-two.spec.ts` 擴充，資料集以 `e2e/shared/fixtures/task-new-datasets.ts` 組出。
- 完整驗證某條驗收的測試，標題或 docstring 開頭帶 `[03-02-S<n>]`；兩層都完整驗同一個 ID 時在 `scenario-ledger.json` 加 `owner`。

### D10. 文件

- 常駐文件 `backend-modules.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 在規劃階段已寫入「規劃中」，由寫那段程式的實作角色依實作校正（`rules.tasks`）。`error-codes.mdx` 不改。
- `docs/development/architecture.mdx` §任務設定 的片段表：`relation_identification` 那一列補回 `source_output`，註明只在整合模式、由平台依第一步的選擇寫入（system-design §常駐文件異動 最後一段；clarification「交給後續產出」tasks），由 technical-writer 做。
- `design/system/components/button.md` 補 Q20 的五列對照、`design/system/design-gaps.md` 登記 Q21 的一條，由 frontend-developer 在對應的元件 task 裡做。

## Risks / Trade-offs

- [項目對時第二個輸入欄位不能被標記，預標記若指向第二段會被當成超出原文而拒絕] → 照維護者 2026-12-15 的 Q19 裁定沿用已交付的 #760 行為（D7），規格缺口由 #1079 追蹤；PR 本文列出這一點。
- [第一個輸入欄位的第一筆是物件、對話串或放不下時，只有「超出原文長度」不會被擋（起點不小於終點、負數與非整數照樣拒絕）] → 這幾種預覽上沒有資料的原文可對照（D7）；位置要等標記工作區（#778）讀完整資料時再驗。
- [帶入要重讀整份資料集，多個 200 MB 的檔案時進第二步要等] → 沿用第一步的佇列與進度；讀取中唯讀、「下一步」不能點（Q25）；讀不出不擋前進。
- [`validate_task_config` 到 #762 之前只有測試呼叫] → 前後端共用案例清單，#762 只要接上端點；本單在 `backend-modules.mdx` 註明它的呼叫端屬 #762。
- [JSON 模式先經 `yaml` 解析，錯誤訊息的「原因」是套件的英文字] → 原因字由前端依錯誤種類（語法、重複鍵、alias、tag）對到 `taskNew` 的字，不直接顯示套件訊息。
- [新增 `yaml` 套件增加前端 bundle] → 只在第二步的 `config-document.ts` 使用，隨新增任務的路由 chunk 載入。
- [換資料後重新帶入會覆蓋上次帶入的值（Q4）] → 只覆蓋 `prefill.seeds` 指的那一欄與預覽初始值，其他手改的欄位不動；S135 的測試同時驗「同一份資料不重帶」。
- [`frontend/src/lib/i18n/locales/*/taskNew.json` 屬 `frontend/src/lib/`] → 只在既有的 `taskNew` 分組加字，不改 i18n 程式；與 #760 相同。

## Migration Plan

- 沒有資料表、欄位或 Alembic migration（system-design §資料模型異動）。
- 回應只新增欄位（api-contract §端點總覽「不是 BREAKING」）；前端第一步與 #760 既有程式只讀原有欄位。部署順序不拘：新後端配舊前端只是多傳欄位；舊後端配新前端不會發生，因為兩者同一個 PR、同一次部署。
- 回滾：revert 本單的 merge commit 即可，沒有資料要還原；設定只在瀏覽器記憶體，回滾後使用者重新整理就是 #760 的第二步。
