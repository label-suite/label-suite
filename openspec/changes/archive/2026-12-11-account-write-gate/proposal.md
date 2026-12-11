# Proposal

## Why

帳號被刪除、停用或憑證改掉之後，還在跑的舊請求仍可能把資料寫回去。#868、#942／PR #951 都是這一類錯誤，而且一再出現。原因是帳號模組裡七處各自寫自己的鎖（`lock_for_sign_in`、`_lock_for_refresh`、`lock_if_credentials_unchanged`、兩份 `_lock_target`、`lock_user_and_get_avatar`、`lock_active_admins`），另有三個寫入用條件式 `UPDATE` 代替鎖。新流程照著最近的例子寫，漏了鎖或漏了重查，要到審查才會發現（issue #1017 §修改目的、§現況）。

本 change 把「改一個既有帳號，或改這個帳號擁有的資料」的每一條寫入路徑，都收進同一個入口：先鎖住帳號、在鎖內重讀、確認仍符合這個動作的前提，之後才寫入。繞過入口的程式會讓 CI 失敗，不靠文件提醒。

## What Changes

路徑編號 #1–#25 沿用 `system-analysis.md` §寫入路徑盤點。決議 1–11 指 issue #1017 兩則「維護者決議（2026-12-11，問答）」，決議 12 指之後的決議留言（已鎖帳號改成執行時保證）。

- **帳號寫入入口**（system-design §入口的介面；決議 2、3、5）
  - `account` 模組新增 async 與 sync 兩版入口，固定做三步：鎖住帳號列、在鎖內重讀、確認帳號存在。其餘前提由每個動作自己宣告：
    - 可登入：啟用中，而且未刪除。
    - 未刪除。
    - 只要求存在。
    - 另外可以宣告「憑證未變」（憑證版本、密碼、Google 連結三者一起比）或「Email 仍是讀到的那一個」。
  - 入口只回報哪一個前提不成立，共五種：不存在、已刪除、已停用、憑證已變、Email 已變。使用者看到的結果仍由各路徑決定，維持各規格現在的寫法。
  - 入口交回的「已鎖帳號」只在同一個 session、同一筆交易內有效。帳號擁有資料的寫入方法都改成收它，不再收帳號 id。
  - 已鎖帳號只由入口在前提全部成立後簽發；帳號列鎖只交回帳號資料。寫入方法收到入口簽發以外的東西時，在送出任何語句之前就以程式錯誤結束（決議 12，system-design §已鎖帳號只由入口簽發）。
  - 一筆交易只鎖一個帳號。唯一的例外是 #20 降級與 #21 停用、啟用：這兩條先鎖住所有啟用中的系統管理員，再鎖目標帳號。「至少留一位啟用中的系統管理員」仍由 06-01 的這兩條路自己檢查。
- **25 條路徑的遷移**（system-design §25 條路徑的遷移、§鎖的順序、§交易外的步驟；決議 1、4、6、10）
  - 改走入口的路徑有：登入（#1–#3）、延續登入狀態（#4）、改個人資料與頭像（#6）、存通知設定（#7）、改密碼（#8）、送出新 Email、重新寄送與寄不出時的還原（#9–#11）、點換 Email 連結（#12）、連結與更換 Google 帳號（#13、#14）、申請重設與用連結設定密碼（#15、#16）、使用者管理的編輯、停用、啟用、刪除與重發（#19–#22），以及每日頭像回收與孤兒掃描（#23，走同步版）。新建帳號的 #17、#18 在建立之後才經入口，交給後續寫入使用。
  - 不經入口的有：登出（#5）、保留與清除（#24）、建立 Seeder 管理員（#25）。
  - 要求「憑證未變」的只有 #1–#3、#8、#9、#13、#14。#12 與 #16 只宣告「可登入」：一次性連結本身就是憑證，已經在鎖內檢查過（決議 10）。
  - 舊鎖法全部刪除：`lock_for_sign_in`、`_lock_for_refresh`、`lock`、`lock_if_credentials_unchanged`、`set_password_if_unchanged`、`link_google_if_unchanged`、`change_email_if_unchanged`、`ProfileService._locked_account`、`PasswordResetService._locked`、`UserInvitationService._recheck` 的鎖、兩份 `_lock_target`、`lock_active_admins`、`lock_user_and_get_avatar`。
  - 外部步驟一律在進入口之前做完，包括密碼雜湊、Google 往返、上傳與先寄後寫。
  - 鎖的先後固定為三步：管理員集合 → 目標帳號 → 帳號擁有的列。
