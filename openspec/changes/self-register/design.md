# Design

## Context

動機見 `proposal.md` §Why；行為以 `specs/` 為準。本份只記實作前要定下的技術決策，已在上游寫過的不重寫：

- 後端分層、元件、兩個請求的步驟與交易、序列圖、資料模型、權限檢查點：`system-design.md`
- 端點欄位、錯誤碼、遮蔽：`api-contract.md`
- 路由、元件樹、資料來源、畫面狀態、i18n 字串、無障礙：`ui-design.md`
- 規格需求的決議（01-02 Q11–Q21）與技術預設 D1–D16：`clarification.md`

現況限制：

- `account` 模組已有登入狀態（`SessionService.start`）、守門（`PublicOnlyRoute`）與 `getAuthOptions` 的 `selfRegistrationEnabled`（#719）；寄信能力 `app.mail` 的 `MailService.enqueue` 已落地（#756），寄信服務的網址在 `app/mail/transport.py` 寫死為正式位址
- 密碼組成規則在 `service/seeder.py`、Email 形狀規則在 `scripts/create_seeder.py`，schema 層 import 不到 service（import-linter 的 layers 契約）
- e2e 自起的後端目前既沒有寄信服務也沒有 Google 設定，`e2e/account/login-page.spec.ts` 與 `login.spec.ts` 有斷言依賴「真實後端兩者都沒開」
- `ui-design.md` 的落地頁仍把「平台沒有回應」標成 UQ-4 待決；clarification Q11（01-02 Q21）已定案，本份 D12 依 clarification 與 01-02 §註冊成功 第 7–9 條補上做法

## Goals / Non-Goals

**Goals:**

- 兩條 Email 路徑在回應、錯誤與後端呼叫序列上可被測試證明相同，而且不靠量時間
- e2e 能以真實後端走完「送出 → 取得連結 → 點連結 → 進儀表板」，並驗到 #719 移交的四組 Scenario
- 「連結無法使用」面板、i18n 鍵、錯誤碼 `ACCOUNT_LINK_UNUSABLE` 與 `PUBLIC_BASE_URL` 做成 #724 可直接沿用的形狀

**Non-Goals:**

- 過期請求的全域清除排程（clarification Q14，併入 #726）
- 稽核紀錄與通知系統管理員（clarification D1）
- 01-02 業務流程圖的重新生成、prototype `verify-email.html` 補「重試」狀態、設計交付包補說明卡視圖（clarification D14）：都另案處理，見 `tasks.md` §範圍外
- 不另抽 `one-time-link` capability（clarification D10）

## Decisions

### D1 後端元件、檔案與分層照 system-design

照 `system-design.md` §目錄、§元件清單、§Class Diagram 實作，不新增業務模組。只補一處：`RegistrationService` 的依賴工廠 `get_registration_service` 從 `request.app.state` 取得 `mail_service` 與 `settings.public_base_url`，組好 `RegistrationMailComposer` 與 `RegistrationPolicy` 再注入；service 本身不讀 `app.state`，單元測試可直接以替身建構。

替代方案：把 composer 做成模組層級的單例讀環境變數。不採用：測試要改環境變數才能換網址，也違反「設定只經 `Settings`」（backend-agent-rules B10）。

### D2 `RegistrationPolicy` 的值依 01-02 Q11、Q14 定案

| 欄位                       | 值        | 依據                                                                  |
| :------------------------- | :-------- | :-------------------------------------------------------------------- |
| `link_ttl`                 | 30 分鐘   | 01-02 Q11                                                             |
| `supersede_previous`       | 真        | 01-02 Q11                                                             |
| `max_per_window`／`window` | 5／1 小時 | 01-02 Q14                                                             |
| `retention_after_expiry`   | 30 分鐘   | `system-design.md` §註冊請求的狀態（`link_ttl + retention ≥ window`） |

`supersede_previous` 已定案為真，所以部分唯一索引 `(email) WHERE used_at IS NULL AND invalidated_at IS NULL` 一律建立；`system-design.md` 寫的「為假時拿掉索引」分支不實作，`RegistrationPolicy` 仍保留這個欄位但只接受真（建構時為假丟 `ValueError`），避免索引與設定不一致。

