# Design

## Context

動機與範圍見 [proposal.md](./proposal.md) §Why、§What Changes；需求與決議以 [clarification.md](./clarification.md) 為準（Q0a～Q9、技術預設）。本份只記決策與取捨，分層、類別、序列圖、欄位與錯誤碼不重抄，各決策指回 [system-design.md](./system-design.md)、[api-contract.md](./api-contract.md)、[ui-design.md](./ui-design.md) 的段落。

現況限制：

- 帳號、一次性連結、待驗證 Email 變更、登入狀態都在 `account` 模組（ADR-003 D14），稽核寫入有 `app.core.audit`（#757），權限鍵 `admin.user_management.view`、`admin.user_management.manage` 已登錄且對系統管理員固定開（06-02 §固定格不能改）
- `MailService.send_now` 能同步寄一次並回報 `SENT`／`FAILED`／`NOT_CONFIGURED`；沒有寄信服務時 `record_unsent_link` 把連結寫進專用紀錄
- backend-agent-rules B4 禁止在交易裡做外部呼叫、禁止把「寄完信再 commit」當預設做法；B11 限制檔案 400 行、函式複雜度 10；前端 F12 限制檔案 300 行、函式 80 行
- 前端還沒有任何系統管理頁，`/admin/user-management` 只在 `lib/route-paths.ts` 有常數、側欄有連結，路由沒有註冊
- Q9 的文案已由維護者核可（ui-design §文案，見 D16）

## Goals / Non-Goals

**Goals:**

- 七個端點與一頁畫面交付 06-01 S01、S03～S61 與五批移交（01-05-S11、S18、S31、S38；01-04-S89；07-01-S08、S22、S24、S49）
- 寄信與寫入的順序讓「寄不出去就什麼都不寫」在兩種資料庫都成立，且不在交易裡等網路
- Seeder 管理員的保護在 API 與資料庫兩層都成立
- 停用與改 Email 的連帶後果（登入狀態、一次性連結、待驗證 Email 變更、異動紀錄）在同一筆交易全部生效或全部不生效

**Non-Goals:**

- 06-02 角色設定頁與 06-01-S02 的驗收（移交 #729，Q3）
- 稽核紀錄個資的保留期去識別化（#934）；帳號的刪除與匿名化的觸發
- 異動紀錄面板的分頁或「載入更多」（技術預設 T12、UI-11）
- 為 SQLite 的非 ASCII 大小寫搜尋新增正規化搜尋欄或索引（技術預設 T10）

## Decisions

### D1 程式全放 `account` 模組，切成唯讀、編輯與邀請三個 service

依 system-design §元件清單：`UserDirectoryService`（唯讀、不 commit）、`UserAdminService`（編輯、停用、啟用，擁有交易）、`UserInvitationService`（新增與重發，擁有交易與寄信順序），router 另開 `router/users.py`，repository 另開 `managed_users.py`、`account_changes.py`。

- **為什麼**：06-01 讀寫的四張表都歸 `account`，沒有跨模組呼叫；三個 service 的交易邊界不同（唯讀、單一交易、先寄後寫），併成一個會讓同一檔同時擁有兩種交易順序，也逼近 B11 的 400 行
- **替代方案**：併進既有 `router/auth.py`、`router/profile.py`、`UserRepository`——三者已近 B11 上限，且 `UserRepository` 只做單列與憑證寫入（system-design §元件清單「搜過什麼」欄），否決

### D2 新增與重發採「先寄後寫」，作為 B4 的明文例外（Q1）

依 system-design §交易與寄信的順序：唯讀檢查後結束交易 → 在記憶體產生帳號識別碼與權杖 → `send_now`（10 秒逾時、不重試）→ `FAILED` 回 `503 ACCOUNT_SETUP_MAIL_FAILED`、什麼都不寫；`SENT` 或 `NOT_CONFIGURED` 才開新交易寫帳號（或作廢舊連結）、`invite` 連結與異動紀錄並 commit；`NOT_CONFIGURED` 在 commit 之後才 `record_unsent_link`。

