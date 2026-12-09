# Proposal

## Why

規格 03-01 任務列表已定案：§已確認決議 Q1～Q33 都已裁定，§待釐清 沒有未決項。但平台至今沒有任務資料、任務模組，也沒有任務列表頁。側欄「任務管理」、專案負責人的「例外處置」、儀表板卡 A、資料集分析被擋下時的落點都指向 `/task-management/task-list`；這個路徑沒有註冊，現在經「其他路徑」回到儀表板。

後續工作都在等這一頁：

- #759（03-02 新增任務）直接被本單阻擋。
- #763（03-03 任務詳情）與 #733（儀表板任務區塊）要沿用本單落地的任務資料與網址查詢條件。
- #722、#720、#725、#852、#721 把需要「第二種真實頁面」的驗收移交到本單（system-analysis §移交驗收盤點）。

## What Changes

範圍是規格 03-01 全頁，驗收標準 75 列（`03-01-S01`～`S76`，`S31` 已刪），在 Size gate 門檻內。另加五張單移交到本單的驗收；那些屬於其他規格頁，不計入 75 列（system-analysis §範圍）。

- **後端 `task` 模組與三張表**（system-design §元件清單、§資料模型異動）
  - 新模組 `backend/app/modules/task/`：Router、`service/`（列表、封存、關鍵字比對）、Repository、`models/`、schemas、錯誤，以及輸出類型名單（資料檔 `output_types.json`）與狀態名稱常數。它不 import 任何其他業務模組。
  - 新的 Alembic revision 建立三張表：`task`（先落地九欄）、`task_config_version`、`task_membership`。兩種資料庫都可升可降；降級會丟資料，這個階段除了測試種子沒有任何資料。
  - 標記階段在 `task_run` 落地前由狀態推出；草稿任務沒有階段，畫面顯示「未建立清單」。
  - 沒有正式的建立任務入口，驗收資料只靠測試專用的種子：`backend/tests/factories/tasks.py`、`e2e/shared/task_db.py`。種子不放進 `app/`，也不隨 migration 寫入。
  - 落地範圍依待決 1 的暫採讀法。
- **四個新端點**（api-contract §端點總覽；tag `task`）
  - `listTasks`（`GET /api/v1/tasks`）：範圍只由登入者決定，平台成員只看自己有效參與的任務，系統管理員看全部，兩者都不含已封存。關鍵字逐欄比對目前語言的文字；三個篩選；以 `limit`、`offset` 分頁；依 `updatedAt` 由新到舊排序。每列帶呼叫者自己的 `canDelete`、`canViewDetail`。
  - `getTaskListAccess`（`GET /api/v1/task-list-access`）：回 `canCreateTask`；「建立新任務」那一格關掉時是 `false`，不是拒絕。它獨立於列表，所以列表載入失敗時「新增任務」照實顯示。
  - `getTaskOutputTypeCatalog`（`GET /api/v1/task-output-type-catalog`）：回輸出類型的 `key`、依語言的 `name` 與標籤分組 `group`，名單來自後端設定檔。
  - `deleteTask`（`DELETE /api/v1/tasks/{taskId}`）：把草稿任務移到封存並記下封存的人與時間，成功回 `204`。通過「檢視任務列表」那一格之後，判定順序是 `404 NOT_FOUND` → `403 TASK_DELETE_FORBIDDEN` → `409 TASK_NOT_DRAFT`；在該任務沒有任何角色的呼叫者落在哪一種，見 E1。
  - 四個端點都要「檢視任務列表」（`task.list.view`）那一格開著，每個請求重新判定。新增兩個錯誤碼：`TASK_DELETE_FORBIDDEN`（`403`）、`TASK_NOT_DRAFT`（`409`）。
- **前端任務列表頁**（ui-design §頁面與路由、§元件樹、§畫面狀態）
  - 路由 `/task-management/task-list`。頁面放 `frontend/src/pages/task-management-task-list/`，業務元件與 hooks 放 `frontend/src/features/task-management/task-list/`。
  - 畫面由上而下：頁首、工具列（三個篩選、清除篩選、搜尋、新增任務）、六欄表格與輸出類型標籤、分頁列；另有刪除確認視窗。
  - 表格內有四種狀態：骨架、尚無任務、找不到符合條件、載入失敗。通知出現在右下角。
  - 網址記六個查詢條件：`keyword`、`output_type`、`run_stage`、`status`、`limit`、`page`（依待決 11 的暫採讀法），由前端換算成 API 參數。
