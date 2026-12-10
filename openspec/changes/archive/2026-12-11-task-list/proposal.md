# Proposal

## Why

規格 03-01 任務列表已定案：§已確認決議 Q1～Q35 都已裁定（Q34、Q35 由 PR #1020 回寫），§待釐清 沒有未決項。#1019 已落地任務的三張表與任務層授權，但平台還沒有讀任務的端點，也沒有任務列表頁。側欄「任務管理」、專案負責人的「例外處置」、儀表板卡 A、資料集分析被擋下時的落點都指向 `/task-management/task-list`；這個路徑沒有註冊，現在經「其他路徑」回到儀表板。

後續工作都在等這一頁：

- #759（03-02 新增任務）直接被本單阻擋。
- #763（03-03 任務詳情）與 #733（儀表板任務區塊）要接上這一頁：#763 把看不了詳情的人退回列表，由列表顯示提示；#733 沿用本單定下的網址查詢條件。
- #722、#720、#725、#852、#721 把需要「第二種真實頁面」的驗收移交到本單（system-analysis §移交驗收盤點）。

## What Changes

範圍是規格 03-01 全頁：驗收標準 77 列（`03-01-S01`～`S78`，`S31` 已刪）。其中 `S77`、`S78` 是 Q2 的規格回寫（PR #1020，已合併）新增的，超過 Size gate 的 75 列門檻；D26 裁定不拆單，本單 2026-12-09 以 75 列認領，Size gate 在移到 Ready 與新認領之前檢查，重入不重數。另加五張單移交到本單的驗收；那些屬於其他規格頁，不計入（system-analysis §範圍）。proposal 原列的待定項已由 clarification 全數定案，對照見 §clarification 的決議。

- **前置：任務層授權與三張任務表已由 #1019 落地**（clarification Q3、D24、D27；`AGENTS.md` §Size gate 的 Shared infrastructure first）
  - #1019 已由 PR #1029 合併，change 歸檔於 `openspec/changes/archive/2026-12-10-task-layer-authz/`。
  - `task`（第一批九欄）、`task_config_version`、`task_membership` 三張表以 Alembic revision `c5917723a094` 落地，model 在 `backend/app/modules/task/models/`（D24）。本單沿用，不建任何資料表。
  - 任務層判定在 `backend/app/core/authz.py`：`Authorizer.task_cells(key, db)` 一次讀出三個任務角色在某個任務層鍵的格，回 `TaskCells`；`TaskCells.allows(roles)` 與授權第 3 步用同一個判格函式，含 PRD 上限的交集。
  - 生效中的任務角色由同模組的 `TaskRoleReader`（`backend/app/modules/task/service/memberships.py`）讀：`active_roles` 讀一個任務，`active_roles_by_task` 一次讀至多 `MAX_TASK_IDS`（100）個任務。有效成員的 SQL 條件只在 `repository.py` 的 `active_membership(user_id)`：`membership_status = 'active'`，而且任務未封存。
  - 本單只呼叫上面這些，不改 `backend/app/core/`。
- **後端 `task` 模組**（system-design §元件清單、§資料模型異動）
  - #1019 已建好 `backend/app/modules/task/` 的 `router.py`（只有模組說明）、`schemas.py`（只有模組說明）、`repository.py`（`TaskMembershipRepository`、`active_membership`）、`statuses.py`（`TaskStatus`、`TASK_STATUSES`）、`service/memberships.py` 與三個 model。本單在這些檔案裡加內容：Router 的四個端點、`TaskRepository`、回應 schema、狀態與標記階段的名稱；另加新檔 `service/listing.py`、`service/archiving.py`、`service/search.py`、`errors.py`、`output_types.py` 與資料檔 `output_types.json`（D2）。它不 import 任何其他業務模組。
  - 本單不建資料表，也沒有 Alembic revision（D24）。輸出類型存在 `task_config_version` 的設定內容裡，列表只讀它的 `outputs`。
  - 標記階段在 `task_run` 落地前由狀態推出；草稿任務沒有階段，畫面顯示「未建立清單」（D1）。
  - 沒有正式的建立任務入口，驗收資料只靠測試專用的種子。單元與整合測試沿用 #1019 的 `backend/tests/factories/tasks.py`，補上輸出類型等列表需要的參數，不另寫一份；e2e 新增 `e2e/shared/task_db.py`。種子不放進 `app/`，也不隨 migration 寫入（system-design §資料模型異動）。
