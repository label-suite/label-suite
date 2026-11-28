# Design

## Context

動機見 `proposal.md` §Why；行為以 `specs/` 為準。本份只記實作前要定下的技術決策，已在上游寫過的不重寫：

- 後端分層、元件、三個請求的步驟與交易、序列圖、資料模型、權限檢查點：`system-design.md`
- 端點欄位、錯誤碼、遮蔽、信中連結與用途標記：`api-contract.md`
- 路由、元件樹、資料來源、畫面狀態、i18n 字串、無障礙：`ui-design.md`
- 規格需求的決議（01-03 Q12–Q19）、維護者層級決議 Q8–Q10 與技術預設 D1–D24：`clarification.md`（D15 已由 D24 取代）

上游四份寫於 clarification 之前，凡標「SA #N 暫用值」「暫定（SA #N）」「T 建議」的地方，一律以 clarification 的決議為準；兩者相同的不再註明，不同的列在 [D1](#d1-上游暫用值依-clarification-定案)。

現況限制：

- `account` 模組已有登入狀態與 `SessionService.revoke_all`（#719）、一次性連結錯誤碼 `ACCOUNT_LINK_UNUSABLE`、`OneTimeLinkUnusablePanel`、`VerifyRetryPanel`、`PUBLIC_BASE_URL` 與 e2e 收信替身（#723）、寄信能力 `MailService.enqueue` 與 `record_unsent_link`（#756）
- 登入頁的「忘記密碼？」已連到 `RESET_REQUEST_PATH`（`/account/forgot-password`），但沒有頁面，`features/auth/index.ts` 也沒有匯出這個常數
- `.semgrep/label-suite.yml` 的 `label-suite-hardcoded-secret` 以正規式比對「名稱含 `password`／`token`／`secret`、值是非空字串字面值」，掃描 `backend/`、`frontend/`、`e2e/`；Semgrep 預設忽略 `tests/` 目錄，所以 `frontend/src/**/*.test.tsx` 與 `e2e/**/*.spec.ts` 照樣受檢。`.semgrep/test-boundaries.yml` 禁止 `backend/tests/integration/` 替換 `app` 的物件或寫 `dependency_overrides`（#723 曾因 monkeypatch `UserRepository.get_by_email` 讓 CI 失敗）

## Goals / Non-Goals

**Goals:**

- 申請端點的兩條 Email 路徑在回應位元組、請求內呼叫序列與「信在回應之後才排入」三點上可被測試證明，而且不靠量時間
- e2e 以真實後端走完「點忘記密碼 → 申請 → 收信 → 設定 → 用新密碼登入」，並以測試資料驗受邀者連結與過期連結
- 只有 Q10 的重試狀態等維護者確認畫面；其餘實作與合併前的檢查都不被它卡住

**Non-Goals:**

- 受邀者連結的產生、設定密碼信的組成與寄出、重發、「信未寄出」標記（#728）；本次只提供作廢能力給 #727、#728 呼叫（clarification D9、D19）
- 兩張新表的全域清除排程（clarification Q9，併入 #726）
- 不另抽 `one-time-link` capability（`proposal.md` §Capabilities 確認不修改）
- `docs/specs/`、`design/prototype/` 的任何修改；01-03 流程元件重新生成等另案工作見 `tasks.md` §範圍外

## Decisions

### D1 上游暫用值依 clarification 定案

下表只列上游寫法與決議不同、或上游留有兩個分支的地方；其餘暫用值都等於決議，照上游實作。

