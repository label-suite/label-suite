# Proposal

## Why

#759 交付了新增任務的四步框架與第一步，第二步「標記設定檔」只有骨架，「下一步」不能點。第二步決定「要標什麼、怎麼作答」：設定之後原樣成為任務設定，再交給標記作業與資料集（PRD §跨模組流程「任務從建立到匯出」、§模組依賴「03 任務設定 → 04 標記作業、05 資料集」）。沒有它，#761（第二步其餘六個小節）與 #762（第三、四步與建立任務）都無法開工。

本單（#760）由 #753 依 Size gate 從 #731 拆出，實作規格 03-02 §規格 › 設定標記方式 的五個小節，驗收標準 03-02-S70–S72、S76–S77、S79–S93、S101–S102、S115–S120、S122、S143–S155、S163–S165、S173、S214，共 **47** 列（≤ 75；system-analysis §範圍 已依目前 `main` 重數，沒有漂移）。另外承接 #759 移交的兩條（S47 的下游呈現、§清單標題 第 6 條），歸屬待 clarification 決定（待決問題 10、11）。

需求依據（依 `openspec/config.yaml` 的需求依據順序）：

- PRD `docs/specs/00-prd.mdx` §權限矩陣「03 新增任務」（平台成員、系統管理員都是 `C`）、§角色清單、§不是角色的讀取對象、§權限矩陣 表下方「標記員看不到標準答案」、§跨模組流程「任務從建立到匯出」、§模組依賴
- 規格 03-02 `docs/specs/03-task-management/02-task-new.mdx`：
  - §目標 第 2、5 條；§使用角色
  - §業務流程「設定標記方式」（主流程、A1、A2、結果）；「填完基本資料」主流程第 3 步的交接；「中途離開或重新整理」中「改過東西」的範圍
  - §規格 › 設定標記方式 › 標記設定與標記預覽的版面、每一種輸出類型的設定欄位、標記預覽的共通規則、八種輸出類型的預覽互動、什麼時候才能離開第二步（含各小節補充條）
  - §資料欄位「每一種輸出類型的設定」「允許無法判定 (Bypass)」；§卡控機制 第二步各列；§邊界情況「第二步選了三種以上輸出類型」「還沒上傳資料集就進第二步」「切換選取吸附」
  - §已確認決議 Q10（八個名稱）、Q11（不存單一任務類型）；§待釐清（無未決項）
  - G3 相關：§填基本資料 › 清單標題 第 6 條與補充條、§對話串欄位 第 10、12 條、§邊界情況「對話串的回覆對象在資料裡是空值」、S47
- 規格 03-03 §標記設定 第 14、19、21、28、29 條（與第二步同構、共用同一套設定與檢查）；規格 04-01 §文本摘要怎麼來 第 24–37 條；規格 04-02 §左欄：標記清單 第 7 條、§作答區塊由任務設定驅動 第 1–5 條、§對話串資料的整合預覽 第 9–11 條；規格 07-02 §切換頁籤與狀態還原；規格 05-03 §匯入前的預覽只屬於匯入前 第 1 條；術語表（任務設定、八種輸出類型、標準答案）
- `AGENTS.md` Hard Rule 5、6、9；ADR-006 D1、D3、D4；security-agent-rules S7、S8
- #760 本文、Ready gate 對照留言（G1–G3 與文案落差）、2026-12-12 維護者裁定（G1、G2 以規格為準、原型不動；規格沒逐字定義的文案沿用原型；G3 交 clarification）
- `openspec/changes/archive/2026-12-12-task-new-basics/`（#759 決議 4–10、clarification §移出本次的驗收標準）；`scenario-ledger.json` `03-02-S47`
- 規劃產出：`system-analysis.md`（需求盤點、需求矛盾 M1–M8、待決問題 1–11）、`system-design.md`（技術待決 1–9）、`ui-design.md`（U1–U7）、`api-contract.md`（Worker 摘要上限的發現、與 ui-design 的三處差異）

## What Changes