- **四個新端點**（api-contract §端點總覽；tag `task`）
  - `listTasks`（`GET /api/v1/tasks`）：
    - 範圍只由登入者決定：平台成員只看自己有效參與的任務，成員資格被停用或移除都不算（D4）；系統管理員看全部；兩者都不含已封存。
    - 關鍵字逐欄比對任務名稱（任務只有一個名稱，Q1），以及狀態、標記階段、輸出類型三種欄位目前語言的顯示文字（含「未建立清單」／`No List Yet`）與內部的值（D15）。比對的語言取自 `Accept-Language`，回應帶 `Vary: Accept-Language` 與 `no-store`（D16）。
    - 三個篩選；以 `limit`、`offset` 分頁，點頁碼時由前端換算 `offset`（D14）；依 `updatedAt` 由新到舊排序。
    - 每列帶呼叫者自己的 `canDelete`、`canViewDetail`。`canViewDetail` 同時看他在該任務的有效任務角色，以及那個角色的「檢視任務詳情」（`task.detail.view`）那一格（Q3）：一頁只呼叫一次 `TaskRoleReader.active_roles_by_task` 與一次 `Authorizer.task_cells`，逐列以 `TaskCells.allows` 判定；`limit` 上限 100 等於 `MAX_TASK_IDS`（system-design T9）。讀成員身分或矩陣失敗時整個列表回錯誤，不回 `canViewDetail` 全為 `false` 的列表。
  - `getTaskListAccess`（`GET /api/v1/task-list-access`）：回 `canCreateTask`；「建立新任務」那一格關掉時是 `false`，不是拒絕。它獨立於列表，所以列表載入失敗時「新增任務」照實顯示。
  - `getTaskOutputTypeCatalog`（`GET /api/v1/task-output-type-catalog`）：回輸出類型的 `key`、依語言的 `name` 與標籤分組 `group`，名單來自後端設定檔（D2）。
  - `deleteTask`（`DELETE /api/v1/tasks/{taskId}`，D17）：
    - 把草稿任務移到封存並記下封存的人與時間，成功回 `204`；不寫稽核紀錄（D10）。
    - 通過「檢視任務列表」那一格之後依序判定：`taskId` 不是 UUID 回 `422`（P6）→ 任務不存在、已封存，或呼叫者不是系統管理員、在該任務也沒有任何有效角色，回 `404 NOT_FOUND`（D13）→ 不是系統管理員也不是有效專案負責人，回 `403 TASK_DELETE_FORBIDDEN` → 不是草稿，回 `409 TASK_NOT_DRAFT`。
    - 不看「刪除草稿任務」（`task.delete`）那一格，那個鍵仍待啟用（D3）。
  - 四個端點都要「檢視任務列表」（`task.list.view`）那一格開著，每個請求重新判定。新增兩個錯誤碼：`TASK_DELETE_FORBIDDEN`（`403`）、`TASK_NOT_DRAFT`（`409`）。
- **前端任務列表頁**（ui-design §頁面與路由、§元件樹、§畫面狀態）
  - 路由 `/task-management/task-list`。頁面放 `frontend/src/pages/task-management-task-list/`，業務元件與 hooks 放 `frontend/src/features/task-management/task-list/`。
  - 畫面由上而下：頁首、工具列（三個篩選、清除篩選、搜尋、新增任務）、六欄表格與輸出類型標籤、分頁列；另有刪除確認視窗。更新時間中英文都是 `YYYY-MM-DD`（D9）。
  - 表格內有四種狀態：骨架、尚無任務、找不到符合條件、載入失敗。輸出類型名單讀不到時，整區當成列表載入失敗，「重試」一併重讀名單（D21）。
  - 刪除被擋下時比照刪除失敗：關閉視窗、顯示通知、重讀列表（D19）。`deleteTask` 回 `404` 一律顯示錯誤通知「無權限刪除任務」，關閉視窗並重讀列表（D13、D20）。被擋下的通知文字由前端語言檔依 `code` 對應，不顯示後端 `message`（D29）。通知出現在右下角。
  - 三個讀取沿用全站預設：視窗回焦與恢復連線都不重讀（`frontend/src/app/query-client.ts`，#1012 已合併），本頁不逐一覆寫（clarification P7）。
  - 網址記六個查詢條件：`keyword`、`output_type`、`run_stage`、`status`、`limit`、`page`（D8），由前端換算成 API 參數。
- **共用層異動**（ui-design §共用層異動；system-design T8）
  - `frontend/src/features/app-shell/blocked-notice-state.ts` 與 `frontend/src/lib/i18n/locales/{zh-TW,en}/appShell.json` 加第四種擋下說明 `taskListView`：「無權限檢視任務列表」。
  - `frontend/src/lib/route-paths.ts` 加新增任務的位址與前往任務詳情的連結產生函式。
  - `useLockedSubmit` 從 `frontend/src/features/admin/user-management/dialog-lock.ts` 搬到 `frontend/src/lib/use-locked-submit.ts`；使用者管理改 import 新位置，行為不變。
  - `frontend/src/components/ui/empty.tsx` 加「表格儲存格」尺寸。
  - 「正式標記」徽章的紫色走對照層：`frontend/src/styles/theme.css` 加 `--official-run`、`--official-run-bg`、`--official-run-border`，分別指向 `--color-accent`、`--color-accent-bg`、`--color-accent-border`；`frontend/src/components/ui/badge.tsx` 加 `official` 變體；feature 不直接讀 `tokens.css`（D18）。
  - `frontend/src/app/router.tsx` 註冊路由與頁籤宣告，用現行的 React Router v6；升級到 v7 的 #881 已暫緩，不擋本單。
  - 後端 `backend/app/main.py` 掛載 `task` router；`OPENAPI_TAGS` 在 `dashboard` 與 `admin` 之間加 `task`。#1019 沒有端點，模組掛載與 tag 由本單加（system-design T8）。
  - `backend/app/core/` 本單不改：任務層授權與三張表都已由 #1019 落地，本單只呼叫（Q3、D24）。