- **四個缺口的修法**（system-design §四個缺口的修法）
  - #7 存通知設定：授權之後、寫入之前帳號被停用或刪除時，回 `401 AUTH_REQUIRED`，什麼都不寫。原本回 `200` 並寫入。
  - #10 重新寄送驗證信：讀過待驗證變更之後帳號被停用或刪除時，回 `401 AUTH_REQUIRED`，不寄信、不計次。原本回 `404 ACCOUNT_EMAIL_CHANGE_NOT_FOUND` 或 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN`。
  - #11 寄不出驗證信時的還原：還原那筆交易先經入口。使用者看得到的結果不變。
  - #16 用連結設定密碼：改成先鎖帳號、再用掉連結，`credential_version` 以鎖內讀到的值加一。和連結 Google 帳號交錯時，不再蓋掉對方加的那一；和停用同時進行時，在 PostgreSQL 上不再可能互相等待成死結。回應與錯誤碼不變。
- **點換 Email 連結拿掉 `409`**（api-contract §createEmailChangeVerification；system-design §點換 Email 連結拿掉的 409；決議 10）
  - 改成先鎖再讀之後，`ACCOUNT_UPDATE_CONFLICT` 的分支不會再發生，所以刪除。
  - `backend/openapi.json` 只有一處異動：`paths./api/v1/email-change-verifications.post.responses` 刪掉 `"409"`。
- **CI 檢查**（system-design §CI 檢查；agent-rules R8）
  - import-linter 新增 forbidden 契約 `Only the account write gate locks account rows`：除了入口，沒有任何程式能 import 帳號鎖。
  - 新增以 `ast` 解析的架構測試，有五條規則：
    - G1：repository 裡寫入帳號資料的方法沒有收已鎖帳號。
    - G2：service、router、`tasks.py` 直接改帳號資料。
    - G3：寫入方法收到的不是入口交回的帳號。
    - G4：在入口以外建構已鎖帳號。
    - G5：入口與列鎖以外指名列鎖，或任何程式注入列鎖、取用簽發憑據、繞過已鎖帳號的建構與唯讀限制；豁免以完整路徑判斷。
    - 決議 12 之後執行時保證是主要防線，G3、G4 退為輔助，讓錯誤在 CI 更早出現。
  - 違規訊息一律指向 `AccountWriteGate.enter`。G1 的例外清單每一項都寫理由。
  - 以 #942、#868 修正前的四份原始檔當反例，證明這些檢查會失敗。
- **並發測試**（system-design §並發測試；backend-agent-rules B7）
  - 入口、鎖的順序與四個缺口的測試，在 SQLite 與 PostgreSQL 都跑。
  - 既有約十個並發測試原本暫停在被刪除的方法上，改成暫停在注入的帳號鎖。業務斷言不變。
- **規則文件與常駐文件**（決議 8、11；system-design §常駐文件異動；api-contract §常駐文件異動）
  - `docs/development/rules/backend-agent-rules.mdx` 新增 B16「帳號寫入先經入口」，附上檢查方式。
  - `docs/development/rules/security-agent-rules.mdx` §OWASP 對照 改正已過期的 A07 列：停用、管理員改 Email、刪除都已實作憑證版本加一與撤銷。
  - `docs/diagrams/architecture/backend-modules.mdx` §account 加入口的說明。
  - `docs/diagrams/architecture/error-codes.mdx`：`AUTH_REQUIRED` 多兩個產生位置；`ACCOUNT_UPDATE_CONFLICT` 拿掉 `createEmailChangeVerification`。

**BREAKING**：否（api-contract §端點總覽）。

