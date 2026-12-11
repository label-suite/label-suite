# Proposal

## Why

規格 03-02 新增任務是任務從建立到匯出的起點（PRD §跨模組流程「任務從建立到匯出」），但平台目前沒有新增任務頁：任務列表的「新增任務」已連到 `/task-management/task-new`（capability `task-list`），這個路徑沒有註冊；工作頁籤的「新增任務」頁面種類只在開發用夾具頁示範過（#725）。本單（#759）依 Size gate 從 #731 拆出，實作 03-02 的第一段：§規格 › 四個步驟、§規格 › 填基本資料（九個小節），驗收標準 03-02-S01–S60、S179、S180、S181、S184，共 64 列（≤ 75）。S198、S213 雖屬四個步驟，要等第四步存在才驗得了，歸 #762。clarification Q12 把「取消」接進本單，§離開這一頁與重新整理 的 S61、S62、S65 跟著移入，本單驗收共 67 列。

後續工作都在等這一段：#760、#761（第二步）依賴第一步留下的三組選擇、資料列來源、欄位用途、清單標題與對話串對應；#762（第三、四步與建立任務）依賴合併後的筆數與已選的大分類，並沿用本單的離開確認與「取消」。另外兩張單把需要真實新增任務頁的驗收移交到本單：#725 的工作頁籤（新增任務只能開一個、切到別的頁籤後仍記得未儲存、達上限時有輸入的不被淘汰、全部關閉跳過有輸入的；另含切回還原、關閉時沿用本頁的離開確認，都以真實路由補 e2e）、#730 的 `03-01-S54` 與 `07-03-S10`（`scenario-ledger.json` 兩筆 `partial`）。

需求依據（依 `openspec/config.yaml` 的需求依據順序）：

- PRD `docs/specs/00-prd.mdx` §權限矩陣「03 新增任務」（平台成員、系統管理員都是 `C`，表下方「預設值也是上限」）、§不是角色的讀取對象、§跨模組流程「任務從建立到匯出」、§模組依賴
- 規格 03-02 `docs/specs/03-task-management/02-task-new.mdx`：§目標、§使用角色、§業務流程「填完基本資料」「設定標記方式」A2「中途離開或重新整理」（關閉頁籤那一支）、§規格 › 四個步驟、§規格 › 填基本資料 九個小節、§規格 › 離開這一頁與重新整理 第 1–3、5、7、8 條、§資料欄位、§卡控機制、§邊界情況、§驗收標準、§已確認決議 Q1–Q6、Q9–Q18、Q22、Q23
- 規格 03-01 §新增任務、§誰看得到哪些任務 第 7 條、03-01-S54；規格 07-01 §進入模組的條件 第 3 條、§目前位置 第 2 條；規格 07-02 §開啟頁籤與去重、§切換頁籤與狀態還原、§權限或資料失效、§未儲存保護 第 4、6 條、§頁籤的標題 第 2 條、07-02-S08、Q17；規格 07-03 §返回操作的去處 第 3 條、07-03-S10；規格 05-03 §匯入前的預覽只屬於匯入前 第 1、3 條；規格 06-02 系統角色「建立新任務」那一格；術語表（八種輸出類型名稱）
- #759 本文、2026-12-11 Ready gate 對照紀錄（14 處落差以規格為準）、2026-12-12「決議（2026-12-12 夜間，依維護者授權採建議答案）」第 1–11 條（下稱決議 N）；`openspec/changes/archive/2026-11-29-workspace-tabs/clarification.md` Q2、Q4
- 規劃產出：`system-analysis.md`（需求盤點、角色與權限、文案提案表、需求矛盾 M1–M6）、`system-design.md`、`ui-design.md`、`api-contract.md`

## What Changes