- **工作頁籤與兩格被關掉時**（ui-design §工作頁籤的行為；規格 03-01 Q27、Q32、Q33）
  - 任務列表宣告成頁籤種類 `taskList`：沒有小標籤，不回報未儲存。同一性是完整檢視狀態，頁籤內改條件撞到另一個已開的任務列表頁籤就切過去；搜尋停頓 300 毫秒才寫網址（D5）。
  - 「檢視任務列表」被關掉時，這次到達才新開的頁籤被移除，以取代的方式回到儀表板，頁首下方顯示一次「無權限檢視任務列表」。
  - 只開著帶條件的任務列表頁籤時點側欄「任務管理」，結果相同：側欄的目標不帶條件，算沒開著，新開的頁籤被移除並帶回儀表板；帶條件的頁籤不動，切回時才顯示無權限畫面（Q2）。
  - 資料集分析被擋下而落在任務列表、這一格又被關掉時，儀表板只顯示「無權限檢視任務列表」（D6）。
  - 已經開著的頁籤不關閉，內容區換成「無法開啟任務列表」的無權限畫面；和資料集分析的說明同時成立時，無權限畫面優先（D22）。
  - 停在頁籤上繼續搜尋、篩選、換頁、重試或送出刪除，一律擋下，內容區換成同一個無權限畫面。
  - 「建立新任務」被關掉時，整頁不顯示「新增任務」，空狀態的說明只留第一句。
- **移交驗收**（system-analysis §移交驗收盤點；#730 本文與留言）
  - #722：卡 A 實際到達任務列表（dashboard-shell clarification Q3）。
  - #720：`07-01-S19`，含 sidebar-nav clarification Q4 的「回任務列表」；`07-01-S28`、`S58`。
  - #725：`07-02-S01`、`S03`、`S04`、`S05`、`S19`、`S20`、`S26`、`S28`、`S29`、`S80`、`S82`；`S65` 的任務列表那一項；`03-01-S69`。
  - #852：`scenario-ledger.json` 指向 #730 的 22 筆，包括 07-02 的 19 筆與 `07-01-S60`～`S62`。
  - #721：`07-03-S10` 的列表端那一半。
  - 驗不完整的部分見 §範圍外。
- **沒有 BREAKING**
  - 四個端點都是新增；既有端點的請求、回應與錯誤碼不變（api-contract 開頭）。
  - 資料庫：本單不建也不改資料表，三張表由 #1019 新增（D24）。
  - 共用層只增加；既有頁面的行為不變。

## Capabilities

### New Capabilities

- `task-list`：任務列表頁與它的四個端點。來源：規格 03-01 全頁，以 PR #1020 回寫後的版本為準（Q34、Q35、`03-01-S77`、`S78`；77 列不拆單，D26）。
  - 進入與範圍：誰進得來、看得到哪些任務；「檢視任務列表」那一格當下判定；網址參數不改範圍；已封存與成員資格失效的任務不出現。
  - 任務列：六欄、輸出類型標籤、更新時間只顯示到日。
  - 查詢：搜尋、三個篩選、清除、排序、分頁與網址條件；三種分類欄位各有一個「用內部的值搜尋仍會命中」的正向 Scenario（D15；clarification §交給後續產出）。
  - 前往：前往任務詳情與新增任務的列表端；看不了詳情就停在列表，判定含任務角色與「檢視任務詳情」那一格（Q3）。
  - 刪除草稿任務：確認視窗、移到封存、擋下與失敗的提示、送出中鎖住。
  - 畫面狀態：骨架、空狀態、載入失敗；「新增任務」的可見性。
  - 權限被關掉：兩格被關掉時的進入、切回與停留，含只開著帶條件的頁籤時點側欄（Q2），以及被帶回儀表板時那一句「無權限檢視任務列表」。比照 `account-profile`，這一句寫在頁面自己的 capability。
  - 其他：通知的位置與秒數、語言切換、各種寬度。
  - 端點：四個端點的契約、授權順序與答案隔離，含以標記員身分呼叫 `listTasks` 取不到任何答案或測試集欄位的負向 Scenario。

### Modified Capabilities

- `app-shell-sidebar`：三項都是 #720 移交。
  - 新增：沒有任務角色時從側欄點「資料集分析」被擋下，落在任務列表；說明出現在頁首下方、工具列之上，只出現一次（`07-01-S19`；sidebar-nav clarification Q4）。
  - 「側欄的語言切換讓整頁一起換」加 `07-01-S28`「換頁後語言保持」。
  - 「桌機可以收合側欄並記住」加 `07-01-S58`「換頁後收合狀態保持」。
