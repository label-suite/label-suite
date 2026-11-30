# Spec Delta

## MODIFIED Requirements

### Requirement: Lite 層以預設值起服務

根目錄的 Lite 編排檔 SHALL 在只以設定範例檔複製出 `.env`、不修改任何值的情況下，起前端、後端、一次性遷移、Redis、worker 與 `scheduler` 服務，資料庫為檔案型資料庫。`docker compose up --wait --wait-timeout 300` MUST 在所有具健康檢查的服務都於 300 秒內健康後才以結束碼 0 結束，逾時 MUST 以非 0 結束；之後經公開入口取得的健康檢查回應 MUST 是成功 envelope，服務與資料庫兩項都為 `ok`。編排所需的容器編排工具最低版本 SHALL 寫在設定範例檔的註解與 `architecture.mdx` §部署與維運。

來源：ADR-003 D1、D7、D8；ADR-008 D1、D11；`architecture.mdx` §資料庫雙層、§容器視圖；clarification Q1、Q2；system-design D7；email-celery-worker clarification 技術預設「本機、CI、e2e 的背景工作」、P1；daily-scheduler clarification Q1、Q3（C1：Lite 層照常每日觸發）。

#### Scenario: Lite 編排以預設值起服務並通過健康檢查

- **WHEN** 在乾淨的 clone 以 `.env.example` 複製出 `.env`，執行 `docker compose up --build --wait --wait-timeout 300`
- **THEN** 指令以結束碼 0 結束，`docker compose ps` 中前端、後端、Redis、worker 與 `scheduler` 都是 healthy、遷移服務以 0 結束
- **AND** 對 `http://localhost:${FRONTEND_PORT}/api/v1/health` 發出請求，回應 200，body 為 `{"data": {"status": "ok", "database": "ok"}, ...}` 形式的成功 envelope

#### Scenario: 範例檔寫出容器編排工具的最低版本

- **WHEN** 讀取 `.env.example` 的註解與 `architecture.mdx` §部署與維運
- **THEN** 兩處寫出同一個容器編排工具最低版本號

### Requirement: 前端服務是唯一公開入口

兩層編排 SHALL 只有前端服務發布主機埠；後端、資料庫、Redis、worker 與 `scheduler` MUST NOT 發布主機埠，只在編排網路內可達。前端服務 SHALL 服務前端正式建置，並把 `/api/v1/` 下的請求轉發給後端；非檔案路徑 SHALL 回前端頁面，交由前端路由處理。兩層編排 SHALL 各含一個 `redis` 服務、一個 `worker` 服務與一個 `scheduler` 服務。

來源：ADR-008 D1、D2、D11；ADR-003 D8；`architecture.mdx` §容器視圖；clarification Q2；email-celery-worker clarification P1、Q3（Redis 不對外發布埠）；daily-scheduler clarification Q1。

#### Scenario: 只有前端服務發布主機埠

- **WHEN** 對 `docker-compose.yml` 與 `docker-compose.prod.yml` 各執行 `docker compose config`
- **THEN** 兩份輸出中只有前端服務有 `ports`，後端、遷移、資料庫、`redis`、`worker` 與 `scheduler` 服務都沒有
- **AND** 兩份輸出都各有一個 `redis` 服務、一個 `worker` 服務與一個 `scheduler` 服務

#### Scenario: 後端不能從主機直接連線

- **WHEN** Lite 編排已起，從主機對後端容器的應用埠（8000）發出請求
- **THEN** 連線失敗；同一請求改經 `http://localhost:${FRONTEND_PORT}/api/v1/health` 則回應 200

#### Scenario: Redis 沒有對應的主機埠

- **WHEN** Lite 編排已起，分別對 `redis`、`worker` 與 `scheduler` 容器執行 `docker inspect`，讀取 `HostConfig.PortBindings`
- **THEN** 三者的 `PortBindings` 都為空；若改以 `docker compose port redis 6379` 檢查，輸出 MUST NOT 是 `host:port` 形式（Compose 對宣告但未發布的埠可能印出 `invalid IP:0`），Redis、worker 與 `scheduler` 沒有對應到任何主機埠