替代方案：把四個值做成環境變數。不採用：規格定的是業務規則，不是部署選項。

### D3 送出回 `202`，並補 api-agent-rules A1

依 clarification Q12，`createRegistration` 回 `202`、envelope、不帶 `Location`（理由見 `api-contract.md` §createRegistration Response）。`docs/development/rules/api-agent-rules.mdx` A1 的成功碼清單加一句：`202` 用於「已受理、在背景處理、回應不得確認建立了什麼」，仍包 envelope、不帶 `Location`；決策紀錄加一列。由 `[@technical-writer]` 在後端端點落地之後寫，條文要能對到實際的 `openapi.json`。

FastAPI 的 `status_code=202` 讓 `openapi.json` 的成功回應落在 `202`；Orval 產生的 hook 以 `202` 為成功型別，前端 mutator 不需改。

### D4 兩條 Email 路徑以替身斷言呼叫序列，不量時間

依 clarification D9：服務層單元測試以記錄呼叫的替身（`UserRepository`、`RegistrationRequestRepository`、`PasswordHasher`、`MailService`）分別跑「已有帳號」「沒有帳號」「已有帳號但停用」「只連 Google」四種情況，斷言替身的呼叫名稱與次數序列逐項相同（`get_by_email` 1、`hash` 1、`count_since` 1、`invalidate_open_for_email` 1、`add` 1、commit 1、`enqueue` 1），只有 composer 被呼叫的方法不同。整合測試在兩種資料庫上以真實端點送出，斷言兩個回應 body 除 `data.email`、`timestamp`、`traceId` 外位元組相同。被次數上限擋下與 `503` 兩條也各做一組相同的比對。

替代方案：量回應時間並比較分佈。不採用：CI 上不穩定（`system-design.md` T10）。

### D5 錯誤碼與訊息的字面依 01-02 Q18

三個新錯誤碼照 `api-contract.md`。`app/i18n/{zh-TW,en}/messages.json` 的值：

| 錯誤碼                                   | zh-TW                          | en                                                         |
| :--------------------------------------- | :----------------------------- | :--------------------------------------------------------- |
| `ACCOUNT_REGISTRATION_UNAVAILABLE`       | 目前不開放自行註冊             | Self-registration is closed                                |
| `ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE` | 平台暫時沒有回應，請稍後再試。 | The platform is not responding. Please try again later.    |
| `ACCOUNT_LINK_UNUSABLE`                  | 連結無法使用，請重新申請       | This link can no longer be used. Please request a new one. |

`api-contract.md` §createRegistration 的 `503` 列寫的是轉述字面「平台沒有回應，請稍後再試」並註明「以 clarification 定案為準」；clarification Q8（01-02 Q18）定為上表那一句，實作照上表，`error-codes.mdx` 也照上表寫。

### D6 `PUBLIC_BASE_URL` 只在 API 層的 `Settings`

依 clarification D3 與 `system-design.md` §信中連結的對外網址：欄位加在 `Settings`，不加在 `WorkerSettings`（連結在 API 組好，worker 只寄組好的內容）。驗證放在 `Settings` 的 model validator：格式（`http`／`https`、有主機、無查詢字串／fragment／帳密／CR／LF）、去掉結尾 `/`、`mail_configured()` 為真時必填。錯誤沿用既有 `ConfigError` 只點名變數與原因、不回顯值的做法。

### D7 寄信服務位址以 `RESEND_API_BASE_URL` 覆寫，只限 Lite 層

依 clarification D2（e2e 起收信替身取得連結）：

- `WorkerSettings` 加 `RESEND_API_BASE_URL`（API 與 worker 都會寄信，所以放在兩者共用的那一層）：未設或空字串為 `https://api.resend.com`；只收 `http`／`https` 加主機與連接埠，不得帶路徑、查詢字串、fragment、帳密；設了 `DATABASE_URL` 時有值即 `ConfigError`，與 `CELERY_TASK_ALWAYS_EAGER` 同一個護欄寫法
- `ResendTransport.from_settings` 從設定取得基底位址，送到 `{base}/emails`；`RESEND_EMAILS_URL` 常數改成正式基底位址的常數。標頭、冪等鍵、分類、逾時都不變；API（`MailService`）與 worker（`send_mail`）都經 `from_settings` 建 transport，兩邊自然一致
- 兩份編排檔都不傳這個變數；`.env.example` 在本機開發段落以註解列出

