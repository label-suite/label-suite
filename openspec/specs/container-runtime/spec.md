# container-runtime Specification

## Purpose

定義以容器編排重現整套系統的行為：Lite 與正式兩層各起哪些服務、唯一公開入口、遷移與健康檢查的順序、缺設定時的失敗方式，以及設定範例檔的內容，讓 clone 後一條指令就能起服務並以健康檢查確認成功。

## Requirements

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

### Requirement: 前端在後端健康後才啟動

兩層編排的前端服務 SHALL 等後端服務通過容器健康檢查後才啟動；後端沒有變成健康時，前端服務 MUST NOT 啟動，`docker compose up --wait` MUST 以非 0 結束。

來源：ADR-008 D1、D10；clarification Q2、Q14；system-design D5。

#### Scenario: 兩份編排檔的前端都以後端健康為啟動條件

- **WHEN** 對 `docker-compose.yml` 與 `docker-compose.prod.yml` 各執行 `docker compose config --format json`
- **THEN** 兩份輸出中前端服務對後端服務的相依條件都是 `service_healthy`

#### Scenario: 後端不健康時前端不啟動

- **WHEN** 以會讓後端健康檢查一直失敗的設定執行 `docker compose up --wait --wait-timeout 300`
- **THEN** 指令以非 0 結束，`docker compose ps -a` 中前端容器不是 running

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

### Requirement: 遷移先於後端完成

兩層編排 SHALL 在後端啟動前以一次性服務把資料庫遷移到最新版本，成功後在同一個服務補齊標記清單搜尋用的字；沒有要補的時候 MUST NOT 改動任何資料。補齊時資料庫連不上或寫不進去視同遷移失敗；單一任務的資料有問題 MUST NOT 擋住後端啟動。遷移失敗時後端 MUST NOT 啟動，`docker compose up --wait` MUST 以非 0 結束，錯誤只出現在遷移服務的 log。

來源：backend-agent-rules B6；ADR-008 D2；system-design D1。

#### Scenario: 遷移失敗時後端不啟動

- **WHEN** 以讓遷移無法完成的資料庫設定執行 `docker compose up --wait --wait-timeout 300`，遷移服務以非 0 結束
- **THEN** 指令以非 0 結束，後端容器沒有進入 running 狀態，遷移服務的 log 含遷移失敗的訊息

#### Scenario: 升版之後接著補齊搜尋的字

- **WHEN** 以上一版的資料庫（有一個試標中的任務、沒有搜尋用的字）啟動，之後不改任何東西再啟動一次；兩層各一次
- **THEN** 第一次後端啟動時那個任務已經搜得到；第二次遷移服務以 0 結束、沒有寫入任何一列

### Requirement: 後端缺必要設定時編排啟動失敗

兩份編排檔 MUST NOT 為允許來源設定預設值。允許來源未設或為空字串時，編排工具 MUST 在建立任何容器前就以非 0 結束，訊息 MUST 指出要設定的變數名 `CORS_ALLOWED_ORIGINS`。允許來源含萬用字元時，`docker compose up --wait` MUST 以非 0 結束；後端 log MUST 指出無效的變數名，MUST NOT 印出設定值。

來源：backend-agent-rules B10；security-agent-rules S2、S9；`AGENTS.md` Hard Rule 7；主規格 `runtime-config`；system-design D6、D7。

#### Scenario: 允許來源為空時起不來

- **WHEN** `.env` 的 `CORS_ALLOWED_ORIGINS` 設為空字串，執行 `docker compose up --wait --wait-timeout 300`
- **THEN** 指令以非 0 結束，輸出含 `CORS_ALLOWED_ORIGINS`
- **AND** `docker compose ps -a` 不列出任何容器

#### Scenario: 缺允許來源時編排檔無法解析

- **WHEN** 以 `.env.example` 複製出 `.env` 後，以空字串的 `CORS_ALLOWED_ORIGINS` 環境變數執行 `docker compose config --quiet`
- **THEN** 指令以非 0 結束，輸出含 `CORS_ALLOWED_ORIGINS`

#### Scenario: 允許來源含萬用字元時起不來

- **WHEN** `.env` 的 `CORS_ALLOWED_ORIGINS` 設為 `http://localhost:5173,*`，執行 `docker compose up --wait --wait-timeout 300`
- **THEN** 指令以非 0 結束，後端 log 指出 `CORS_ALLOWED_ORIGINS` 不得含萬用字元，log 中沒有出現 `http://localhost:5173,*` 這串值

### Requirement: 正式層以 PostgreSQL 起服務

