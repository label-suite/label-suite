# Proposal

## Why

#760 交付的第二步「標記設定檔」只有八型面板、一層的多標籤清單與兩塊獨立的實體／關係預覽，設定內容區還不存在，「離開第二步」的第 2、3 條以替身視為成立。規格 03-02 §設定標記方式 其餘六個小節（整合預覽、階層標籤、無法判定、從資料集帶入、項目對名稱、設定檔工具）不補上，建立者就無法設定階層標籤、無法判定與項目對名稱，也無法用範本或設定檔起頭；#762（建立任務）與標記端的 #778、#779 都要讀這些設定（PRD §模組依賴「03 任務管理 → 04 標記作業、05 資料集」）。

本單（#761）是 #753 依 Size gate 從 #731 拆出的第三份，驗收 61 條（≤ 75），外加 #760 移交的六條畫面那一半（S76、S150、S152、S153、S101、S102），共 67 條（system-analysis §範圍 › 驗收列重數）。blocked-by #760 已關閉。

需求依據（依 `openspec/config.yaml` 的需求依據順序）：

- PRD `docs/specs/00-prd.mdx` §權限矩陣「03 新增任務」（平台成員、系統管理員都是 `C`）、§模組依賴「03 任務管理 → 04 標記作業、05 資料集」、§跨模組流程「任務從建立到匯出」起點
- 規格 03-02 `docs/specs/03-task-management/02-task-new.mdx`（已定案，§待釐清 無未決項）：
  - §使用角色；§業務流程「設定標記方式」（主流程、A1、A2）、「填完基本資料」的結果、「中途離開或重新整理」中「改過東西」的範圍
  - §規格 › 設定標記方式 › 實體辨識與關係識別的整合預覽 第 1–8 條與補充條、階層標籤的編輯與選取 第 1–22 條與補充條、無法判定（Bypass） 第 1–9 條與補充條、從資料集帶入預設值 第 1–10 條與警示框、項目對名稱 第 1–8 條與補充條、設定檔工具：範本、上傳與設定內容 第 1–7 條與補充條
  - §什麼時候才能離開第二步 第 2、3 條與補充條；§八種輸出類型的預覽互動 互動表「關係識別」「多標籤」列、第 3 條與補充條
  - §資料欄位「允許無法判定」「項目對名稱」「每一種輸出類型的設定」；§卡控機制 第二步各列；§邊界情況 九列（見 system-analysis §需求依據）
  - §驗收標準 S73–S75、S78、S94–S100、S103–S114、S121、S123–S142、S156–S162、S166–S172、S174、S182、S183；#760 移交的 S76、S150、S152、S153、S101、S102
  - §已確認決議 Q7（只選關係識別而沒有既有實體時明說並指路）、Q8（每一種已選輸出類型都有範本）
- 規格 04-02 §「無法判定」第 1–10 條、§作答控制項 › 多選階層標籤 第 1–8 條、§預填：兩道方向相反的守門 第 1–5 條（標記端如何消費本單的設定，預覽要一致）；規格 07-01 §業務流程「切換語言」（S141、S142 的觸發）；術語表（輸出類型、實體辨識、關係識別、多標籤、標準答案）
- `AGENTS.md` Hard Rule 5、6、9 與 §Project Board and Dispatch 的凍結頁名單（`task-new.html`）
- #761 本文（§從 #760 移交的驗收）與 Ready gate 對照紀錄（維護者 2026-12-14）：落差 1–8 以規格為準、`task-new.html` 不改、不開原型同步單、規格沒有逐字訂的文案交 clarification
- `openspec/changes/archive/2026-12-12-task-new-output-settings/clarification.md` Q2–Q6、Q9、Q17 與 §移出本次的驗收標準；`scenario-ledger.json` 的六條 `partial`
- 規劃產出：`system-analysis.md`（2eb3ee4a）、`system-design.md`（1749dab0）、`ui-design.md`（cb6efb24）、`api-contract.md`（fef04ab9）

## What Changes

