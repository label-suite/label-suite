# Spec Delta

## MODIFIED Requirements

### Requirement: 兩層編排檔把 LOG_LEVEL 傳進後端容器

兩層的容器編排檔 SHALL 把 `.env` 的 `LOG_LEVEL` 傳進後端容器、`worker` 容器與 `scheduler` 容器；`.env` 未設時 MUST 傳入 `INFO`。編排檔 MUST NOT 為此改用整份 `.env` 傳入的方式，其他傳進後端容器的設定不變。

來源：issue #567；ADR-008 D4；request-access-log clarification Q12、Q14；email-celery-worker clarification Q5；daily-scheduler clarification Q4。

#### Scenario: 編排檔把 LOG_LEVEL 傳進後端容器

- **WHEN** 以 `.env.example` 複製出 `.env` 並加上 `LOG_LEVEL=WARNING`，分別展開 `docker-compose.yml` 與 `docker-compose.prod.yml` 的有效設定（正式層另以環境提供 `POSTGRES_PASSWORD`）
- **THEN** 兩份的後端服務、`worker` 服務與 `scheduler` 服務 `environment` 都含 `LOG_LEVEL`，值為 `WARNING`
- **AND** `.env` 不設 `LOG_LEVEL` 時，兩份的後端服務、`worker` 服務與 `scheduler` 服務 `LOG_LEVEL` 都是 `INFO`

### Requirement: worker 只需要自己的設定

worker SHALL 只讀取資料庫、佇列、寄信、`LOG_LEVEL` 與每日觸發時刻的設定，並套用相同的驗證；它 MUST NOT 要求 `CORS_ALLOWED_ORIGINS` 與 `AUTH_SECRET`，正式層也一樣。`scheduler` 與觸發指令讀取與 worker 相同的設定。

來源：backend-agent-rules B10；email-celery-worker clarification 技術預設「Settings 分層」；daily-scheduler clarification Q1、Q3、T2。

#### Scenario: worker 不需要 API 專用的設定

- **WHEN** 不設 `CORS_ALLOWED_ORIGINS` 與 `AUTH_SECRET`，分別在不設與設定 `DATABASE_URL` 的情況下載入 worker 的設定
- **THEN** 兩次都載入成功

#### Scenario: worker 的設定不合格時拒絕啟動

- **WHEN** 不設 `CORS_ALLOWED_ORIGINS`，以 `LOG_LEVEL=CANARY-verbose` 載入 worker 的設定
- **THEN** 載入失敗，錯誤訊息含 `LOG_LEVEL`，且不含 `CANARY-verbose`

#### Scenario: scheduler 只靠佇列與觸發時刻的設定就能載入

- **WHEN** 只設 `REDIS_URL=redis://redis:6379`、`LOG_LEVEL=INFO` 與 `DAILY_JOBS_UTC_TIME=18:00`，不設資料庫、寄信、`CORS_ALLOWED_ORIGINS` 與 `AUTH_SECRET`，載入 worker 的設定
- **THEN** 載入成功，每日觸發時刻為 `18:00`

## ADDED Requirements

### Requirement: 每日觸發時刻在啟動時驗證

`DAILY_JOBS_UTC_TIME` SHALL 是 24 小時制、以 UTC 計的 `HH:MM`（`00:00`～`23:59`）；未設或空字串時 SHALL 套用 `18:00`。不接受秒、時區後綴、單位數小時、前後空白或換行；不合法時後端、worker 與 `scheduler` MUST 拒絕啟動、以非零狀態結束，錯誤訊息 MUST 為 `DAILY_JOBS_UTC_TIME: must be HH:MM in UTC (00:00-23:59)`，MUST NOT 印出設定值。

來源：Issue #857 §需求目標 第 1 條；backend-agent-rules B10、B13；security-agent-rules S9；daily-scheduler clarification T2。

#### Scenario: 每日觸發時刻的設定不合法時拒絕啟動

- **WHEN** 不設 `CORS_ALLOWED_ORIGINS`，分別以 `DAILY_JOBS_UTC_TIME` 為 `24:00`、`3:00`、`03:00:00`、`03:00+08:00`、`03:00\n`、`CANARY-25:61` 載入 worker 的設定
- **THEN** 每一次都載入失敗，錯誤訊息為 `DAILY_JOBS_UTC_TIME: must be HH:MM in UTC (00:00-23:59)`，不含所設的值（含 `CANARY-25:61`）

#### Scenario: 每日觸發時刻的預設與邊界

- **WHEN** 分別不設、設為空字串、設為 `00:00`、設為 `23:59` 載入 worker 的設定
- **THEN** 四次都載入成功，每日觸發時刻依序為 `18:00`、`18:00`、`00:00`、`23:59`

#### Scenario: 後端也套用同一條驗證

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `DAILY_JOBS_UTC_TIME=CANARY-25:61` 啟動後端
- **THEN** 服務拒絕啟動，程序以非零狀態結束，錯誤訊息含 `DAILY_JOBS_UTC_TIME`，不含 `CANARY-25:61`

### Requirement: 兩層編排只給 scheduler 它需要的設定

兩層的編排檔 SHALL 對 `scheduler` 只傳入 `LOG_LEVEL`、`REDIS_URL=redis://redis:6379` 與 `DAILY_JOBS_UTC_TIME`（以 `.env` 的值傳入，未設時傳空字串）；`scheduler` MUST NOT 帶資料庫、寄信、對外網址與 `AUTH_SECRET` 的設定。`DAILY_JOBS_UTC_TIME` MUST 只傳給 `scheduler`。編排檔 MUST NOT 為此改用整份 `.env` 傳入的方式。

來源：`AGENTS.md` Hard Rule 6、Hard Rule 8；backend-agent-rules B10；ADR-008 D11；daily-scheduler clarification Q1、T2。

#### Scenario: scheduler 不帶資料庫設定與祕密

- **WHEN** 以 `.env.example` 複製出 `.env`，對兩份編排檔各執行 `docker compose config --format json`（正式層另以環境提供 `POSTGRES_PASSWORD` 與 `AUTH_SECRET`）
- **THEN** `scheduler` 的 `environment` 鍵集合恰為 `LOG_LEVEL`、`REDIS_URL`、`DAILY_JOBS_UTC_TIME`，`REDIS_URL` 為 `redis://redis:6379`
- **AND** `scheduler` 的 `environment` 沒有 `DATABASE_URL`、`SQLITE_PATH`、`RESEND_API_KEY`、`MAIL_FROM`、`PUBLIC_BASE_URL`、`AUTH_SECRET`

#### Scenario: 每日觸發時刻只傳給 scheduler

- **WHEN** 以 `--env-file` 疊加含 `DAILY_JOBS_UTC_TIME=03:30` 的檔案，展開兩份編排檔的有效設定
- **THEN** 兩份的 `scheduler` 的 `DAILY_JOBS_UTC_TIME` 為 `03:30`，其他服務的 `environment` 都沒有 `DAILY_JOBS_UTC_TIME`
