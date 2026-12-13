# Proposal

## Why

#759 交付了新增任務的四步框架與第一步，第二步「標記設定檔」只有骨架，「下一步」不能點。第二步決定「要標什麼、怎麼作答」：設定之後原樣成為任務設定，再交給標記作業與資料集（PRD §跨模組流程「任務從建立到匯出」、§模組依賴「03 任務設定 → 04 標記作業、05 資料集」）。沒有它，#761（第二步其餘六個小節）與 #762（第三、四步與建立任務）都無法開工。

本單（#760）由 #753 依 Size gate 從 #731 拆出，實作規格 03-02 §規格 › 設定標記方式 的五個小節，驗收標準 03-02-S70–S72、S76–S77、S79–S93、S101–S102、S115–S120、S122、S143–S155、S163–S165、S173、S214，共 **47** 列（≤ 75；system-analysis §範圍 已依目前 `main` 重數，沒有漂移）。其中 S76、S150、S152、S153 依 clarification Q2 為 partial：本單驗規則，設定內容區的畫面那一半移交 #761；S101、S102 依 Q17 為 partial：本單以元件測試驗，產品畫面上由資料集帶入實體的那一半移交 #761。#759 移交的兩條依 Q14 轉交 #779、#775，本單不驗。

需求依據（依 `openspec/config.yaml` 的需求依據順序）：

- PRD `docs/specs/00-prd.mdx` §權限矩陣「03 新增任務」（平台成員、系統管理員都是 `C`）、§角色清單、§不是角色的讀取對象、§權限矩陣 表下方「標記員看不到標準答案」、§跨模組流程「任務從建立到匯出」、§模組依賴
- 規格 03-02 `docs/specs/03-task-management/02-task-new.mdx`：
  - §目標 第 2、5 條；§使用角色
  - §業務流程「設定標記方式」（主流程、A1、A2、結果）；「填完基本資料」主流程第 3 步的交接；「設定啟動條件」的觸發點；「中途離開或重新整理」中「改過東西」的範圍
  - §規格 › 設定標記方式 › 標記設定與標記預覽的版面、每一種輸出類型的設定欄位、標記預覽的共通規則、八種輸出類型的預覽互動、什麼時候才能離開第二步（含各小節補充條）
  - §規格 › 填基本資料 › 對話串欄位 第 12 條（第二步預覽的對話串呈現，Q14）；§項目對名稱 第 3 條（小標的預設值，Q6）
  - §資料欄位「每一種輸出類型的設定」「允許無法判定 (Bypass)」；§卡控機制 第二步各列；§邊界情況「第二步選了三種以上輸出類型」「還沒上傳資料集就進第二步」「切換選取吸附」
  - §已確認決議 Q10（八個名稱）、Q11（不存單一任務類型）；§待釐清（無未決項）
