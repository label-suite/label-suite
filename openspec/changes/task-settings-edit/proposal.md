# Proposal

## Why

任務詳情（#763）已經上線，但「設定」分頁仍只有一句暫時說明：任務建立之後，專案負責人沒有任何地方檢視或修改任務名稱、三組選擇（大分類、輸入類型、輸出類型）、欄位用途、對話串對應與標記設定，審核員也沒有唯讀的設定畫面（規格 03-03 §調整任務設定；PRD §跨模組流程「任務從建立到匯出」起點、§共用狀態機「任務在草稿被建立並設定」）。本 change 是 issue #764：由 #753 依 Size gate 從 #732 拆出的第二張子卡，先做設定分頁的外框（區塊導覽、一次只編一個區塊、未儲存保護、儲存前的影響確認）與「基本資料」「標記設定」兩個區塊，讓 #766 的其餘三個區塊、#768 的推進與 #770 的結果呈現有共同的基礎，並結清 #763 移交的 S49、S53。

## What Changes

- **新增五個任務範圍的端點**（tag `task`，api-contract §端點總覽）：
  - `getTaskSettingsDetail`（`GET /api/v1/tasks/{taskId}/task-settings-detail`）與 `getTaskSettingsOptions`（`GET …/task-settings-options`）掛 `task.detail.view`：專案負責人與審核員讀到相同的欄位集合，回應不帶資料集筆數、資料列來源、抽樣值或任何答案；選項看「檢視任務詳情」那一格，不看「新增任務」那一格。
  - `createTaskBasicInfoImpact`（`POST …/task-basic-info-impacts`，只試算不寫入）、`updateTaskBasicInfo`（`PUT …/task-basic-info`）、`updateTaskLabelConfig`（`PUT …/task-label-config`）掛 `task.detail.edit` 加上授權第 4 步「只有草稿可寫」；每次寫入帶 `revision`，過時回 `409 TASK_SETTINGS_CONFLICT`，非草稿回 `409 TASK_NOT_DRAFT`，有重設項而沒確認回 `409 TASK_SETTINGS_RESET_UNCONFIRMED`，內容不通過回 `400 TASK_SETTINGS_INVALID`，body 超過 2 MiB 回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`；任一處不通過都什麼都不寫（system-design §寫入的流程與全有或全無）。
- **授權第 4 步的第一個業務條件**：「只有草稿可寫」做在 `task` 模組，實作 `app/core/` 既有的附加條件掛點，不改 `app/core/`、不另開共用基礎建設單（system-design §共用元件；system-analysis 待決 8 的傾向）。#766、#768 需要的其他狀態集合由各自的 change 加。
- **基本資料與標記設定沿用 03-02 的同一套檢查**：名稱、第一步選擇、欄位用途的檢查從建立任務的規則拆成公開函式兩邊共用，建立任務的行為與問題順序不變；整份設定沿用既有的設定檢查。改了三組選擇時由後端依設定宣告調整整份設定（保留仍選著的、移除取消的、以預設片段補新加的），並依同一個函式算出要重設的抽樣筆數。不推導、不儲存單一的任務類型（規格 03-03 第 24 條、Q67）。
- **新增前端設定分頁**（ui-design §元件樹，位置 `frontend/src/features/task-management/task-detail/settings/`）：五個區塊的直向導覽（窄螢幕改到上方）、`section` 網址參數、每個區塊「編輯」入口依角色與任務狀態出現、停用或不出現、一次只編一個區塊、頁內未儲存確認對話框與瀏覽器提示、儲存前的影響確認（核准畫面 4 逐字文案）、「基本資料」與「標記設定」的檢視與編輯（設定檔文字區的邊打邊檢查、「套用」只回填、唯一的「儲存」在區塊標題列）、設定分頁自己的載入失敗與重試。沿用 `task-new/` 的元件原地匯入，仍綁著新增任務 store 的拆出受控版本，新增任務行為不變；本次不新建共用元件。
- **任務詳情頁籤改為回報未儲存狀態**：設定分頁有區塊在編輯而且改過時，關頁籤用頁內確認對話框問、重新整理由瀏覽器問、點側欄或切到別的工作頁籤不問且內容保留（規格 07-02 §未儲存保護 第 4–6 條、S85；規格 03-03 Q63）。
- **資料集仍不在平台上時的呈現**（依 #762 clarification Q1 的傾向，待 clarification 定案）：基本資料的資料集寫 `—` 加一句說明，不畫檔案清單與上傳區；欄位用途只能在已存的欄位之間改；標記預覽用範例文本。換資料集、檔案清單、追加、移除與讀資料列的功能移交 #737。
- **`TASK_NOT_DRAFT` 的訊息改成通用句**「任務已不是草稿，無法進行這項操作。」：碼、HTTP 狀態與 `deleteTask` 的觸發條件不變，任務列表刪除通知本來就只顯示前端語言檔的字（api-contract C4）。不是破壞性變更。
- **BREAKING**：無。既有端點的路徑、欄位與 operationId 都不變；`app/modules/task/router.py` 拆成套件只搬家（system-design SD-9）；不改資料表、沒有 migration（system-design §資料模型異動）。

## Capabilities

### New Capabilities

- `task-settings`：任務詳情的設定分頁——五個區塊的導覽、鍵盤與播報、`section` 網址參數；每個區塊「編輯」入口依角色、`canEditSettings` 與任務狀態的三種呈現；一次只編一個區塊、取消還原、未儲存保護與對話框焦點；全有或全無的儲存與版本衝突；改了任務類型後儲存前的影響確認與重設；「基本資料」與「標記設定」兩個區塊的檢視、編輯、檢查與儲存（含設定檔文字區、套用、範本、上傳、項目對名稱、設定檔檔名）；五個端點的授權、回應欄位、遮蔽與錯誤；設定分頁自己的載入失敗；審核員唯讀。#766 以修改這個 capability 接上其餘三個區塊。

### Modified Capabilities

- `task-detail`：「尚未開放的分頁只顯示一句暫時說明」拿掉設定分頁（剩成員管理、標記進度、標記結果、工時紀錄四個）；「網址只記檢視座標且無效值安靜退回」加上切到設定以外的分頁時拿掉 `section`（規格 03-03 §網址與畫面狀態同步 第 5、6 條、S83）。
- `workspace-tabs`：「關閉有未儲存變更的頁籤時沿用該頁的確認對話」的 Scenario「其餘頁面一律視為沒有未儲存變更」改成任務詳情的設定分頁有未儲存編輯時要問（規格 07-02 §未儲存保護 第 4 條、07-02-S85；system-analysis M4）。
- `frontend-i18n`：「介面文字只取自語言檔」的 `taskDetail` 內容加上設定分頁；「後端回的訊息原樣顯示」加上設定分頁的儲存錯誤依 `code` 只顯示語言檔的字（api-contract §介面文字的來源、ui-design §儲存的狀態）。

不修改（行為不變，只沿用或在真實頁面驗收）：`frontend-routing`（沒有新路由，任務詳情的瀏覽器標題與正式建置清單不變；ui-design §頁面與路由）、`page-url-params`（`section` 寫入沿用「保留不認識的參數」）、`permission-authorization`（附加條件的規則本來就涵蓋任務狀態，本次只是第一個實作者）、`task-creation`、`task-label-config`（拆出的共用檢查與受控元件不改新增任務的行為）、`task-list`（`TASK_NOT_DRAFT` 的通知字面取自前端語言檔，不受訊息改寫影響）。

## Impact

- **後端**：`backend/app/modules/task/` 的 `router.py` 拆成 `router/` 套件並加 `settings.py`；新增 `service/settings.py`、`service/settings_update.py`、`service/conditions.py`、`repository/settings.py`、`schemas/settings.py`、`task_settings_rules.py`；修改 `task_create_rules.py`（拆出三個公開檢查）、`service/task_create_payload.py`（`build_config_payload`）、`errors.py`（四個新碼）；`app/main.py` 的 `task` tag 說明；`app/i18n/{zh-TW,en}/messages.json`；`backend/pyproject.toml` 的 independence 契約加一條 `task.service.settings -> account.service`；`backend/openapi.json` 新增五個操作。不改 `app/core/`、資料表與 ER。
- **前端**：`features/task-management/task-detail/settings/`（新）、`task-detail-view.tsx`、`use-task-detail-params.ts`、`pages/task-management-task-detail/use-task-detail-unsaved.ts`（新）、`features/task-management/task-new/` 中拆出受控版本的元件、Orval 產物、`taskDetail` 語言檔；`frontend/nginx.conf` 三條寫入路徑的 body 上限放寬到 3 MiB（api-contract C3）。
- **E2E**：`e2e/task-management/` 新增設定分頁旅程；非草稿狀態的任務在 #768 之前以測試資料產生。
- **常駐文件**：`backend-modules.mdx`（system-design §常駐文件異動）、`error-codes.mdx`、`endpoint-authorization.mdx`（api-contract §常駐文件異動）由實作角色依程式校正；`frontend-routes.mdx` 已在規劃時寫入，實作後依程式校正（ui-design §常駐文件異動）。字典與 ER 不動。`docs/specs/03-task-management/index.mdx` 的實作進度欄由 `ops` 於歸檔時更新。
- **權限與答案隔離**：不超出 PRD §權限矩陣「03 任務詳情」（專案負責人 `R/E`、審核員 `R`、標記員 `—`）；五個端點都不讀資料集或標記結果，`task` 模組沒有答案欄位；標記預覽與清單標題不取用途是輸出的欄位；錯誤不回送使用者送來的值或檔名；網址只承載 `tab`、`section` 座標（Hard Rule 6）。輸出類型摘要、範本按鈕、紅星與預設片段全部依設定宣告產生，不為特定輸出類型寫特例（Hard Rule 5）。
- **並行**：本次不動 `backend/app/core/`、`frontend/src/app/`、`frontend/src/components/`、`frontend/src/lib/`；任務詳情的路由宣告在 `frontend/src/app/router.tsx` 已是 `reportsUnsaved: true`，改為真的回報只用工作頁籤既有的登記機制（`reportUnsaved`、`registerUnsavedConfirm`），不改 `features/app-shell/`（ui-design §頁面與路由、§元件樹）；design 要再確認實作時不必碰共用層，否則本單不能與其他產品單同一波平行（`AGENTS.md` Dispatch）。
- **相依**：沿用 #763（`task-detail`、`task-overview`）、#759–#762（`task-creation`、`task-label-config`）、#1019 的任務層授權、`workspace-tabs`、`page-url-params`；被 #766（直接沿用外框與條件）、#768、#770 依賴。

### 驗收範圍

- 規格 03-03 §驗收標準 S78–S115、S146、S147、S149、S152–S157，共 47 條（≤ 75，issue #764）。
- 從 #763 移交：03-03-S49（moved，整條本單驗）、03-03-S53（partial，本單驗設定分頁整體對審核員唯讀）。
- 規格 07-02-S85「任務詳情的設定編輯算未儲存」：不在 47 條內，依主 session 傾向在本單實作並驗收（ui-design U19；system-analysis 待決 12）。

### 部分驗收與移交（傾向，待 clarification 定案）

**moved** 是本單一點都驗不到、整條交給接手的子卡；**partial** 是本單驗一部分，其餘的 Then 交給接手的子卡。

| 接手 | moved                  | partial                                                                                           | 依據                                                               |
| :--- | :--------------------- | :------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------- |
| #737 | S95、S96、S114、S154   | S92（資料集那一半）、S93（合計筆數那一半）、S115（以真實資料比對那一半）；S98、S99 見待決問題 P-1 | #762 clarification Q1；system-analysis 待決 1、2；ui-design U2、U5 |
| #766 | S157（見待決問題 P-2） | S85（三個區塊的內容）、S91（抽樣設定那一例）、S156（標記說明的「編輯」可用）                      | system-analysis 待決 10；ui-design U1；system-design §關鍵情境     |
| #770 | —                      | S155（標記結果與匯出那一半；本單驗儲存後只有三組選擇）                                            | system-analysis 待決 11                                            |

### 不做的事

- 「標記說明」「抽樣設定」「審核設定」三個區塊的內容與編輯、被重設值的標示（畫面 5）、資料隔離的異動紀錄（#766）；本次只畫它們的導覽項、標題列、「編輯」入口狀態與一句暫時說明。
- 資料集的匯入、受保護欄位分類、定版、任務綁定資料集版本、換資料集、檔案清單與以真實資料畫的標記預覽、對話串偵測（#737）。
- 成員管理（#766）、推進與任務狀態轉換（#768）、標記結果與匯出（#770）、工時紀錄（#771）。
- 設定分頁的資料列來源與清單標題不顯示、不可改（ui-design U3；api-contract C7）。
- 修改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`；原型同步屬 #1093。