- **把第二步骨架換成真的第二步**（規格 03-02 §業務流程「設定標記方式」；ui-design §頁面與路由、§第二步各區塊）
  - 卡片標題「標記設定檔」，下面是「標記設定」與「標記預覽」兩欄：視窗寬於 1100 時左右並排、小標一致，≤1100 時上下排列；所有輸出類型共用同一套版面（S143、S214）。
  - 每一種已選輸出類型一個面板，依第一步的勾選順序編號；選三種以上只展開第一個，可用鍵盤開合（S70、S71）。
  - 面板欄位由平台的輸出類型清單宣告產生（S72），各型欄位見 ui-design §設定面板：單維度一張卡、沒有新增與移除（S118）；多維度沒有重複的「維度設定」標題（S119）；序列標註沒有「允許重疊標記」（S151）；自由文字沒有「顯示參考答案給標記者」（S152）；「允許無法判定 (Bypass)」由平台統一附加在每一種的最後（是否在本單出現見待決問題 5）。
  - 預覽依共通規則呈現：有資料顯示第一筆實際內容，沒有就顯示範例文字；文字只取用途是輸入的欄位，取不到時是空的、不回退（S79、S80、S154）；改設定只刷新那一塊（S81）；通用輸入區塊、背景參考只在自由文字、固定先後，都依輸出類型自己的宣告推導，不看任務名稱（S82–S86、S173）。
  - 八種預覽互動：序列標註的圈選與相交拒絕（S91、S163–S165）、選取吸附的落點與退回（S92、S93）、實體辨識先圈後選與類型保持作用中（S87–S90）、關係識別語意類型與「類型」鈕（S101、S102）、滑桿與數字欄位雙向同步（S115–S117）、自由文字的說明、預填與空值（S120、S122、S155）。多標籤的面板與預覽範圍見待決問題 3。
  - 離開第二步：必填通過、設定內容沒有錯、沒有未儲存的改動三個條件都成立，「下一步」才可點（S76、S77）；擋下最小值不小於最大值、間距不大於 0、多維度沒有維度、清單空白項目、說明超過 100 字或空白、序列標註帶「允許重疊」（S144–S150，G1 以規格為準）。阻擋的呈現方式見待決問題 1，通過後去哪裡見待決問題 7。
  - 「上一步」回第一步時第二步的設定都留著；回第一步取消某種輸出類型時只移除那一種的設定。
  - 第二步的設定放在 #759 的新增任務記憶體 store，沿用同一套保留、還原與清除；切回頁籤還原第二步的設定，預覽上的試標不還原、不進 store 與頁籤層（ui-design §狀態管理）。「改過東西」把第二步的設定算進去。
  - 規格沒有逐字定義的文案沿用原型（維護者裁定）；原型也沒有的字句是 ui-design 的提案（U2）。