- **為什麼**：稽核紀錄只能新增、無法補償刪除，只有先寄才能讓 S27「列表沒有該帳號」與 S47「異動紀錄沒有新增」成立（Q1 理由）
- **替代方案**：交易開著時寄（違反 B4、SQLite 整庫寫鎖最多 10 秒）；先寫後寄再補償（「新增」紀錄刪不掉）——都已在 system-design T1 否決
- **寄信期間帳號改變**：重發在寄出後的寫入交易鎖列重讀；若受邀者在寄信期間已設定密碼、連結 Google、被停用，或 Email 被改掉，回 `409 ACCOUNT_SETUP_NOT_PENDING`，不寫新連結、不作廢舊連結、不留異動紀錄（剛寄出的那封信的連結無法使用，與「寄出後寫入失敗」同一條已知限制）
- **時鐘**：`UserInvitationService` 要算連結的到期時間，依 backend-agent-rules B13 以建構子注入 `clock: Clock = utc_now`；本次新增的 service 凡要取現在時間（`UserAdminService` 寫作廢時間）同樣注入，測試注入固定時鐘
- **失敗注入的驗證**：信寄出（`SENT`）之後讓 commit 失敗、讓稽核寫入失敗，各驗帳號、連結、稽核三種列在兩種資料庫都被 rollback，回應是 api-contract 約定的錯誤（稽核寫入失敗為 `500 INTERNAL_ERROR`，見 D7）
- **規則面**：這是 B4「把寄完信再 commit 當成預設做法」的例外，由 `[@technical-writer]` 寫進 `docs/development/rules/backend-agent-rules.mdx` B4 的「例外」列，程式註解指回該列

### D3 「尚未設定密碼」與「信未寄出」由後端推導，取代 #724 D19 的定義（Q2、Q5）

依 system-design §「設定密碼狀態」與「信未寄出」的推導，以單一模組內函式判定：`passwordSetupPending` ＝沒有本地密碼且沒有連結 Google；`setupMailUnsent` ＝`passwordSetupPending` 且啟用中且部署沒有寄信服務。重發的卡控用同一個函式加上「啟用中」，不符回 `409 ACCOUNT_SETUP_NOT_PENDING`（api-contract §createPasswordSetupMail）。前端只讀這兩個布林，不自己組條件（ui-design §資料來源）。

- **為什麼**：已能用 Google 登入的人沒有在等連結；停用時連結已作廢，對停用帳號重發沒有用途
- **替代方案**：只看 `hashed_password IS NULL`（#724 D19）會讓連結過 Google 的帳號出現「重發」與「信未寄出」，Q2 否決

### D4 改到角色或啟用狀態時先鎖全部啟用中的系統管理員列，再鎖目標列

依 system-design §交易與寄信的順序 末段：固定鎖序避免兩個請求互等；最後一位系統管理員的計數不看 `is_seeder`、不算已匿名化的帳號（Q7）。後到的請求在兩種資料庫都等前一個的鎖（PostgreSQL 的列鎖、SQLite 的寫鎖與 5 秒 busy timeout），拿到鎖後重讀再判；只有在 SQLite 等超過 busy timeout 時才 rollback 回 `409 ACCOUNT_UPDATE_CONFLICT`、不重試。

- **為什麼**：S41 要「兩位同時停用對方只有一個成功」，檢查與更新必須在同一個原子操作
- **取捨**：S41 的後到者在兩種資料庫都等鎖後得到 `ACCOUNT_LAST_ADMIN`，只有一個成功；技術預設 T13 原本接受 SQLite 回 `ACCOUNT_UPDATE_CONFLICT`，實作後改以等鎖的結果為準（主 session 決定，照實作接受），`ACCOUNT_UPDATE_CONFLICT` 只在等鎖超過 busy timeout 時出現
- **測試資料**：S34、S40、S41 用沒有 Seeder 管理員的資料驗（技術預設 T9）

### D5 Seeder 保護加資料庫觸發器

依 system-design §資料模型異動：新 Alembic revision（`down_revision` 為 `bf7c320e6b58`）在 `users` 加觸發器，擋 Seeder 列被停用、被改成 `super_admin` 以外的角色、`is_seeder` 被 `UPDATE` 改變（兩個方向）、Seeder 列被 `DELETE`。PostgreSQL 用一個 `plpgsql` 函式加列觸發器，SQLite 用三個帶 `WHEN` 的觸發器；兩者都被包成 `IntegrityError`。API 層另以 service 的卡控回 `409 ACCOUNT_SEEDER_PROTECTED`，觸發器是最後一層。

- **為什麼**：既有 capability 已要求「SQLite 與 PostgreSQL 都 MUST 在資料庫層阻擋」，字典把這層留給 06-01
- **替代方案**：只在 service 擋——繞過 API 的直接寫入擋不住，不符 S39

