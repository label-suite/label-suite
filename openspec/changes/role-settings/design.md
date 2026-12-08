# Design

## Context

動機見 proposal.md §Why；行為以本 change 的六份 spec delta 為準，端點與欄位以 api-contract.md 為準，後端分層、類別與時序以 system-design.md 為準，畫面、元件位置與文案以 ui-design.md 為準，裁定以 clarification.md 與規格 06-02（PR #990 合併後，Q23–Q36）為準。本文件只寫上游沒有收斂成一句話的取捨、跨前後端的約定、風險與上線方式，不重抄上游段落。

起點（system-analysis §既有實作盤點）：

- `app/core/permissions.py` 已是白名單、層級、段落、啟用狀態與固定格的唯一來源；`admin_role_permission`、`admin_role_permission_version` 與資料庫層的固定格 CHECK 已由 #755 落地；授權第 1–3 步經 `AdminPermissionMatrixProvider` 讀矩陣（一次一鍵）
- `admin` 模組的 router 是空的、沒有掛進 `/api/v1`；`schemas.py` 是空檔；`service.py` 是單檔，且被 `critical-coverage.json` 的「授權與權限檢查」項以檔案路徑列名
- 前端 `/admin/role-settings` 沒有註冊，分頁列與側欄次選單的連結落回儀表板；`ROLE_SETTINGS_HREF` 已定義
- `AppError` 不能帶 `errors`；`backend/pyproject.toml` 沒有任何 `ignore_imports`

## Goals / Non-Goals

**Goals:**

- 三個端點、一類稽核事件、一個跨模組公開函式，加上一頁三種寬度的畫面，各組能獨立通過自己的檢查後提交
- 授權、拒絕條件、可信度與差異只在伺服器端判斷一次；前端只依 `code` 與 `errors` 決定畫面，不自己重算規則
- 每個錯誤情境在兩種資料庫上都有整合測試，每個畫面情境有 RTL 加 MSW 的測試，跨頁旅程有 e2e

**Non-Goals:**

- 不改授權四步、矩陣資料表、初始矩陣或固定格 CHECK（#755）；不加 migration
- 不提供修復已儲存矩陣的端點（clarification Q20），不做重設成預設值（06-02 Q27）
- 不處理平台成員個人設定兩格被收窄後的畫面（clarification Q8，#989）
- 不補設計系統的 Checkbox、角色單選列規格（clarification U-9）；不改 `design/prototype/`

## Decisions

### D1 整份讀、整份送，伺服器只寫有差異的格

`GET /api/v1/role-matrix` 一次回整份 62 格，`PUT /api/v1/role-matrix` 一次送整份，伺服器逐格比對後只 `UPDATE` 有差異的列（api-contract §updateRoleMatrix「語意」；system-design §儲存成功回到閱覽模式）。

- 替代方案：逐格 `PATCH`。否決：五個拒絕條件裡的「缺列」「多列」是整份的性質，逐格送出無從判斷；版本檢查也要對整份成立（06-02 §儲存用樂觀鎖 第 1 條）
- 替代方案：整份刪掉重寫。否決：固定格 CHECK 會在刪除後重插時多一次觸發面，而且「沒有變更不遞增」要逐格比才知道

### D2 伺服器端的判斷順序

授權（`401`／`403`；三個端點都同時要求 `admin.role_settings.view` 與 `.manage` 兩格，含版本列不在與系統管理員 × 角色設定兩格任一被改壞）→ schema（`422`）→ 五個拒絕條件（`400`，不碰資料庫）→ 鎖版本列並比對（`409 CONFLICT`）→ 鎖住後重讀並判斷可信度（`409 STORED_INVALID`）→ 比差異（`changed`）。順序與每一步的回應見 api-contract §共用約定「授權順序」與 §updateRoleMatrix 的判斷順序段落。