- **輸出類型的設定宣告由後端設定提供**（system-design §第二步要後端做什麼、§元件清單；api-contract §getTaskCreationOptions）
  - 不新增端點：`GET /api/v1/task-creation-options`（`getTaskCreationOptions`）回應的每個輸出類型**新增**必有欄位 `settings`（`preview`、`rendersInput`、`rendersEvidence`、`showsPreviewTitle`、`previewOrder`、`fields`、`rejectedKeys`、`retiredKeys`）。`fields` 是以 `kind` 區分的九種欄位，共通欄位 `allow_bypass` 附加在最後；字只回請求語言那一份。授權、標頭與錯誤（`401`、`403`、`405`、`406`、`500`）不變，沒有新錯誤碼。
  - 宣告放在 `task` 模組的新設定檔 `output_settings.json`，載入時對照輸出類型名單驗證（每種恰好一份、封閉集合、key 不撞名、每種語言都有字、`previewOrder` 不重複、每一份預設值都過得了檢查），不合就讓服務起不來。新增一種沿用既有欄位種類與互動種類的輸出類型只改設定（Hard Rule 5；S143）。
  - 新增純函式 `validate_output_settings` 與一組共用的檢查代碼（`SettingsProblemCode`）；前端依同一份宣告與同一組代碼實作第二步的即時檢查，兩邊以同一份案例清單鎖住。本單用後端那一份驗預設值，#762 建立任務前的重驗也用它（api-contract §共用的檢查規則）。
  - 答案不外流：自由文字的「顯示參考答案給標記者」與舊名只以 `retiredKeys` 出現，不可能成為欄位；讀進舊設定時前端移除並補預設值（S153 的規則），#762 的重驗收到就拒絕（Hard Rule 6）。
  - 重新匯出 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`，重新產生 `frontend/src/api/generated/`。
- **預覽用的資料檢視**（api-contract §預覽的資料不經 API：Worker 摘要的字串上限）
  - 現有 Worker 摘要不夠第二步用：表格格子 200 字就截斷、對話串只剩筆數，清單標題文字會被總預算截成 `""`，與「這一欄真的是空的」分不出來，會讓 S154 誤判。
  - 在 Worker 摘要多產生一個預覽檢視：目前資料列來源的第一筆紀錄、每一欄一份有上限的值，放進 `fitSummary` 的必要部分。只在記憶體，不送後端、不進頁籤層，清除時機與其他摘要相同。細節由 design 與 tasks 決定。
- **共用 UI 元件**（ui-design §共用層異動）
  - 新建 `frontend/src/components/ui/accordion.tsx`、`color-dot.tsx`、`tooltip.tsx`、`textarea.tsx`，元件展示頁 `variant-catalog.ts` 加對應區塊；`design/system/MASTER.md` 與 `accordion.md`、`color-dot.md`、`tooltip.md` 的「程式實作」補上檔案位置。
  - 動到 `frontend/src/components/`，依 `AGENTS.md` Dispatch 本單不和其他產品程式單並行。
- **常駐文件**（規劃時已先寫入「規劃中」，實作後由寫那段程式的角色依程式校正）
  - `docs/diagrams/architecture/backend-modules.mdx`：§預定模組與資料表歸屬、§task、§03-02 新增任務（system-design §常駐文件異動，`3ceb3182`）。
  - `docs/diagrams/architecture/endpoint-authorization.mdx`：`getTaskCreationOptions` 那一列的遮蔽欄與來源欄（api-contract §常駐文件異動，`34bb279a`）。
  - `docs/diagrams/architecture/frontend-routes.mdx`：§路由、§頁面與功能元件、§已知限制（ui-design §常駐文件異動，`6ad25920`）。
  - `error-codes.mdx` 不改；字典與 ER 不動。
- **沒有 BREAKING**
  - `TaskCreationOutputType` 只新增欄位，既有欄位的名稱、型別、順序與錯誤都不變；第一步只讀 `key` 與 `name`（api-contract §端點總覽）。
  - 沒有資料表、欄位或 Alembic migration，沒有回滾步驟（system-design §資料模型異動）。

### 範圍外

- #761：本單小節裡劃給它的 S94、S95、S121、S172、S174、S182，以及六個小節（整合預覽、階層標籤、無法判定的預覽行為、從資料集帶入預設值、項目對名稱、設定檔工具）的 S73–S75、S78、S96–S100、S103–S114、S123–S142、S156–S162、S166–S171、S183。本單與 #761 的交界待 clarification（待決問題 2–6）。
- #762：第三、四步與建立任務（含建立前以 `validate_output_settings` 再驗一次）、F5 還原第二步的設定、深色模式與動畫的驗收。
- 標記工作區讀同一份宣告（#778，system-design 技術待決第 8 列）。
- 不改 PRD、`docs/specs/`、`design/prototype/`、`design/system/tokens/`。待決問題 1、11 的部分選項需要回寫規格，那時另走 spec-writing。

### 待決問題（交 clarification，本 proposal 不作決定）

- **system-analysis 待決問題 1–11**：
  1. 第二步「下一步」不能點還是點了才擋，訊息的時機與位置（M1；ui-design 假設比照 03-02 Q22）
  2. S76、S150、S152、S153 依賴的設定內容區與上傳，本單做最小版本、移給 #761，或只驗規則
  3. #761 之前多標籤的面板與預覽（一層清單、只到能選、或提前做樹）
  4. 實體辨識與關係識別同時選時的預覽（兩塊獨立依先後，或不允許同時進第二步）
  5. 「允許無法判定」開關在本單要不要出現
  6. 自由文字預填（S120）與項目對小標在 #761 之前的界線
  7. 第二步「下一步」通過後去哪裡（第三步骨架或其他）
  8. 預覽「固定先後」沒定義的部分
  9. 設定驅動的界線：新的互動種類是否允許改程式
  10. G3 之一：S47 的下游呈現由本單、#779 驗，或兩者都移交
  11. G3 之二：§清單標題 第 6 條移交 #775 或 #777，以及 03-02 與 04-01 規則不一致（M5、M6）以哪邊為準
- **system-design 技術待決第 2、3、4 列**：`architecture.mdx` §任務設定 片段表與名單 key、規格欄位不一致；實體辨識「允許重疊標記」的預設值（原型欄位 `false`、畫面實際 `true`）；標籤名稱重複要不要擋（`duplicate_name`）。
- **ui-design U1–U7**：U1 S79 走不到時的驗收方式；U2 原型沒有的阻擋訊息字句與英文「Remove」；U3 `--color-danger*` 對到 `--color-error*` 並登記 design gap；U4 `--color-text-soft` 一律讀 `--color-ink-muted`；U5 幾顆按鈕在 `button.md` 沒有對照變體；U6 未命名維度的預覽標題照原型；U7 檢查要不要後端也有一份（api-contract §共用的檢查規則 已答「有」，待 clarification 確認）。
- **api-contract 與 ui-design 的三處差異**（都不改契約欄位）：`previewOrder` 不重複 vs. ui-design 的「同一級內依勾選順序」（與待決問題 8 一起決定）；預覽元件登錄表以 `preview` 為鍵 vs. 以輸出類型 key 為鍵；檢查回傳完整清單 vs. 只回第一個（相容，前端取第一個）。

## Capabilities

### New Capabilities

- `task-label-config`：標記設定檔，第二步與之後的任務詳情（03-03 §標記設定）、#761 共用的設定行為。來源：規格 03-02 §規格 › 設定標記方式 五個小節、§資料欄位、§卡控機制 第二步各列、§邊界情況 三列；規格 03-03 §標記設定 第 14、21、28 條。
  - 每一種輸出類型的設定宣告：欄位、必填、預設值、檢查參數、互動種類、自帶輸入、背景、卡片標題與先後都由平台設定提供；共通的「允許無法判定」只宣告一處；載入時驗證不合就讓服務起不來；新增沿用既有互動的輸出類型只改設定（S72、S143、S214）。
  - 設定的檢查規則與檢查代碼（S144–S150），以及答案不外流的負向規則：自由文字沒有「顯示參考答案給標記者」、讀進舊設定時移除並補預設值、序列標註帶「允許重疊」判為錯誤而不默默改值（S151–S153）。
  - 版面與面板（S70、S71、S118、S119）、預覽共通規則（S79–S86、S154、S173）、八種預覽互動（S87–S93、S101、S102、S115–S117、S120、S122、S155、S163–S165）。
  - 多標籤、Bypass 開關、G3 兩條會不會寫進這個 capability，依 clarification 的結果（待決問題 3、5、10、11）。

### Modified Capabilities

- `task-creation`：
  - 「四個步驟的操作列與第二步骨架」：第二步不再是骨架；「下一步」在三個條件都成立時可點（S76、S77），「上一步」回第一步時第二步的設定保留，第一步取消輸出類型時只移除那一種的設定；通過後到哪裡依待決問題 7。
  - 建立選項端點的成功回應：每個輸出類型多帶 `settings`；「建立選項由設定提供並在啟動時驗證」加上 `output_settings.json` 的載入驗證。
  - 「建立選項的回應不含使用者、任務、資料集內容」與「建立之前不送資料集、不寫入任務資料」：範圍從第二步骨架擴到第二步的設定與預覽。
  - 工作頁籤上的本頁行為：保留、還原與清除包含第二步的設定（不含預覽上的試標）；「改過東西」把第二步算進去。
- `component-gallery`：共用原語多出 Accordion、ColorDot、Tooltip、Textarea，展示頁區塊與元件目錄由二十三個增加，variant 集合與完整性檢查跟著加（ui-design §共用層異動）。

不列為修改的既有 capability：

- `task-list`：「輸出類型名單由後端設定提供」不變；設定宣告放在另一份檔案、以 key 引用名單，03-01 讀的 `output_types.json` 不改（system-design §元件清單 搜過的既有元件）。
- `workspace-tabs`：頁籤層只記網址與旗標、不含作答或答案，條文不變；第二步的保留與還原寫在 `task-creation`。
- `frontend-i18n`：第二步的介面字放進既有的 `taskNew` 語言檔分組，分組數不變；設定宣告的字由後端依請求語言提供（比照建立選項的名稱）。若 design 決定另開分組，回到本 proposal 補列。
- `design-token-mapping`：U3、U4 都對到既有變數，沒有新的對照層變數；若 clarification 的結果需要新增對照，回到本 proposal 補列。
- `permission-authorization`、`role-permission-matrix`：只沿用 `require_permission(task.create)`，條文不改。
- `api-schema-export`、`frontend-api-codegen`：只是重新匯出與產生，規則不變。

## Impact

- **後端**：`backend/app/modules/task/` 的 `service/creation.py`、`schemas.py`（修改），新檔 `output_settings.py`、`output_settings.json`；`router.py` 不變。`backend/app/core/` 不改，沒有 migration、沒有 worker 工作、沒有稽核、沒有跨模組取用。`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 重新匯出。
- **前端**：
  - `frontend/src/features/task-management/task-new/label-config/`（新建：`settings/`、`preview/` 的元件，與 `output-config.ts`、`validate-label-config.ts`、`preview-order.ts`、`snap-selection.ts`、`span-rules.ts`、`preview-text.ts`）；`task-new-view.tsx`、`task-new-draft-store.ts` 修改；`step-two-skeleton.tsx` 刪除。
  - `frontend/src/features/task-management/task-new/dataset/` 的 Worker 摘要多一個預覽檢視（`record-views.ts`、`summary-budget.ts` 一帶，細節由 design 定）。
  - 共用層：`frontend/src/components/ui/accordion.tsx`、`color-dot.tsx`、`tooltip.tsx`、`textarea.tsx`（新建）；`frontend/src/pages/dev-gallery/variant-catalog.ts`；`frontend/src/api/generated/`；`taskNew` 語言檔（`zh-TW`、`en`）。
- **設計系統文件**：`design/system/MASTER.md`、`accordion.md`、`color-dot.md`、`tooltip.md` 的實作對照欄；U3 的 design gap 登記（不動 tokens 與 prototype）。
- **常駐文件**：`backend-modules.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 依實作校正。
- **測試**：後端單元測試（宣告載入驗證、`validate_output_settings` 依案例清單參數化）與端點整合測試（`settings` 的形狀、語言、授權不變）；前端單元測試（檢查規則照同一份案例清單、預覽文字選取與負向測試、相交判斷、選取吸附的退回）、元件測試（面板、預覽、離開條件）；e2e 走第一步到第二步的主要旅程。`scenario-ledger.json` 的 `03-02-S47` 依待決問題 10 結清或改指接手單。
- **依賴**：blocked-by #759 已關閉；本單 blocking #761。不新增套件：Accordion、Tooltip 以既有 `radix-ui` 的 shadcn 元件為底，選取吸附用瀏覽器內建的 `Intl.Segmenter`。
- **運行**：合併後到 #762 完成之前，正式環境走得到第二步，但建立不了任務；第二步「下一步」通過後的去處依待決問題 7。回應每次進頁多傳數 KB 的宣告，不隨資料成長（system-design 技術待決第 7 列）。