### D6 停用與改 Email 的連帶後果在同一筆交易，改自己時回應清 cookie（Q8）

停用與改 Email 在同一筆交易：撤銷全部登入狀態（不寫登出時間）、`credential_version` 加一、作廢未使用的一次性連結、刪除待驗證的 Email 變更（api-contract §updateUser「效果」、§updateAccountStatus）。目標是操作者自己時回應帶 `thisDeviceSignedOut: true` 並清掉這一台的三個登入 cookie，前端清快取後前往登入頁。降級自己不特別處理：下一個請求 `403`，前端使登入狀態查詢失效，守門帶回儀表板。

- **為什麼**：01-05 §四種改動「操作者現在這一台也要回到登入頁」；01-04 Q34 要求同時取消待驗證變更
- **替代方案**：改自己 Email 時不清 cookie、等下一個請求 `401`（system-design T5 方案 b）——畫面會停在一個已經不能操作的列表，Q8 否決

### D7 六種異動各登錄一個稽核動作，同交易寫入，寫不進去整件事失敗

依 system-design §給使用者的介面說明：在 `app/core/audit_registry.py` 登錄 `user.created`、`user.updated`、`user.role_changed`、`user.deactivated`、`user.activated`、`user.setup_mail_resent`，Email 與姓名標個資。`PUT /users/{userId}` 姓名或 Email 有改寫一筆 `updated`、角色有改寫一筆 `roleChanged`；值都沒變時不寫、照樣 `200`。稽核寫入失敗不接住，由請求的交易 rollback、回 `500 INTERNAL_ERROR`（S53）。六個動作的整合測試都在資料庫驗 `actor_user_id`、`actor_role` 等於發出請求的登入者與他在請求當下的角色；降級自己那一筆的 `actor_role` 仍是 `super_admin`。讀取由 `AccountChangeRepository` 依 `(target_type, target_id, occurred_at)` 查，回應只含 api-contract §listAccountChanges 列出的欄位，不回 `details`、`request_id`、`actor_role`。

- **為什麼**：06-01 §卡控機制「不會出現有異動卻沒有紀錄」；`core.audit` 不提供讀取，由讀的模組自己查（`backend-modules.mdx` §稽核紀錄）
- **替代方案**：把編輯與角色變更合成一筆——06-01 把「角色變更」列為獨立的操作類型，否決

### D8 新增五個錯誤碼，重複 Email 不沿用 `ACCOUNT_EMAIL_IN_USE`

依 api-contract §常駐文件異動：`ACCOUNT_USER_EMAIL_EXISTS`、`ACCOUNT_SETUP_MAIL_FAILED`、`ACCOUNT_SEEDER_PROTECTED`、`ACCOUNT_LAST_ADMIN`、`ACCOUNT_SETUP_NOT_PENDING`。