正式層編排檔 SHALL 單獨使用（不疊加在 Lite 上），起前端、後端、一次性遷移服務、PostgreSQL 資料庫、Redis 與 worker；後端、遷移服務與 worker 的資料庫連線 SHALL 由 `.env` 的資料庫使用者、密碼與資料庫名組成。所有服務健康後，經公開入口的健康檢查 MUST 回報資料庫為 `ok`。

來源：ADR-008 D1；backend-agent-rules B7；`architecture.mdx` §資料庫雙層；system-design D2；email-celery-worker clarification 技術預設「本機、CI、e2e 的背景工作」「『兩層都能跑』的範圍」。

#### Scenario: 正式層編排以 PostgreSQL 起服務並通過健康檢查

- **WHEN** `.env` 填入 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`，執行 `docker compose -f docker-compose.prod.yml up --build --wait --wait-timeout 300`
- **THEN** 指令以結束碼 0 結束，資料庫、後端、前端、Redis 與 worker 都是 healthy
- **AND** 對 `http://localhost:${FRONTEND_PORT}/api/v1/health` 的回應為 200，`data.database` 為 `ok`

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

### Requirement: Lite 資料保存在具名 volume

Lite 層的資料庫檔 SHALL 存放在具名 volume；以不移除 volume 的方式停止再啟動後，資料 MUST 保留。

來源：ADR-003 D7；`architecture.mdx` §資料庫雙層；system-design D3。

#### Scenario: 重啟後資料仍在

- **WHEN** Lite 編排已起，在資料庫寫入一筆測試列後執行 `docker compose down`（不帶 `-v`），再執行 `docker compose up --wait --wait-timeout 300`
- **THEN** 該測試列仍存在，遷移服務沒有重建資料庫

#### Scenario: 帶 -v 停止時資料一併移除

- **WHEN** 執行 `docker compose down -v` 後再 `docker compose up --wait --wait-timeout 300`
- **THEN** 資料庫是由遷移服務新建的空資料庫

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

### Requirement: 後端只預設信任前端的固定位址

兩份編排檔 SHALL 把 `FORWARDED_ALLOW_IPS` 傳進後端容器，`.env` 未設時預設值 MUST 恰為 `frontend` 服務的固定位址，不得是 `*`、前綴長度為 0 的網段，也不得涵蓋整個編排網路。`.env` 設了值時 MUST 以該值為準。`migrate` 服務不需要此變數。

來源：issue #566 驗收條件 3；ADR-004 D7；ADR-008 D1；clarification Q2、T2；`system-design.md` 實測 E2、E4、E7。

#### Scenario: 預設只信任前端的固定位址

- **WHEN** 以 `.env.example` 複製出 `.env`，展開兩份編排檔的有效設定
- **THEN** 兩份的後端服務 `FORWARDED_ALLOW_IPS` 都等於各自 `frontend` 服務的 `ipv4_address`
- **AND** 兩份的值都不是 `*`，也不含前綴長度為 0 的網段

#### Scenario: .env 的值覆寫預設

- **WHEN** 以 `--env-file` 指向含 `FORWARDED_ALLOW_IPS=192.0.2.7` 的檔案（等同在 `.env` 加上該值），展開兩份編排檔的有效設定
- **THEN** 兩份的後端服務 `FORWARDED_ALLOW_IPS` 都是 `192.0.2.7`

### Requirement: 正式層缺 AUTH_SECRET 時拒絕啟動

`.env` 沒有 `AUTH_SECRET` 或為空字串時，正式層編排 MUST 在建立任何容器前就以非 0 結束，訊息 MUST 指出 `AUTH_SECRET`。

來源：login-auth-guard 決定表 PL1；`AGENTS.md` Hard Rule 8；backend-agent-rules B10。

#### Scenario: 正式層編排缺 AUTH_SECRET 時拒絕啟動

- **WHEN** 以 `.env.example` 複製出 `.env`、填好 `POSTGRES_PASSWORD` 與 `DATASET_DIGEST_KEY`、`AUTH_SECRET` 留空，執行 `docker compose -f docker-compose.prod.yml config --quiet`
- **THEN** 指令以非 0 結束，輸出含 `AUTH_SECRET`

### Requirement: Lite 層的 AUTH_SECRET 存在資料 volume 並跨重啟沿用

Lite 層沒有設定 `AUTH_SECRET` 時，後端 SHALL 把自動產生的秘密存在資料庫檔所在的具名 volume；以不移除 volume 的方式停止再啟動後 MUST 沿用同一把，帶 `-v` 停止後重新產生。秘密 MUST NOT 出現在映像或任何容器的環境變數裡。

來源：login-auth-guard 決定表 PL1；ADR-003 D7；`AGENTS.md` Hard Rule 8；主規格 `container-runtime`「Lite 資料保存在具名 volume」。

#### Scenario: 重啟後登入狀態仍有效