- **共用層異動**（ui-design §共用層異動；system-design T8）
  - `frontend/src/features/app-shell/blocked-notice-state.ts` 與 `frontend/src/lib/i18n/locales/{zh-TW,en}/appShell.json` 加第四種擋下說明 `taskListView`：「無權限檢視任務列表」。
  - `frontend/src/lib/route-paths.ts` 加新增任務的位址與前往任務詳情的連結產生函式。
  - `useLockedSubmit` 從 `frontend/src/features/admin/user-management/dialog-lock.ts` 搬到 `frontend/src/lib/use-locked-submit.ts`；使用者管理改 import 新位置，行為不變。
  - `frontend/src/components/ui/empty.tsx` 加「表格儲存格」尺寸。
  - `frontend/src/app/router.tsx` 註冊路由與頁籤宣告。
  - 後端 `backend/app/main.py` 掛載 `task` router；`OPENAPI_TAGS` 在 `dashboard` 與 `admin` 之間加 `task`。
  - `backend/app/core/` 不改。
- **工作頁籤與兩格被關掉時**（ui-design §工作頁籤的行為；規格 03-01 Q27、Q32、Q33）
  - 任務列表宣告成頁籤種類 `taskList`：沒有小標籤，同一性是完整檢視狀態（依待決 7、8 的暫採讀法），不回報未儲存。
  - 「檢視任務列表」被關掉時，這次到達才新開的頁籤被移除，以取代的方式回到儀表板，頁首下方顯示一次「無權限檢視任務列表」。
  - 已經開著的頁籤不關閉，內容區換成「無法開啟任務列表」的無權限畫面。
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
  - 資料庫只新增三張表，不改既有欄位。
  - 共用層只增加；既有頁面的行為不變。

## Capabilities

### New Capabilities

- `task-list`：任務列表頁與它的四個端點。來源：規格 03-01 全頁。
  - 進入與範圍：誰進得來、看得到哪些任務；「檢視任務列表」那一格當下判定；網址參數不改範圍；已封存與成員資格失效的任務不出現。
  - 任務列：六欄、輸出類型標籤、更新時間只顯示到日。
  - 查詢：搜尋、三個篩選、清除、排序、分頁與網址條件。
  - 前往：前往任務詳情與新增任務的列表端。
  - 刪除草稿任務：確認視窗、移到封存、擋下與失敗的提示、送出中鎖住。
  - 畫面狀態：骨架、空狀態、載入失敗；「新增任務」的可見性。
  - 權限被關掉：兩格被關掉時的進入、切回與停留，含被帶回儀表板時那一句「無權限檢視任務列表」。比照 `account-profile`，這一句寫在頁面自己的 capability。
  - 其他：通知的位置與秒數、語言切換、各種寬度。
  - 端點：四個端點的契約、授權順序與答案隔離。

### Modified Capabilities

- `app-shell-sidebar`：三項都是 #720 移交。
  - 新增：沒有任務角色時從側欄點「資料集分析」被擋下，落在任務列表；說明出現在頁首下方、工具列之上，只出現一次（`07-01-S19`；sidebar-nav clarification Q4）。
  - 「側欄的語言切換讓整頁一起換」加 `07-01-S28`「換頁後語言保持」。
  - 「桌機可以收合側欄並記住」加 `07-01-S58`「換頁後收合狀態保持」。
- `dashboard`：「行動入口卡的按鈕連到各模組入口頁且不經側欄擋下」補上卡 A 實際到達任務列表（#722 移交，dashboard-shell clarification Q3）；來源註記改成只剩卡 B、C 的到達仍在移交。
- `database-migration`：新增「任務組的三張表在兩種資料庫上可升可降」，比照稽核紀錄表等既有條文；落地哪幾張表依待決 1。
- `frontend-routing`：
  - 「每頁設定瀏覽器標題」加任務列表：「Label Suite — 任務列表」／`Label Suite — Task List`（規格 03-01 §頁面的內容 第 1 條、Q31）。
  - 「正式建置含登入相關頁面且不含開發頁與測試替身」加任務列表。
  - 這兩條原本就有的缺漏見 PL-1。