錯誤句的分工照 api-agent-rules [A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：

- **後端**：已核可的 ER-* 句子中，作為錯誤碼訊息的那幾句是後端 i18n 訊息，寫進 `backend/app/i18n/{en,zh-TW}/messages.json`，依 `Accept-Language` 回在外層 `message`。對應以 api-contract §共用約定 的表為準：`ACCOUNT_USER_EMAIL_EXISTS` 為 ER-01（06-01 的「Email 已存在」，技術預設 T8）、`ACCOUNT_SETUP_MAIL_FAILED` 為 ER-02、`ACCOUNT_SETUP_NOT_PENDING` 為 ER-05、`ACCOUNT_SEEDER_PROTECTED` 為 ER-09、`ACCOUNT_LAST_ADMIN` 為 ER-12，並校正 `error-codes.mdx` 的暫訂句。`ACCOUNT_UPDATE_CONFLICT`、`INTERNAL_ERROR` 與 `NOT_FOUND` 是全站共用碼，訊息維持現行、不改。後端整合測試對每個碼在 `en` 與 `zh-TW` 各驗一次 `message` 字面
- **前端**：後端 `message` 一律原文顯示，不依碼重新翻譯、不比對訊息文字、語言檔不複製後端句子；`code` 只用來決定流程（選哪個介面句子、使哪些查詢失效、表單保留或關閉、是否前往登入頁）。錯誤 toast 的組法分三類：
  - `ACCOUNT_USER_EMAIL_EXISTS`、`ACCOUNT_SETUP_MAIL_FAILED`、`ACCOUNT_SETUP_NOT_PENDING`：**標題是後端 `message`**（ER-01、ER-02、ER-05），補充說明是前端文字（填入的電子郵件；新增時 ER-03、重發時 ER-04；ER-06）
  - `ACCOUNT_SEEDER_PROTECTED`、`ACCOUNT_LAST_ADMIN`：**標題是前端文字、依操作選**（停用 ER-07、降級 ER-08；停用 ER-10、降級 ER-11），補充說明是後端 `message`（ER-09、ER-12）
  - `ACCOUNT_UPDATE_CONFLICT`、`INTERNAL_ERROR`（含稽核寫入失敗，S53）、`NOT_FOUND`：前兩個的標題是 ER-13，補充說明分別是 ER-14（列表已重新整理、請再試一次）與 ER-15（帳號維持原狀）；`NOT_FOUND` 的標題是 ER-16、補充說明是 ER-17（列表已重新整理）。這些都是前端的頁面狀態文字，不論後端回什麼都照顯示。理由：這三個是全站共用碼，全站訊息不能描述本頁的狀態，而 A8 禁止的是重新翻譯或複製後端訊息，不是頁面狀態的介面文字
- 前端語言檔只放表單驗證、上述前端文字（標題、補充說明）、按鈕與標籤等純介面字句（ui-design §提示文字、§文案）

- **替代方案**：沿用 `ACCOUNT_EMAIL_IN_USE`——訊息與 S26 不同，A8 又不准前端改寫後端訊息，否決
- **替代方案**：前端依碼查語言檔顯示 ER-* 句子——等於前端重新翻譯後端錯誤，違反 A8，否決

### D9 已匿名化的帳號不在本頁出現（Q7）

列表加 `anonymized_at IS NULL`；`getUser`、`updateUser`、`updateAccountStatus`、`createPasswordSetupMail`、`listAccountChanges` 對已匿名化的帳號一律 `404 NOT_FOUND`，訊息與路由找不到相同；最後一位系統管理員的計數不算它。異動紀錄的操作者照 `users.name` 目前的值顯示。

### D10 改受邀者的 Email 不自動補寄（Q6）

`updateUser` 維持一筆交易、不碰寄信：改 Email 只作廢舊連結。前端在儲存成功、而目標是尚未設定密碼的帳號時，於「帳號資訊已更新」之外顯示提醒重發的補充說明（ui-design §提示文字，TS-06）。

### D11 前端：守門、頁面與 feature 照 ui-design 元件樹

路由 `/admin/user-management` 包在 `RequireAuthRoute`、外殼與新守門 `RequireSystemAdminRoute`（`frontend/src/features/auth/route-guards.tsx`）裡，`handle` 宣告 `roleIndicator: "systemAdmin"`、`adminSubKey: "userManagement"`（ui-design §常駐文件異動、§響應式與無障礙）。業務元件放 `frontend/src/features/admin/`（`user-management/`、`audit-log/`、根層 `admin-tabs.tsx`），只經 `features/admin/index.ts` 匯出，不 import `features/auth` 與 `features/app-shell`，需要的東西由頁面以 props 傳入。新原語 `content-tabs`、`data-table`、`list-toolbar`、`pagination`、`sheet` 放 `frontend/src/components/ui/`，`button` 加 `xs` 與四種淡色變體、`toast` 加選用補充說明；新原語同步補 `design/system/components/<元件>.md` 的「程式實作」、`design/system/screen-inventory.md` 與元件展示頁。位置全部照 ui-design §元件樹，本份不另選。

- **403 的處理**：頁中任何請求回 `403` 時清掉 `listUsers`、`listAccountChanges` 快取、使 `getCurrentSession` 失效並重查，由守門依新角色帶走（ui-design §畫面狀態「無權限」）
- **網址狀態**：`q`、`role`、`status`、`limit`、`offset`，`status` 與 API 同值 `active`／`inactive`（技術預設 UI-12；ui-design §URL 狀態）

### D12 「角色設定」分頁連到 `ROLE_SETTINGS_HREF`（Q3）

分頁照 prototype 連到 `/admin/role-settings`；06-02 落地前那個位址沒有註冊，經 `/` 落到儀表板，與側欄次選單現況一致。06-01-S02 的驗收移交 #729。

### D13 搜尋與列表的資料庫差異照現況接受（技術預設 T10）

姓名比對用 `lower()`，SQLite 只轉 ASCII；Email 存正規化後的值，兩邊一致；`%`、`_`、`\` 跳脫成一般字元。不加索引，排序 `created_at DESC, id DESC`。整合測試在兩種資料庫都用 ASCII 與中文案例。

### D14 異動紀錄端點照共用分頁，面板固定讀一頁 100 筆（技術預設 T12、UI-11）

端點預設 20、上限 100（api-contract §listAccountChanges）；面板以 `limit=100`、`offset=0` 讀一次，不加分頁控制項。

### D15 設定密碼信中英雙語、繁中在前，與重設信共用組連結的函式（Q9、system-design T7）

`PasswordSetupMailComposer` 的 `kind` 為 `password_setup`，內容只有收件人姓名、平台名稱、一條連結、24 小時內有效且只能用一次；連結形式沿用 `/account/reset-password#token=…`（#724 D24），與 `PasswordResetMailComposer` 共用同一個模組內組連結的函式。信件字面照 ui-design §文案 ML-01～ML-07。

### D16 文案依已核可的 ui-design §文案 實作（Q9）

維護者 2026-12-04 核可 ui-design §文案 整張表（artifact <https://claude.ai/artifact/9ZPFoWX5u74kLPWoEStRVu>），並裁定 UI-14（登入頁不加句子，DS-06 不用）、UI-15（停用自己用 DS-02 的警示）、UI-16（設定密碼信寫出 24 小時有效，ML-06）、UI-17（prototype 有英文的照 prototype，新列寫 password setup email，品牌字 Email）。前端兩語語言檔（錯誤 toast 中屬前端文字的句子：ER-03、ER-04、ER-06、ER-07、ER-08、ER-10、ER-11、ER-13～ER-17）、後端新錯誤碼的兩語訊息（ER-01、ER-02、ER-05、ER-09、ER-12，toast 怎麼組見 D8）與設定密碼信都直接寫定稿字面，以編號（TS-、DS-、FM-、ER-、AL-、ST-、ML-）對照；specs 的 THEN 已寫入定稿字面並附編號。

## Risks / Trade-offs

- [信寄出後寫入失敗（同時新增同一個 Email、資料庫故障），收件人拿到一條不存在的連結] → 打開只看到「連結無法使用」，可從申請頁重新申請或請管理員重發；記進 `backend-modules.mdx` §已知限制（system-design §交易與寄信的順序、T1）
- [新增與重發的回應最慢約 10 秒（寄信逾時）] → 前端送出中按鈕 loading 並停用、同一請求回來前不能再送（ui-design §互動與表單）
- [SQLite 的姓名搜尋對含大寫非 ASCII 字母的姓名不分大小寫會失效] → 接受（T10）；中文姓名不受影響，Email 兩邊一致
- [觸發器讓未來任何停用、降級或刪除 Seeder 列的程式在資料庫層失敗] → 這正是要的行為；觸發器以 `IntegrityError` 浮出，service 先以 `409` 擋下，觸發器只在繞過 service 時才會被打到
- [SQLite 的寫鎖等超過 5 秒 busy timeout 時，S41 的後到者會得到 `ACCOUNT_UPDATE_CONFLICT` 而不是 `ACCOUNT_LAST_ADMIN`] → 接受；兩種錯誤碼都什麼都不寫，平台仍有一位啟用中的系統管理員，前端兩個碼都使列表失效（D4）
- [錯誤 toast 與 modal 對話框同時開著時，Radix Dialog 會把外部設成 `aria-hidden`] → 實作確認 toast 讀得到、按得到；做不到就停下回報，不自行改成對話框內橫幅（ui-design §無障礙要點）

## Migration Plan

1. 部署含新 Alembic revision 的版本：`alembic upgrade head` 在 `users` 建觸發器（PostgreSQL 另建函式）；不動欄位、索引與資料，SQLite 不必重建表
2. 既有 Seeder 列不受影響：觸發器只擋之後的 `UPDATE`／`DELETE`，初始化指令以 `INSERT` 寫入 Seeder 標記，S59～S61 行為不變
3. `audit_events` 只新增列，不需 migration
4. **回滾**：`alembic downgrade -1` drop 觸發器（PostgreSQL 另 drop 函式），資料不變；再退回前一版程式。七個端點都是新增、沒有既有呼叫端，退版不影響其他畫面；已寫入的 `user.*` 稽核列保留（只新增表，舊版不讀這些動作）
5. 兩種資料庫都要跑 upgrade、downgrade、再 upgrade 的往返測試（`backend/tests/integration/test_migrations.py`）

## Open Questions

無。