### 引用的需求來源

- `docs/specs/00-prd.mdx` §權限矩陣「03 任務詳情」列、§跨模組流程「任務從建立到匯出」起點與 A1、§共用狀態機、§模組依賴「03 任務管理｜任務設定、成員指派」
- 規格 03-03 §調整任務設定 › 設定分頁的區塊導覽與編輯 第 1–24 條（含 §誰能編輯、什麼時候能編輯 表）、› 基本資料 第 1–13 條、› 標記設定 第 1–30 條；§誰進得來、誰看得到哪些分頁 第 3、5、6 條；§網址與畫面狀態同步 第 5、6 條與補充；§載入中、空的與載入失敗 第 1、4、5 條；§資料欄位（資料集、任務類型、對話串欄位對應、標記設定檔檔名）；§卡控機制「審核員要編輯設定分頁」至「設定分頁要異動成員」、「標記預覽或清單標題摘要要取用輸出欄位」各列；§邊界情況（system-analysis §需求依據 所列九項）；§已確認決議 Q5、Q9、Q11、Q19、Q20、Q21、Q22、Q26、Q63–Q71
- 規格 03-02 §填基本資料（任務名稱、上傳資料集、資料列來源、欄位預覽與欄位的用途、自動猜測輸入欄位、清單標題、對話串欄位、選這個任務要產出什麼、什麼時候才能離開第一步）、§設定標記方式（版面、每一種輸出類型的設定欄位、項目對名稱、設定檔工具）、§離開這一頁與重新整理 第 1–8 條、§已確認決議 Q8、Q11、Q12、Q30
- 規格 07-02 §未儲存保護 第 4–6 條、§已確認決議 Q22、Scenario 07-02-S85
- 規格 05-03 頁首警示、§匯入到定版、§版本（換資料集的交界）
- `docs/specs/glossary.mdx`：任務設定、輸出類型、專案負責人、審核員、資料隔離
- issue #764 本文「從 #763 移交的驗收」、Ready gate 對照紀錄（維護者 2026-12-16，題 5–8、預設 8–12、預設 20、落差表 22 條）、「缺的畫面已核准」（畫面 4 儲存前的影響確認）、「最後一個條件已成立」（2026-12-17，交給 clarification 定字面的 11 項）
- `openspec/changes/archive/2026-12-16-task-new-create/clarification.md` Q1、Q2、Q10、Q12；`openspec/changes/archive/2026-12-17-task-detail-overview/clarification.md` Q3、Q4、Q17、Q18 與 design D12
- `AGENTS.md` Hard Rule 5、6，Size gate「Shared infrastructure first」；`security-agent-rules.mdx` S3