- `dashboard`：「行動入口卡的按鈕連到各模組入口頁且不經側欄擋下」補上卡 A 實際到達任務列表（#722 移交，dashboard-shell clarification Q3）；來源註記改成只剩卡 B、C 的到達仍在移交。
- `frontend-routing`：
  - 「每頁設定瀏覽器標題」加任務列表：「Label Suite — 任務列表」／`Label Suite — Task List`（規格 03-01 §頁面的內容 第 1 條、Q31）。
  - 「正式建置含登入相關頁面且不含開發頁與測試替身」加任務列表。
  - 兩條原本就有的缺漏一併補齊（D23）：標題清單缺使用者管理、角色設定；正式建置清單缺個人設定、使用者管理、角色設定。
- `frontend-i18n`：「介面文字只取自語言檔」
  - 語言檔分組加 `taskList`，並補齊原本缺的 `admin`、`profile`（D23）。
  - 寫明例外：輸出類型的顯示名稱由後端名單依請求語言提供，不在語言檔（Hard Rule 5；clarification P4）。
- `frontend-i18n`：「後端回的訊息原樣顯示」：寫明例外，任務列表刪除被擋下的三種通知（`NOT_FOUND`、`TASK_DELETE_FORBIDDEN`、`TASK_NOT_DRAFT`）只顯示語言檔的句子，不顯示後端 `message`，比照帳號頁的前例（D29）。
- `component-gallery`：Badge 多一個 `official` variant（「正式標記」的紫色，D18），`Empty` 多一個「表格儲存格」尺寸；展示頁的樣本與完整性檢查跟著加（ui-design §常駐文件異動）。
- `design-token-mapping`：「元件只用語意變數且對照層不寫色值」的已核可對照，加上 `--official-run` ← `--color-accent`、`--official-run-bg` ← `--color-accent-bg`、`--official-run-border` ← `--color-accent-border`（D18）。
- `api-schema-export`：「頂層分組依規格章節排序且健康檢查放最後」的 Scenario 目前只列 `account`、`health`，改成 `account`、`dashboard`、`task`、`admin`、`health`（D23）；requirement 本文已含 `task`，不改。

不列為修改的既有 capability：

- `workspace-tabs`：不修改。
  - 任務列表的頁名、沒有小標籤、「其餘頁面看完整的檢視狀態」、「只移除這次到達才新開的頁籤」都已寫在主規格；Q2、D5 都照 07-02 的同一性，不改這些條文。
  - 移交的 Scenario 也都已在主規格；本單只補真實頁面的驗證，並更新 ledger（`07-02-S69` 全驗，`07-02-S25` 部分驗證，D11）。
  - 主規格裡假設任務名稱分中、英兩種的條文，在 PR #1020 改了 07-02 之後與規格不一致；任務列表的頁籤不顯示任務名稱，依 D28 交給第一張在頁籤顯示任務名稱的 #763，本單不改工作頁籤的保存格式。
- `denied-and-not-found-screens`：它只規定共用畫面的組成。「無法開啟任務列表」的字面與「回儀表板」的去處寫在 `task-list`（比照 profile-permission-narrowing）。`07-03-S10` 的列表端由 `task-list` 承接，「從新增任務被帶回」那一半移交 #759（D7）。
- `permission-authorization`、`role-permission-matrix`、`role-settings`：本單讀平台層已啟用的「檢視任務列表」「建立新任務」兩格，並經 #1019 的 `Authorizer.task_cells` 讀「檢視任務詳情」那一格；「回報某個帳號在一批任務的任務層格開關」等條文已隨 #1019 進主規格，本單不改。`task.delete` 維持待啟用（D3），三者的「待啟用的鍵」條文都不改。
- `database-migration`：本單不建資料表（D24）；三張表在兩種資料庫上可升可降的條文隨 #1019。
- `audit-log`：封存不寫稽核（D10）。
- `date-time-display`：「更新時間只到日」、中英文都用 `YYYY-MM-DD`（D9）是這一頁的規則，寫在 `task-list`；換算到裝置時區沿用既有條文。
- `response-localization`：`Content-Language` 只標外層 `message` 的語言；`listTasks` 與輸出類型名單隨 `Accept-Language` 改變的是 `data`（D16），不動這個 capability 的條文。
- `backend-code-boundaries`：`task` 模組由既有的「每個模組都受分層檢查」涵蓋，沒有新的跨模組 import 或豁免。
- `user-management`：`useLockedSubmit` 換位置，行為不變。

## Impact

- **後端**
  - `backend/app/modules/task/`：在 #1019 建的 `router.py`、`schemas.py`、`repository.py`、`statuses.py` 裡加內容；新增 `service/listing.py`、`service/archiving.py`、`service/search.py`、`errors.py`、`output_types.py`、`output_types.json`。三張表的 model 沿用 #1019。
  - `backend/app/main.py`：掛載與 `OPENAPI_TAGS`。
  - 測試：擴充 #1019 的種子 `backend/tests/factories/tasks.py`；`backend/tests/unit/test_openapi_tags.py` 要更新。
  - 生效角色沿用同模組的 `TaskRoleReader`，直接建構使用，不經 `app.state.task_membership_reader`（那是授權第 2 步用的，本單沒有任務範圍的端點，system-design T6）；任務層格的判定沿用 `Authorizer.task_cells`。`backend/app/core/` 本單不改。