- #7、#10 改回的 `401 AUTH_REQUIRED` 已在 `openapi.json` 宣告。這也是同一個帳號在讀取時就已停用的結果，前端共用 client 原本就會處理。
- 拿掉的 `409` 是一個實際碰不到的結果。

沒有新端點、request／response 欄位、錯誤碼、資料表或 migration，也沒有畫面變更。

### 範圍外

- 06-02 角色設定的寫入（PR #992 的樂觀鎖）與 #723 註冊每小時上限不納入（決議 7）。它們是同類「重查」問題的前例，但不是帳號寫入。
- 規格書業務流程缺的寫入路徑不在本 change 補，之後另外用 spec-writing 處理（決議 9）：06-01 管理員編輯姓名與 Email、01-04 改通知設定與重新寄送驗證信、01-05 延續登入狀態，以及 PRD 沒有帳號狀態機。本 change 的 delta 追溯到這些規格的 §規格 小節。
- 不改 `docs/specs/` 任何需求（issue #1017 §附註），也不改任何授權或權限矩陣的格。
- 兩處持鎖時做外部步驟的既有設計不在本 change 改：#10 在鎖內以 Redis 計次，#23 在鎖內刪儲存物件（system-design §技術待決問題 第 1 題）。

### 引用的需求來源

- issue #1017 §修改目的、§現況、§預期調整、§附註；維護者決議 1–12
- `docs/specs/00-prd.mdx` §權限矩陣（01 帳號 R/E (o)、06 使用者管理 R/C/E/D）、§模組依賴
- 規格 01-01 §用 Email 與密碼登入、§用 Google 帳號登入、§卡控機制、Q11、Q12、Q18
- 規格 01-03 §申請重設密碼 第 11 條、§連結無法使用、Q13、Q15
- 規格 01-04 §卡控機制、§邊界情況、Q23、Q30、Q33、Q34、Q40、Q48
- 規格 01-05 §每一次操作都用最新的身分判定、§帳號被改動時登入狀態失效、§延續登入狀態與疑似被盜用、§卡控機制
- 規格 06-01 §編輯帳號、§停用與啟用、§刪除帳號、§卡控機制、§邊界情況、Q18、Q20
- `docs/development/rules/backend-agent-rules.mdx` B4、B7、B12；`security-agent-rules.mdx` S3、S4、§OWASP 對照 A07；`agent-rules.mdx` R8
- ADR-003 §D7、§D12、§D13；ADR-004 §D2、§D5；ADR-008 §D7

### 待決問題

- `system-analysis.md` §待決問題 1–9：已由決議 1–9 裁定。
- `system-design.md` 的維護者待決：已由決議 10、11 裁定。
- `system-design.md` §技術待決問題 1–3 不需維護者決定：
  - 第 1 題：維持現況，記為已知風險。
  - 第 2 題：由 backend-developer 實作時驗證。
  - 第 3 題：由 tasks 把「改既有測試的暫停點」和「新增測試」分開列。
- 目前沒有尚待維護者回答的項目，由 clarification 確認。

## Capabilities

### New Capabilities

無。CI 檢查放在既有的 `backend-code-boundaries` 底下。

### Modified Capabilities

- `backend-code-boundaries`：
  - 加三條 Requirement：「改帳號的寫入只經帳號寫入入口」、「已鎖帳號只由入口在前提成立後簽發」（決議 12）與「繞過帳號寫入入口時檢查失敗」，並以 #942、#868 修正前的四份反例當 Scenario。
  - 修改「契約集合以數量與名稱比對，並由常駐違規樣本證明有效」：契約從十三條變十四條。
  - 修改「檢查豁免必須帶理由與來源，過期即失敗」：新契約帶一條模組內的 `ignore_imports`（入口 → 鎖），`pyproject.toml` 的豁免從一條變兩條。Scenario「既有設定只有一條豁免」保留原名（validate 不允許在 MODIFIED 裡改既有 Scenario 的名稱），內容改成「兩條契約，每條各只有一條豁免」。
