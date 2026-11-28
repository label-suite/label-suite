# Spec Delta

## ADDED Requirements

### Requirement: 信中連結的對外網址在啟動時驗證

`PUBLIC_BASE_URL` SHALL 是 `http://` 或 `https://` 加主機（可帶連接埠與路徑前綴），MUST NOT 帶查詢字串、fragment、帳密、CR 或 LF；結尾的 `/` 去掉後使用。有設定寄信服務而 `PUBLIC_BASE_URL` 未設或為空字串時，服務 MUST 拒絕啟動；沒有設定寄信服務時可以不設。不合格或缺少時錯誤訊息 MUST 指出 `PUBLIC_BASE_URL` 與原因，MUST NOT 印出設定值。worker 不讀這個設定。

來源：#756 clarification Q6；self-register clarification D3；backend-agent-rules B10；security-agent-rules S9；`system-design.md` §信中連結的對外網址。

#### Scenario: 有設定寄信服務卻沒設對外網址時拒絕啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS`、`RESEND_API_KEY=re_test`、`MAIL_FROM=noreply@example.test`，不設 `PUBLIC_BASE_URL` 啟動服務
- **THEN** 服務拒絕啟動，程序以非零狀態結束，錯誤訊息含 `PUBLIC_BASE_URL`，且不含 `re_test`

#### Scenario: 沒有設定寄信服務時可以不設對外網址

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS`，不設 `RESEND_API_KEY`、`MAIL_FROM` 與 `PUBLIC_BASE_URL` 啟動服務
- **THEN** 服務正常啟動，`GET /api/v1/auth-options` 的 `data.selfRegistrationEnabled` 為 `false`

#### Scenario: 對外網址不合格時拒絕啟動

- **WHEN** 有設定寄信服務，`PUBLIC_BASE_URL` 分別為 `ftp://CANARY-host.example`、`https://CANARY-host.example/?a=1`、`https://CANARY-host.example/#x`、`https://user:pw@CANARY-host.example`，各啟動一次服務
- **THEN** 四次都拒絕啟動，錯誤訊息含 `PUBLIC_BASE_URL`，且不含 `CANARY-host`

#### Scenario: 結尾斜線去掉後組成連結

- **WHEN** 以 `PUBLIC_BASE_URL=https://labels.example.test/suite/` 啟動並用沒有帳號的 Email 送出註冊
- **THEN** 驗證信裡的連結以 `https://labels.example.test/suite/account/verify-email#token=` 開頭，中間沒有連續兩個 `/`

#### Scenario: worker 不需要對外網址

- **WHEN** 有設定寄信服務、不設 `PUBLIC_BASE_URL`，載入 worker 的設定
- **THEN** 載入成功

### Requirement: 寄信服務位址只在非正式層可覆寫

`RESEND_API_BASE_URL` SHALL 是 `http://` 或 `https://` 加主機（可帶連接埠），MUST NOT 帶路徑、查詢字串、fragment 或帳密；未設或為空字串時使用寄信服務的正式位址。設了 `DATABASE_URL` 時 `RESEND_API_BASE_URL` 有值，服務與 worker MUST 拒絕啟動。不合格或被拒時錯誤訊息 MUST 指出 `RESEND_API_BASE_URL`，MUST NOT 印出任何設定值。

來源：self-register clarification D2；`system-design.md` §技術待決問題 T9；backend-agent-rules B10；security-agent-rules S9；主規格 `mail-delivery`。

#### Scenario: 正式層覆寫寄信服務位址時拒絕啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS`、`AUTH_SECRET`、`DATABASE_URL=postgresql://user:CANARY-pw@db/app` 加 `RESEND_API_BASE_URL=http://mail-stub:8025`，分別啟動服務與載入 worker 的設定
- **THEN** 兩者都拒絕啟動，錯誤訊息含 `RESEND_API_BASE_URL`，且不含 `CANARY-pw` 與 `mail-stub`

#### Scenario: Lite 層可以覆寫寄信服務位址

- **WHEN** 不設 `DATABASE_URL`，以 `RESEND_API_BASE_URL=http://127.0.0.1:8025` 載入設定
- **THEN** 載入成功

#### Scenario: 寄信服務位址不合格時拒絕啟動

- **WHEN** 不設 `DATABASE_URL`，`RESEND_API_BASE_URL` 分別為 `CANARY-host:8025`、`http://CANARY-host:8025/emails`、`http://u:p@CANARY-host:8025`，各載入一次設定
- **THEN** 三次都載入失敗，錯誤訊息含 `RESEND_API_BASE_URL`，且不含 `CANARY-host`

#### Scenario: 寄信服務位址為空字串時使用正式位址

- **WHEN** 以 `RESEND_API_BASE_URL=` 載入設定
- **THEN** 載入成功，寄信服務位址為正式位址

## MODIFIED Requirements

### Requirement: 兩層編排把佇列與寄信設定傳進後端與 worker

兩層的編排檔 SHALL 對後端與 `worker` 傳入 `REDIS_URL=redis://redis:6379`，並把 `.env` 的 `RESEND_API_KEY`、`MAIL_FROM` 傳入兩者，`.env` 未設時傳空字串；`.env` 的 `PUBLIC_BASE_URL` SHALL 只傳入後端，未設時傳空字串；Lite 層的 `worker` SHALL 以 `SQLITE_PATH=${SQLITE_PATH:-./data/label_suite.db}` 取得與後端相同的資料庫檔位置。兩份編排檔 MUST NOT 對任何服務傳入 `RESEND_API_BASE_URL`。編排檔 MUST NOT 為此改用整份 `.env` 傳入的方式。

來源：issue #567；ADR-008 D3、D4；backend-agent-rules B10；email-celery-worker clarification Q6；self-register clarification D2、D3；`system-design.md` §信中連結的對外網址。

#### Scenario: 兩個服務都帶佇列與寄信設定

- **WHEN** 以 `.env.example` 複製出 `.env`，對兩份編排檔各執行 `docker compose config --format json`（正式層另以環境提供 `POSTGRES_PASSWORD` 與 `AUTH_SECRET`）
- **THEN** `backend` 與 `worker` 的 `environment` 都含 `REDIS_URL`（值 `redis://redis:6379`）、`RESEND_API_KEY`、`MAIL_FROM`
- **AND** Lite 層 `worker` 的 `SQLITE_PATH` 為 `./data/label_suite.db`，與 `backend` 相同

#### Scenario: .env 的寄信設定傳進兩個服務

- **WHEN** 以 `--env-file` 疊加含 `RESEND_API_KEY=re_test` 與 `MAIL_FROM=noreply@example.test` 的檔案，展開兩份編排檔的有效設定
- **THEN** 兩份的 `backend` 與 `worker` 的這兩個值都與檔案相同

#### Scenario: 對外網址只傳進後端

- **WHEN** 以 `--env-file` 疊加含 `PUBLIC_BASE_URL=https://labels.example.test` 的檔案，展開兩份編排檔的有效設定
- **THEN** 兩份的 `backend` 的 `PUBLIC_BASE_URL` 為 `https://labels.example.test`，`worker` 的 `environment` 沒有 `PUBLIC_BASE_URL`

#### Scenario: 編排檔不傳寄信服務位址

- **WHEN** 以 `--env-file` 疊加含 `RESEND_API_BASE_URL=http://mail-stub:8025` 的檔案，展開兩份編排檔的有效設定
- **THEN** 兩份的所有服務的 `environment` 都沒有 `RESEND_API_BASE_URL`