- **前端**
  - `frontend/src/pages/task-management-task-list/`、`frontend/src/features/task-management/task-list/`（新）。
  - 共用層：見 §What Changes。
  - `frontend/src/api/generated/` 重新產生；元件展示頁跟著改。
  - 三個讀取沿用 #1012 合併的全站讀取預設，不逐一關掉視窗回焦與恢復連線的重讀。
  - 新路由用現行的 React Router v6（#881 暫緩）。
- **API**
  - 四個新端點、兩個新錯誤碼。
  - `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與前端產生的 client 同步。
- **資料與 migration**
  - 本單沒有 migration：`task`、`task_config_version`、`task_membership` 由 #1019 建立（D24）。
  - 列表查詢在 SQLite 與 PostgreSQL 的差異由雙資料庫整合測試驗證：JSON 取值（system-design T2），以及 `lower()` 對非 ASCII 大小寫的差異（T4）。
- **權限**：沒有超出 PRD §權限矩陣的「03 任務列表」「03 新增任務」「03 任務詳情」「03 刪除草稿任務」，以及表下方的「矩陣之外的平台硬邊界」（system-design §權限檢查點）。「03 任務詳情」只用在每列的 `canViewDetail`（Q3）。
- **任務設定驅動（Hard Rule 5，clarification 第 9 面向）**
  - 輸出類型的名單、順序與名稱只來自後端設定檔（D2）；程式與前端都不寫死八種，也沒有依任務類型的分支。
  - 頁籤只靠路由宣告。
- **測試集答案（Hard Rule 6，clarification 第 10 面向）**
  - 四個端點的回應都只列允許的欄位：列表只有任務本身的資訊與呼叫者自己的兩個權限布林；另外兩個讀取只回一個權限布林或輸出類型名單；刪除沒有 body。
  - 不含標記結果、標準答案或測試集辨識資訊，也不讀 `dataset_item_private`；本單讀到的任務表都沒有存答案（api-contract §listTasks 的「測試集答案隔離」）。
  - specs 以標記員身分呼叫 `listTasks` 的負向 Scenario 驗證。
- **介面文字的來源（clarification P4）**
  - 輸出類型的名稱只有後端名單一份，經 `getTaskOutputTypeCatalog` 依請求語言提供，前端不放語言檔。這是 `frontend-i18n`「介面文字只取自語言檔」的例外，寫進那一條的 delta。
  - 狀態與標記階段的文字有兩份：前端語言檔供畫面顯示，後端 `statuses.py` 供關鍵字比對。tasks 加一個測試，比對兩份與規格 03-01 Q31 的對照表。
  - 刪除被擋下的三種通知由前端語言檔依 `code` 對應，不顯示後端 `message`（D29）；寫進 `frontend-i18n`「後端回的訊息原樣顯示」的 delta。
- **常駐文件**
  - 本分支在規劃階段已改：`docs/diagrams/architecture/backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json`。
  - 任務組三張表、任務層授權與成員身分讀取的現況已由 #1019 寫進常駐文件並加上落地標記；合併 `main` 時以 #1019 的內容為準。本單在其後只加任務列表的部分，摘要見 system-design §常駐文件異動、§資料模型異動 與 api-contract §常駐文件異動。
  - 實作後由寫那段程式的角色依程式校正，不另拆 `[@technical-writer]` 的 task。
- **驗收追溯**
  - `scenario-ledger.json` 指向 #730 的 22 筆依驗收結果更新；移出本次的 8 筆已在 clarification 寫入，指向 #763、#759。
  - 其他移交只寫在 issue 與歸檔，由 acceptance-verifier 補進覆蓋表與 ledger。
  - 歸檔時 `ops` 在 #763、#759 加入移交驗收清單；#763 的清單寫明被退回時用的一次性 router state `taskDetailDenied`（D7）。
  - 歸檔時更新三個模組索引的實作進度：`docs/specs/03-task-management/index.mdx`（第一次加「實作進度」欄）、`docs/specs/07-shared/index.mdx`、`docs/specs/02-dashboard/index.mdx`。
- **依賴與排程**
  - #1019（blocked-by，已關閉）：任務層授權與 `task`、`task_config_version`、`task_membership` 三張表，PR #1029 已合併（feff3765），本分支已併入 `main`。本單的 blocked-by 全部關閉，可以開始實作。
  - #881（React Router 升到 v7）：維護者 2026-12-10 決定暫緩，已移除它對本單的 blocked-by。本單的新路由用現行的 v6 寫，升級由 #881 之後自己處理。
  - 規格回寫：PR #1020（Refs #730）已合併（bd4315ee），依 Q1、Q2、D12 改了 03-01、07-02 與術語表；本單的 specs 與驗收以回寫後的版本為準。
  - #1012（PR #1023）已合併：全站讀取預設不在視窗回焦與恢復連線時重讀，本頁沿用。
  - 並行：本單會改共用層（`frontend/src/features/app-shell/`、`frontend/src/lib/`、`frontend/src/components/ui/`、`frontend/src/app/`、`frontend/src/styles/`），依 `AGENTS.md` Dispatch，執行期間不和其他產品單並行。
- **效能**：關鍵字的 `LIKE '%x%'` 用不到索引，總筆數另要一次 `count`，`OFFSET` 越大越慢。目前的規模可以接受，出現實際瓶頸再另開 issue（system-design T3）。

## 範圍外

- 規格 03-02 新增任務、03-03 任務詳情兩頁本身（#759 起、#763 起）。本單只做前往它們的連結，以及被它們帶回時列表這一端的行為。
- 任務層授權本身（任務成員身分的讀取、任務層權限格的判定）與 `task`、`task_config_version`、`task_membership` 三張表：#1019（Q3、D24）。
- 只能驗到列表端的驗收，依 D7、D11 移交（clarification §移出本次的驗收標準；ledger 已寫入）：
  - 規格 03-01：`S50`、`S51`、`S67` 到達任務詳情的那一半，`S53` 從詳情被退回的觸發，`S64` 全部，移交 #763；`S54` 到達新增任務，移交 #759。
  - `07-03-S10`「從新增任務被帶回」那一半，移交 #759。
  - 規格 07-02：`S25` 的子分頁歷史，移交 #763；`S27` 屬任務詳情；`S65` 其餘八種頁面由各自的單補。
  - 從新增任務被帶回時的「無權限建立任務」，由 03-02 顯示與驗收（規格 03-01 Q30）。
- 儀表板的任務區塊與「查看全部」「等待 IAA 確認」入口（#733）。本單只收下它們帶來的查詢條件。
- 這一版不做的，以及交給後續 change 的：
  - 任務復原的畫面（規格 03-01 Q7：這一版沒有）。
  - 成員管理與成員資格何時失效（規格 03-03，#766 起）。
  - 側欄與儀表板的任務角色來源換成真實讀取（D1；由 #766 接上）。
  - 字典裡 `task` 其餘欄位與任務組的其他表（`task_run`、`dataset_version` 等），由 03-02、03-03 的 change 補。
- 不改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。Q1、Q2 與 D12 的規格回寫已由獨立的 PR #1020 完成（見 §Impact 的「依賴與排程」）。
- 工作頁籤主規格裡任務名稱分中、英兩種的條文（D28，交給 #763）。

## 需求來源

- `docs/specs/00-prd.mdx`：§權限矩陣（依系統角色的「03 任務列表」「03 新增任務」、依任務角色的「03 任務詳情」「03 刪除草稿任務」、表下方的「矩陣之外的平台硬邊界」）、§共用狀態機、§模組依賴
- 規格 03-01 全頁：
  - §使用角色、§業務流程（四段）
  - §規格：頁面的內容、誰看得到哪些任務、任務列的欄位、搜尋、輸出類型篩選、標記階段篩選、狀態篩選、清除篩選、排序與分頁、查詢條件保留在網址、點任務進入任務詳情、新增任務、刪除任務、空狀態與載入失敗、語言切換、不同螢幕寬度的呈現、資料欄位
  - §卡控機制、§邊界情況、§驗收標準 `03-01-S01`～`S78`（77 列，`S31` 已刪）、§已確認決議 Q1～Q35
  - PR #1020（Refs #730，已合併，bd4315ee）的回寫：§搜尋 補充條、§誰看得到哪些任務 第 7 條、`03-01-S04`、`S05`、`S48`，新增 `03-01-S77`、`S78` 與 §已確認決議 Q34、Q35
- 規格 03-02 §業務流程（起點是任務列表的「新增任務」）、§卡控機制
- 規格 03-03 §誰進得來、誰看得到哪些分頁 第 1、4、5 條、§共用任務標頭 第 8 條、§載入中、空的與載入失敗 第 3 條、§移除與停用的後果
- 規格 02-01 §這一頁顯示哪一種版面 第 6 條、§還沒有任務角色的人看到什麼 第 3、7、8、9 條、§「查看全部」去哪裡、看得到誰的任務；`02-01-S20`
- 規格 07-01 §導覽項目與可見性、§目前位置、§進入模組的條件 第 3、4、5 條、§語言切換、§側欄收合；`07-01-S15`、`S19`、`S28`、`S58`、`S60`～`S62`
- 規格 07-02 §開啟頁籤與去重（含同一性規則）、§切換頁籤與狀態還原、§權限或資料失效、§頁籤的標題、§關閉與重開、§頁籤總覽選單、§快捷鍵、§已確認決議 Q9；移交到本單的各列驗收標準；PR #1020 改了 §頁籤的標題、§邊界情況「任務名稱查不到」與 `07-02-S64` 的任務名稱（D28）
- 規格 07-03 §無權限的畫面、§找不到的畫面、§返回操作的去處 第 1～3 條；`07-03-S10`
- 規格 06-02 §權限鍵與它們對應的 PRD 格（「檢視任務詳情」對到「03 任務詳情」的 `R`）、§預設矩陣：每一格的初始值、§五個已登錄、待啟用的鍵 第 3、4、9 條、§一人多任務角色：聯集與作用角色、§已確認決議 Q8、Q11、Q25、Q37
- 規格 01-04 §權限設定收窄這一頁時（同類先例）
- `docs/specs/glossary.mdx`：平台成員、系統管理員、專案負責人、審核員、標記員、封存、檢視任務列表、建立新任務、檢視任務詳情、刪除草稿任務（過時敘述已由 PR #1020 修正，D12）、八個輸出類型
- `docs/specs/03-task-management/index.mdx` §Logic Flow
- `design/prototype/pages/task-management/task-list.html`、`task-list.data.js`（只讀）
- `openspec/changes/task-list/clarification.md`：Q1～Q3、D1～D29、P4、P7、§移出本次的驗收標準、§交給後續產出
- #730 本文與留言：Ready gate 對照與維護者裁定（2026-12-09）、補充比對、移到 Ready 的紀錄、五張單的移交、主 session 的裁定（2026-12-09）、維護者回覆 Q 項的檢查點（2026-12-10）、「規劃回修完成，暫停等 #1019」與「#1019 已合併，接續規劃」兩則檢查點、#881 暫緩與 #1012 合併的兩則說明（2026-12-10）
- #1019 本文與已歸檔的 change `openspec/changes/archive/2026-12-10-task-layer-authz/`（落地的介面：`Authorizer.task_cells`、`TaskCells.allows`、`TaskRoleReader`、`active_membership`、revision `c5917723a094`）；#881 本文（暫緩）；#1012（PR #1023）
- `AGENTS.md` Hard Rule 5、6，§Size gate（門檻、Shared infrastructure first）；`docs/development/rules/api-agent-rules.mdx` A1、A3、A8；`docs/development/rules/security-agent-rules.mdx` S3
- `docs/diagrams/architecture/data-table-dictionary.mdx` §`task`（當前設定版本必填、指向任務設定版本，D24 的依據）、`backend-modules.mdx` §預定模組與資料表歸屬、§task、§新增業務模組的檢查清單
- 已歸檔的先例與移交來源：`openspec/changes/archive/2026-11-28-dashboard-shell/`（clarification Q3）、`2026-11-27-sidebar-nav/`（clarification Q4）、`2026-11-27-denied-and-not-found/`、`2026-11-29-workspace-tabs/`、`2026-12-09-profile-permission-narrowing/`

## clarification 的決議

proposal 原列的 26 項待定案已全數定案：Q1～Q3 由維護者於 2026-12-10 決定；D1～D23 由主 session 於 2026-12-09 裁定，維護者 2026-12-10 確認全部照裁定。本文各處以決議編號引用，細節與依據見 `clarification.md`。

| 原編號        | 決議                  | 結論                                                                                                                                    |
| :------------ | :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| 待決 1        | D1（依 Q3、D24 調整） | 最小集合三張表都隨 #1019 落地，本單沿用、不建資料表；標記階段由狀態推出；驗收用測試種子；側欄與儀表板的任務角色來源不在本單換成真實讀取 |
| 待決 2        | D2                    | 輸出類型由後端設定檔 `output_types.json` 經 `getTaskOutputTypeCatalog` 提供                                                             |
| 待決 3（M1）  | Q1                    | 任務只有一個名稱；規格由 spec-writing 回寫（Q34）                                                                                       |
| 待決 4（M2）  | D3                    | 刪除不收窄，本單不使用 `task.delete`                                                                                                    |
| 待決 5（M3）  | D4                    | 成員資格停用、移除都從列表消失，只認有效                                                                                                |
| 待決 6        | Q3                    | 「看得了詳情」也看「檢視任務詳情」那一格；任務層授權拆成 #1019，以 blocked-by 排在本單之前                                              |
| 待決 7（M7）  | D5                    | 照 07-02：同一性是完整檢視狀態，撞到就切過去；搜尋停頓 300 毫秒才寫網址                                                                 |
| 待決 8        | Q2                    | 照 07-02 的同一性：只開著帶條件的頁籤算沒開著；規格由 spec-writing 回寫（Q35）                                                          |
| 待決 9        | D6                    | 儀表板只顯示「無權限檢視任務列表」                                                                                                      |
| 待決 10       | D7                    | 本單驗連結去處與列表端；到達、被退回與舊連結移交 #759、#763                                                                             |
| 待決 11       | D8                    | 網址沿用原型名稱，偏移量換成 `page`；API 參數用 camelCase，由前端換算                                                                   |
| 待決 12（M4） | D9                    | 中英文都用 `YYYY-MM-DD`                                                                                                                 |
| 待決 13       | D10                   | 封存不寫稽核，只在任務上記封存的人與時間                                                                                                |
| 待決 14（M6） | D11                   | `07-02-S69` 在本單全驗；`07-02-S25` 驗列表端，原 Scenario 以部分驗證移交 #763                                                           |
| M5            | D12                   | 照 PRD；術語表的過時敘述由同一個 spec-writing docs 分支修正                                                                             |
| E1            | D13                   | 沒有任何有效角色的非管理員刪除回 `404`；前端把 `deleteTask` 的 `404` 顯示成「無權限刪除任務」                                           |
| E2            | D14                   | API 維持 `limit`／`offset`，點頁碼時由前端換算，不必為 A3 開例外                                                                        |
| E3            | D15                   | 三種分類欄位比對目前語言的顯示文字（含「未建立清單」／`No List Yet`）與內部的值                                                         |
| E4            | D16                   | 語言取自 `Accept-Language`，回應帶 `Vary` 與 `no-store`                                                                                 |
| E5            | D17                   | `DELETE /api/v1/tasks/{taskId}`，成功回 `204`                                                                                           |
| UI-1          | D18                   | 走對照層：`theme.css` 加語意名稱、`badge.tsx` 加變體；`component-gallery`、`design-token-mapping` 列入修改                              |
| UI-2          | D19                   | 刪除被擋下比照刪除失敗：關閉視窗、顯示通知、重讀列表                                                                                    |
| UI-3          | D20                   | 刪除遇到 `404` 一律顯示「無權限刪除任務」，關閉視窗並重讀列表                                                                           |
| UI-5          | D21                   | 輸出類型名單讀不到時整區當成列表載入失敗，「重試」一併重讀名單                                                                          |
| UI-6          | D22                   | 無權限畫面優先於資料集分析的說明                                                                                                        |
| PL-1          | D23                   | 修改同一條 requirement 時一併補齊；`api-schema-export` 列入修改                                                                         |

ui-design 的 UI-4 在 proposal 階段已由 api-contract 定案（`getTaskListAccess` 獨立），不在上表。回修與接續規劃期間另有六項裁定（主 session 依維護者授權，2026-12-10）：

| 原編號                             | 決議 | 結論                                                                                                                           |
| :--------------------------------- | :--- | :----------------------------------------------------------------------------------------------------------------------------- |
| sa 待決 15、system-design T10      | D24  | `task`、`task_config_version`、`task_membership` 三張表都由 #1019 落地，本單不建資料表                                         |
| ui-design UI-7                     | D25  | 中性徽章沿用 `components/ui/badge.tsx` 的 neutral 變體，淺色底色與原型不同，登記為已核可例外；不動任何 capability              |
| sa 待決 17、proposal N2            | D26  | 77 列不拆單：本單以 75 列認領，Size gate 重入不重數                                                                            |
| proposal N1、system-design T9      | D27  | 等 #1019 定出任務層判定的介面再寫 specs、design、tasks；#1019 已合併，本文照它落地的名稱寫                                     |
| proposal N3                        | D28  | `workspace-tabs` 主規格的單一名稱交給第一張在頁籤顯示任務名稱的 #763，本單不改工作頁籤的保存格式                               |
| api-contract 回修待決 1（D20、A8） | D29  | 刪除被擋下的三種通知由前端語言檔依 `code` 對應，不顯示後端 `message`；`frontend-i18n`「後端回的訊息原樣顯示」的 delta 寫明例外 |

clarification 指給 planner 的 P4（介面文字的來源）在本次回修處理，見 §Impact。

## 待決問題

上一輪列的待決問題都已定案：

| #                                   | 問題                                                 | 怎麼定案                                                                                                                                                                     |
| :---------------------------------- | :--------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1                                  | 本單要呼叫的 #1019 介面沒有文件可依                  | D27；#1019 已合併，本文改用落地的名稱：`Authorizer.task_cells`、`TaskCells.allows`、`TaskRoleReader.active_roles`／`active_roles_by_task`、`active_membership`，不再有佔位名 |
| N2                                  | 規格回寫後驗收標準超過 Size gate 的門檻              | D26：不拆單                                                                                                                                                                  |
| N3                                  | `workspace-tabs` 主規格的任務名稱條文與 07-02 不一致 | D28：交給 #763                                                                                                                                                               |
| sa 待決 16、api-contract 回修待決 2 | 改寫後的 `03-01-S48` 用哪個字                        | PR #1020 已改寫 S48，避開內部的值                                                                                                                                            |
| api-contract 回修待決 1             | 刪除通知的文字來源                                   | D29                                                                                                                                                                          |
| system-design T9                    | 每列判定 `canViewDetail` 的次數                      | 照 #1019 的批次介面，一頁固定兩次讀取                                                                                                                                        |

本輪沒有新的、需要維護者決定的問題。上游另有一處沒同步，屬明確問題、不需裁定：`ui-design.md` §待決問題 的 UI-7 仍標「待裁定」，§design token 對應 的狀態徽章列也仍寫「見待決問題 UI-7」，但 D25 已裁定沿用 neutral 並登記為已核可例外；交 `ui-ux` 在下一輪回修時同步，不影響本文與 specs。