- **WHEN** Lite 編排以範例檔起服務、登入取得 cookie，執行 `docker compose down`（不帶 `-v`）再 `docker compose up --wait --wait-timeout 300`
- **THEN** 以原本的 cookie 經公開入口送出 `GET /api/v1/current-session` 回覆 `200`

#### Scenario: 秘密不在容器環境變數

- **WHEN** Lite 編排以範例檔起服務後執行 `docker compose exec backend env`
- **THEN** 輸出沒有值不為空的 `AUTH_SECRET`

### Requirement: worker 共用後端映像並有停機寬限

兩層的 `worker` SHALL 使用與後端相同的映像，只換啟動指令；SHALL 同時處理 `default` 與 `scoring` 兩個佇列、並發數為 2；停機寬限 MUST 大於 300 秒；SHALL 等 `redis` 健康且遷移服務成功結束後才啟動。後端 SHALL 等 `redis` 健康後才啟動。

來源：ADR-008 D2、D10；ADR-003 D8；backend-agent-rules B9（佇列界線）；`architecture.mdx` §部署與維運「停機」；email-celery-worker clarification 技術預設「worker 參數」。

#### Scenario: worker 與後端用同一個映像

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`
- **THEN** `worker.image` 等於 `backend.image`，`worker.command` 含 `default,scoring` 與 `--concurrency` `2`

#### Scenario: worker 的停機寬限大於 300 秒

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`
- **THEN** `worker.stop_grace_period` 換算成秒後大於 300

#### Scenario: worker 與後端的啟動順序

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`
- **THEN** `worker.depends_on.redis.condition` 為 `service_healthy`、`worker.depends_on.migrate.condition` 為 `service_completed_successfully`
- **AND** `backend.depends_on.redis.condition` 為 `service_healthy`

### Requirement: Lite 層的 worker 掛同一個資料 volume

Lite 層的 `worker` SHALL 掛載後端存放資料庫檔的同一個具名 volume，掛載路徑與後端相同；正式層的 `worker` MUST NOT 掛載該 volume。

來源：`architecture.mdx` §資料庫雙層；ADR-003 D7；email-celery-worker clarification 技術預設「『兩層都能跑』的範圍」。

#### Scenario: Lite 層的 worker 與後端掛同一個 volume

- **WHEN** 對 `docker-compose.yml` 執行 `docker compose config --format json`
- **THEN** `worker` 的 volumes 中有一項的 `source` 與 `target` 都和 `backend` 存放資料庫檔的那一項相同

#### Scenario: 正式層的 worker 不掛 Lite 的 volume

- **WHEN** 以環境提供 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`，對 `docker-compose.prod.yml` 執行 `docker compose config --format json`
- **THEN** `worker` 沒有掛載任何具名 volume

### Requirement: 容器內不同步執行背景工作

兩層的後端、`worker` 與 `scheduler` MUST NOT 帶 `CELERY_TASK_ALWAYS_EAGER`；即使 `.env` 設了它，兩份編排檔也 MUST NOT 把它傳進任何容器。

來源：ADR-003 D8（不採用行程內執行）；email-celery-worker clarification 技術預設「本機、CI、e2e 的背景工作」；daily-scheduler clarification Q3。

#### Scenario: 編排檔不把 eager 傳進容器

- **WHEN** 以 `.env.example` 複製出 `.env`（其中 `CELERY_TASK_ALWAYS_EAGER=true`），對兩份編排檔各執行 `docker compose config --format json`
- **THEN** 每一個服務（含 `scheduler`）的 `environment` 都沒有 `CELERY_TASK_ALWAYS_EAGER`

### Requirement: worker 起來後連得上佇列

兩層全部健康後，對 `worker` 執行背景工作框架的 ping SHALL 得到該 worker 的回應。

來源：issue #756 §驗收條件 1；ADR-003 D8；email-celery-worker clarification 技術預設「CI `compose`」。

#### Scenario: worker 回應 ping

- **WHEN** Lite 層與正式層各自以 `docker compose up --wait --wait-timeout 300` 起好後，執行 `docker compose exec worker celery -A app.worker inspect ping`
- **THEN** 兩層的指令都以結束碼 0 結束，輸出含 `pong`

### Requirement: 前端映像建置不依賴 corepack

前端映像的建置階段 SHALL 在 `.nvmrc` 指定的 Node 主版本映像上安裝 pnpm，MUST NOT 使用 corepack，也 MUST NOT 設定 corepack 的相關環境變數。安裝的 pnpm 版本 MUST 等於根目錄 `package.json` 的 `packageManager` 所寫版本，且 MUST NOT 在 Dockerfile 或其他檔案中另寫第二份版本號。依賴安裝 MUST 維持 `--frozen-lockfile`，lockfile 與 workspace 設定不得因建置而被改寫。建置階段的 Node 映像 MUST 以 `@sha256` 摘要釘版。