- 規格 03-03 §標記設定 第 14、19、21、28、29 條（與第二步同構、共用同一套設定與檢查）；規格 04-02 §作答區塊由任務設定驅動 第 1–5 條；規格 07-02 §切換頁籤與狀態還原；規格 05-03 §匯入前的預覽只屬於匯入前 第 1 條；術語表（任務設定、八種輸出類型、標準答案）
- `AGENTS.md` Hard Rule 5、6、9；ADR-006 D1、D3、D4；security-agent-rules S7、S8
- #760 本文、Ready gate 對照留言（G1–G3 與文案落差）、2026-12-12 維護者裁定（G1、G2 以規格為準、原型不動；規格沒逐字定義的文案沿用原型；G3 交 clarification）
- `openspec/changes/archive/2026-12-12-task-new-basics/`（#759 決議 4–10、Q22）；`scenario-ledger.json` `03-02-S47`
- 規劃產出：`system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`clarification.md`（決議 Q1–Q18、已修正 P1–P6、移出本次的驗收標準）

## What Changes

- **把第二步骨架換成真的第二步**（規格 03-02 §業務流程「設定標記方式」；ui-design §頁面與路由、§第二步各區塊）
  - 卡片標題「標記設定檔」，下面是「標記設定」與「標記預覽」兩欄：視窗寬於 1100 時左右並排、小標一致，≤1100 時上下排列；所有輸出類型共用同一套版面（S143、S214）。
  - 每一種已選輸出類型一個面板，依第一步的勾選順序編號；選三種以上只展開第一個，可用鍵盤開合（S70、S71）。
  - 面板欄位由平台的輸出類型清單宣告產生（S72），各型欄位見 ui-design §設定面板：
    - 單維度一張卡、沒有新增與移除（S118）；多維度沒有重複的「維度設定」標題（S119）。
    - 序列標註沒有「允許重疊標記」（S151）；實體辨識的「允許重疊標記」預設為否（P3：規格沒寫預設值，依原型欄位定義）。
    - 自由文字沒有「顯示參考答案給標記者」（S152）。
    - 多標籤先做一層的標籤清單（新增、移除、空白項目擋下）與「最多可選數量（0 = 不限）」（Q3）。
    - 「允許無法判定 (Bypass)」開關出現在每一種的最後，預設開啟，由平台統一附加（Q5）。
    - 標籤名稱重複不擋，只有內部 `id` 重複才擋（Q12）。
  - 預覽依共通規則呈現：
    - 有資料顯示第一筆實際內容，沒有就顯示範例文字（S79 以元件測試驗，Q10）；文字只取用途是輸入的欄位，取不到時是空的、不回退（S80、S154）；改設定只刷新那一塊（S81）。
    - 通用輸入區塊、背景參考只在自由文字、卡片標題，都依輸出類型自己的宣告推導，不看任務名稱（S82–S86）。項目對的兩個小標用兩個輸入欄位的原始名稱（Q6）；輸入是已確認的對話串時一則一列，帶發言編號、發言者與文字，根發言不縮排（§對話串欄位 第 12 條；Q14，不掛 S47）。
    - 固定先後：序列標註、實體辨識、關係識別，接著其他類型依輸出類型名單的順序，自由文字最後；各類型的 `previewOrder` 不重複（S173、Q8）。
    - 預覽元件依互動種類 `preview` 查表，不依輸出類型 key（Q9）。
  - 八種預覽互動：
    - 序列標註的圈選與相交拒絕（S91、S163–S165），拒絕回饋用 `--color-error` 系列（Q15）；選取吸附的落點與退回（S92、S93）。
    - 實體辨識先圈後選與類型保持作用中（S87–S90）；與關係識別同時選時畫成兩塊獨立的預覽，依固定先後排列（Q4）。
    - 關係識別的建構器與「類型」鈕（S101、S102）：既有實體由元件外傳入，這次沒有實體來源，產品畫面上是空的建構器（Q17）。
    - 多標籤一層的勾選，勾的數量不超過上限（Q3）。
    - 滑桿與數字欄位雙向同步（S115–S117）。
    - 自由文字的說明與空值（S122、S155）；作答框預填第一筆的輸出值（S120），「只做一次」「手改後不再覆蓋」屬 #761（Q6）。
  - 離開第二步（Q1，比照 #759 Q22）：
    - 「下一步」在必填通過、設定內容沒有錯、沒有未儲存的改動三個條件都成立時才可點；條件沒過時不能點，原因即時顯示在設定面板最下方，一次只列第一個沒過的條件（S76、S77）。
    - 擋下最小值不小於最大值、間距不大於 0、多維度沒有維度、清單空白項目、說明超過 100 字、說明空白（S144–S149，G1 以規格為準）。
    - 設定內容區屬 #761，本單把「設定內容沒有錯」「沒有未儲存的改動」兩個條件視為成立（Q2）。
    - 通過後進第三步骨架：頁首照常、進度指示停在「啟動設定」、操作列「取消」「上一步」，「下一步」不能點（Q7）。
  - 「上一步」回第一步時第二步的設定都留著；回第一步取消某種輸出類型時只移除那一種的設定。
  - 第二步的設定放在 #759 的新增任務記憶體 store，沿用同一套保留、還原與清除；切回頁籤還原第二步的設定，預覽上的試標不還原、不進 store 與頁籤層（ui-design §狀態管理）。「改過東西」把第二步的設定算進去。
  - 文案：規格沒有逐字定義的沿用原型（維護者裁定）；原型也沒有的阻擋訊息、面板名稱前綴與英文 `Remove` 採 ui-design 的提案，維度沒有名稱時預覽標題照原型顯示 `(unnamed)`（Q11）。
- **輸出類型的設定宣告由後端設定提供**（system-design §第二步要後端做什麼、§元件清單；api-contract §getTaskCreationOptions）
  - 不新增端點：`GET /api/v1/task-creation-options`（`getTaskCreationOptions`）回應的每個輸出類型**新增**必有欄位 `settings`（`preview`、`rendersInput`、`rendersEvidence`、`showsPreviewTitle`、`previewOrder`、`fields`、`rejectedKeys`、`retiredKeys`）。`fields` 是以 `kind` 區分的九種欄位，共通欄位 `allow_bypass` 附加在最後；字只回請求語言那一份。授權、標頭與錯誤（`401`、`403`、`405`、`406`、`500`）不變，沒有新錯誤碼。
  - 宣告放在 `task` 模組的新設定檔 `output_settings.json`，載入時對照輸出類型名單驗證（每種恰好一份、封閉集合、key 不撞名、每種語言都有字、`previewOrder` 不重複、每一份預設值都過得了檢查），不合就讓服務起不來。
  - 設定驅動的界線（Q9）：新的輸出類型若沿用既有的欄位種類與互動種類，只改三個 JSON 檔，不改程式（Hard Rule 5；S143）；需要新的欄位種類或互動種類時是程式工作（ADR-006 D1、security-agent-rules S7 的例外）。
  - 新增純函式 `validate_output_settings` 與一組共用的檢查代碼（`SettingsProblemCode`）。前端依同一份宣告與同一組代碼實作第二步的即時檢查，規則回完整清單、畫面只顯示第一筆（P2）；兩邊以同一份案例清單鎖住。本單用後端那一份驗預設值，#762 建立任務前的重驗也用它（api-contract §共用的檢查規則；P5）。
  - 答案不外流：自由文字的「顯示參考答案給標記者」與舊名只以 `retiredKeys` 出現，不可能成為欄位；讀進舊設定時移除並補預設值的規則在本單（S152、S153 的規則那一半），#762 的重驗收到就拒絕（Hard Rule 6）。序列標註帶「允許重疊」判為 `rejected_key`，不默默改值（S150 的規則那一半）。
  - 重新匯出 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`，重新產生 `frontend/src/api/generated/`。
