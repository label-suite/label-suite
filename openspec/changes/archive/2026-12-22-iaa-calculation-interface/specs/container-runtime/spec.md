# Spec Delta

## MODIFIED Requirements

### Requirement: 設定範例檔列出所有設定且不含 secret

根目錄 `.env.example` SHALL 列出編排檔、後端、前端與本機開發指令讀取的每個設定，每一項附註解說明用途與哪一層使用；Lite 層所需的值 SHALL 可直接使用；`FORWARDED_ALLOW_IPS` 也在列，並說明只在代理後面才設、直接暴露時不要設；`AUTH_SECRET` 也在列，值為空，註解說明 Lite 層可不設（首次啟動自動產生並存進資料 volume）、正式層必填；三個 `GOOGLE_*`、`RESEND_API_KEY` 與 `MAIL_FROM` 也在列、值為空，註解說明後兩者要一起設或都不設；`PUBLIC_BASE_URL` 也在列、值為空，註解說明它是信中連結的對外網址、有設定寄信服務時必填；`REDIS_URL` 也在列並說明預設值與兩層編排檔自己設定；`CELERY_TASK_ALWAYS_EAGER` 列在本機開發段落、值為 `true`，註解說明只有本機開發指令讀它、容器不得設定；`RESEND_API_BASE_URL` 列在本機開發段落、預設為註解狀態，註解說明只供本機與 e2e 指向收信替身、設了 `DATABASE_URL` 時不可設定；`IAA_STAND_IN_ENABLED` 也在列、值為 `false`，註解說明只供本機開發與 Lite 層、改成 `true` 才會以替身計算 IAA、正式層不可開啟。檔案 MUST NOT 含任何可用的密碼、API key 或 token。`.env` MUST 被版控忽略，且 MUST NOT 進入任何映像。

來源：`AGENTS.md` Hard Rule 8；backend-agent-rules B10；clarification Q2；#504 Q1；#505 交接；issue #566、trusted-proxy-client-ip clarification T2；login-auth-guard 決定表 PL1；email-celery-worker clarification Q6、技術預設「本機、CI、e2e 的背景工作」；self-register clarification D2、D3；iaa-calculation-interface clarification Q1。

#### Scenario: 範例檔不含可用的 secret

- **WHEN** 讀取 `.env.example`
- **THEN** `POSTGRES_PASSWORD`、`AUTH_SECRET`、`GOOGLE_CLIENT_SECRET`、`RESEND_API_KEY` 的值都為空，連線字串範例只含占位字且預設為註解狀態，沒有任何未註解的密碼、API key 或 token 值

#### Scenario: 允許來源同時涵蓋本機開發與前端容器

- **WHEN** 讀取 `.env.example` 的 `CORS_ALLOWED_ORIGINS`
- **THEN** 值同時含前端開發伺服器的來源（`http://localhost:5173`）與前端容器的公開來源（`http://localhost:${FRONTEND_PORT}` 的預設值），且不含 `*`

#### Scenario: .env 不進版控也不進映像

- **WHEN** 在 repo 根建立含任意內容的 `.env`，執行 `git status --porcelain` 並建置前端與後端映像
- **THEN** `git status` 不列出 `.env`，兩個映像的檔案系統中都沒有 `.env`

#### Scenario: 範例檔列出 FORWARDED_ALLOW_IPS 並說明用法

- **WHEN** 讀取 `.env.example` 的 `FORWARDED_ALLOW_IPS`
- **THEN** 該項附註解說明：放在代理後面才設、直接暴露時不要設、不得為 `*` 或涵蓋全部位址的網段
- **AND** 沒有任何未註解的值是 `*` 或前綴長度為 0 的網段

#### Scenario: 範例檔說明 AUTH_SECRET 兩層的差別

- **WHEN** 讀取 `.env.example` 的 `AUTH_SECRET`
- **THEN** 該項的值為空，註解說明 Lite 層可不設、正式層必填，以及至少 32 字元

#### Scenario: 範例檔說明寄信與佇列設定

- **WHEN** 讀取 `.env.example` 的 `RESEND_API_KEY`、`MAIL_FROM`、`REDIS_URL` 與 `CELERY_TASK_ALWAYS_EAGER`
- **THEN** `RESEND_API_KEY` 與 `MAIL_FROM` 的值都為空，註解說明兩者要一起設或都不設、只設一個會拒絕啟動
- **AND** `REDIS_URL` 的註解說明預設值為 `redis://localhost:6379`、兩層編排檔自己設定為 `redis://redis:6379`
- **AND** `CELERY_TASK_ALWAYS_EAGER=true` 位在本機開發段落，註解說明只有本機開發指令讀它、設了 `DATABASE_URL` 時不可開啟

#### Scenario: 範例檔說明信中連結的對外網址

- **WHEN** 讀取 `.env.example` 的 `PUBLIC_BASE_URL`
- **THEN** 該項的值為空，註解說明它是信中連結的對外網址、有設定寄信服務時必填、不可帶查詢字串或 fragment

#### Scenario: 範例檔說明寄信服務位址只供非正式層

- **WHEN** 讀取 `.env.example` 的 `RESEND_API_BASE_URL`
- **THEN** 該項位在本機開發段落、為註解狀態，註解說明只供本機與 e2e 指向收信替身、設了 `DATABASE_URL` 時服務拒絕啟動
- **AND** 以 `.env.example` 複製出的 `.env` 啟動 Lite 層編排，後端與 worker 都正常啟動

#### Scenario: 範例檔說明 IAA 替身的開關

- **WHEN** 讀取 `.env.example` 的 `IAA_STAND_IN_ENABLED`
- **THEN** 該項未註解、值為 `false`，註解說明替身的每個結果都是「無法計算」、不是真正的 IAA，沒開替身又沒有算法時試標回合會是算失敗
- **AND** 註解說明 Lite 層編排檔會把它傳進後端與 worker、正式層編排檔不傳、設了 `DATABASE_URL` 時為 `true` 會拒絕啟動