## 待決問題

本 proposal 依主 session 的傾向撰寫；下列全部交給 clarification，不在此定案。

- **system-analysis 待決 1–25**：資料集怎麼換（1）、合計筆數（2）、改類型後標記設定（3）、重設哪些值（4）、資料列來源與清單標題（5）、格被關掉的專案負責人（6）、選項來源（7）、第 4 步條件是否先開共用單（8）、過時的儲存（9）、#766 區塊的驗法（10）、S155 移交（11）、07-02-S85 歸屬（12）、最近更新時間（13）、規格 03-03 補「調整任務設定」業務流程（14，需走 `spec-writing`），以及 15–25 的十一項字面。
- **system-design SD-1、SD-3、SD-4、SD-5、SD-8** 待確認；**api-contract C1–C7** 待維護者確認；**ui-design W1–W17** 待裁定。
- **P-1（本 proposal 發現的不一致）**：主 session 的傾向把 S98、S99 列入 #737 移交，但 ui-design（版面表「對話串任務（T013）」列、W4、U4）與 api-contract §驗收標準與端點都以存著的對話串對應驗 S98、S99。建議：S98 本單完整驗收；S99 本單驗「沒存過對應時不出現確認區」，「資料裡也偵測不到對話串」那一半 partial 移交 #737。需 clarification 擇一，specs 與 ledger 依結果寫。
- **P-2**：ui-design U1 把 S156、S157 都寫成 partial 移交 #766；但 S157 的 Given 是「已進入標記說明編輯狀態」，本單不提供標記說明的編輯，沒有可驗的一半。建議 S157 改為 moved 移交 #766；需 clarification 確認。
- **P-3**：本單接手驗收 07-02-S85，`scenario-ledger.json` 目前沒有它的列；若 clarification 確認由本單驗，tasks 要加上 ledger 的登記。