- **Worker 的「第一筆預覽」檢視**（clarification P1；api-contract §預覽的資料不經 API）
  - 現有 Worker 摘要不夠第二步用：表格格子 200 字就截斷、對話串只剩筆數，清單標題文字會被總預算截成 `""`，與「這一欄真的是空的」分不出來。
  - Worker 多產生一份檢視：目前資料列來源的第一筆紀錄，字串最多 500 字、非字串的值帶原始 JSON 最多 500 字，都帶原始長度與是否截斷；物件陣列另帶總則數與前 50 則的子欄位值。不屬於必要部分，排在第一步所有檢視之後最後才填，只用剩下的預算，所以不會讓檔案讀不出來，第一步的輸出也和 #759 完全相同；放不下的欄位標為「無法預覽」並在畫面明說，放不下的則數照實計數、畫面註明「…還有 {n} 則發言未顯示」，不默默截掉（design D4）。沒有確認成對話串的物件陣列照原始 JSON 呈現，不從物件硬取字串。只在記憶體，不送後端、不進頁籤層，確認離開時與第二步的設定一起清掉。
- **共用 UI 元件**（ui-design §共用層異動）
  - 新建 `frontend/src/components/ui/accordion.tsx`、`color-dot.tsx`、`tooltip.tsx`、`textarea.tsx`，元件展示頁 `frontend/src/pages/dev-gallery/variant-catalog.ts` 加對應區塊。
  - 五顆在 `button.md` 沒有對照的按鈕採 ui-design 建議的既有變體（Q15）。
  - `design/system/` 的七個檔案隨程式更新（Q15 更正）：`MASTER.md` 規格與實作對照、`accordion.md`、`color-dot.md`、`tooltip.md`、`input.md` 的「程式實作」，`design-gaps.md` 登記 `--color-danger*` 不存在，`button.md` 補五顆按鈕的對照列。
  - 動到 `frontend/src/components/`，依 `AGENTS.md` Dispatch 本單不和其他產品程式單並行。