替代方案：(a)「點連結」只驗到整合測試層、e2e 不走完註冊。不採用：clarification D2 已選 e2e 收信替身，而且落地頁的守門、快取清除與跳轉只有 e2e 驗得到。(b) 用 `HTTPS_PROXY` 把對外請求導到替身。不採用：要替身做 TLS 中間人，且會攔到所有 `httpx` 請求。(c) 以環境變數覆寫完整的寄信 URL。不採用：基底加固定路徑讓驗證規則簡單（不得帶路徑），也不讓設定指到任意端點。

### D8 CSRF 與兩個端點的 router 細節

- `CSRF_EXEMPT_OPERATIONS` 加 `("POST", "/api/v1/registration-verifications")`（clarification D5）；`createRegistration` 不放行
- `create_registration` 以 `dependencies=[Depends(require_self_registration)]` 掛依賴，確保 `409` 先於 body 驗證（FastAPI 先解析路徑參數與依賴、再驗 body 的順序要以測試鎖住：`{}` body 在沒有寄信設定時回 `409` 不是 `422`）
- `create_registration_verification` 讀 `__Host-ls_rt` cookie（可能沒有）交給 `verify(..., replaced_refresh=...)`；成功時沿用 `SessionCookies.set_session`，失敗時不碰 cookie

### D9 密碼組成與 Email 形狀規則移到 `core/`

依 clarification D8：`password_meets_policy` 與 `MAX_PASSWORD_LENGTH` 從 `service/seeder.py` 移到 `core/passwords.py`，Email 形狀規則 `[^@\s]+@[^@\s]+` 從 `scripts/create_seeder.py` 移到 `core/email_identity.py`（命名 `email_has_valid_shape`）；Seeder、初始化指令與 `RegistrationRequest` 都改 import 新位置，行為不變（Seeder 既有測試照舊通過即為證據）。前端 `features/auth/` 的檢查以同一條正規式與同一組密碼條件寫，並各有一組與後端相同輸入表的單元測試。

### D10 兩種信的內容放常數，HTML 以固定骨架組成

依 clarification D9 與 `system-design.md` §兩種信：`service/registration_mail.py` 以模組常數保存兩種信的主旨與中英內文（主旨用 `system-design.md` 的草稿），純文字與 HTML 各一份；HTML 骨架是常數字串，只插入經 `html.escape` 的姓名與連結。兩種信的 `kind` 都是 `registration`。單元測試逐條驗 `specs/self-registration`「兩種信的內容」的 Scenario（含不得出現的字）。

### D11 Migration 與資料字典

- 一個 Alembic revision，`down_revision` 接在 `create_admin_permission_tables` 之後，建 `account_registration_request` 與四個索引（唯一 `token_hash`、`(email, created_at)`、`expires_at`、部分唯一 `(email)`；部分索引寫法同 `users.is_seeder` 的 `postgresql_where`／`sqlite_where`）與 `CHECK length(name) BETWEEN 1 AND 100`；每欄都有 comment（`database-migration`「每張資料表與每個欄位都有非空說明」）
- `downgrade` 直接 `drop_table`；欄位、限制以 `data-table-dictionary.mdx` §`account_registration_request` 為準
- 字典 §待決 第 4 列（有效期、作廢、次數上限尚未寫進 01-02）已由 01-02 Q11、Q14 解掉：`[@dba]` 依實作把該列移除或標已解決、把 `email` 列的「提案」字樣拿掉、標記這張表已落地與 revision 編號，再同步 ER 並跑 `pnpm check:er`

### D12 前端：路由、元件與落地頁的「平台沒有回應」狀態

路由、守門、元件樹、資料來源、狀態放置、i18n 鍵與無障礙照 `ui-design.md`，`PublicOnlyRoute` 加 `RegisterPage`，`VerifyEmailPage` 不包守門。補上 `ui-design.md` 沒寫的落地頁第四種結果（clarification Q11、01-02 §註冊成功 第 7–9 條）：