- 為什麼五個拒絕條件在鎖之前：不合法的送出不必拿寫鎖，也不會因為別人正在存而等 5 秒（T9）
- 為什麼可信度在鎖之後：判斷與寫入要看同一份列；鎖之前讀到的列可能在鎖之前被改
- 為什麼三個端點都要兩格：06-02 Q31 規定系統管理員 × 角色設定兩格任一被改壞都先按沒有權限拒絕；只讀一格的端點會讓另一格壞掉時落到 `409 STORED_INVALID`，與 Q31 不符。兩格對系統管理員固定開、對平台成員固定關，同時要求不放寬也不收窄 PRD「06 角色設定」系統管理員 `R/E`、平台成員 `—`（clarification §交給後續產出「規劃審閱的技術決定」）。router 在每個端點掛 `REQUIRE_VIEW` 與 `REQUIRE_MANAGE` 兩個依賴（system-design §元件清單 Router 依賴）
- 為什麼版本列不在回 `403` 而不是衝突：授權第 3 步本來就讀版本列，06-02 Q30 定為一律按沒有權限拒絕。授權之後版本列才消失的那一瞬間，`lock_version` 得 0 列時 service 再確認版本列是否存在：不存在就回 `403 PERMISSION_DENIED` 並記一行 WARNING（`roleMatrix=version_missing`），存在才是 `409 ADMIN_ROLE_MATRIX_CONFLICT`（clarification Q9、§交給後續產出「規劃審閱的技術決定」）。版本列不在是部署損壞，不給「重新載入」這條走不通的路

### D3 樂觀鎖以條件式 `UPDATE` 鎖住版本列

`lock_version(expected)` 先發 `UPDATE … SET updated_at = updated_at WHERE id = 1 AND version = :expected`，得 1 列即取得鎖；0 列時版本列還在就是衝突，版本列不在就回 `403`（D2）；資料庫回報的寫入衝突（SQLite 等滿 5 秒仍忙）經既有的 `is_write_conflict` 轉 `409 ADMIN_ROLE_MATRIX_CONFLICT`。兩種資料庫的差異見 system-design §資料模型異動 的差異表。

- 替代方案：`SELECT … FOR UPDATE`。否決：SQLite 不支援，兩種資料庫會走兩套程式（B5 的雙資料庫一致）
- 替代方案：只在 commit 前比對版本。否決：比對與寫入之間沒有鎖，兩筆儲存可能都通過
- 沿用 `account/repository/users.py` 的 `_lock_where` 寫法，不抽共用（system-design §元件清單 搜過的地方 第 2 點）

### D4 五個拒絕條件回 `400` 並擴充 `AppError` 帶 `errors`

依 api-agent-rules A7 回 `400 ADMIN_ROLE_MATRIX_INVALID`，`errors` 依顯示順序排好（clarification Q13）。`AppError` 加 keyword `errors`，只允許 `400`、`422` 的子類別帶，其他狀態碼帶就在建構時丟 `ValueError`（system-design §給使用者的介面說明 `AppError(errors=...)`）。

- 替代方案：`422` 帶 `errors`。否決：違反 A7，`422` 只給 schema 驗證失敗
- 替代方案：另開一種錯誤外層或錯誤型別。否決：`error_response` 已收 `errors`、`ErrorDetail` 已存在，只缺 `AppError` 把它帶出去（R1）
- `field` 寫 `cells.<roleKey>.<permissionKey>`，不寫陣列索引：前端要的是「哪一格」，不是「送出的第幾筆」；權限鍵已被 schema 限定成小寫英數、底線與點，回到 `field` 不構成回顯風險（api-envelope delta「應用規則錯誤回 400」）

### D5 顯示順序由伺服器決定，前端照排

`roles`、`keys`、`cells` 與 `errors` 都依同一個顯示順序排好（api-contract §共用約定「顯示順序」），前端不自己排序。S75 的「第一格」就是 `errors[0]`。

- 替代方案：前端依自己的語系檔順序排。否決：兩份順序會漂移，「第一格」可能前後端不一致；伺服器端的 `display_order` 只讀 `core.permissions` 的登錄順序，是唯一來源

### D6 已儲存的矩陣不可信的範圍與回應

