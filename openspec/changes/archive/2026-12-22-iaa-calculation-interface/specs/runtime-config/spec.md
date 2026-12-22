# Spec Delta

## ADDED Requirements

### Requirement: IAA 替身只在非正式層可開啟

`IAA_STAND_IN_ENABLED` SHALL 是布林值，未設時為 false。設了 `DATABASE_URL` 而它為 true 時，服務、worker、`scheduler` 與每日工作的觸發指令 MUST 拒絕啟動、以非零狀態結束。值無法解析為布林時四者同樣 MUST 拒絕啟動。錯誤訊息 MUST 指出 `IAA_STAND_IN_ENABLED` 與原因，MUST NOT 印出任何設定值。

來源：iaa-calculation-interface clarification Q1；backend-agent-rules B10；security-agent-rules S9。

#### Scenario: 正式層打開 IAA 替身時拒絕啟動

- **WHEN** 以 `DATABASE_URL=postgresql://user:CANARY-pw@db/app` 加 `IAA_STAND_IN_ENABLED=true`，分別啟動服務（另設合法的 `CORS_ALLOWED_ORIGINS` 與 `AUTH_SECRET`）、worker、`scheduler` 與 `python -m app.scripts.run_daily_jobs`
- **THEN** 四者都以非零狀態結束，錯誤訊息含 `IAA_STAND_IN_ENABLED`，且不含 `CANARY-pw`
- **AND** 觸發指令沒有送出或執行任何每日工作

#### Scenario: 正式層沒有打開替身時正常載入

- **WHEN** 設了合法的 `DATABASE_URL`，`IAA_STAND_IN_ENABLED` 分別不設與設為 `false`，載入服務與 worker 的設定
- **THEN** 都載入成功，替身是關的

#### Scenario: Lite 層可以打開替身，預設是關的

- **WHEN** 不設 `DATABASE_URL`，`IAA_STAND_IN_ENABLED` 分別不設與設為 `true`，載入服務與 worker 的設定
- **THEN** 都載入成功，不設時替身是關的，設為 `true` 時是開的

#### Scenario: IAA_STAND_IN_ENABLED 不是布林值時拒絕啟動

- **WHEN** 以 `IAA_STAND_IN_ENABLED=CANARY-maybe` 分別載入服務與 worker 的設定
- **THEN** 都載入失敗，錯誤訊息含 `IAA_STAND_IN_ENABLED`，且不含 `CANARY-maybe`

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

- **WHEN** 以 `--env-file` 疊加含 `IAA_STAND_IN_ENABLED=true` 的檔案，展開 `docker-compose.prod.yml` 的有效設定（另以環境提供 `POSTGRES_PASSWORD` 與 `AUTH_SECRET`）
- **THEN** 所有服務的 `environment` 都沒有 `IAA_STAND_IN_ENABLED`

## MODIFIED Requirements

### Requirement: worker 只需要自己的設定

worker SHALL 只讀取資料庫、佇列、寄信、`LOG_LEVEL`、每日觸發時刻與 IAA 替身開關的設定，並套用相同的驗證；它 MUST NOT 要求 `CORS_ALLOWED_ORIGINS` 與 `AUTH_SECRET`，正式層也一樣。`scheduler` 與觸發指令讀取與 worker 相同的設定。

來源：backend-agent-rules B10；email-celery-worker clarification 技術預設「Settings 分層」；daily-scheduler clarification Q1、Q3、T2；iaa-calculation-interface clarification Q1。

#### Scenario: worker 不需要 API 專用的設定

- **WHEN** 不設 `CORS_ALLOWED_ORIGINS` 與 `AUTH_SECRET`，分別在不設與設定 `DATABASE_URL` 的情況下載入 worker 的設定
- **THEN** 兩次都載入成功

#### Scenario: worker 的設定不合格時拒絕啟動

- **WHEN** 不設 `CORS_ALLOWED_ORIGINS`，以 `LOG_LEVEL=CANARY-verbose` 載入 worker 的設定
- **THEN** 載入失敗，錯誤訊息含 `LOG_LEVEL`，且不含 `CANARY-verbose`

#### Scenario: scheduler 只靠佇列與觸發時刻的設定就能載入

- **WHEN** 只設 `REDIS_URL=redis://redis:6379`、`LOG_LEVEL=INFO` 與 `DAILY_JOBS_UTC_TIME=18:00`，不設資料庫、寄信、`CORS_ALLOWED_ORIGINS` 與 `AUTH_SECRET`，載入 worker 的設定
- **THEN** 載入成功，每日觸發時刻為 `18:00`