- `useVerifyEmailController` 的結果是 `pending | success | unusable | unavailable` 四種；權杖讀出後存在 controller 的 ref（只在記憶體），網址立即以 `replace` 清掉 fragment
- 驗證請求連線失敗、逾時、回應不是外層、`5xx` → `unavailable`；`400 ACCOUNT_LINK_UNUSABLE` 與 `422` → `unusable`（`422` 只會因為網址上的值被改壞，畫面上等同連結不能用）；權杖為空或超過 512 字元時不送請求，直接 `unusable`
- `unavailable` 面板：卡片標題沿用「完成註冊」、副標「連結尚未確認」、說明為 Q18 那一句、按鈕「重試」；以 `StatePanel` 的 error 變體組成，放 `features/auth/verify-email-unavailable-panel.tsx`，面板 `role="alert"`。視覺細節以維護者 2026-11-28 核可的 artifact 為準（https://claude.ai/artifact/AhRUHj8rAjWTJZuEEipLCN）
- 「重試」以 ref 裡的同一個權杖再送一次，送出中按鈕停用並顯示進行中指示（同步旗標擋同一輪渲染前的第二次點擊，同註冊頁送出）；結果再依上面規則分流
- 新增 i18n 鍵（`auth`，中英同時）：`verifyEmail.subtitlePending`「連結尚未確認」／`Link not yet confirmed`、`verifyEmail.retry`「重試」／`Try again`、`verifyEmail.unavailable`；`register.error.unavailable` 與 `verifyEmail.unavailable` 的值都是 Q18 那一句，另以單元測試斷言這兩個鍵與登入頁既有的 `login.error.unavailable` 在兩種語言都逐字相同（同一概念全站一句）
- 註冊頁的其他兩個 UQ 依 clarification：`register.error.nameTooLong` 用 D13 的字面；確認密碼欄前置圖示用 `LockKeyhole`（D15）；兩處 loading 用卡片骨架（D12）

替代方案：落地頁沒有回應時直接顯示「連結無法使用」。不採用：01-02 Q21 已定，且會讓連結其實可用的人去重新註冊。

### D13 註冊頁送出結果與快取

送出結果對到畫面照 `ui-design.md` §送出結果對到畫面；`409 ACCOUNT_REGISTRATION_UNAVAILABLE` 時除了換說明卡，再以 `invalidateQueries(getGetAuthOptionsQueryKey())` 讓登入頁也拿掉「前往註冊」。落地頁驗證成功時，先以 `markSignedOut` 同樣的條件（`removeQueries` 移除登入狀態以外的所有查詢）清掉前一位使用者的快取，再以 `reloadSessionState` 重查 `getCurrentSession`，然後顯示成功面板並在 2 秒後 `navigate(DASHBOARD_PATH, { replace: true })`。落地頁不包守門，所以登入狀態查詢變成已登入不會把頁面帶走。

### D14 e2e 部署：一個同時開寄信與 Google 的後端加收信替身

依 clarification D2：

- `e2e/playwright.config.ts` 預設跑法的後端 `webServer.env` 加 `RESEND_API_KEY`、`MAIL_FROM`、三個 `GOOGLE_*`（佔位值，旅程不點進 Google）、`PUBLIC_BASE_URL`（等於 `baseUrl.origin`）、`RESEND_API_BASE_URL`（收信替身位址）；另加第三個 `webServer` 起收信替身
- 收信替身是 `e2e/shared/mail-stub/` 下的一支 Node 程式（只用標準函式庫，不新增套件）：`POST /emails` 回 `200` 與一個訊息 id 並把 JSON body 存在記憶體；`GET /messages?to=<email>` 回那個收件者的信；`GET /health` 給 `webServer.url` 判斷就緒。位址只在設定檔決定，經 Playwright 的自訂 `use` 選項交給 `e2e/shared/fixtures/` 的 fixture，spec 檔與共用輔助都不含主機或埠
- 旅程從信的純文字內文取出連結，只取路徑與 fragment 以相對路徑開啟（`e2e-testing`「位址設定只集中在一處」）
- 既有依賴「真實後端兩者都沒開」的斷言改成攔截 `getAuthOptions`：`login-page.spec.ts` 的「沒有設定 Google 登入時登入頁不顯示 Google 入口 (real backend: neither set)」改為 stub、`login.spec.ts` 開頭註解與相關斷言、`google-callback.spec.ts` 開頭註解；「點前往註冊 (partial: link target only)」改為完整驗到達註冊頁
- e2e 自起的後端帶 `CELERY_TASK_ALWAYS_EAGER=true`（既有），信在 API 行程內同步寄到替身，不需要 Redis