來源：ADR-008 D1；AGENTS.md Hard Rule 3（建置工具的全域安裝不屬於該規則，解讀記在 `architecture.mdx` 決策紀錄）；clarification Q1、Q2、技術預設「前端映像的 pnpm 安裝」「釘版」。

#### Scenario: Node 26 映像沒有 corepack 時前端映像仍建置成功

- **WHEN** 以 `docker build -f frontend/Dockerfile .` 建置前端映像，建置階段為 `node:26-alpine@sha256:…`
- **THEN** 建置成功，建置階段執行的 `pnpm --version` 輸出等於 `packageManager` 所寫版本（`10.18.3`），`pnpm install --frozen-lockfile` 沒有修改 lockfile

#### Scenario: Dockerfile 不含 corepack

- **WHEN** 搜尋 `frontend/Dockerfile` 的內容
- **THEN** 找不到 `corepack` 字樣，也找不到 pnpm 的明寫版本號

#### Scenario: 建置階段映像以摘要釘版

- **WHEN** 讀取 `frontend/Dockerfile` 的建置階段 `FROM` 行
- **THEN** 其形式為 `node:<主版本>-alpine@sha256:<64 位十六進位>`，且主版本等於 `.nvmrc`

#### Scenario: packageManager 改版時映像跟著用新版本

- **WHEN** PR 只把 `packageManager` 的 pnpm 版本改為另一個版本並同步 lockfile，沒有改 Dockerfile
- **THEN** 前端映像建置階段安裝的 pnpm 版本等於新版本

### Requirement: 前端映像的執行期階段不含 Node

前端映像 SHALL 維持兩階段：最終映像只含靜態輸出與 Web 伺服器，MUST NOT 含 Node、pnpm、`node_modules` 或 Playwright。升級建置階段的 Node 主版本 MUST NOT 改變最終映像的內容類型。

來源：ADR-005；ADR-008 D1。

#### Scenario: 最終映像沒有 Node

- **WHEN** 在建置完成的前端映像內執行 `node -v`、`pnpm -v`、`npm -v`
- **THEN** 三個指令都找不到執行檔，回非零結束碼

#### Scenario: 最終映像沒有 node_modules

- **WHEN** 列出建置完成的前端映像內 `node_modules` 目錄是否存在
- **THEN** 該目錄不存在，Web 伺服器提供的內容只有靜態輸出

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

- **WHEN** 對兩份編排檔各執行 `docker compose config --format json`（正式層另以環境提供 `POSTGRES_PASSWORD`、`AUTH_SECRET` 與 `DATASET_DIGEST_KEY`）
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

### Requirement: 換資料集的入口收得下上限內的檔案

前端服務對換資料集的路徑 SHALL 收下至多 610 MB 的請求內容，更大的由它回 `413`；它的影響試算照其他設定的上限。其他路徑的上限 MUST NOT 因此放寬。

來源：規格 03-02 Q44；system-design §上限、時間與量測；ADR-008 D1。

#### Scenario: 接近上限的換檔通過入口

- **WHEN** 兩種部署各從公開入口送出一次新檔案合計 400 MB 的換檔
- **THEN** 都得到 `200`，不是入口的 `413` 或逾時

#### Scenario: 換資料集以外的路徑沒有放寬

- **WHEN** 對換資料集送出 611 MB，對影響試算、儲存基本資料與儲存標記說明各送出比它原本的入口上限大 1 MB 的內容
- **THEN** 都由入口回 `413`；建立任務的上限仍是 1,010 MB

### Requirement: 儲存與送出作答的入口收得下上限內的內容

前端服務對存草稿與送出兩個路徑 SHALL 收下至多 6 MB 的請求內容，讓 5 MiB 的上限由平台回答；更大的由入口回 `413`。其他路徑的上限 MUST NOT 因此放寬。

來源：`system-design.md` §大小；ADR-008 D1；`AGENTS.md` Hard Rule 9。

#### Scenario: 接近上限的作答通過入口

- **WHEN** 從公開入口對兩個路徑各送 4.9 MiB 與 5.5 MB 的內容
- **THEN** 前者由平台照一般的檢查回答；後者是平台的 `413 ANNOTATION_REQUEST_TOO_LARGE`，不是入口的網頁

#### Scenario: 讀題目與其他路徑沒有放寬

- **WHEN** 對兩個路徑送 7 MB，對同一筆的讀取路徑與任意一個只收 JSON 的端點各送出比它原本的入口上限大 1 MB 的內容
- **THEN** 都由入口回 `413`
