# Spec Delta

## ADDED Requirements

### Requirement: `DATASET_DIGEST_KEY` 的來源依資料庫層而定

有設 `DATASET_DIGEST_KEY` 時兩層都 SHALL 用它，不足 32 字元 MUST 拒絕啟動。沒設或為空時：正式層 MUST 拒絕啟動；Lite 層 SHALL 讀 SQLite 檔同目錄的 `dataset_digest_key`，不存在就產生一把、只有擁有者可讀寫，之後重用。它 MUST NOT 和 `AUTH_SECRET` 共用。錯誤與日誌只說變數名，MUST NOT 印出值、長度或雜湊。

來源：規格 05-03 Q25；`AGENTS.md` Hard Rule 8；backend-agent-rules B10；security-agent-rules S9；system-design §摘要的密鑰。

#### Scenario: 正式層沒設摘要密鑰時拒絕啟動

- **WHEN** 其他設定都合法，正式層不設 `DATASET_DIGEST_KEY` 啟動服務；另一次設成空字串
- **THEN** 兩次都以非零狀態結束，錯誤訊息含 `DATASET_DIGEST_KEY`

#### Scenario: 摘要密鑰太短時拒絕啟動

- **WHEN** 以 `DATASET_DIGEST_KEY=CANARY-short` 啟動服務
- **THEN** 拒絕啟動，錯誤訊息含 `DATASET_DIGEST_KEY`，不含 `CANARY-short`

#### Scenario: Lite 層自動產生並重用

- **WHEN** Lite 層不設它，啟動後建立一個帶資料集的任務；重新啟動後以同一個 `Idempotency-Key` 與相同內容重送
- **THEN** SQLite 檔的目錄有 `dataset_digest_key`，權限 `0600`，重新啟動前後內容不變；重送回 `200` 與原本的任務；日誌沒有它的內容

#### Scenario: 換登入的祕密不影響摘要

- **WHEN** 建立一個帶資料集的任務後換掉 `AUTH_SECRET` 並重啟，同一個人重新登入，以同一個 `Idempotency-Key` 與相同內容重送
- **THEN** 回 `200` 與原本的任務，不是 `409`

### Requirement: 摘要密鑰只傳給後端

兩層的編排檔 SHALL 把 `DATASET_DIGEST_KEY` 只傳給 `backend`；`worker`、`scheduler`、`migrate` 與前端 MUST NOT 拿到。

來源：backend-agent-rules B10；ADR-008 D3；system-design §摘要的密鑰。

#### Scenario: 只有後端拿到摘要密鑰

- **WHEN** 以環境提供 `DATASET_DIGEST_KEY` 與其他必要的值，展開兩份編排檔的有效設定
- **THEN** 只有 `backend` 的環境有它

## MODIFIED Requirements

### Requirement: worker 只需要自己的設定

worker SHALL 只讀取資料庫、佇列、寄信、`LOG_LEVEL`、每日觸發時刻與 IAA 替身開關的設定，並套用相同的驗證；它 MUST NOT 要求 `CORS_ALLOWED_ORIGINS`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`，正式層也一樣。`scheduler` 與觸發指令讀取與 worker 相同的設定。

來源：backend-agent-rules B10；email-celery-worker clarification 技術預設「Settings 分層」；daily-scheduler clarification Q1、Q3、T2；iaa-calculation-interface clarification Q1。

#### Scenario: worker 不需要 API 專用的設定

- **WHEN** 不設 `CORS_ALLOWED_ORIGINS`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`，分別在不設與設定 `DATABASE_URL` 的情況下載入 worker 的設定
- **THEN** 兩次都載入成功

#### Scenario: worker 的設定不合格時拒絕啟動

- **WHEN** 不設 `CORS_ALLOWED_ORIGINS`，以 `LOG_LEVEL=CANARY-verbose` 載入 worker 的設定
- **THEN** 載入失敗，錯誤訊息含 `LOG_LEVEL`，且不含 `CANARY-verbose`

#### Scenario: scheduler 只靠佇列與觸發時刻的設定就能載入

- **WHEN** 只設 `REDIS_URL=redis://redis:6379`、`LOG_LEVEL=INFO` 與 `DAILY_JOBS_UTC_TIME=18:00`，不設資料庫、寄信、`CORS_ALLOWED_ORIGINS`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`，載入 worker 的設定
- **THEN** 載入成功，每日觸發時刻為 `18:00`

### Requirement: 兩層編排檔把 LOG_LEVEL 傳進後端容器

兩層的容器編排檔 SHALL 把 `.env` 的 `LOG_LEVEL` 傳進後端容器、`worker` 容器與 `scheduler` 容器；`.env` 未設時 MUST 傳入 `INFO`。編排檔 MUST NOT 為此改用整份 `.env` 傳入的方式，其他傳進後端容器的設定不變。

來源：issue #567；ADR-008 D4；request-access-log clarification Q12、Q14；email-celery-worker clarification Q5；daily-scheduler clarification Q4。

#### Scenario: 編排檔把 LOG_LEVEL 傳進後端容器

- **WHEN** 以 `.env.example` 複製出 `.env` 並加上 `LOG_LEVEL=WARNING`，分別展開 `docker-compose.yml` 與 `docker-compose.prod.yml` 的有效設定（正式層另以環境提供 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`）
- **THEN** 兩份的後端服務、`worker` 服務與 `scheduler` 服務 `environment` 都含 `LOG_LEVEL`，值為 `WARNING`
- **AND** `.env` 不設 `LOG_LEVEL` 時，兩份的後端服務、`worker` 服務與 `scheduler` 服務 `LOG_LEVEL` 都是 `INFO`