- `frontend-i18n`：「介面文字只取自語言檔」的語言檔分組加 `taskList`。原本就有的缺漏見 PL-1。
- `component-gallery`：`Empty` 多一個「表格儲存格」尺寸，展示頁「Skeleton · Empty」區塊的樣本與完整性檢查跟著加（ui-design §常駐文件異動）。
- `api-schema-export`：「頂層分組依規格章節排序且健康檢查放最後」的 Scenario 目前只列 `account`、`health`。本單加 `task` 後改成 `account`、`dashboard`、`task`、`admin`、`health`；requirement 本文已含 `task`，不改。要不要列入依 PL-1。

不列為修改的既有 capability：

- `workspace-tabs`：不修改。
  - 任務列表的頁名、沒有小標籤、「其餘頁面看完整的檢視狀態」、「只移除這次到達才新開的頁籤」都已寫在主規格。
  - 移交的 Scenario 也都已在主規格；本單只補真實頁面的驗證，並更新 ledger。
  - 待決 7、8、14 改判讀法 B 時才會修改。
- `denied-and-not-found-screens`：它只規定共用畫面的組成。「無法開啟任務列表」的字面與「回儀表板」的去處寫在 `task-list`（比照 profile-permission-narrowing）。`07-03-S10` 依待決 10 暫採為部分驗證，列表端由 `task-list` 承接。
- `permission-authorization`、`role-permission-matrix`、`role-settings`：本單只使用已啟用的「檢視任務列表」「建立新任務」兩格；`task.delete` 維持待啟用（待決 4 暫採）。改採讀法 B 時，這三者的「待啟用的鍵」條文都要改。
- `audit-log`：待決 13 暫採不寫稽核。即使改判要寫，依 role-settings 先例，新動作只在登錄表加一筆，事件內容寫在 `task-list`。
- `date-time-display`：「更新時間只到日」是這一頁的規則，寫在 `task-list`；換算到裝置時區沿用既有條文。
- `backend-code-boundaries`：新模組由既有的「涵蓋每個現有與日後新增的模組」檢查，沒有新的跨模組 import 或豁免。
- `user-management`：`useLockedSubmit` 換位置，行為不變。
- `design-token-mapping`：UI-1 暫採不在對照層加語意名稱。改判時這一條要改，`component-gallery` 的 Badge variant 集合也要跟著改。

## Impact

- **後端**
  - `backend/app/modules/task/`（新）。
  - `backend/app/main.py`：掛載與 `OPENAPI_TAGS`。
  - `backend/alembic/versions/`：新 revision。
  - 測試：新增 `backend/tests/factories/tasks.py`；`backend/tests/unit/test_openapi_tags.py` 要更新。
  - `app.state.task_membership_reader` 這次不組裝（system-design T6）。
- **前端**
  - `frontend/src/pages/task-management-task-list/`、`frontend/src/features/task-management/task-list/`（新）。
  - 共用層：見 §What Changes。
  - `frontend/src/api/generated/` 重新產生；元件展示頁跟著改。