- **整合預覽與只選關係識別的預覽**（規格 03-02 §整合預覽；ui-design §整合預覽、§只選關係識別）
  - 實體辨識與關係識別同時選時合併成一塊「整合預覽」，取代 #760 Q4 暫定的兩塊獨立預覽；設定裡記下實體來自實體辨識，取消實體辨識時切回單獨模式（S94–S100、S172、S174）。
  - 單獨使用關係識別時，資料集的既有實體以唯讀高亮呈現，選到非實體時提示（S95）；取代 #760 Q17「沒有實體來源時是空的建構器」，結清 S101、S102 的畫面那一半。
  - Q7：沒有既有實體時在預覽上明說並指路到同時選實體辨識（S182）。
- **階層標籤**（規格 03-02 §階層標籤；system-design §`validate_output_settings` 對 `label_tree` 的規則；ui-design §階層標籤樹、§刪除分支確認、§階層選擇器）
  - 多標籤的標籤選項從一層清單（#760 Q3）擴成一棵樹：新增、編輯、排序、展開收合、刪除分支（含確認視窗）、鍵盤操作、讀螢幕播報（S103–S111、S166、S167、S171）。
  - 三個上限（8 層、500 個節點、識別碼與名稱各 100 字）與空值、識別碼重複、子節點無效、沒有根節點、分支帶顏色；手動編輯、設定內容區、從資料集帶入三個入口用同一套規則，不先正規化再驗證，不通過就整份不套用（S112、S160；Ready gate 落差 3）。
  - 多標籤預覽改成可搜尋、攤平、不連動的階層選擇器與最多可選數量（S113、S114）。
- **無法判定（Bypass）的預覽勾選**（規格 03-02 §無法判定；ui-design §無法判定勾選）
  - 每一種輸出類型預覽底部的「無法判定」勾選，與它的清空、停用、重新初始化與重設；整合模式的不對稱（S123–S130、S156）。#760 Q5 只做了面板開關。
- **從資料集帶入預設值**（規格 03-02 §從資料集帶入；system-design §從資料集帶入的資料從哪裡來；api-contract §帶入的資料不經 API）
  - 進第二步時以輸出欄位的值初始化各型設定與預覽：單一標籤選項、多標籤的樹、多維度的維度與範圍、語意類型；依資料形狀對到相符的輸出類型，不固定讀第一個輸出欄位（S121、S131–S134；Ready gate 落差 5）。
  - 帶入只做一次、手改後不再覆蓋（S135）。
  - 資料錯誤指出列與欄並擋下，數字的路徑段算資料錯誤（S157–S159；Ready gate 落差 4）；預標記超過最多可選數量（S157）、預標記位置超出原文只拒那一筆（S162）。
  - 資料集仍不送到後端：在瀏覽器新增一種 Worker 工作「帶入」，從使用者的檔案重讀、只取用途是輸出的欄位、只回有上限的彙總，只放在新增任務的記憶體 store。
  - 第二步多「帶入讀取中」「取消」「失敗」的呈現（ui-design §帶入讀取中、取消與失敗；U6）。
- **項目對名稱卡**（規格 03-02 §項目對名稱；ui-design §項目對名稱卡）
  - 輸入是項目對時多一張不能收合的名稱卡，預設是兩個輸入欄位的原始名稱、取不到時退回「句子 A」「句子 B」，清空退回、換資料集重設，取代 #760 Q6 的原始欄位名稱小標（S136–S140、S161、S168）。
- **設定檔工具卡**（規格 03-02 §設定檔工具；ui-design §設定檔工具卡）
  - 每一種已選輸出類型一顆範本按鈕（Q8，S183；Ready gate 落差 1）、上傳 YAML／JSON 設定檔、兩種格式的設定內容區與切換、按「儲存」才套用（S73、S74、S78）。
  - 錯誤指出是哪一個輸出類型的哪一個欄位或節點，語法錯誤指出行與字（S75；Ready gate 落差 6）。
  - 切換語言不覆寫非預設的值、有未儲存改動時不能切格式、兩種格式來回不失真（S141、S142、S170、S171）。
  - 結清 #760 移交的 S150、S152、S153 畫面那一半（在設定內容區貼上、移除舊鍵、上傳後儲存）。
- **離開第二步的第 2、3 條接上真的設定內容區**（規格 03-02 §什麼時候才能離開第二步 第 2、3 條）
  - 取代 #760 Q2 的替身狀態，結清 S76 的畫面那一半；設定內容區的未儲存改動算進「改過東西」。第一步取消一種輸出類型只移除那一種的設定（S169）沿用既有行為。