#### Scenario: 非檔案路徑回前端頁面

- **WHEN** Lite 編排已起，對 `http://localhost:${FRONTEND_PORT}/some/client/route` 發出請求
- **THEN** 回應 200，內容是前端的 `index.html`

### Requirement: 容器健康檢查

兩層的後端 SHALL 以既有健康檢查端點作為容器健康檢查，輪詢間隔 30 秒，非 2xx 即判為不健康；前端服務 SHALL 有自己的健康檢查，資料庫服務 SHALL 以資料庫就緒檢查判定健康；Redis SHALL 以 Redis 的 `PING` 判定健康；worker SHALL 每 30 秒向自己發出背景工作框架的 ping，沒有回應即判為不健康；`scheduler` SHALL 每 30 秒檢查自己的存活心跳，心跳超過 180 秒沒有更新即判為不健康。`scheduler` 的健康只代表排程在運作，MUST NOT 反映每日工作的成敗。本次 MUST NOT 新增不碰資料庫的存活端點，API 的健康檢查 MUST NOT 回報 Redis、worker 或 `scheduler` 的狀態。

來源：ADR-008 D1、D4、D10、D11；主規格 `health-check`；clarification Q14；system-design D5；email-celery-worker clarification 技術預設「健康檢查」「worker 參數」；daily-scheduler clarification Q4。

#### Scenario: 資料庫不可用時後端被判為不健康

- **WHEN** 正式層編排已全部健康，停止資料庫服務並等待 3 次輪詢（約 90 秒加逾時）
- **THEN** `docker compose -f docker-compose.prod.yml ps` 顯示後端為 unhealthy

#### Scenario: 後端健康檢查的輪詢設定

- **WHEN** 對兩份編排檔各執行 `docker compose config`
- **THEN** 後端服務的 `healthcheck.interval` 為 30 秒，且檢查的目標是 `/api/v1/health`

#### Scenario: Redis 與 worker 的健康檢查設定

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`
- **THEN** `redis` 的 `healthcheck.test` 含 `redis-cli` 與 `ping`
- **AND** `worker` 的 `healthcheck.interval` 為 30 秒，`healthcheck.test` 含 `inspect ping`

#### Scenario: scheduler 的健康檢查設定

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`
- **THEN** `scheduler` 的 `healthcheck.interval` 為 30 秒，`healthcheck.test` 檢查存活心跳在 180 秒內更新過

#### Scenario: worker 停止不影響網站的健康檢查

- **WHEN** Lite 編排已全部健康，執行 `docker compose stop worker`
- **THEN** 對 `http://localhost:${FRONTEND_PORT}/api/v1/health` 的回應仍為 200，body 的 `data` 只有 `status` 與 `database` 兩個鍵

#### Scenario: scheduler 停止不影響網站的健康檢查

- **WHEN** Lite 編排已全部健康，執行 `docker compose stop scheduler`
- **THEN** 對 `http://localhost:${FRONTEND_PORT}/api/v1/health` 的回應仍為 200，body 的 `data` 只有 `status` 與 `database` 兩個鍵

### Requirement: 容器內不同步執行背景工作

兩層的後端、`worker` 與 `scheduler` MUST NOT 帶 `CELERY_TASK_ALWAYS_EAGER`；即使 `.env` 設了它，兩份編排檔也 MUST NOT 把它傳進任何容器。

來源：ADR-003 D8（不採用行程內執行）；email-celery-worker clarification 技術預設「本機、CI、e2e 的背景工作」；daily-scheduler clarification Q3。

#### Scenario: 編排檔不把 eager 傳進容器

- **WHEN** 以 `.env.example` 複製出 `.env`（其中 `CELERY_TASK_ALWAYS_EAGER=true`），對兩份編排檔各執行 `docker compose config --format json`
- **THEN** 每一個服務（含 `scheduler`）的 `environment` 都沒有 `CELERY_TASK_ALWAYS_EAGER`