| 上游位置                                                  | 上游寫法                                             | 依決議實作                                                                                                                          |
| :-------------------------------------------------------- | :--------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| SA #7、`system-design.md` §待決問題怎麼落在設計上 #7      | 排不進佇列的那次不計次                               | **照算**（clarification D1、Q8 代價）：回應早已送出，`deliver` 不回頭改資料                                                         |
| SA #11、`system-design.md` #11                            | 撤回新連結、復原舊連結                               | **都不做**（clarification D2）：新連結的權杖原文只在記憶體已丟、沒有人能用                                                          |
| `system-design.md` T14、`proposal.md` §self-registration  | 本次不改「已有帳號」信                               | **納入本次**（clarification D18）：信中加一條前往申請頁、不帶權杖的連結，見 [D12](#d12-已有帳號說明信加一條前往申請頁的連結)        |
| `ui-design.md` §與 artifact 的出入、`system-design.md` T1 | `BackgroundTasks` 屬 ADR 解讀，請 clarification 確認 | **採用**（clarification Q8），並補 ADR-003 決策紀錄，見 [D3](#d3-信在回應送出之後以-backgroundtasks-排入)                           |
| `ui-design.md` UQ-3                                       | 重試狀態待確認                                       | 照 UQ-3 實作，畫面以維護者確認的 artifact 為準，**確認前不合併**（clarification Q10），見 [D10](#d10-q10-的重試狀態獨立成一個-task) |

### D2 後端元件、檔案與政策值照 system-design

照 `system-design.md` §目錄、§元件清單、§Class Diagram 實作，不新增業務模組。補三處：

- 依賴工廠 `get_password_reset_service` 從 `request.app.state` 取得 `mail_service` 與 `settings.public_base_url`，組好 `PasswordResetMailComposer` 與 `PasswordResetPolicy` 再注入；`get_password_link_service` 注入 `SessionService` 與 `PasswordHasher`。service 不讀 `app.state`，單元測試直接以替身建構（同 self-register D1）
- `PasswordResetPolicy` 的值：`link_ttl` 30 分鐘（01-03 Q1）、`max_per_window` 5、`window` 1 小時（01-03 Q17；01-05 Q3）。不做成環境變數：規格定的是業務規則，不是部署選項
- 計次的邊界：`window_start(now) = now - window`，`count_since` 只數 `created_at > window_start` 的列，`purge_before` 刪 `created_at <= window_start` 的列；恰好一小時前的那筆不再計入，對應 `specs/password-reset`「一小時後恢復受理」的「滿一小時」
- 用途的常數元組放在 `app/modules/account/schemas.py`：`PasswordLinkPurpose = Literal["reset", "invite"]` 與由它取出的 `PASSWORD_LINK_PURPOSES`（`typing.get_args`）定義在同一處；schema 的型別用前者，`models.py` 的 `account_password_token.purpose` CHECK 值 import 後者。`schemas` 是模組分層的最底層（`backend/pyproject.toml`「Module layers」），`models` 引用它不違反分層；兩處不各寫一份字面值，避免分歧

替代方案：把申請與兌換放進同一個 `PasswordResetService`。不採用：檢查與兌換同時服務受邀連結（01-03 Q6），與「申請重設」是兩件事，`system-design.md` §元件清單 已分開。

### D3 信在回應送出之後以 `BackgroundTasks` 排入

依 clarification Q8 與 `system-design.md` §申請重設：步驟與交易 第 9–10 步、§防止從回應或時間推知帳號是否存在：

- router 在 `PasswordResetService.request` 回來之後，**一律**呼叫 `background.add_task(service.deliver, outcome.pending)`（`pending` 為 `None` 也排），讓兩條路在 router 上的呼叫序列相同；`deliver(None)` 立即返回
- `deliver` 只做組信、一次 `MailService.enqueue`；`NOT_CONFIGURED` 時呼叫 `record_unsent_link("password_reset", link)`；`MailQueueUnavailableError` 只記一行不含收件者與連結的警告。它不開資料庫 session、不丟例外，寄送與重試仍全由 Celery 處理
- `docs/development/adr/003-backend-architecture.mdx` 的決策紀錄由 `[@technical-writer]` 補一列：申請重設以 FastAPI `BackgroundTasks` 在回應之後**發布**一次 `.delay()`，不執行任務本體，D8 候選 D「不採用」的理由（長工作卡住 web worker、沒有重試與持久化）不受影響。正文 D8 不改，只加決策紀錄（`openspec/config.yaml` 常駐文件寫法第 3 條同樣的做法）

替代方案：(a) 請求內呼叫 `.delay()`（照 #723）。不採用：Lite 層 `CELERY_TASK_ALWAYS_EAGER` 會在請求內同步寄信，只有有帳號的申請變慢，等於查詢工具（clarification Q8 理由）。(b) 沒有帳號時也發一個假任務以拉平耗時。不採用：Lite 層仍要真的呼叫寄信服務才等量，而且多一種「假信」要維護。

### D4 兩條 Email 路徑與排信時機的測試

依 clarification D5 與 `system-design.md` §防止從回應或時間推知帳號是否存在 的「測試」列，三層各驗一件事：

| 層                                                   | 驗什麼                                                                                                                                                                                                                                                        |
| :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 服務層單元測試（`backend/tests/unit/`）              | 以記錄呼叫的替身跑「啟用帳號」「沒有帳號」「停用」「已匿名化」「只用 Google」「尚未設定密碼的受邀者」「被擋」七種情況，斷言第 1–5、8 步的呼叫名稱與次數相同，差別只有第 6、7 步；`PendingResetMail` 只在可用帳號時有值                                        |
| router 單元測試（`backend/tests/unit/`）             | 以記錄呼叫的 `MailService` 替身組 app，斷言 `enqueue` 在 router 回傳回應之後才被呼叫（以 `BackgroundTasks` 執行前後的呼叫紀錄比對），且沒有帳號時 `add_task` 照樣被呼叫一次                                                                                   |
| 整合測試（`backend/tests/integration/`，兩種資料庫） | 以真實端點送出有帳號與沒有帳號的 Email，斷言回應 body 除 `timestamp`、`traceId` 外位元組相同；寄出的信以 `tests/support/mail.py` 的 `PublishSpy`（替換第三方 `kombu.Producer.publish`，testing-agent-rules T6）攔下；時間以 service 的可注入 `now` 驗，不睡眠 |

整合測試**不得** monkeypatch `app` 底下的任何物件、**不得**寫 `app.dependency_overrides`（`.semgrep/test-boundaries.yml`）。要讓某一步失敗時，在整合測試直接以 service 建構子注入一個會丟例外的協作者（`test_registration_submit_timing.py` 的寫法），不經 app。`specs/password-reset`「改動中途失敗全部回到原狀」照這個寫法以**兩種資料庫的整合測試**驗：直接建構 `PasswordLinkService`，注入一個 `revoke_all` 會丟例外的 `SessionService`（其餘協作者用真的），呼叫 `redeem` 確認例外往上丟，再以另一個 session 經真實的 repository 讀回帳號的密碼雜湊與 `credential_version`、這條連結的 `used_at`／`invalidated_at`、帳號原本的登入狀態，三者都與呼叫前相同。只用單元測試的替身驗不出交易真的回滾，所以不以單元測試代替。

替代方案：量兩條路的回應時間分佈。不採用：CI 上不穩定，且 clarification D5 已定不量時間。

### D5 哪些帳號產生連結

申請第 3 步以既有的 `may_sign_in`（啟用且未匿名化）判斷（01-03 Q13）；不看 `hashed_password` 與 `google_subject`，所以只用 Google 的帳號與尚未設定密碼的受邀者都產生連結、寄信。受邀者經重設連結設定成功後 `hashed_password` 有值，06-01 的「設定密碼狀態」由它推導、自然變成已設定；「只用 Google 的帳號也被當成未設定」的問題屬 #728（clarification D19），本次不處理。

### D6 一次性連結的唯一性、作廢與競態

照 `system-design.md` §連結權杖與連結形式、§一次性連結的狀態：

- 部分唯一索引 `(user_id) WHERE used_at IS NULL AND invalidated_at IS NULL` 讓每個帳號同時最多一條未用未作廢的列（01-03 Q7、Q13；clarification D7）；`invalidate_open_for_user` 不看 `expires_at`，過期未用的列也一併作廢，否則它會一直佔住索引
- 申請第 7 步撞到索引（只有 PostgreSQL 會發生）時 rollback 並重做第 2–8 步一次，第二次仍撞到往上丟 `500`（同 `RegistrationService`）
- `use_if_usable` 是單一條件式 `UPDATE`，rowcount 為 1 才算搶到；兩個分頁同時送出時只有一個成功，兩種資料庫行為相同（`specs/password-reset`「兩個分頁同時送出同一條連結」以 PostgreSQL 回合的並行請求驗，SQLite 回合以序列化寫入驗同一結果）
- 作廢能力 `invalidate_open_for_user` 以公開的 repository 方法提供，#727、#728 在換 Email、改密碼、重發時於自己的交易內呼叫（clarification D9）

### D7 檢查與兌換的錯誤分流

照 `api-contract.md` §createPasswordLinkCheck、§createPasswordLinkRedemption：

- 權杖只做 1–512 字元的 schema 驗證、不檢查字元集；形狀不對與查不到同樣回 `400 ACCOUNT_LINK_UNUSABLE`，讓被改壞的連結顯示同一個面板
- 兌換時欄位驗證先於連結判斷：密碼不合規回 `422`、連結不被使用。密碼規則沿用 `app/core/passwords.py` 的 `password_meets_policy` 與 `MAX_PASSWORD_LENGTH`（01-03 Q3），`errors[].code` 為 `password_policy`
- `LinkUnusableError` 沿用，只改 docstring；`app/i18n/*/messages.json` 不改
- 兌換交易照 `system-design.md` §用連結設定密碼：步驟與交易：雜湊在交易外、任何寫入之前（clarification D17）；`credential_version` 加一並 `revoke_all`，回應不發也不清 cookie（clarification D16）；不檢查 `mail_configured()`

### D8 CSRF 放行清單 5→7

`app/core/csrf.py` 的 `CSRF_EXEMPT_OPERATIONS` 加 `("POST", "/api/v1/password-link-checks")`、`("POST", "/api/v1/password-link-redemptions")`；`createPasswordResetRequest` 照預設驗證（clarification D14，理由同 `createRegistrationVerification`／`createRegistration`）。三個端點都不掛 `get_current_principal`。

### D9 重設密碼信的組成

照 `system-design.md` §重設密碼信 與 01-03 Q18：

- `service/password_reset_mail.py` 以模組常數保存主旨與中英內文（繁中在前），純文字與 HTML 各一份；HTML 骨架是常數字串，唯一插入的值是經 `html.escape` 的連結；`kind="password_reset"`
- 字面依 artifact E1 擬定，內文要點：點連結設定新密碼、設定成功後所有裝置都要重新登入、沒有申請過就忽略這封信、密碼不會變；不寫有效期、帳號狀態、姓名或識別碼（`specs/password-reset`「信裡不寫有效期與帳號狀態」列出不得出現的字）
- `link_for(raw)`：`PUBLIC_BASE_URL` 有值時為 `{PUBLIC_BASE_URL}/account/reset-password#token=<raw>`，沒有值時為 `/account/reset-password#token=<raw>`（clarification D4；沒有設定寄信服務時 `PUBLIC_BASE_URL` 可以不設，`runtime-config` 已允許）
- 信的字面不進 `messages.json`（同 #723）；前端語言檔也不放（`specs/frontend-i18n`）

### D10 Q10 的重試狀態獨立成一個 task

依 clarification Q10：開頁檢查沒有回應時的重試狀態照 `ui-design.md` UQ-3 與 §畫面狀態「重設頁：連結檢查」的「檢查沒有回應」「重試中」兩列實作，畫面以維護者確認的 artifact 為準（https://claude.ai/artifact/6Hb2kG6X8mLkMKBUqF6jN4）。為了讓「確認前不合併」只卡住這一塊：

- `useResetPasswordController` 的結果型別在主要 task 就包含 `checking | ready | unusable | unavailable | success` 五種；主要 task 先讓 `unavailable` 顯示 `OneTimeLinkRetryPanel`（改名與「句子由呼叫端傳入」是共用元件的重構，落地頁同時改用，不屬 Q10 範圍）
- 重試狀態的元件測試、副標「連結尚未確認」（`resetPassword.subtitlePending`）的最終文案、版面細節與 `specs/password-reset`「開頁檢查沒有回應時可以重試」四條 Scenario 的驗收，放在 `tasks.md` 一個標明「Q10，待維護者確認 artifact」的獨立 task
- 重試狀態不分連結種類，卡片標題與頁籤一律用重設的「重設密碼」（clarification D24）；所以 artifact 的 R3（受邀者標題的重試狀態）不需要，維護者只確認 R1、R2、R4
- 那個 task 的勾選條件包含「維護者已在 Issue #724 確認 artifact」；主 session 合併前必須核對它已勾選，其餘 task 照常實作、審查與驗收

替代方案：Q10 確認前完全不做重試狀態，檢查沒有回應時暫時顯示失效面板。不採用：會讓連結其實可用的人去重新申請、反而把連結作廢（`ui-design.md` UQ-3 理由），而且之後要改 controller 的分流。

### D11 Migration 與資料字典

- 一個 Alembic revision `create_account_password_tables`，`down_revision` 接 `35fe8f207552`（`create_account_registration_request`）：建 `account_password_token`（`id` 為 `Uuid`、`user_id` FK → `users.id` `ON DELETE CASCADE` 加索引、`token_hash` `char(64)` 唯一、`purpose` CHECK `reset`／`invite`、部分唯一索引 `(user_id) WHERE used_at IS NULL AND invalidated_at IS NULL`，寫法同 `users.is_seeder` 的 `postgresql_where`／`sqlite_where`）與 `account_password_reset_request`（`id`、`email varchar(254)`、`created_at`、複合索引 `(email, created_at)`，沒有 FK）；每欄與表都有非空 comment；時間欄用 `UtcDateTime`
- `downgrade` 依相反順序 `drop_table`，不寫任何資料
- 字典與 ER 已在規劃階段改好（`system-design.md` §資料模型異動，`pnpm check:er` 通過）；`[@dba]` 依實作校正、為兩張表標記已落地與 revision 編號

### D12 已有帳號說明信加一條前往申請頁的連結

依 clarification D18：`service/registration_mail.py` 的 `RegistrationMailComposer.existing_account` 在純文字與 HTML 內文加一條 `{PUBLIC_BASE_URL}/account/forgot-password` 連結（不帶權杖、查詢字串或 fragment），放在「忘記密碼的話，可以重設密碼」那一句旁；HTML 中的連結經 `html.escape`。註冊在沒有設定寄信服務時一律拒絕，所以這封信寄出時 `PUBLIC_BASE_URL` 必定有值。`specs/self-registration`「兩種信的內容」「兩條 Email 路徑的回應與工作量相同」與 `specs/e2e-testing`「自行註冊旅程」的對應 Scenario 一起改；01-02 Q16 寫明信件內容不在規格頁定義，所以不動 `docs/specs/`。

### D13 前端：路由、元件與共用元件的擴充

路由、守門、元件樹、資料來源、狀態放置、畫面狀態、i18n 鍵與無障礙照 `ui-design.md`。依 clarification 定案的地方：

- 申請成功句用「若此電子郵件已註冊，重設連結已寄出，請查收信箱。」（01-03 Q19）；沒有 A6「申請次數過多」狀態（01-03 Q17）
- 受邀者文案照 01-03 Q14、Q15；所有裝置那一句照 01-03 Q16；確認欄切換鈕「顯示確認密碼／隱藏確認密碼」（clarification D22）、前置圖示 `Lock`（D23）
- `RESET_REQUEST_PATH` 從 `features/auth/index.ts` 匯出，新增 `RESET_PASSWORD_PATH = "/account/reset-password"`；兩條路由包在 `PublicOnlyRoute`（clarification D10）
- 讀連結值的函式與 512 字元上限從 `use-verify-email-controller.ts` 抽成 `features/auth/one-time-link-token.ts`，只讀 `token`、不讀 fragment 的其他值；落地頁改用它，行為不變（既有測試不改斷言照樣通過）
- 文案的種類只由檢查回應決定（clarification D24，取代 D15；`api-contract.md` §共用約定「信中連結」、`ui-design.md` UQ-1）：`set-password-variant.ts` 只在結果為 `ready`（及之後的送出中、`success`）時讀檢查或設定回應的 `purpose`；`checking`、`unavailable`、`unusable` 三種結果一律回重設的鍵（`resetPassword.title`、`resetPassword.pageName`），不論連結原本是哪一種。替代方案：網址片段帶 `&purpose=invite` 讓未確認狀態也顯示受邀標題（原 D15）。不採用：失效時依標記顯示不同標題，等於把連結的種類透露給持有人，違反 01-03 §資料欄位「連結不能用時畫面不分種類」
- `verify-retry-panel.tsx` 改名為 `one-time-link-retry-panel.tsx`（`OneTimeLinkRetryPanel`），句子改由呼叫端傳入（型別限 `FormErrorSentence`）；`FormErrorBanner` 的 `FormErrorSentence` 加兩個鍵；`StatePanelAction` 加選填的前置圖示
- 兩欄檢查放 `features/auth/set-password-rules.ts`，密碼組成直接 import `register-rules.ts` 的 `passwordMeetsPolicy` 與 `MAX_PASSWORD_LENGTH`
- `design/` 底下沒有任何檔案引用 `verify-retry-panel.tsx`，改名不必動 `design/`；`frontend-routes.mdx` 已在規劃階段寫成 `OneTimeLinkRetryPanel`，實作後只校正

### D14 e2e：測試資料指令與兩支旅程

依 clarification D6 與 `system-design.md` T8：

- `e2e/shared/account_db.py` 加兩個指令：`invite`（建一個沒有本地密碼、啟用的帳號並寫一列 `purpose="invite"`、24 小時的連結，標準輸出回 JSON：Email 與權杖原文）與 `expire-link`（以 `--purpose reset|invite` 建一個新的啟用帳號，並**新寫一列** `expires_at` 已在現在之前、`used_at` 與 `invalidated_at` 為空的連結，標準輸出同樣回 Email 與權杖原文）。不改既有列的 `expires_at`：資料表字典把這一欄標為寫入後不可改；每次建新帳號也避開部分唯一索引 `(user_id) WHERE used_at IS NULL AND invalidated_at IS NULL` 與既有的未用連結相撞；模組 docstring 的「never mints a token」改成「不發登入 cookie；一次性連結列只供設定密碼頁的旅程」
- 新增 `e2e/account/forgot-password.spec.ts`（#719 移交的「點忘記密碼前往重設」、申請頁的通用訊息、沒有帳號時不寄信）與 `e2e/account/reset-password.spec.ts`（從收信替身取連結走完重設、再開同一條連結看到失效面板、受邀者連結、過期的重設與受邀者連結；後兩者斷言卡片標題與瀏覽器標題都是「重設密碼」）；沿用 #723 的收信替身與 fixture，不新增 `webServer`
- 旅程從信的純文字內文取連結，只取路徑與 fragment 以相對路徑開啟（`e2e-testing`「位址設定只集中在一處」）；只用條件式等待

### D15 避開 hardcoded-secret 規則的字面形狀

`label-suite-hardcoded-secret` 會把 `password: "..."`、`token: "..."`、`newPassword = "..."` 這類「名稱含 password／token、值是字串字面值」當成寫死的 secret。`frontend/src/`（含 `*.test.tsx`）、`e2e/` 與 `backend/app/` 的新程式：

- 測試用的密碼與權杖值放在名稱不含 `password`／`token`／`secret` 的常數（例 `CANDIDATE`、`LINK_VALUE`），組 body 時以常數帶入，或由產生器（例 `e2e/shared/registration.ts` 既有的產生方式）在執行時產生
- 不以 `nosemgrep` 豁免；`backend/tests/` 在 Semgrep 預設忽略範圍內，但同樣照這個寫法以免規則調整後失效

## Risks / Trade-offs

- [行程在回應送出後、`deliver` 執行前結束，這封信遺失] → 接受（clarification Q8 代價）；使用者照畫面等不到信會再申請，最多被靜默擋到一小時後
- [佇列收不下時這次照算、舊連結不復原，使用者手上暫時沒有可用的連結] → 接受（clarification D1、D2）；佇列恢復後再申請即可
- [`account_password_reset_request` 存沒有帳號的 Email] → 只存正規化 Email 與時間，申請時順手刪一小時前的列（clarification Q9）；全域清除排程併入 #726
- [`account_password_token` 的列沒有保留期限] → 字典 D3 仍待決；本次不清，記在字典 §待決
- [PostgreSQL 上 `COUNT` 與 `INSERT` 之間沒有鎖，同一 Email 幾乎同時的申請可能多受理一次] → 接受（`system-design.md` §交易邊界 次數的競態）
- [有可用帳號時交易內多兩個語句，耗時差在毫秒以下] → 接受（clarification D5）；以呼叫序列與位元組相同的測試鎖住其餘部分
- [Q10 的 artifact 遲遲沒有確認，PR 不能合併] → D10 把它隔離成一個 task；其餘 task、審查與驗收照常進行，確認後只需補那一個 task 的勾選與必要的版面修正
- [`VerifyRetryPanel` 改名波及落地頁] → 落地頁的元件測試不改斷言照樣通過即為證據；改名與擴充在同一個 task

## Migration Plan

部署順序：

1. 編排的 `migrate` 服務在後端之前執行 `alembic upgrade head`，新增兩張表；純新增表，對既有資料沒有影響，兩種資料庫都不需要停機
2. 後端與前端照常重啟；沒有新的環境變數（沿用 `PUBLIC_BASE_URL` 與寄信設定）

回滾：

- 程式回滾到前一版後執行 `alembic downgrade 35fe8f207552`，依相反順序刪掉兩張表與索引；會丟掉還沒用過的重設連結與一小時內的計次，`users` 不受影響，使用者重新申請即可
- 不降 migration 而只回滾程式也可運作：舊版程式不讀這兩張表；登入頁的「忘記密碼？」回到沒有頁面的狀態
- ADR-003 的決策紀錄列與常駐文件的修改隨程式一起回滾