- **新增任務頁與路由**（ui-design §頁面與路由、§元件樹；規格 03-02 §四個步驟）
  - 路由 `/task-management/task-new`，頁面 `TaskNewPage` 放 `frontend/src/pages/task-management-task-new/`，業務元件、hooks 與純規則放 `frontend/src/features/task-management/task-new/`，由 `features/task-management/index.ts` 匯出。正式建置註冊這條路由；網址不帶任何查詢條件。
  - 側欄目前位置是「任務管理」；瀏覽器標題「Label Suite — 新增任務」／`Label Suite — New Task`。
  - 進頁時讀建立選項，回 `200` 才顯示四步進度與第一步，回來之前只畫整頁骨架（S03「沒有進到精靈」）。
  - 「建立新任務」那一格關著而這次才到達：移除這次新開的頁籤，以取代的方式回任務列表，頁首下方顯示一次「無權限建立任務」／`You don't have permission to create tasks.`（S03、Q18、決議 3）；任務列表也擋下他時由那一頁再轉到儀表板（07-03-S10，07-03 §返回操作的去處 第 3 條）。共用層 `features/app-shell/blocked-notice-state.ts` 與 `appShell` 語言檔加擋下說明 `taskCreate`。
- **工作頁籤整合**（#725 移交；規格 07-02、03-02 Q23；決議 4、5、6、10；ui-design §工作頁籤的行為）
  - 路由宣告頁面種類 `taskNew`：沒有小標籤、同一性「永遠只能一個」、回報未儲存；頁籤標題固定是頁面名稱，不回報任務名稱。
  - 點側欄或切到別的頁籤是切換頁籤，不跳確認，內容保留；頁籤還開著時再點「新增任務」切回那個頁籤。切回時由本頁還原第一步已填的內容與目前步驟，並重讀建立選項重新判斷權限。
  - 第一步內容保留在 feature 內的記憶體 store，不寫進網址、`sessionStorage`、`localStorage` 或 IndexedDB。
  - 「改過東西」定義為和空白的第一步不一樣（決議 5）；改過時關閉頁籤，由本頁顯示「離開此頁面？」，不是瀏覽器原生提示。
  - 操作列的「取消」與關閉頁籤共用同一個「離開此頁面？」確認（clarification Q12）：改過東西時先問，選「離開」回任務列表、不建立任務並清掉內容，選「繼續編輯」留在原處；沒改過就直接回任務列表。驗收 S61、S62、S65。
  - 切回已開著的頁籤時失權：頁籤內顯示「無法開啟新增任務」，不自動關閉，關掉時不再確認（決議 6）。
  - 確認離開、關掉頁籤、登入狀態結束時清掉本頁保留的內容與讀取中的工作（決議 10）。
  - 有輸入的新增任務頁籤在開第 9 個頁籤時不被淘汰、「全部關閉」時被跳過；沒輸入的照常可被淘汰或關閉，之後再開是空白的第一步（規格 07-02 §數量上限與淘汰、§全部關閉）。
  - 以本頁真實路由補頁籤 e2e：開啟、去重、切到別的頁籤後仍記得未儲存、達上限時的淘汰、全部關閉、切回還原、失權顯示。`/dev/tabs/task-new` 夾具保留不動。
- **第一步「基本資料」全部九個小節**（規格 03-02 §填基本資料；S06–S60、S179–S181、S184）
  - 任務名稱：必填、上限 100 字與計數器、可重複；空白時只讓「下一步」不能點，不顯示紅字（Q22、S06）。
  - 上傳資料集：點或拖、多檔、只收 JSON、單檔 200 MB、嚴格 UTF-8、整份 JSON 或一行一筆；上傳區不消失、每檔一列、點列本身或預覽鈕開單檔預覽視窗；不合格的檔案逐檔擋下並說明，其他檔案不受影響（決議 11）；移除後重新偵測、合併後至少 2 筆（Q9）。
  - 資料列來源：自動偵測、多候選下拉與筆數、單一候選停用、找不到就擋；換來源後取不出紀錄的檔案逐檔提示、不算筆數。
  - 欄位預覽與四種用途、缺值判斷（Q13、Q14）與三色回饋、換來源各自記著用途；只帶已指定用途的欄位（Q5，送出屬 #762）。
  - 自動猜測輸入欄位：線索詞與上限來自設定，只猜輸入，永遠不猜背景與輸出（Q15）。
  - 清單標題：選項只有自動與輸入、背景及不是輸出的 `id`，不含用途是輸出的欄位（Q16）；「標記清單預覽」在表格下方（Q1）；失效時退回自動並持續提示。
  - 對話串欄位：提議條件、四個對應、預填與取消後不再預填（S49）、回覆對象候選。
  - 三組選擇：大分類、輸入類型、輸出類型的連動與互斥；沒有外層標題（Q2、S184），輸出類型標題不寫選擇方式（Q3）；輸入類型不過濾輸出類型（Ready gate 落差第 9 條不實作）。
  - 離開第一步的六個條件：「下一步」維持不能點，資料條件的訊息即時在欄位下方與頁首各顯示一次，頁首只列第一個（Q22、決議 1）；輸入類型必填（Q4、S179）。
  - 規格沒有逐字訂的文案與英文照 system-analysis 的文案提案表（決議 2、3），「欄位不一致」拆成兩句。
  - Ready gate 的 14 處落差全部照規格（ui-design §已核可例外 E1–E14）。