- **文件**
  - 常駐文件（規劃時已先寫入「規劃中」，實作後由寫那段程式的角色依程式校正）：`backend-modules.mdx`（`3ceb3182`）、`endpoint-authorization.mdx`（`34bb279a`）、`frontend-routes.mdx`（`6ad25920`）。`error-codes.mdx` 不改；字典與 ER 不動。
  - `docs/development/architecture.mdx` §任務設定 的片段表依現況校正：key 改成 `single_dimension`／`multi_dimension`，補上實體辨識的 `snap_unit`、自由文字的兩段說明與 `allow_bypass`，加一列決策紀錄（Q13）。
- **沒有 BREAKING**
  - `TaskCreationOutputType` 只新增欄位，既有欄位的名稱、型別、順序與錯誤都不變；第一步只讀 `key` 與 `name`（api-contract §端點總覽）。
  - 沒有資料表、欄位或 Alembic migration，沒有回滾步驟（system-design §資料模型異動）。

### 範圍外與移交

- **partial，畫面那一半移交 #761**（Q2；clarification §移出本次的驗收標準）：S76 的設定內容那一半、S150 在設定內容區貼上並按「儲存」、S152 在設定內容區移除舊鍵、S153 上傳設定檔並儲存套用；S101、S102 在產品畫面上由資料集帶入實體的那一半（Q17）。
- **#759 移交的兩條轉交**（Q14）：S47 的下游標記清單呈現 → #779；§清單標題 第 6 條在標記清單上的呈現 → #775。03-02 與 04-01 兩頁規則的不一致（M5、M6）本單不裁定，#775 開工前由維護者以 spec-writing 統一。
- **#761**：本單小節裡劃給它的 S94、S95、S121、S172、S174、S182，以及六個小節的 S73–S75、S78、S96–S100、S103–S114、S123–S142、S156–S162、S166–S171、S183。銜接點：
  - 多標籤的一層清單與勾選擴成樹狀編輯與可搜尋的階層選擇器（Q3）。
  - 實體辨識與關係識別的兩塊獨立預覽由整合預覽取代（Q4）。
  - 預覽底部的「無法判定」勾選與它的清空、停用、重新初始化（§無法判定 第 2–6 條；Q5）。
  - 預填的「只做一次」「手改後不再覆蓋」、可編輯的項目對名稱（Q6）。
  - 設定檔工具接上本單的檢查規則與「離開第二步」第 2、3 條（Q2）。
- **#762**：第三步骨架換成真的第三步（Q7）、第四步與建立任務（含建立前以 `validate_output_settings` 再驗一次）、F5 還原第二步的設定、深色模式與動畫的驗收。
- 標記工作區讀同一份宣告（#778，system-design 技術待決第 8 列）。
- 不改 PRD、`docs/specs/`、`design/prototype/`、`design/system/tokens/`。Q11 的文案、Q15 的 token 與按鈕變體列進 PR 的「待維護者確認」。多標籤新增鈕的「新增根標籤」照維護者「文案沿用原型」的裁定，不另列。