- `notification-preferences`：#7 加一個 Scenario：儲存時帳號剛被停用或刪除，回 `401 AUTH_REQUIRED`，不寫入。
- `account-email-change`：
  - #10 加一個 Scenario：重新寄送時帳號剛被停用或刪除，回 `401`，不寄信、不計次。
  - #11 加一個 Scenario：寄不出時的還原先經入口，帳號被刪除時不還原。
  - #12 加一條 Requirement「點換 Email 連結時同一帳號的其他改動先完成就依結果判斷」：另一筆改動先 commit 時，驗證等它結束後依結果回 `400` 或完成，不回 `409`。
  - Requirement「落地頁檢查連結沒有回應時可以重試」拿掉 `409 ACCOUNT_UPDATE_CONFLICT`；它的 Scenario「驗證時帳號剛被改過」改寫成落地頁看到的結果（失效面板或前往登入頁，不出現「重試」）。
- `password-reset`：#16 加兩個 Scenario：「先鎖帳號再用掉連結」，以及「與連結 Google 帳號交錯時不覆蓋憑證版本」。

`login-session`、`account-login`、`account-profile`、`account-password-change`、`google-account-link`、`user-management`、`self-registration` 的可觀察行為都不變。它們的條文也沒有提到舊鎖法名稱（已用 grep 核對），所以不寫 delta。

## Impact

- **後端程式**（`backend/app/modules/account/`）
  - 新增 `service/account_gate.py`、`repository/account_lock.py`、`repository/locked_account.py`。
  - 修改 15 個以上的帳號 service，以及帳號擁有資料的 repository 寫入方法簽章。
  - `router/auth.py` 的 `create_email_change_verification` 拿掉 `409` 宣告。
  - `may_sign_in` 從 `service/session.py` 搬到入口檔。
  - 不動 `backend/app/core/`，唯一例外是 `app/core/worker_db.py`：worker 的 session 改成直接建 `Session`，讓列鎖的確切型別檢查認得它（決議 12 的後續，system-design §worker 的 session 與其餘測試的搬遷）。
- **檢查**
  - `backend/pyproject.toml` 新增 import-linter 契約。
  - `backend/tests/unit/test_layer_boundaries.py` 的契約名稱集合加一條。
  - 新增 `backend/tests/unit/test_account_write_gate.py`、`backend/tests/support/account_write_gate_check.py`，以及 `backend/tests/unit/fixtures/account_write_gate/` 底下的四份反例。
- **測試**
  - 新增 `backend/tests/integration/account/` 底下的入口、鎖順序與四個缺口的測試。
  - 改寫既有並發測試的暫停點。
  - CI 的 `backend-sqlite` 與 `backend-postgres` job 都會跑；進行中的 change `pytest-xdist` 的每個行程一個資料庫前提照舊適用。
- **API 與前端**
  - `backend/openapi.json` 只有一處刪除，經 `pnpm api:sync` 重新匯出。
  - `frontend/src/api/generated/label-suite.ts` 預期不變。
  - 是否刪掉 `frontend/src/features/auth/email-verification/use-verify-email-change-controller.ts` 對 `409` 的處理，以及對應的測試案例，由 tasks 決定；保留也不會出錯。
- **文件**
  - `docs/development/rules/backend-agent-rules.mdx`（B16）
  - `docs/development/rules/security-agent-rules.mdx`（A07 列）
  - `docs/diagrams/architecture/backend-modules.mdx`
  - `docs/diagrams/architecture/error-codes.mdx`
  - `endpoint-authorization.mdx`、`frontend-routes.mdx`、資料字典與 ER 都不改。
- **資料庫**：無資料模型異動，無 migration。鎖沿用對 `users.updated_at` 的自我指派 `UPDATE`，兩種資料庫的行為與現在相同。
- **風險**
  - 改動面廣，大約涵蓋 25 條路徑。
  - 既有並發測試的暫停點要整批改寫，審查時要確認斷言沒有被放寬。
  - 已鎖帳號判斷「仍在同一筆交易」的做法要在兩種資料庫各自驗證（system-design §技術待決問題 第 2 題）。