## ADDED Requirements

### Requirement: scheduler 共用後端映像且一個部署只有一個

兩層的 `scheduler` SHALL 使用與後端相同的映像，只換成啟動每日排程的指令；SHALL 只等 `redis` 健康後啟動，不等遷移、不連資料庫；行程意外結束時（例如觸發時刻佇列服務連不上）SHALL 由編排自動重起，手動停止時不重起。每份編排檔 MUST 恰好有一個 `scheduler`，MUST NOT 設定副本數；除 `scheduler` 外，任何服務的啟動指令 MUST NOT 內嵌每日排程，使一個部署同一時間只有一個每日觸發者。

來源：ADR-008 D2、D11；ADR-003 D8；backend-agent-rules B9（冪等）；daily-scheduler clarification Q1、T3。

#### Scenario: scheduler 與後端用同一個映像

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`
- **THEN** `scheduler.image` 等於 `backend.image`，`scheduler.command` 含 `beat`
- **AND** `scheduler.depends_on` 只有 `redis`，條件為 `service_healthy`
- **AND** `scheduler.restart` 為 `unless-stopped`

#### Scenario: 只有 scheduler 執行每日排程

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`
- **THEN** `scheduler` 沒有 `deploy.replicas`；除 `scheduler` 外，沒有任何服務的 `command` 含 `beat`、`-B` 或 `--beat`

### Requirement: 排程狀態保存在專用具名 volume

兩層的 `scheduler` SHALL 把排程狀態保存在專用的具名 volume，掛在 `/app/beat`：Lite 層為 `label-suite-beat`，正式層為 `beat-state`。這個 volume MUST NOT 與資料庫檔的 volume 共用，也 MUST NOT 掛到 `scheduler` 以外的服務。以不移除 volume 的方式停止再啟動後，排程狀態 MUST 保留。

來源：ADR-008 D11；`architecture.mdx` §資料庫雙層；daily-scheduler clarification Q2、T4。

#### Scenario: 兩層的 scheduler 掛專用 volume

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`（正式層另以環境提供 `POSTGRES_PASSWORD` 與 `AUTH_SECRET`）
- **THEN** Lite 層 `scheduler` 的 volumes 有一項 `source` 為 `label-suite-beat`、`target` 為 `/app/beat`；正式層有一項 `source` 為 `beat-state`、`target` 為 `/app/beat`
- **AND** 其他服務都沒有掛這兩個 volume，`scheduler` 沒有掛 `label-suite-data`

#### Scenario: 重啟後排程狀態保留

- **WHEN** Lite 層全部健康、`scheduler` 已寫出排程狀態後，執行 `docker compose down`（不帶 `-v`）再 `docker compose up --wait --wait-timeout 300`
- **THEN** `docker compose exec scheduler ls /app/beat` 列出的排程狀態檔仍在，`scheduler` 為 healthy

### Requirement: 設定範例檔說明每日觸發時刻

根目錄 `.env.example` SHALL 列出 `DAILY_JOBS_UTC_TIME`，註解說明：以 UTC 計、格式 `HH:MM`、預設 `18:00`（台灣時間 02:00）、所有每日工作共用、只有 `scheduler` 讀它、改值後重啟 `scheduler` 才生效。以範例檔複製出的 `.env` MUST 能直接起 Lite 層。

來源：`AGENTS.md` Hard Rule 8；backend-agent-rules B10；daily-scheduler clarification T2。

#### Scenario: 範例檔說明每日觸發時刻

- **WHEN** 讀取 `.env.example` 的 `DAILY_JOBS_UTC_TIME`
- **THEN** 該項的註解寫出以 UTC 計、`HH:MM` 格式、預設 `18:00` 與台灣時間 02:00 的換算、只有 `scheduler` 讀它
- **AND** 該項的值為空或 `18:00`，以範例檔複製出的 `.env` 起 Lite 層時 `scheduler` 變為 healthy