### 釐清決議

規劃階段的待決問題已在 `clarification.md`（Q1–Q18、P1–P6）全部決議，本 proposal 照決議寫：

- Q1 阻擋方式（不能點、訊息即時）；Q2 設定內容區的 partial；Q3 多標籤一層清單；Q4 兩塊獨立預覽；Q5 Bypass 開關出現；Q6 預填與項目對小標；Q7 第三步骨架；Q8 預覽先後與 `previewOrder` 不平手；Q9 設定驅動的界線與以 `preview` 查表；Q10 S79 以元件測試驗；Q11 原型沒有的文案；Q12 名稱重複不擋；Q13 `architecture.mdx` 片段表校正；Q14 G3 轉交 #779、#775；Q15 拒絕回饋 token、按鈕變體與 `design/system/` 的對照補登；Q16 面板順序；Q17 關係識別的實體由外傳入、S101 與 S102 部分移交；Q18 自由文字只在和實體辨識一起選時不畫輸入內容卡。
- 已修正 P1（Worker 第一筆預覽）、P2（檢查回完整清單）、P3（實體辨識允許重疊預設為否）、P4（`--color-ink-muted`）、P5（後端有 `validate_output_settings`）、P6（多標籤一層預設清單）。

## Capabilities

### New Capabilities

- `task-label-config`：標記設定檔，第二步與之後的任務詳情（03-03 §標記設定）、#761 共用的設定行為。來源：規格 03-02 §規格 › 設定標記方式 五個小節、§對話串欄位 第 12 條、§資料欄位、§卡控機制 第二步各列、§邊界情況 三列；規格 03-03 §標記設定 第 14、21、28 條。
  - 每一種輸出類型的設定宣告：欄位、必填、預設值、檢查參數、互動種類、自帶輸入、背景、卡片標題與先後都由平台設定提供；共通的「允許無法判定」只宣告一處；載入時驗證不合就讓服務起不來；新增沿用既有欄位種類與互動種類的輸出類型只改設定（S72、S143、S214；Q9）。
  - 設定的檢查規則與檢查代碼（S144–S149；名稱重複不擋，Q12），以及答案不外流的負向規則：自由文字沒有「顯示參考答案給標記者」、讀進舊設定時移除並補預設值、序列標註帶「允許重疊」判為錯誤而不默默改值（S150–S153 的規則那一半）。
  - 版面與面板（S70、S71、S118、S119；多標籤一層清單 Q3；Bypass 開關 Q5）、預覽共通規則（S79–S86、S154、S173；對話串一則一列與項目對小標，Q6、Q14）、八種預覽互動（S87–S93、S101、S102、S115–S117、S120、S122、S155、S163–S165；多標籤一層勾選，Q3；兩塊獨立預覽，Q4）。

### Modified Capabilities

- `task-creation`：
  - 「四個步驟的操作列與第二步骨架」：第二步不再是骨架；「下一步」在三個條件都成立時可點，條件沒過時不能點並即時顯示第一個沒過的原因（S76、S77；Q1）；通過後進第三步骨架（Q7）；「上一步」回第一步時第二步的設定保留，第一步取消輸出類型時只移除那一種的設定。
  - 建立選項端點的成功回應：每個輸出類型多帶 `settings`；「建立選項由設定提供並在啟動時驗證」加上 `output_settings.json` 的載入驗證。
  - 「建立選項的回應不含使用者、任務、資料集內容」與「建立之前不送資料集、不寫入任務資料」：範圍從第二步骨架擴到第二步的設定、預覽與 Worker 的第一筆預覽檢視。
  - 工作頁籤上的本頁行為：保留、還原與清除包含第二步的設定（不含預覽上的試標）；「改過東西」把第二步算進去。
- `component-gallery`：共用原語多出 Accordion、ColorDot、Tooltip、Textarea，展示頁區塊與元件目錄由二十三個增加，variant 集合與完整性檢查跟著加（ui-design §共用層異動）。