- **建立選項的宣告與整份設定的檢查**（system-design §這一單要後端做什麼；api-contract §getTaskCreationOptions、§共用的檢查規則）
  - 不新增端點。`GET /api/v1/task-creation-options`（`getTaskCreationOptions`）回應**新增**必有欄位：`LabelTreeField` 的 `maxDepth`、`maxNodes`、`maxTextLength`；`TaskOutputSettings` 的 `template`、`prefill`、`entitySource`；`TaskCreationLimits` 的 `configFileMaxBytes`、`itemNameMaxLength`、`prefillDistinctValuesMax`；`TaskInputTypeOption` 的 `itemNameFallbacks`；新元件 `TaskSettingsTemplate`、`TaskPrefillDeclaration`、`TaskEntitySource` 與 `PrefillShape`。授權、標頭與錯誤（`401`、`403`、`405`、`406`、`500`）不變，沒有新錯誤碼。
  - 新宣告放在 `task` 模組既有的 `output_settings.json` 與 `creation_options.json`，以輸出類型或輸入類型為鍵（Hard Rule 5）；每份範本在每一種語言下都要通過檢查、帶著舊鍵（例如「顯示參考答案給標記者」）的範本讓服務起不來（Hard Rule 6）。
  - `SettingsProblemCode` 新增 `too_deep`、`too_many_nodes`、`branch_color`；新增檢查整份設定的純函式與 `ConfigProblemCode`（`selection_mismatch`、`item_names_invalid`、`source_mismatch` 等）。前後端以共用案例清單對齊；本單沒有端點回傳它們，建立任務前的重驗由 #762 呼叫。
  - 重新匯出 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`，重新產生 `frontend/src/api/generated/`。
- **答案不外流**（Hard Rule 6；規格 03-02 §從資料集帶入 警示框、規格 04-02 §預填 第 5 條）：帶入只讀用途是輸出的欄位，輸入欄位只取長度；背景與未使用欄位不進任何彙總、種出的設定與預覽，以負向測試鎖住。
- **Ready gate 落差 1–8 都以規格為準**，由 ui-design 登記為已核可例外 E1–E8；`task-new.html` 是凍結頁，不改、不開原型同步單。
- **沒有 BREAKING**
  - 回應只新增欄位，既有欄位的名稱、型別、順序與錯誤都不變；第一步與 #760 既有的程式只讀原有欄位（api-contract §端點總覽）。
  - 沒有資料表、欄位或 Alembic migration，沒有回滾步驟（system-design §資料模型異動）。

### 範圍外

- 第三步、第四步與建立任務本身（#762）；建立前以整份設定的檢查再驗一次由 #762 接上（system-design 技術待決第 1、14 列）。
- 標記員端的作答介面：階層多選器、無法判定的理由、預填（規格 04-02，#778、#779）。
- 改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。
- #760 已交付且本單不改的行為：八型面板的基本欄位、預覽的固定先後、第一步的一切。
- 以非輸出用途的欄位當既有實體的來源（SA-3 的候選 c）：要在第一步多一種欄位指定方式，並碰到 Hard Rule 6 的界線，設計不預留；若 clarification 選它，要回到規劃與規格。

### 會影響範圍的待決問題

規劃階段的待決問題（system-analysis 待決 1–13 與矛盾 M1–M4、system-design 技術待決第 1–14 列、ui-design U1–U6）已由 `clarification.md` Q1–Q25 決議（2026-12-15）：SA-3 選 a（Q2），範本每種一份、不保留組合範本（Q6），範圍與 Capabilities 都沒有因此改變。下列是撰寫 proposal 時標出的影響，specs、design、tasks 依決議寫：

- **SA-3／M2**（單獨使用時既有實體的來源）：選 a、b 只改宣告的值；選 c 超出本單範圍（見上）。
- **SA-4**（範本的內容與數量）：保留「實體辨識＋關係識別」組合範本時，回應要多一個跨輸出類型的範本宣告（純新增）。
- **SA-1／M1**（S157 的阻擋方式）、**SA-5／M3**（範本與上傳是直接套用還是要按儲存、未儲存時擋不擋）、**SA-10／M4**（換資料集後帶入要不要重做）、**SA-11**（形狀相同時怎麼對應）、**SA-12**（位置檢查只看第一筆還是全部）、**SA-13**（語言切換逐欄或整份）：改變 Scenario 的寫法與前端狀態規則，不改 Capabilities。
- **SA-2、6、7、9**（Q7 提示、資料錯誤、設定內容錯誤、播報的文案）與 **SA-8**（刪除第一個根節點後的焦點）：改變 Scenario 的斷言與 ui-design 的文案表。
- **技術待決第 3 列**（整份設定的形狀、內容區能不能改第一步的選擇）：已定，形狀是 `{ input_type, item_names?, outputs[] }`，內容區不能改第一步，改了以 `selection_mismatch` 擋下（Q14）。**第 5、8、9 列**的上限已定：上傳設定檔收 `.yaml`、`.yml`、`.json`、最多 1 MB（Q15），項目對名稱每個最多 100 字（Q17），單一標籤從資料帶入最多 500 個不重複值（Q18）；三個值經 `TaskCreationLimits` 回傳（純新增）。
- **技術待決第 4 列**（YAML 解析器）：已定，前端以 `pnpm add yaml` 新增 `yaml` 套件，YAML 與 JSON 都以它解析（design D1）。
- **U1、U2**（按鈕變體對照、刪除分支確認點遮罩關不關）：決定後 `design/system/components/button.md` 與 `design/system/design-gaps.md` 要跟著改；**U5**（S100「三元組留著」的驗法）改變該 Scenario 的寫法。

## Capabilities

### New Capabilities

（無）本單的行為都屬既有的 `task-label-config` 與 `task-creation`：`task-label-config` 的概述已寫明設定檔工具沿用同一套設定與檢查，#760 建立它時也把 #761 的銜接點列在它底下。

### Modified Capabilities

- `task-label-config`：來源：規格 03-02 §規格 › 設定標記方式 六個小節、§卡控機制 第二步各列、§邊界情況、§已確認決議 Q7、Q8。
  - 換名重寫（REMOVED 加 ADDED，因為舊的 Scenario 不再成立）：「面板的設定欄位依輸出類型的宣告產生」改為「面板的欄位依輸出類型的宣告產生」，多標籤的標籤選項是一棵樹；「預覽的先後與標題固定」改為「預覽依固定先後排列」，實體辨識與關係識別同時選時是一塊整合預覽。
  - 修改「關係識別預覽的建構器」：實體來自資料集、S101、S102 在產品畫面上驗。
  - 修改「單一標籤與多標籤預覽」：多標籤改用階層選擇器。
  - 修改「自由文字預覽」：作答框的預填由帶入處理（S121）。
  - 修改「讀進帶舊設定的設定會清掉它」「自由文字沒有顯示參考答案的設定」「序列標註不接受允許重疊」：補上在設定內容區貼上、上傳並儲存的畫面那一半（S150、S152、S153）。
  - 新增：整合預覽與實體來源記錄（S96–S100、S172）；單獨使用關係識別時實體唯讀（S94、S95、S174、S182）；階層標籤樹的編輯、刪除、上限與三個入口共用的檢查（S103、S109–S112、S160、S167）；階層選擇器（S104–S108、S113、S114、S166）；無法判定的預覽勾選與整合預覽的無法判定（S123–S130、S156）；從資料集帶入、形狀對應、只做一次與重帶、資料錯誤、位置超出、只讀輸出欄位、讀取中與失敗（S121、S131–S135、S157–S159、S162）；項目對名稱（S136–S140、S161、S168）；範本、上傳、設定內容、語言切換、來回不失真（S73–S75、S78、S141、S142、S170、S171、S183）；整份設定的檢查。
- `task-creation`：來源：規格 03-02 §什麼時候才能離開第二步 第 2、3 條、§從資料集帶入 警示框；PRD §權限矩陣「03 新增任務」。
  - 換名重寫：「離開第二步的三個條件」改為「第二步的下一步由三個條件決定」，第 2、3 條由真的設定內容區判斷，拿掉替身 Scenario（S76）。
  - 修改「第二步的設定在換步與切換頁籤時保留」：保留範圍加上樹、項目對名稱、實體來源記錄與設定內容區的草稿；S169 另寫一個以設定內容驗的 Scenario，既有的「取消一種輸出類型只移除那一種」保留。
  - 修改「建立選項的內容、語言與標頭」與「建立選項由設定提供並在啟動時驗證」：回應多帶上限、範本、帶入形狀、實體來源與退回名稱，啟動時驗證新宣告。
  - 修改「新增任務的內容只在記憶體並在離開時清掉」與「第一步不送出資料集且建立選項碰不到答案」：範圍擴到帶入的彙總、設定檔與設定內容區的草稿。
  - 不修改「新增任務是只能開一個且會回報未儲存的工作頁籤」：能進第二步時第一步已經改過東西，設定內容區的未儲存改動不會改變它的判斷結果。

不列為修改的既有 capability：

- `workspace-tabs`：頁籤層只記網址與旗標，條文不變；第二步的保留寫在 `task-creation`。
- `component-gallery`、`design-token-mapping`：ui-design §共用層異動 不動 `frontend/src/components/`、`frontend/src/lib/`、`frontend/src/app/`，不加原語、不加 token。
- `frontend-i18n`：介面字放進既有的 `taskNew` 語言檔分組；宣告的字由後端依請求語言提供。
- `permission-authorization`、`role-permission-matrix`：只沿用 `require_permission(task.create)`。
- `api-schema-export`、`frontend-api-codegen`：只是重新匯出與產生，規則不變。

## Impact

- **後端**：`backend/app/modules/task/` 的 `service/creation.py`、`schemas.py`、`output_settings.json`、`creation_options.json` 修改，檢查規則擴充並新增整份設定的檢查（檔名依 system-design §元件清單）；`router.py` 不變。不動 `backend/app/core/`，沒有 migration、Celery 工作、稽核或跨模組取用。共用案例清單 `output_settings_cases.json` 擴充、新增 `task_config_cases.json`。
- **前端**：`frontend/src/features/task-management/task-new/label-config/` 的 `settings/`、`preview/` 新增與修改元件，新開 `config-tools/`；`dataset/` 的 Worker 多一種「帶入」工作與訊息契約；`task-new-draft-store.ts`、`step-two-conditions.ts` 修改；`frontend/src/api/generated/` 重新產生；`taskNew` 語言檔（`zh-TW`、`en`）。元件位置照 ui-design §元件樹；不動共用層。
- **相依套件**：前端以 `pnpm add yaml` 新增 YAML 解析器（clarification「交給後續產出」，見 design）。
- **文件**：常駐文件依實作校正：`backend-modules.mdx`（system-design §常駐文件異動）、`endpoint-authorization.mdx`（api-contract §常駐文件異動）、`frontend-routes.mdx`（ui-design §常駐文件異動，規劃時已先寫入）；`error-codes.mdx` 不改，字典與 ER 不動。`docs/development/architecture.mdx` §任務設定 的片段表補回關係識別的實體來源記錄並註明只在整合模式。`design/system/components/button.md`、`design/system/design-gaps.md` 視 U1、U2 決議更新。
- **測試**：後端單元測試（新宣告的載入驗證、範本逐語言檢查、階層樹與整份設定的檢查依案例清單參數化）與端點整合測試（新欄位的形狀、語言、授權不變）；前端單元測試（同一份案例清單、帶入的合併與對應、答案不外流負向測試、兩種格式來回不失真的性質測試）、元件測試（樹、選擇器、無法判定、名稱卡、工具卡、離開條件）；e2e 走第一步到第二步的設定與帶入主要旅程。
- **驗收移交**：`ops` 把 `scenario-ledger.json` 的 `03-02-S76`、`S150`、`S152`、`S153`、`S101`、`S102` 由本單結清。
- **依賴**：blocked-by #760 已關閉；本單 blocking #762，並為 #778、#779 提供階層樹、無法判定、項目對名稱與實體來源的設定。
- **運行**：合併後到 #762 完成前，正式環境仍建立不了任務。進第二步時帶入會再讀一次資料集，大檔案要多等一次讀檔，讀取中「下一步」不能點（system-design 技術待決第 10 列）。