### Requirement: 兩層編排把佇列與寄信設定傳進後端與 worker

兩層的編排檔 SHALL 對後端與 `worker` 傳入 `REDIS_URL=redis://redis:6379`，並把 `.env` 的 `RESEND_API_KEY`、`MAIL_FROM` 傳入兩者，`.env` 未設時傳空字串；`.env` 的 `PUBLIC_BASE_URL` SHALL 只傳入後端，未設時傳空字串；Lite 層的 `worker` SHALL 以 `SQLITE_PATH=${SQLITE_PATH:-./data/label_suite.db}` 取得與後端相同的資料庫檔位置。兩份編排檔 MUST NOT 對任何服務傳入 `RESEND_API_BASE_URL`。編排檔 MUST NOT 為此改用整份 `.env` 傳入的方式。

來源：issue #567；ADR-008 D3、D4；backend-agent-rules B10；email-celery-worker clarification Q6；self-register clarification D2、D3；`system-design.md` §信中連結的對外網址。

#### Scenario: 兩個服務都帶佇列與寄信設定

- **WHEN** 以 `.env.example` 複製出 `.env`，對兩份編排檔各執行 `docker compose config --format json`（正式層另以環境提供 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`）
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

### Requirement: 兩層編排只給 scheduler 它需要的設定

兩層的編排檔 SHALL 對 `scheduler` 只傳入 `LOG_LEVEL`、`REDIS_URL=redis://redis:6379` 與 `DAILY_JOBS_UTC_TIME`（以 `.env` 的值傳入，未設時傳空字串）；`scheduler` MUST NOT 帶資料庫、寄信、對外網址與 `AUTH_SECRET` 的設定。`DAILY_JOBS_UTC_TIME` MUST 只傳給 `scheduler`。編排檔 MUST NOT 為此改用整份 `.env` 傳入的方式。

來源：`AGENTS.md` Hard Rule 6、Hard Rule 8；backend-agent-rules B10；ADR-008 D11；daily-scheduler clarification Q1、T2。

#### Scenario: scheduler 不帶資料庫設定與祕密

- **WHEN** 以 `.env.example` 複製出 `.env`，對兩份編排檔各執行 `docker compose config --format json`（正式層另以環境提供 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`）
- **THEN** `scheduler` 的 `environment` 鍵集合恰為 `LOG_LEVEL`、`REDIS_URL`、`DAILY_JOBS_UTC_TIME`，`REDIS_URL` 為 `redis://redis:6379`
- **AND** `scheduler` 的 `environment` 沒有 `DATABASE_URL`、`SQLITE_PATH`、`RESEND_API_KEY`、`MAIL_FROM`、`PUBLIC_BASE_URL`、`AUTH_SECRET`

#### Scenario: 每日觸發時刻只傳給 scheduler

- **WHEN** 以 `--env-file` 疊加含 `DAILY_JOBS_UTC_TIME=03:30` 的檔案，展開兩份編排檔的有效設定
- **THEN** 兩份的 `scheduler` 的 `DAILY_JOBS_UTC_TIME` 為 `03:30`，其他服務的 `environment` 都沒有 `DAILY_JOBS_UTC_TIME`

### Requirement: 只有 Lite 層編排傳入 IAA 替身的設定

Lite 層的編排檔 SHALL 把 `.env` 的 `IAA_STAND_IN_ENABLED` 傳入後端與 `worker`，未設或為空時傳 `false`；MUST NOT 傳給其他服務。正式層的編排檔 MUST NOT 對任何服務傳入它。編排檔 MUST NOT 為此改用整份 `.env` 傳入的方式。

來源：iaa-calculation-interface clarification Q1、P1；ADR-008 D3、D4；backend-agent-rules B10；本規格「兩層編排只給 scheduler 它需要的設定」。

#### Scenario: Lite 層預設不開替身

- **WHEN** 以 `.env.example` 複製出 `.env`、不修改任何值，展開 `docker-compose.yml` 的有效設定；再以 `--env-file` 疊加 `IAA_STAND_IN_ENABLED=` 的檔案展開一次
- **THEN** 兩次的 `backend` 與 `worker` 的 `IAA_STAND_IN_ENABLED` 都是 `false`
- **AND** `scheduler`、`migrate`、`redis` 與前端服務都沒有 `IAA_STAND_IN_ENABLED`

#### Scenario: Lite 層以 .env 打開替身

- **WHEN** 以 `--env-file` 疊加含 `IAA_STAND_IN_ENABLED=true` 的檔案，展開 `docker-compose.yml` 的有效設定
- **THEN** `backend` 與 `worker` 的 `IAA_STAND_IN_ENABLED` 都是 `true`，其他服務都沒有這個設定

#### Scenario: 正式層編排不傳替身設定

- **WHEN** 以 `--env-file` 疊加含 `IAA_STAND_IN_ENABLED=true` 的檔案，展開 `docker-compose.prod.yml` 的有效設定（另以環境提供 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`）
- **THEN** 所有服務的 `environment` 都沒有 `IAA_STAND_IN_ENABLED`

## REMOVED Requirements

### Requirement: 資料集替身只在非正式層可開啟

**Reason**: 替身由真的資料集來源取代，`DATASET_SOURCE_STAND_IN_ENABLED` 不再存在。

**Migration**: 從 `.env` 刪掉那一行；留著不會有作用，也不會讓服務起不來。

### Requirement: 只有 Lite 層編排把資料集替身的設定傳給後端

**Reason**: 設定已經不存在，沒有東西要傳。

**Migration**: 兩份編排檔都沒有它；部署的人不必做任何事。