替代方案：起兩個後端（一個兩者都關、一個兩者都開）。不採用：多一組埠與 `webServer`，而既有「兩者都關」的情境以 stub 驗即可；`account-login` 的後端行為已有整合測試。

### D15 常駐文件由寫那段程式的角色校正

依 `openspec/config.yaml` `rules.tasks`：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 由 `[@backend-developer]` 在後端群組最後校正；`frontend-routes.mdx` 與 `design/system/components/state-panel.md` 的「程式實作」路徑由 `[@frontend-developer]` 校正；字典與 ER 由 `[@dba]` 校正。這些文件在規劃階段已依上游先改（clarification P1），實作後只校正與程式不一致的地方。

## Risks / Trade-offs

- [已有帳號那條路也寫一列，存了別人替既有 Email 送出的姓名與密碼雜湊] → 權杖不寄出、列最多活 `link_ttl + retention` = 60 分鐘、沒有任何端點讀得到（clarification Q13）
- [過期請求只在送出時順手清除，長時間沒人送出時過期列會留著] → 本次接受（clarification Q14）；全域清除排程併入 #726，字典 §待決 保留那一列
- [PostgreSQL 上同一 Email 幾乎同時送出，`COUNT` 與 `INSERT` 之間沒有鎖，可能多寄一封] → 接受（clarification D6）；部分唯一索引撞到時重做一次第 6–7 步，第二次仍撞到回 `500`
- [排信失敗時第 6 步已作廢的舊連結不復原] → 接受（clarification D6）；畫面要使用者重試，重試會寄出新連結
- [`PUBLIC_BASE_URL` 是部署 BREAKING：已設寄信服務而沒補它的部署升級後拒絕啟動] → PR 說明寫升級注意事項；錯誤訊息點名 `PUBLIC_BASE_URL`
- [`RESEND_API_BASE_URL` 若在正式部署被設，信會寄到別處] → 設了 `DATABASE_URL` 時拒絕啟動，編排檔不傳；Lite 層部署者自行設定才會生效
- [e2e 後端改成開寄信與 Google 後，既有依賴「兩者都沒開」的 e2e 斷言會失敗] → D14 列出要改的檔案，排在同一個 task
- [Lite 層 `CELERY_TASK_ALWAYS_EAGER` 時寄送在請求內同步發生，寄信服務慢時回應變慢] → 兩條路徑都寄一封，仍相同；正式層走 worker
- [`ui-design.md` 沒有落地頁「平台沒有回應」狀態的元件與字串] → D12 依 clarification Q11 與 01-02 補上；視覺以核可的 artifact 為準；prototype 補畫另案（`tasks.md` §範圍外）

## Migration Plan

部署順序：

1. 已設寄信服務的部署在升級前於 `.env` 補 `PUBLIC_BASE_URL`（PR 說明的升級注意事項寫明）
2. 編排的 `migrate` 服務在後端之前執行 `alembic upgrade head`，新增 `account_registration_request`；這是純新增表，對既有資料沒有影響，兩種資料庫都不需要停機
3. 後端與前端照常重啟

回滾：

- 程式回滾到前一版後執行 `alembic downgrade <create_admin_permission_tables 的 revision>`，`drop_table` 刪掉這張表與索引；會丟掉一小時內尚未點連結的待驗證請求，已建立的帳號在 `users` 不受影響，還沒點連結的人要等新版再送出
- 不降 migration 而只回滾程式也可運作：舊版程式不讀這張表
- `PUBLIC_BASE_URL` 留在 `.env` 對舊版無害：舊版 `Settings` 沒有這個欄位，pydantic-settings 的預設 `extra="ignore"` 會忽略它（`app/core/config.py` 沒有改這個預設）