不列為修改的既有 capability：

- `task-list`：「輸出類型名單由後端設定提供」不變；設定宣告放在另一份檔案、以 key 引用名單，03-01 讀的 `output_types.json` 不改（system-design §元件清單 搜過的既有元件）。
- `workspace-tabs`：頁籤層只記網址與旗標、不含作答或答案，條文不變；第二步的保留與還原寫在 `task-creation`。
- `frontend-i18n`：第二步的介面字放進既有的 `taskNew` 語言檔分組，分組數不變；設定宣告的字由後端依請求語言提供（比照建立選項的名稱）。若 design 決定另開分組，回到本 proposal 補列。
- `design-token-mapping`：Q15、P4 都對到既有變數，沒有新的對照層變數。
- `permission-authorization`、`role-permission-matrix`：只沿用 `require_permission(task.create)`，條文不改。
- `api-schema-export`、`frontend-api-codegen`：只是重新匯出與產生，規則不變。

## Impact

- **後端**：`backend/app/modules/task/` 的 `service/creation.py`、`schemas.py`（修改），新檔 `output_settings.py`、`output_settings.json`；`router.py` 不變。`backend/app/core/` 不改，沒有 migration、沒有 worker 工作、沒有稽核、沒有跨模組取用。`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 重新匯出。
- **前端**：
  - `frontend/src/features/task-management/task-new/label-config/`（新建：`settings/`、`preview/` 的元件，與 `output-config.ts`、`validate-label-config.ts`、`preview-order.ts`、`snap-selection.ts`、`span-rules.ts`、`preview-text.ts`）；`task-new-view.tsx`、`task-new-draft-store.ts` 修改；`step-two-skeleton.tsx` 刪除；第三步骨架（Q7）。
  - `frontend/src/features/task-management/task-new/dataset/` 的 Worker 摘要多一份第一筆預覽檢視（P1，細節由 design 定）。
  - 共用層：`frontend/src/components/ui/accordion.tsx`、`color-dot.tsx`、`tooltip.tsx`、`textarea.tsx`（新建）；`frontend/src/pages/dev-gallery/variant-catalog.ts`；`frontend/src/api/generated/`；`taskNew` 語言檔（`zh-TW`、`en`）。
- **文件**：`backend-modules.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 依實作校正；`docs/development/architecture.mdx` §任務設定（Q13）；`design/system/` 的七個檔案（Q15 更正）。`design/prototype/` 與 `design/system/tokens/` 不動。
- **測試**：後端單元測試（宣告載入驗證、`validate_output_settings` 依案例清單參數化）與端點整合測試（`settings` 的形狀、語言、授權不變）；前端單元測試（檢查規則照同一份案例清單、預覽文字選取與答案不外流的三個負向測試、相交判斷、選取吸附的退回、第一筆預覽檢視）、元件測試（面板、預覽、離開條件、S79 的範例文字）；e2e 走第一步到第二步再到第三步骨架的主要旅程。
- **驗收移交**：`ops` 在 `scenario-ledger.json` 加 `03-02-S76`、`S150`、`S152`、`S153`、`S101`、`S102`（`partial`，`issue: 761`），把 `03-02-S47` 的 `issue` 從 760 改為 779；在 #761、#775、#779 寫移交清單，#775 那份註明 M5、M6 須先由維護者統一（clarification §移出本次的驗收標準、Q14）。
- **依賴**：blocked-by #759 已關閉；本單 blocking #761。不新增套件：Accordion、Tooltip 以既有 `radix-ui` 的 shadcn 元件為底，選取吸附用瀏覽器內建的 `Intl.Segmenter`。
- **運行**：合併後到 #762 完成之前，正式環境走得到第三步骨架，但建立不了任務。回應每次進頁多傳數 KB 的宣告，不隨資料成長（system-design 技術待決第 7 列）。
