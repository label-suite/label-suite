# Spec Delta

## ADDED Requirements

### Requirement: 正式層缺摘要密鑰時拒絕啟動

正式層編排在 `DATASET_DIGEST_KEY` 沒設或為空時 MUST 在建立任何容器前就以非 0 結束，訊息指出變數名。Lite 層 SHALL 不必設就能啟動。

來源：`AGENTS.md` Hard Rule 8；backend-agent-rules B10；system-design §摘要的密鑰。

#### Scenario: 正式層編排缺摘要密鑰時拒絕啟動

- **WHEN** 以 `.env.example` 複製出 `.env`、填好 `POSTGRES_PASSWORD` 與 `AUTH_SECRET`、`DATASET_DIGEST_KEY` 留空，展開 `docker-compose.prod.yml`
- **THEN** 以非 0 結束，輸出含 `DATASET_DIGEST_KEY`

#### Scenario: Lite 層的摘要密鑰跟著資料 volume

- **WHEN** Lite 層不設它，建立一個帶資料集的任務，重建 `backend` 容器後以同一個識別重送
- **THEN** 得到 `200` 與原本的任務；密鑰不在任何容器的環境變數裡

### Requirement: 設定範例檔說明摘要密鑰

`.env.example` SHALL 列出 `DATASET_DIGEST_KEY`、值為空，註解說明：Lite 層可不設、正式層必填至少 32 字元、設定後不要更換、遺失後舊版本的摘要再也核對不了、要和資料庫及上傳的檔案一起備份。

來源：backend-agent-rules B10；`AGENTS.md` Hard Rule 8；api-contract §相容。

#### Scenario: 範例檔說明摘要密鑰

- **WHEN** 讀取 `.env.example`
- **THEN** 有 `DATASET_DIGEST_KEY`，值為空，註解包含上述各點；沒有 `DATASET_SOURCE_STAND_IN_ENABLED`

### Requirement: 建立任務的入口收得下上限內的資料集

前端服務對 `POST /api/v1/tasks` SHALL 收下至多 1,010 MB 的請求內容，更大的由它回 `413`；其他路徑的上限不變。

來源：規格 03-02 Q44；system-design §定下來的上限；ADR-008 D1。

#### Scenario: 接近上限的建立請求通過入口

- **WHEN** 兩種部署各從公開入口送出一次來源檔合計 400 MB 的建立請求
- **THEN** 都得到 `201`，不是入口的 `413` 或逾時

#### Scenario: 其他路徑的上限沒有放寬

- **WHEN** 對儲存標記說明與任意一個只收 JSON 的端點，各送出比它原本的入口上限大 1 MB 的內容
- **THEN** 入口照原本的方式回 `413`

### Requirement: 正式層的資料庫不把資料列寫進紀錄

正式層編排的 `db` 服務 SHALL 以不寫出資料列內容與參數的紀錄設定啟動。

來源：規格 05-03 §標記員碰不到答案 第 3 條；ADR-008 D11；system-design §其他會留下痕跡的地方。

#### Scenario: 資料庫以精簡的紀錄設定啟動

- **WHEN** 正式層起來後查詢 `db` 的 `log_error_verbosity` 與 `log_parameter_max_length`
- **THEN** 依序是 `terse` 與 `0`

## MODIFIED Requirements

### Requirement: 正式層缺 AUTH_SECRET 時拒絕啟動

`.env` 沒有 `AUTH_SECRET` 或為空字串時，正式層編排 MUST 在建立任何容器前就以非 0 結束，訊息 MUST 指出 `AUTH_SECRET`。

來源：login-auth-guard 決定表 PL1；`AGENTS.md` Hard Rule 8；backend-agent-rules B10。

#### Scenario: 正式層編排缺 AUTH_SECRET 時拒絕啟動

- **WHEN** 以 `.env.example` 複製出 `.env`、填好 `POSTGRES_PASSWORD` 與 `DATASET_DIGEST_KEY`、`AUTH_SECRET` 留空，執行 `docker compose -f docker-compose.prod.yml config --quiet`
- **THEN** 指令以非 0 結束，輸出含 `AUTH_SECRET`

### Requirement: 正式層缺資料庫密碼時拒絕啟動

`.env` 沒有資料庫密碼時，正式層編排 MUST 在建立任何容器前就以非 0 結束，訊息 MUST 指出要設定的變數名。設定範例檔的資料庫密碼 MUST 留空。

來源：`AGENTS.md` Hard Rule 8；backend-agent-rules B10；system-design D4。

#### Scenario: 正式層編排缺資料庫密碼時拒絕啟動

- **WHEN** `.env` 填好 `AUTH_SECRET` 與 `DATASET_DIGEST_KEY`，`POSTGRES_PASSWORD` 為空或不存在，執行 `docker compose -f docker-compose.prod.yml up --wait --wait-timeout 300`
- **THEN** 指令以非 0 結束，輸出含 `POSTGRES_PASSWORD`
- **AND** `docker compose -f docker-compose.prod.yml ps -a` 不列出任何容器

#### Scenario: 缺資料庫密碼時正式層編排檔無法解析

- **WHEN** 以 `.env.example` 複製出 `.env`、填好 `AUTH_SECRET` 與 `DATASET_DIGEST_KEY` 後，以空字串的 `POSTGRES_PASSWORD` 環境變數執行 `docker compose -f docker-compose.prod.yml config --quiet`
- **THEN** 指令以非 0 結束，輸出含 `POSTGRES_PASSWORD`