- **API**
  - 四個新端點、兩個新錯誤碼。
  - `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與前端產生的 client 同步。
- **資料與 migration**
  - 三張新表，Alembic 可升可降。
  - SQLite 與 PostgreSQL 的差異由雙資料庫整合測試驗證：JSON 取值（system-design T2），以及 `lower()` 對非 ASCII 大小寫的差異（T4）。
  - 之後補欄位的做法交給補欄位的 change（T7）。
- **權限**：沒有超出 PRD §權限矩陣的「03 任務列表」「03 新增任務」「03 刪除草稿任務」，以及表下方的「矩陣之外的平台硬邊界」（system-design §授權檢查點與欄位遮蔽）。
- **任務設定驅動（Hard Rule 5，clarification 第 9 面向）**
  - 輸出類型的名單、順序與名稱只來自後端設定檔；程式與前端都不寫死八種，也沒有依任務類型的分支。
  - 頁籤只靠路由宣告。
  - 依待決 2 的暫採讀法。
- **測試集答案（Hard Rule 6，clarification 第 10 面向）**
  - 四個端點的回應都只列允許的欄位：列表只有任務本身的資訊與呼叫者自己的兩個權限布林；另外兩個讀取只回一個權限布林或輸出類型名單；刪除沒有 body。
  - 不含標記結果、標準答案或測試集辨識資訊，也不讀 `dataset_item_private`。
  - `task` 模組沒有任何一張表存答案（api-contract §listTasks 的「測試集答案隔離」）。
- **常駐文件**
  - 規劃階段已改：`docs/diagrams/architecture/backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json`。
  - 實作後由寫那段程式的角色依程式校正；`dba` 標記已落地與 revision。
- **驗收追溯**
  - `scenario-ledger.json` 指向 #730 的 22 筆，依驗收結果更新。
  - 其他移交只寫在 issue 與歸檔，由 acceptance-verifier 補進覆蓋表與 ledger。
  - 歸檔時更新三個模組索引的實作進度：`docs/specs/03-task-management/index.mdx`（第一次加「實作進度」欄）、`docs/specs/07-shared/index.mdx`、`docs/specs/02-dashboard/index.mdx`。
- **並行**：本單會改共用層（`frontend/src/features/app-shell/`、`frontend/src/lib/`、`frontend/src/components/ui/`、`frontend/src/app/`）。依 `AGENTS.md` Dispatch，執行期間不和其他產品單並行。
- **效能**：關鍵字的 `LIKE '%x%'` 用不到索引，總筆數另要一次 `count`，`OFFSET` 越大越慢。目前的規模可以接受，出現實際瓶頸再另開 issue（system-design T3）。

## 範圍外

- 規格 03-02 新增任務、03-03 任務詳情兩頁本身（#759 起、#763 起）。本單只做前往它們的連結，以及被它們帶回時列表這一端的行為。
- 只能驗到列表端的驗收。暫採待決 10、14 的讀法，移交對象由 clarification 定：
  - 規格 03-01：
    - `S50`、`S51`、`S54`、`S67` 的「到達任務詳情或新增任務」那一半；
    - `S53`「從詳情被退回也要有說明」的觸發；
    - `S64`「用舊連結打開已封存的任務」，畫面在 03-03。
  - `07-03-S10`「從新增任務被帶回」那一半，需要 03-02。
  - 規格 07-02：`S25` 需要會留下檢視狀態歷史的頁；`S27` 屬任務詳情；`S65` 其餘八種頁面由各自的單補。
  - 從新增任務被帶回時的「無權限建立任務」，由 03-02 顯示與驗收（規格 03-01 Q30）。
- 儀表板的任務區塊與「查看全部」「等待 IAA 確認」入口（#733）。本單只收下它們帶來的查詢條件。
- 這一版不做的，以及交給後續 change 的：
  - 任務復原的畫面（規格 03-01 Q7：這一版沒有）。
  - 成員管理與成員資格何時失效（規格 03-03，#766 起）。
  - 側欄與儀表板的任務角色來源換成真實讀取（依待決 1 暫採不在本單）。
  - 字典裡 `task` 其餘欄位與任務組的其他表（`task_run`、`dataset_version` 等），由 03-02、03-03 的 change 補。
- 不改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。要回寫規格的決議走 `spec-writing`。

## 需求來源

- `docs/specs/00-prd.mdx`：§權限矩陣（依系統角色的「03 任務列表」「03 新增任務」、依任務角色的「03 刪除草稿任務」、表下方的「矩陣之外的平台硬邊界」）、§共用狀態機、§模組依賴
- 規格 03-01 全頁：
  - §使用角色、§業務流程（四段）
  - §規格：頁面的內容、誰看得到哪些任務、任務列的欄位、搜尋、輸出類型篩選、標記階段篩選、狀態篩選、清除篩選、排序與分頁、查詢條件保留在網址、點任務進入任務詳情、新增任務、刪除任務、空狀態與載入失敗、語言切換、不同螢幕寬度的呈現、資料欄位
  - §卡控機制、§邊界情況、§驗收標準 `03-01-S01`～`S76`、§已確認決議 Q1～Q33
- 規格 03-02 §業務流程（起點是任務列表的「新增任務」）、§卡控機制
- 規格 03-03 §誰進得來、誰看得到哪些分頁 第 1、4 條、§共用任務標頭 第 8 條、§載入中、空的與載入失敗 第 3 條、§移除與停用的後果
- 規格 02-01 §這一頁顯示哪一種版面 第 6 條、§還沒有任務角色的人看到什麼 第 3、7、8、9 條、§「查看全部」去哪裡、看得到誰的任務；`02-01-S20`
- 規格 07-01 §導覽項目與可見性、§目前位置、§進入模組的條件 第 3、4、5 條、§語言切換、§側欄收合；`07-01-S15`、`S19`、`S28`、`S58`、`S60`～`S62`
- 規格 07-02 §開啟頁籤與去重（含同一性規則）、§切換頁籤與狀態還原、§權限或資料失效、§頁籤的標題、§關閉與重開、§頁籤總覽選單、§快捷鍵；移交到本單的各列驗收標準
- 規格 07-03 §無權限的畫面、§找不到的畫面、§返回操作的去處 第 1～3 條；`07-03-S10`
- 規格 06-02 §已確認決議 Q11、Q37、§五個已登錄、待啟用的鍵 第 3、4、9 條
- 規格 01-04 §權限設定收窄這一頁時（同類先例）
- `docs/specs/glossary.mdx`：平台成員、系統管理員、專案負責人、審核員、標記員、封存、檢視任務列表、建立新任務、刪除草稿任務、八個輸出類型
- `docs/specs/03-task-management/index.mdx` §Logic Flow
- `design/prototype/pages/task-management/task-list.html`、`task-list.data.js`（只讀）
- #730 本文與留言：Ready gate 對照與維護者裁定（2026-12-09）、補充比對、移到 Ready 的紀錄、五張單的移交
- `AGENTS.md` Hard Rule 5、6；`docs/development/rules/api-agent-rules.mdx` A1、A3、A8；`docs/development/rules/security-agent-rules.mdx` S3
- 已歸檔的先例與移交來源：`openspec/changes/archive/2026-11-28-dashboard-shell/`（clarification Q3）、`2026-11-27-sidebar-nav/`（clarification Q4）、`2026-11-27-denied-and-not-found/`、`2026-11-29-workspace-tabs/`、`2026-12-09-profile-permission-narrowing/`

## 待 clarification 定案

下列各項都還沒定案，由 clarification 的停點處理。system-design、ui-design、api-contract 目前都依「暫採讀法」設計；標「衝突」的，暫採讀法本身與規格或規則的字面有出入。

- system-analysis 的需求矛盾 M1～M7 併入對應的待決問題：M1 → 待決 3、M2 → 待決 4、M3 → 待決 5、M4 → 待決 12、M6 → 待決 14、M7 → 待決 7；M5 單獨列。
- ui-design 的 UI-4（「新增任務」與列表讀不讀得到無關）已由 api-contract 定案為獨立的 `getTaskListAccess`，不列入。

| 編號               | 問題                                                                                            | 暫採讀法                                                                                                                                                                                                                                              | 改判或衝突的影響                                                                                                                                                                                                             |
| :----------------- | :---------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 待決 1             | 本單落地多少任務資料                                                                            | A：只落地列表與刪除用得到的最小集合（`task` 九欄、`task_config_version`、`task_membership`）；標記階段由狀態推出；驗收靠測試專用種子；側欄與儀表板的任務角色來源不在本單換成真實讀取                                                                  | B 一次落地整個任務組，約多 22 張表與 `dataset_version`、`task_run` 等前置依賴；牽動 `database-migration`、字典與 ER、#759、#763 的前提                                                                                       |
| 待決 2             | 八個輸出類型的名單、順序與英文名稱由什麼提供                                                    | A：後端設定檔 `output_types.json`，經 `getTaskOutputTypeCatalog` 提供；03-02 沿用並擴充                                                                                                                                                               | B 先寫死八個值，違反 Hard Rule 5 的字面                                                                                                                                                                                      |
| 待決 3（M1，衝突） | 任務有沒有中、英兩個名稱                                                                        | A：只有一個 `name`，列表與搜尋都用它                                                                                                                                                                                                                  | 衝突：03-01 §搜尋 與 `S48` 的 Given「某任務的英文名」在 A 下不成立，`S48` 只能改用狀態、標記階段、輸出類型驗；07-02 §頁籤的標題 也假設有兩種語言的名稱。B 要用 `spec-writing` 改 03-01、03-02、03-03、07-02，`task` 多名稱欄 |
| 待決 4（M2）       | 角色設定把「刪除草稿任務」那一格關掉，專案負責人的「刪除」要不要跟著收窄                        | A：不收窄；`task.delete` 維持待啟用，刪除只看系統管理員或有效專案負責人加草稿                                                                                                                                                                         | B 啟用 `task.delete`，`deleteTask` 改走任務層授權，錯誤順序要重排；`permission-authorization`、`role-permission-matrix`、`role-settings` 要改                                                                                |
| 待決 5（M3）       | 成員資格被停用時，任務會不會從他的列表消失                                                      | A：停用與移除都消失，只認有效成員資格                                                                                                                                                                                                                 | B 只有移除才消失；牽動 `S45` 的資料與 #766 的交界                                                                                                                                                                            |
| 待決 6             | 「看不了這個任務的詳情」只看任務角色，還是也看「任務詳情」那一格                                | A：只看任務角色；有效的專案負責人或審核員看得了                                                                                                                                                                                                       | B 要在 `backend/app/core/` 加任務層的查詢，每列多一次矩陣讀取                                                                                                                                                                |
| 待決 7（M7）       | 頁籤內改條件後，和另一個已開的任務列表頁籤相同時怎麼辦                                          | A：照 07-02 字面，同一性是完整檢視狀態，撞到就切過去並顯示說明；搜尋停頓 300 毫秒才寫網址                                                                                                                                                             | B 只用部分條件當同一性，要改 07-02 與 `workspace-tabs`                                                                                                                                                                       |
| 待決 8             | 開著帶條件的任務列表頁籤時，點側欄「任務管理」算不算已開著                                      | A：不算；側欄只對到不帶條件的頁籤。失權時新開的頁籤被移除並回儀表板，帶條件的頁籤不動                                                                                                                                                                 | B 要改 07-02 與 `workspace-tabs`                                                                                                                                                                                             |
| 待決 9             | 資料集分析被擋下而落在任務列表、「檢視任務列表」也關掉時，儀表板顯示哪一句                      | A：只顯示「無權限檢視任務列表」                                                                                                                                                                                                                       | B（兩句都顯示或定優先序）、C（只顯示資料集分析那一句）要補規格                                                                                                                                                               |
| 待決 10            | 新增任務、任務詳情兩頁還沒建，前往與被帶回的驗收歸誰                                            | A：本單驗連結去處與列表端提示；到達、被退回的說明、舊連結的找不到任務、被帶回時再判一次，移交 #759、#763，並登記 ledger 與覆蓋表。兩頁的位址與「被退回」的傳遞方式（暫定一次性 router state `taskDetailDenied`）待與 03-02、03-03 對齊                | B 另做暫代頁，超出 03-01 範圍，之後要拆掉                                                                                                                                                                                    |
| 待決 11            | 網址查詢條件的名稱與值                                                                          | A：沿用原型名稱（`keyword`、`output_type`、`run_stage`、`status`、`limit`），偏移量換成頁次 `page`；API 參數用 camelCase，由前端換算                                                                                                                  | B 由規格先訂名稱（`spec-writing`），#733 的深連結跟著用                                                                                                                                                                      |
| 待決 12（M4）      | 英文介面的更新時間仍是 YYYY-MM-DD 嗎                                                            | A：中英文都固定 YYYY-MM-DD（規格 03-01 Q29、Q31）                                                                                                                                                                                                     | B 依 07-01 §語言切換 第 5 條用英文寫法，要回改 Q29、Q31                                                                                                                                                                      |
| 待決 13            | 刪除（封存）要不要寫稽核紀錄                                                                    | A：不寫，只記任務上的封存人與時間                                                                                                                                                                                                                     | B 加一筆稽核動作，與封存同一個交易                                                                                                                                                                                           |
| 待決 14（M6）      | `07-02-S25`、`S69` 在本頁無法照原 Scenario 驗                                                   | A：`S25` 只驗「任務列表沒有增加瀏覽紀錄」，原 Scenario 以部分驗證移交 #763；`S69` 用不同條件開出多個任務列表頁籤湊滿八個                                                                                                                              | B 請維護者改 07-02 的這兩列                                                                                                                                                                                                  |
| M5                 | 術語表「刪除草稿任務」仍寫 PRD 的 03 模組沒有 D，與 PRD 矛盾                                    | 本單行為依 PRD §權限矩陣（已有「03 刪除草稿任務」列）；術語表的回寫不在本單，交 `spec-writing`                                                                                                                                                        | 不影響實作                                                                                                                                                                                                                   |
| E1（衝突）         | 刪除時呼叫者不是系統管理員、在該任務也沒有任何有效角色，回 `404` 還是 `403`                     | 無暫採，兩種並列，實作前必須定案。X：回 `404 NOT_FOUND`（看不到的資源回 404），前端要把刪除的 `404` 也顯示成「無權限刪除任務」才符合 `S61`。Y：回 `403 TASK_DELETE_FORBIDDEN`（`S61` 的字面），代價是剛被移除的人得知任務還在                         | `deleteTask` 的錯誤表、UI-3 的文案                                                                                                                                                                                           |
| E2（衝突）         | 點頁碼直接跳頁要前端算 `offset`，違反 api-agent-rules A3「不讓前端自己算下一頁的 offset」的字面 | P1：API 維持 `limit`、`offset`，前端以 `(頁次 - 1) × limit` 換算；請維護者決定 A3 要不要為頁碼元件開明文例外                                                                                                                                          | P2、P3 要改 `listTasks` 或共用的分頁契約；P0 違反 `03-01-S27`，不採                                                                                                                                                          |
| E3                 | 搜尋要不要比對標記階段欄顯示的「未建立清單」                                                    | 要，含英文 `No List Yet`；內部值 `dry_run`、`official_run` 也比對                                                                                                                                                                                     | 不比：草稿只能用狀態文字搜到                                                                                                                                                                                                 |
| E4                 | 搜尋比對的語言取自 `Accept-Language` 還是明確參數                                               | `Accept-Language`；回應加 `Vary: Accept-Language`，不快取                                                                                                                                                                                             | 改判只動 Router 與 query                                                                                                                                                                                                     |
| E5                 | 刪除的語意是封存，方法用 `DELETE` 加 `204` 還是 `POST` 動作                                     | `DELETE /api/v1/tasks/{taskId}`，成功 `204`                                                                                                                                                                                                           | 改成 `POST` 封存動作，要對照 A1 的動詞規則                                                                                                                                                                                   |
| UI-1               | 「正式標記」徽章的紫色用哪個語意名稱                                                            | `RunStageBadge` 在 feature 內直接用 `tokens.css` 的 `--color-accent`、`--color-accent-bg`、`--color-accent-border`；不改 `theme.css`，不新增 token 名或 Badge 變體                                                                                    | 改判時 `design-token-mapping` 與 `component-gallery` 的 Badge variant 集合要改                                                                                                                                               |
| UI-2               | 刪除被「不是草稿」或「沒有刪除權限」擋下時，視窗關不關、要不要重讀                              | 比照失敗：視窗關閉、顯示通知、重讀列表                                                                                                                                                                                                                | 只動 `use-delete-task.ts`                                                                                                                                                                                                    |
| UI-3               | 刪除遇 `404`（任務不存在或已被別人封存）怎麼顯示                                                | 顯示「刪除未完成，任務仍在列表上，請重試」並重讀，那一列重讀後消失                                                                                                                                                                                    | 與 E1 一起定文案                                                                                                                                                                                                             |
| UI-5               | 輸出類型名單讀不到時怎麼降級                                                                    | 篩選器只剩「全部輸出類型」且停用，標籤退成純文字 key，不傳 `outputType`，不擋整頁                                                                                                                                                                     | 改成整頁載入失敗                                                                                                                                                                                                             |
| UI-6               | 資料集分析的說明與無權限畫面同時成立時                                                          | 無權限畫面優先，整頁不畫那則說明                                                                                                                                                                                                                      | 與待決 9 一併定                                                                                                                                                                                                              |
| PL-1               | 本單要修改的主規格列舉，原本就有缺漏                                                            | 修改同一條 requirement 時一併補齊：`frontend-routing` 的標題清單缺使用者管理、角色設定，正式建置清單缺個人設定、使用者管理、角色設定；`frontend-i18n` 的語言檔分組缺 `admin`、`profile`；`api-schema-export` 的分組 Scenario 只列 `account`、`health` | 不補：只加任務列表，`api-schema-export` 不列為修改                                                                                                                                                                           |