- **第二步骨架**（決議 7；S04、S05）
  - 只有頁首、四步進度（第一格完成、第二格目前）、卡片標題「標記設定檔」與操作列「取消」「上一步」，「下一步」不能點；這裡的「取消」與第一步相同。點「上一步」回第一步，內容都在。
  - 合併後到 #762 完成之前，正式環境走得到第二步，但建立不了任務。
- **`getTaskCreationOptions` 與 `creation_options.json`**（api-contract §getTaskCreationOptions；system-design §第一步要後端做什麼、§元件清單）
  - 新端點 `GET /api/v1/task-creation-options`（tag `task`），授權 `require_permission(task.create)`，每次請求重判、不快取，回 `Cache-Control: private, no-store`、`Vary: Accept-Language`；錯誤 `401 AUTH_REQUIRED`、`403 PERMISSION_DENIED`、`405`、`406`、`500`，沒有新錯誤碼。
  - 回應 `TaskCreationOptionsData`：`categories`（`key`、`name`、`selection`、`outputTypes`）、`inputTypes`（`key`、`name`、`inputFieldCount`）、`autoInputGuess`（`cues`、`limitWithoutInputType`）、`limits`（`taskNameMaxLength`、`datasetFileMaxBytes`、`datasetMinRecords`）。名稱隨請求語言；輸出類型名稱取自既有的輸出類型名單，不帶名單的 `group`。
  - 大分類與輸出類型的對應、單選或多選、輸入類型要幾個輸入欄位、線索詞都來自 `backend/app/modules/task/creation_options.json`，新增或調整不改核心程式（Hard Rule 5；03-02 §目標 第 2 條）。載入時對照輸出類型名單驗證，不合就讓服務起不來；退役的輸出類型因此不會出現（S57）。
  - 程式全在既有 `backend/app/modules/task/`（`router.py`、`schemas.py`、新檔 `service/creation.py`、`creation_options.py`）；不新增模組、不動 `backend/app/core/`，不讀也不寫任何表。
  - 重新匯出 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`，重新產生 `frontend/src/api/generated/`。
- **資料集只在瀏覽器讀取與剖析，放在 Web Worker**（system-design §為什麼資料集不送到後端、§前端檢查的順序與規則、技術待決第 2 列；ui-design §Web Worker 的讀取狀態）
  - 上傳、檢查、剖析與預覽全部在瀏覽器完成，建立任務之前一個位元組都不送到後端；沒有暫存上傳、沒有回收工作。
  - 剖析放 Web Worker，檔案依選取順序逐一處理、回報進度、可取消；超過上限的檔案在讀檔之前就擋。
  - 逐檔檢查順序：副檔名 → 大小 → 嚴格 UTF-8（去掉開頭 BOM）→ 整份 JSON 或一行一筆 → 追加時的資料列來源與欄位集合。
  - 第一步的純規則（資料列來源、欄位剖析、缺值、自動猜測、清單標題、對話串偵測、六個條件）寫成 Worker 與畫面共用的模組，以單元測試鎖住；測試樣本以 TypeScript 在測試裡組出位元組、不提交資料檔，#762 建立任務時的後端重驗以 pytest 照同一份案例清單參數化。
- **共用 UI 元件**（ui-design §共用層異動）
  - 新建 `frontend/src/components/ui/chip.tsx`：選取 chip 群組，多選（`role="checkbox"`）與單選（`role="radio"`、方向鍵巡覽、整組一個 Tab 位）。
  - 新建 `frontend/src/components/ui/progress.tsx`：讀取進度條，`role="progressbar"` 與 `aria-value*`。
  - `features/auth/field-error.tsx` 搬到 `frontend/src/components/field-error.tsx`，`features/auth` 改 import 新位置，行為不變。
  - 元件展示頁 `frontend/src/pages/dev-gallery/variant-catalog.ts` 加兩個新原語的區塊；`design/system/MASTER.md`「規格與實作對照」與 `chip.md`、`progress-bar.md` 的「程式實作」補上檔案位置。
  - 這幾項動到共用層，依 `AGENTS.md` Dispatch 本單不和其他產品程式單並行。
- **常駐文件**（規劃時已先寫入「規劃中」，實作後由寫那段程式的角色依程式校正）
  - `docs/diagrams/architecture/backend-modules.mdx`：§模組一覽、§預定模組與資料表歸屬、§task 與新增的 §task › 03-02 新增任務（system-design §常駐文件異動）。
  - `docs/diagrams/architecture/endpoint-authorization.mdx`：端點數 43 → 44，新增 `getTaskCreationOptions` 一列（api-contract §常駐文件異動）。
  - `docs/diagrams/architecture/error-codes.mdx`：`AUTH_REQUIRED`、`PERMISSION_DENIED` 的端點欄加 `getTaskCreationOptions`。
  - `docs/diagrams/architecture/frontend-routes.mdx`：§路由 加新增任務一列、任務列表的擋下說明加 `taskCreate`、§頁面與功能元件、§已知限制（ui-design §常駐文件異動）。
  - 字典與 ER 不動：沒有資料模型異動。
- **規格 03-02 已回寫 Q22、Q23**（本分支 21b6cb69、77142f43，主 session 用 spec-writing，依決議 1、4；PR 要標明，請維護者複核）
  - Q22：第一步「下一步」維持不能點，資料條件的訊息即時出現；S06、S07 的 Then 加「不顯示紅字」，S24–S26、S28 的 When 改成「查看第一步」。
  - Q23：點側欄是切換頁籤、不算離開；頁籤還開著時再點「新增任務」切回既有頁籤；只有「取消」與關閉頁籤才問「離開此頁面？」。§業務流程「中途離開或重新整理」、§離開這一頁與重新整理 第 1、2、5、7、8 條、§邊界情況兩列、Q&A、附錄 FR-007a 跟著改；S63、S66、S67 改名、S69 改寫（ID 不變，驗收仍屬 #762）；Q20、Q21 點側欄的那一半被 Q23 取代。
  - 同批連帶修改 `docs/specs/03-task-management/index.mdx` 的 Logic Flow 與 `.notecraft/components/` 的兩個流程元件。
- **沒有 BREAKING**
  - 只新增一個端點；既有端點的路徑、欄位與錯誤碼不變（api-contract §getTaskCreationOptions 開頭）。
  - 沒有資料表、欄位或 Alembic migration（system-design §資料模型異動），沒有回滾步驟。
  - `field-error` 搬家只換 import 位置；共用層其餘只增加。

### 範圍外

- #760、#761：第二步「設定標記方式」的設定欄位、標記預覽、整合預覽、階層標籤、無法判定、從資料集帶入、項目對名稱、設定檔工具。
- #762：第三步「啟動設定」、第四步「標記說明」、「建立任務」本身（一次完成的四件事、失敗回到原狀、重送不重建、24 小時界線）、S63、S64、S66–S69 的驗收（含依 Q23 改寫的 S63、S66、S67、S69；確認對話與切換頁籤的保留還原由本單先做，這幾列由 #762 驗收）、S198、S213、深色模式與動畫的驗收。S61、S62、S65 依 clarification Q12 移入本單。
- 決議 9：05-03 要求的「欄位可公開／受保護」分類步驟，以及 05-03 的匯入到定版；已列入 #762 的待辦，由維護者決定位置，這次不改 03-02。
- 關閉瀏覽器分頁時的提示（§離開這一頁與重新整理 第 1 條括號內，只能靠瀏覽器的 `beforeunload`）：和 F5 同一套機制，一起交 #762（clarification Q13）。
- F5 還原（§離開這一頁與重新整理 第 4 條，#762）：本單的內容只在記憶體，重新整理就沒了；持久化方式由 #762 決定，本單的保留方式要讓它接得上、不另做第二套（system-design 技術待決第 4 列）。
- 建立時上傳檔案（system-design 技術待決第 5 列，#762）：第一步不上傳，`app/core/upload_storage.py` 不在本單使用。
- 不改 PRD、`design/prototype/`、`design/system/tokens/`；`docs/specs/` 只有上列 Q22、Q23 的回寫。

### 移交（寫進 `scenario-ledger.json`）

依決議 8，本單驗第一步留下的對應，下游的呈現移交：

- 03-02-S47「下游不縮排」的下游呈現（§對話串欄位 第 12 條）、§清單標題 第 6 條在標記清單的呈現：移交 #760（clarification §移出本次的驗收標準），由 `ops` 在接手 issue 寫入移交清單。
- 本單結清：`03-01-S54`、`07-03-S10` 兩筆 `partial`。
- 本單驗完後移給 #762：S63、S64、S66–S69 與 F5、關閉瀏覽器分頁的提示、S198、S213。

## Capabilities

### New Capabilities

- `task-creation`：新增任務精靈與它的建立選項端點。來源：規格 03-02 §四個步驟、§填基本資料、§離開這一頁與重新整理 第 1–3、7、8 條（本單含「取消」、關閉新增任務的頁籤與切換頁籤；關閉瀏覽器分頁與 F5 屬 #762），以 21b6cb69、77142f43 回寫後的版本為準。
  - 進入與權限：「建立新任務」那一格當下判定；這次才到達被拒時移除頁籤、帶回任務列表並顯示「無權限建立任務」；切回已開著的頁籤被拒時頁籤內顯示「無法開啟新增任務」；任務角色不給也不擋。比照 `task-list`，「無權限建立任務」那一句寫在頁面自己的 capability。
  - 四個步驟：頁首、四步進度、操作列、第二步骨架、上一步回第一步內容還在、按「建立任務」之前不寫入正式任務資料。
  - 第一步九個小節的業務規則，含各錯誤與邊界（非 JSON、超過上限、非 UTF-8、一行一筆、欄位集合不同、找不到資料列、少於 2 筆、缺值）。
  - 答案不外露的三條負向規則：永遠不猜背景與輸出、清單標題不含輸出、只帶已指定用途的欄位；資料集在建立之前不送到後端。
  - 工作頁籤上的本頁行為：保留與還原、未儲存回報、「取消」與關閉頁籤共用的離開確認、清除時機。
  - 端點 `getTaskCreationOptions` 的契約：回應形狀、語言、標頭、`401`、`403`、`405`、`406`、`500`，以及設定驅動與載入時驗證。

### Modified Capabilities

- `task-list`：
  - 「新增任務的入口依建立新任務那一格顯示」補上點「新增任務」後實際到達新增任務頁（`03-01-S54`，#730 移交）。
  - 被權限矩陣從新增任務帶回、而任務列表也擋下他時，落在儀表板、只顯示「無權限檢視任務列表」一句（`07-03-S10` 的「從新增任務被帶回」那一半，#730 clarification D7）。
- `frontend-routing`：
  - 「每頁設定瀏覽器標題」加新增任務：「Label Suite — 新增任務」／`Label Suite — New Task`。
  - 「正式建置含登入相關頁面且不含開發頁與測試替身」加新增任務。
- `frontend-i18n`：「介面文字只取自語言檔」的語言檔分組加 `taskNew`（十組 → 十一組）；大分類、輸入類型、輸出類型的名稱由後端建立選項依請求語言提供，不在語言檔（比照 `taskList` 的輸出類型例外）。
- `component-gallery`：共用原語多出 Chip 與 Progress，展示頁區塊與元件目錄由二十一個增加，variant 集合與完整性檢查跟著加（ui-design §共用層異動）。

不列為修改的既有 capability：

- `workspace-tabs`：不修改。新增任務的頁面名稱、沒有小標籤、「新增任務永遠只能一個」、「關閉有未儲存變更的頁籤時沿用該頁的確認對話」、「頁籤保存的內容不含作答或答案」、「只移除這次到達才新開的頁籤」、切回時重新檢查權限都已在主規格；本單只宣告路由並以真實頁面補驗證，本頁自己的保留、還原與確認寫在 `task-creation`。
- `denied-and-not-found-screens`：只規定共用畫面的組成；「無法開啟新增任務」的字面與返回去處寫在 `task-creation`。
- `permission-authorization`、`role-permission-matrix`、`role-settings`：`task.create` 已登錄並啟用，本單只呼叫 `require_permission`，條文不改。
- `upload-storage`、`database-migration`：第一步不上傳、不建表。
- `api-schema-export`：tag `task` 已存在，排序不變。
- `design-token-mapping`：ui-design 的 token 對應沒有提出新的對照層變數；若 design 決定 Chip 或 Progress 需要新增對照，回到本 proposal 補列。

## Impact

- **後端**：`backend/app/modules/task/` 的 `router.py`、`schemas.py`，新檔 `service/creation.py`、`creation_options.py`、`creation_options.json`；`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`。`backend/app/core/` 不改，沒有 migration、沒有 worker 工作、沒有稽核。
- **前端**：
  - 新增 `frontend/src/pages/task-management-task-new/`、`frontend/src/features/task-management/task-new/`（含 Web Worker 與純規則）、`taskNew` 語言檔（`zh-TW`、`en`）。
  - 共用層：`frontend/src/components/ui/chip.tsx`、`progress.tsx`（新建）、`frontend/src/components/field-error.tsx`（自 `features/auth` 搬入）、`features/app-shell/blocked-notice-state.ts` 與 `appShell` 語言檔、`frontend/src/app/router.tsx`、`frontend/src/pages/dev-gallery/variant-catalog.ts`、`frontend/src/api/generated/`。
- **設計系統文件**：`design/system/MASTER.md`、`chip.md`、`progress-bar.md` 的實作對照欄（不動 tokens 與 prototype）。
- **常駐文件**：`backend-modules.mdx`、`endpoint-authorization.mdx`、`error-codes.mdx`、`frontend-routes.mdx` 依實作校正。
- **規格**：`docs/specs/03-task-management/02-task-new.mdx`、`index.mdx` 與 `.notecraft/components/` 兩個流程元件（Q22、Q23 回寫，已在本分支）。
- **測試**：後端單元與整合測試（端點、授權、設定載入驗證）；前端單元與元件測試（純規則以案例清單組出的位元組、Worker、各區塊）；e2e 補新增任務真實路由的頁籤旅程與 `03-01-S54`、`07-03-S10`；`scenario-ledger.json` 的兩筆 `partial` 由 `ops` 在歸檔時刪除，S47 移交 #760 由驗收時登記。
- **依賴**：blocked-by #730、#755、#758 皆已關閉；本單 blocking #760。不新增套件：Chip 以 shadcn ToggleGroup、Progress 以 shadcn Progress 為底，兩者都在既有的 `radix-ui` 套件裡。
- **運行**：正式環境在 #762 合併之前走得到第二步骨架，但建立不了任務（決議 7）。大檔在瀏覽器剖析的記憶體風險由 Web Worker 與讀檔前的大小檢查處理；檔數與合計大小不設上限（規格沒有寫）。