任一種不合法（白名單外的鍵、固定格的值不對、已啟用鍵缺適用格、錯層的列、認不得的角色）都整份拒絕，回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`，WARNING 日誌只記各種的筆數，不記鍵名與值（clarification T5、T6；system-design §讀回不合法的矩陣整份拒絕）。比規格列的兩種嚴，因為缺格與錯層的存檔同樣不能拿來當編輯的基準（06-02 §讀回的矩陣不合法時 第 4 條第 2 項的理由）。

- 替代方案：`500`。否決：前端要把它和「讀不到」分成兩種畫面（06-02 §卡控機制「和載入失敗用同一句話 → 違規」），`5xx` 已經是讀不到
- 替代方案：`422`／`400`。否決：請求本身沒錯，是伺服器上的資源現況不允許

### D7 跨模組讀操作者名稱：`account` 開公開函式，放行一條

`admin.service.operation_log` 經 `account_service.actor_names(db, ids)` 取得操作者目前的姓名或刪除短碼；`ActorName` 放 `account` 的 service 層公開介面；`backend/pyproject.toml` 的 independence 契約加一條 `ignore_imports`，粒度寫到做 import 的子模組（clarification Q11、Q12；system-design §跨模組取用）。

- 替代方案：`admin` 的 repository 直接 join `users`。否決：違反 ADR-003 D12，`users` 歸 `account`
- 替代方案：稽核摘要裡存操作者姓名。否決：姓名是個資，13 個月後會被清掉，S74 要求抽屜照舊顯示；而且操作者改名後抽屜應顯示目前的名字，與 06-01 異動紀錄同一條規則
- 這兩個決定結案 ADR-003 §待決 第 1、2 列：回寫 ADR-003（兩列移出 §待決，決策紀錄各記一列）與 backend-agent-rules B12 的「例外」欄（放行左邊寫到實際做 import 的 service 子模組、回傳型別放被呼叫端 service 的公開介面），由 `[@technical-writer]` 在獨立的一組完成
- `actor_names.py` 落在 `critical-coverage.json` 列的 `backend/app/modules/account/service/` 目錄內，屬「認證」項的 90% 分支覆蓋範圍，測試要涵蓋找得到、已刪除只回短碼、查不到、空集合不發查詢、超過 100 個、已匿名化卻沒有短碼六個分支（tasks 1.3）

### D8 `admin/service.py` 改成套件，關鍵覆蓋清單同步改路徑

`service.py` 搬進 `service/matrix_provider.py`，`service/__init__.py` 照舊匯出 `AdminPermissionMatrixProvider`，`app.main` 與既有測試的 import 不變（system-design §元件清單）。`critical-coverage.json` 的「授權與權限檢查」項把 `backend/app/modules/admin/service.py` 改成 `backend/app/modules/admin/service/matrix_provider.py`，不改成整個目錄：新的角色設定、操作紀錄與規則檔不是授權判斷本身，不納入 90% 分支覆蓋門檻。

- 替代方案：留單檔。否決：加上三個新的服務後超過 B11 的 400 行

### D9 操作紀錄以 offset 分頁，抽屜依 `id` 去重

`GET /api/v1/role-matrix-changes` 依 A3 以 `limit`／`offset` 分頁，排序 `occurred_at DESC, id DESC`（api-contract §listRoleMatrixChanges）。抽屜以 infinite query 依 `offset` 累加；抽屜開著時若另一位管理員存了一筆，下一頁會與已載入的最後一筆重疊，前端以 `id` 去重顯示。

- 替代方案：cursor 分頁。否決：A3 是全站的分頁形狀，本端點沒有理由開例外；重疊只發生在捲動期間另有人儲存，去重即可

### D10 前端：進入編輯時凍結基準，背景重讀不改草稿

`use-matrix-draft.ts` 在按「編輯」時凍結基準（值與版本），草稿與基準逐格比對得出 `isDirty`；編輯模式期間 TanStack Query 的背景重讀 MUST NOT 改動草稿與基準，只有「重新載入」與儲存成功才換基準（ui-design §資料來源、§狀態管理）。

- 替代方案：草稿直接建在查詢快取上。否決：背景重讀會把別人的新版本當成自己的基準送出，S51 的「不覆蓋別人的變更」就失效
- 表格與 767 以下的分段讀寫同一份草稿，所以跨寬度不丟修改（role-settings spec「跨過 768 寬度保留修改」）

### D11 前端：儲存結果依 `code` 分七種後續

`use-matrix-save.ts` 依回應分成成功有變更、成功無變更、`409 ADMIN_ROLE_MATRIX_CONFLICT`、`400 ADMIN_ROLE_MATRIX_INVALID`、`409 ADMIN_ROLE_MATRIX_STORED_INVALID`、一般失敗（網路與 `5xx`）、`403`（ui-design §資料來源、§互動與表單）。前端以 `code` 判斷、不比對 `message` 文字（api-agent-rules A8）；`ADMIN_ROLE_MATRIX_INVALID` 的通知由前端依 `errors` 與語系檔組，衝突與存檔不可信兩句通知直接顯示 `409` 回應的 `message`，這兩句不進 `admin.json`（clarification §交給後續產出「規劃審閱的技術決定」）。存檔不合法橫幅的標題同樣取自 409 的 `message`，不進 `admin.json`；它的說明與 `重試` 仍是前端字串。其餘橫幅的標題與說明是畫面文案，照 ui-design §文案、§互動與表單「儲存結果：已儲存不可信」進語系檔。

### D12 前端：無權限的處理移到 `features/admin/` 根層

`features/admin/user-management/use-access-loss.ts` 移到 `features/admin/use-access-loss.ts`，改成接收要清除的查詢鍵；使用者管理與角色設定兩頁共用，角色設定頁依 `lost` 與重查後的系統角色決定顯示無權限畫面（D16）（ui-design §元件樹「邏輯與文字對照」；F1 同一 feature 內、F5 同一概念）。

### D13 共用原語只擴充 `content-tabs.tsx` 的按鈕型

767 以下的層級選擇是 `content-tabs.tsx` 的第二個用法，擴充既有 props 加按鈕型（容器 `role="group"`、每顆 `aria-pressed`），元件展示頁補樣本（component-gallery delta）。`MatrixCell`、`FixedLock`、`MobileRolePicker` 只有本頁用，留在 `features/admin/role-settings/`（F5）。任務角色欄的顏色在對照層 `frontend/src/styles/theme.css` 加 `--task-role`、`--task-role-bg` 兩個語意變數，只指向 `tokens.css` 既有的 `--color-task`、`--color-task-bg`（ui-design §元件與 design token；design-token-mapping「對照層不寫色值」）。

### D14 測試分層與 Scenario 標記

- 規則判斷（五個拒絕條件、可信度、顯示順序、差異）是純函式，放 `backend/tests/unit/admin/`；端點、授權、交易、雙資料庫放 `backend/tests/integration/admin/`；畫面情境用 Vitest 加 RTL 加 MSW，與原始碼同目錄；跨頁與跨角色旅程放 `e2e/admin/role-settings.spec.ts` 與 `e2e/app-shell/sidebar.spec.ts`（T1）
- 完整驗證某個 Scenario 的測試，標題前置 `[06-02-S01]` 這類標記；只驗一半的不加標記，或在註解寫明主責層（T3）
- 不合法的已儲存矩陣以測試內直接寫資料庫建出：SQLite 以 `PRAGMA ignore_check_constraints = ON`，PostgreSQL 在測試交易內 `DROP CONSTRAINT` 後寫入、交易結束 rollback（system-design §資料模型異動 差異表最後一列）
- S10 (1) 挑 `admin.user_management.view`；S10 (2) 另寫一個 `403` 的測試（clarification Q10）。S10 的 Then 是畫面（不合法橫幅、無權限畫面），主責層是前端 RTL（tasks 6.2 標 `[06-02-S10]`，兩種存檔都驗）；後端兩個 API 測試不加標記，註解寫明主責層
- 排版的斷言（1024 寬沒有橫向捲軸、徽章不帶圖示、1279／1280 切換、欄寬）只在 e2e 以真實瀏覽器驗（tasks 10.1）；jsdom 不算版面，RTL 只驗結構（哪種呈現、哪些元素與屬性）
- 時間一律以建構子注入的時鐘，不 patch `app` 物件（T4、T5）

### D15 不需要 migration

沒有表、欄位、索引或 CHECK 的異動（system-design §資料模型異動），所以沒有 `[@dba]` task；`admin_role_permission*` 只多了應用層的 `UPDATE`，`audit_events` 只多一類動作的登錄。

### D16 前端：系統管理員收到 `403` 時顯示無權限畫面

本頁三個操作任一回 `403` 時，先依 D12 清快取並重查登入狀態：已不是系統管理員的人由 `RequireSystemAdminRoute` 導回儀表板；仍是系統管理員的人（版本列不在、角色設定兩格被改壞）留在本頁，內容區換成 `frontend/src/components/blocked-screen.tsx` 的 `BlockedScreen kind="denied"`，文案與返回去處照 clarification Q22 與 ui-design §畫面狀態「無權限」，標題層級 2（頁首保留自己的一級標題）。

- 替代方案：一律交給守門導頁。否決：重查後仍是系統管理員時守門不會轉頁，頁面會停在空白（clarification Q22 的問題）
- 替代方案：顯示錯誤通知加重試。否決：重試只會得到同一個 `403`；07-03 的無權限畫面已是全站既有版型，不新增元件

## Risks / Trade-offs

- [系統管理員 × 角色設定兩格在資料庫被改壞（clarification Q10）] → 三個端點都在授權第 3 步回 `403`，畫面顯示無權限畫面（D16）、看不到不合法橫幅；`AdminPermissionMatrixProvider` 記一行 WARNING（`roleMatrix=fixed_cell_invalid`）。只有直接改資料庫才會發生，接受為已知限制，寫進 `error-codes.mdx` §已知限制
- [已儲存的矩陣不可信時沒有修復途徑（clarification Q20）] → 只回 `409` 並記筆數的 WARNING，部署者依日誌在資料庫修正；不做修復端點、不還原預設值
- [降級與儲存同時進行（clarification T8）] → 降級在授權之後、儲存 commit 之前 commit 時，這一次儲存仍成功，下一個請求才被擋；與其他端點相同，授權不鎖 `users` 列
- [SQLite 上兩筆儲存同時進來（clarification T9）] → 後到的等寫鎖最多 5 秒，等不到回 `409 ADMIN_ROLE_MATRIX_CONFLICT`，畫面顯示版本衝突；重新載入後再存即可。PostgreSQL 上是精確的版本比對
- [矩陣一可編輯，所有走授權四步的既有操作立刻依新值判斷] → 01 帳號個人設定兩格被收窄時，個人設定頁照既有授權回無權限，畫面規則另由 #989 補；06 使用者管理與角色設定的格是固定格，不受影響
- [prototype 有 `beforeunload`，規格不攔（06-02 Q23）；prototype 的未儲存橫幅沒有英文（clarification Q18）] → 實作照規格；兩處差異記入 PR，不改 `design/prototype/`
- [白名單外的鍵在矩陣上沒有格可標] → 通知以權限鍵原始值代替權限名稱（role-settings spec「白名單外的鍵以原始值點名」）；正常操作送不出這種鍵，只會在硬送出時出現
- [操作紀錄捲動期間有人儲存，offset 分頁重疊] → 前端依 `id` 去重（D9）
- [`AppError` 的擴充影響所有模組] → 不帶 `errors` 時行為不變；在非 `400`／`422` 的類別上帶 `errors` 於建構時丟錯，既有錯誤的單元測試照常通過

## Migration Plan

- 沒有 schema 異動，不需要 Alembic revision；部署就是後端與前端同一張 PR 一起上線。後端先上不影響既有頁面（新端點沒有呼叫者）；前端的路由需要後端的三個端點，所以兩者不分開發布
- 上線後第一次儲存才會產生 `role_permission.updated` 紀錄；每日個資清除只處理 `pii_values` 非空的列，這類紀錄沒有個資，清除不動它
- 回滾：revert 整張 PR。已寫入的矩陣值與 `role_permission.updated` 紀錄留在資料庫：矩陣值仍在 PRD 上限內（固定格有資料庫層保護），授權照常依新值判斷；稽核紀錄只能新增、不能刪改，回滾後沒有程式讀它，也不影響每日清除。若要回到初始矩陣，由系統管理員在回滾前把格改回初始值並儲存
- `critical-coverage.json` 的路徑與 `service/` 搬移同一個 commit，避免 `coverage` job 因清單列到不存在的檔案而失敗

## Open Questions

無。clarification 的 Q1–Q22 與技術項都已決議並寫進上面各節與 spec delta。