### Requirement: 正式層以 PostgreSQL 起服務

正式層編排檔 SHALL 單獨使用（不疊加在 Lite 上），起前端、後端、一次性遷移服務、PostgreSQL 資料庫、Redis 與 worker；後端、遷移服務與 worker 的資料庫連線 SHALL 由 `.env` 的資料庫使用者、密碼與資料庫名組成。所有服務健康後，經公開入口的健康檢查 MUST 回報資料庫為 `ok`。

來源：ADR-008 D1；backend-agent-rules B7；`architecture.mdx` §資料庫雙層；system-design D2；email-celery-worker clarification 技術預設「本機、CI、e2e 的背景工作」「『兩層都能跑』的範圍」。

#### Scenario: 正式層編排以 PostgreSQL 起服務並通過健康檢查

- **WHEN** `.env` 填入 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`，執行 `docker compose -f docker-compose.prod.yml up --build --wait --wait-timeout 300`
- **THEN** 指令以結束碼 0 結束，資料庫、後端、前端、Redis 與 worker 都是 healthy
- **AND** 對 `http://localhost:${FRONTEND_PORT}/api/v1/health` 的回應為 200，`data.database` 為 `ok`

### Requirement: 兩層編排固定網段並釘住前端位址

兩份編排檔 SHALL 各自宣告預設網路的固定子網段，並以 `ip_range` 把動態配位限制在子網段的一部分，同時為 `frontend` 服務指定落在動態範圍之外的固定 IPv4 位址。兩份檔的子網段、動態配位範圍與 `frontend` 位址 MUST 是同一組值；子網段 MUST 在 Docker 預設位址池之外。

來源：issue #566；ADR-008 D1；`architecture.mdx` §部署與維運；clarification Q2、T1。

#### Scenario: 兩層宣告同一組子網段與前端位址

- **WHEN** 對 `docker-compose.yml` 與 `docker-compose.prod.yml` 各執行 `docker compose config --format json`（正式層另以環境提供 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`）
- **THEN** 兩份輸出的預設網路都有 `ipam` 的 `subnet` 與 `ip_range`，兩者的值各自相同
- **AND** 兩份輸出的 `frontend` 服務都有 `ipv4_address`，值相同且落在 `subnet` 內、不在 `ip_range` 內

#### Scenario: 子網段在 Docker 預設位址池之外

- **WHEN** 讀取兩份編排檔有效設定中預設網路的 `subnet`
- **THEN** 該子網段不在 `172.16.0.0/12` 內，也不在 `192.168.0.0/16` 內

### Requirement: Lite 層的 worker 掛同一個資料 volume

Lite 層的 `worker` SHALL 掛載後端存放資料庫檔的同一個具名 volume，掛載路徑與後端相同；正式層的 `worker` MUST NOT 掛載該 volume。

來源：`architecture.mdx` §資料庫雙層；ADR-003 D7；email-celery-worker clarification 技術預設「『兩層都能跑』的範圍」。

#### Scenario: Lite 層的 worker 與後端掛同一個 volume

- **WHEN** 對 `docker-compose.yml` 執行 `docker compose config --format json`
- **THEN** `worker` 的 volumes 中有一項的 `source` 與 `target` 都和 `backend` 存放資料庫檔的那一項相同

#### Scenario: 正式層的 worker 不掛 Lite 的 volume

- **WHEN** 以環境提供 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`，對 `docker-compose.prod.yml` 執行 `docker compose config --format json`
- **THEN** `worker` 沒有掛載任何具名 volume

### Requirement: 排程狀態保存在專用具名 volume

兩層的 `scheduler` SHALL 把排程狀態保存在專用的具名 volume，掛在 `/app/beat`：Lite 層為 `label-suite-beat`，正式層為 `beat-state`。這個 volume MUST NOT 與資料庫檔的 volume 共用，也 MUST NOT 掛到 `scheduler` 以外的服務。以不移除 volume 的方式停止再啟動後，排程狀態 MUST 保留。

來源：ADR-008 D11；`architecture.mdx` §資料庫雙層；daily-scheduler clarification Q2、T4。

#### Scenario: 兩層的 scheduler 掛專用 volume

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`（正式層另以環境提供 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`）
- **THEN** Lite 層 `scheduler` 的 volumes 有一項 `source` 為 `label-suite-beat`、`target` 為 `/app/beat`；正式層有一項 `source` 為 `beat-state`、`target` 為 `/app/beat`
- **AND** 其他服務都沒有掛這兩個 volume，`scheduler` 沒有掛 `label-suite-data`

#### Scenario: 重啟後排程狀態保留

- **WHEN** Lite 層全部健康、`scheduler` 已寫出排程狀態後，執行 `docker compose down`（不帶 `-v`）再 `docker compose up --wait --wait-timeout 300`
- **THEN** `docker compose exec scheduler ls /app/beat` 列出的排程狀態檔仍在，`scheduler` 為 healthy

## REMOVED Requirements

### Requirement: 設定範例檔說明資料集替身的開關

**Reason**: 替身由真的資料集來源取代，這個開關不存在了。

**Migration**: `.env.example` 不再列出它；既有 `.env` 裡的那一行可以刪掉。
