# runtime-config Specification

## Purpose

定義後端服務啟動時如何一次驗證設定：唯一的必要設定 `CORS_ALLOWED_ORIGINS` 不合法就拒絕啟動，其餘設定的預設值，依有無 `DATABASE_URL` 選擇 Lite 層或正式層，以及允許來源設定生效後的跨來源行為。

## Requirements

### Requirement: 允許來源是必要設定且不得含萬用字元

系統 SHALL 在啟動時驗證 `CORS_ALLOWED_ORIGINS`：它是本次唯一的必要設定，值為逗號分隔的來源清單，每一項 MUST 是 `http://` 或 `https://` 加主機（可帶連接埠）、不帶路徑。缺少、空清單、含 `*` 或任一項格式不合法時，服務 MUST 拒絕啟動、以非零狀態結束，錯誤訊息 MUST 指出是哪一項設定與原因，且 MUST NOT 印出設定值。

來源：backend-agent-rules B10、security-agent-rules S2、S9、AGENTS.md Hard Rule 7、clarification Q1。

#### Scenario: 缺必要設定時啟動失敗

- **WHEN** 未設定 `CORS_ALLOWED_ORIGINS` 就啟動服務
- **THEN** 服務沒有開始接受請求，程序以非零狀態結束
- **AND** 錯誤訊息含 `CORS_ALLOWED_ORIGINS` 這個名稱

#### Scenario: 允許來源為空清單時啟動失敗

- **WHEN** 以 `CORS_ALLOWED_ORIGINS=""` 啟動服務
- **THEN** 服務拒絕啟動，錯誤訊息含 `CORS_ALLOWED_ORIGINS`

#### Scenario: 允許來源含星號時啟動失敗

- **WHEN** 分別以 `CORS_ALLOWED_ORIGINS=*` 與 `CORS_ALLOWED_ORIGINS=http://localhost:5173,*` 啟動服務
- **THEN** 兩次都拒絕啟動，錯誤訊息含 `CORS_ALLOWED_ORIGINS`

#### Scenario: 允許來源格式不合法時啟動失敗

- **WHEN** 以 `CORS_ALLOWED_ORIGINS=http://localhost:5173/app` 或 `CORS_ALLOWED_ORIGINS=localhost:5173` 啟動服務
- **THEN** 服務拒絕啟動，錯誤訊息含 `CORS_ALLOWED_ORIGINS`，且不含 `localhost:5173`

### Requirement: 資料庫連線字串只接受 PostgreSQL

系統 SHALL 在設定了 `DATABASE_URL` 時只接受 PostgreSQL 的連線字串，`postgresql://`、`postgresql+asyncpg://` 與 `postgres://` 三種寫法都接受，並連到同一個資料庫；其他 scheme，包括指定了其他驅動的 PostgreSQL 寫法（例 `postgresql+psycopg://`），MUST 讓服務拒絕啟動，錯誤訊息 MUST 指出 `DATABASE_URL` 且 MUST NOT 印出連線字串（含帳號密碼）。

來源：ADR-003 D7、backend-agent-rules B10、security-agent-rules S9、clarification Q1。

#### Scenario: 非 PostgreSQL 的連線字串讓啟動失敗

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `DATABASE_URL=mysql://user:CANARY-pw@db/app` 啟動服務
- **THEN** 服務拒絕啟動，錯誤訊息含 `DATABASE_URL`，且不含 `CANARY-pw`

#### Scenario: 指定其他驅動的 PostgreSQL 連線字串讓啟動失敗

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `DATABASE_URL=postgresql+psycopg://user:CANARY-pw@db/app` 啟動服務
- **THEN** 服務拒絕啟動，錯誤訊息含 `DATABASE_URL`，且不含 `CANARY-pw`、`db/app`

### Requirement: 其餘設定都有預設值

系統 SHALL 在只設定合法的 `CORS_ALLOWED_ORIGINS` 時即可啟動（Lite 層，即不設 `DATABASE_URL`）：`CORS_ALLOW_CREDENTIALS` 預設為 true，`API_DOCS_ENABLED` 預設為 true，`DATABASE_URL` 可不設，`SQLITE_PATH` 預設為 `./data/label_suite.db`，`LOG_LEVEL` 預設為 `INFO`，`FORWARDED_ALLOW_IPS` 預設為 `127.0.0.1,::1`，`REDIS_URL` 預設為 `redis://localhost:6379`，`CELERY_TASK_ALWAYS_EAGER` 預設為 false，`AUTH_SECRET`、三個 `GOOGLE_*`、`RESEND_API_KEY` 與 `MAIL_FROM` 可不設；SQLite 檔的父目錄不存在時 MUST 自動建立。設了 `DATABASE_URL` 的正式層另外 MUST 設定 `AUTH_SECRET`（見「`AUTH_SECRET` 的來源依資料庫層而定」）。`API_DOCS_ENABLED` 或 `CELERY_TASK_ALWAYS_EAGER` 的值無法解析為布林時，服務 MUST 拒絕啟動、以非零狀態結束，錯誤訊息 MUST 指出該設定的名稱與原因，且 MUST NOT 印出設定值。`LOG_LEVEL` 只接受 `DEBUG`、`INFO`、`WARNING`、`ERROR`、`CRITICAL`（不分大小寫）；其他值 MUST 讓服務拒絕啟動、以非零狀態結束，錯誤訊息 MUST 指出 `LOG_LEVEL` 這個名稱與原因，且 MUST NOT 印出設定值。

來源：ADR-003 D7、backend-agent-rules B10、security-agent-rules S9、clarification Q1、issue #592、archive infra-compose-e2e-ci clarification Q13、issue #567、request-access-log clarification Q12、issue #566、trusted-proxy-client-ip clarification Q10、Q12；login-auth-guard 決定表 PL1；email-celery-worker clarification Q6、技術預設「本機、CI、e2e 的背景工作」。

#### Scenario: 只設允許來源即可啟動

- **WHEN** 只設定 `CORS_ALLOWED_ORIGINS=http://localhost:5173`、其餘設定都不設，在一個沒有 `data/` 目錄的工作目錄啟動服務
- **THEN** 服務啟動成功，`GET /api/v1/health` 回覆 `200`
- **AND** `./data/label_suite.db` 已被建立
- **AND** `GET /docs` 回覆 `200`（`API_DOCS_ENABLED` 預設為 true）

#### Scenario: API_DOCS_ENABLED 不是布林值時啟動失敗

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `API_DOCS_ENABLED=CANARY-maybe` 啟動服務
- **THEN** 服務拒絕啟動，程序以非零狀態結束
- **AND** 錯誤訊息含 `API_DOCS_ENABLED`，且不含 `CANARY-maybe`

#### Scenario: CELERY_TASK_ALWAYS_EAGER 不是布林值時啟動失敗

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `CELERY_TASK_ALWAYS_EAGER=CANARY-maybe` 啟動服務
- **THEN** 服務拒絕啟動，程序以非零狀態結束
- **AND** 錯誤訊息含 `CELERY_TASK_ALWAYS_EAGER`，且不含 `CANARY-maybe`

#### Scenario: 佇列與寄信設定的預設值

- **WHEN** 只設定合法的 `CORS_ALLOWED_ORIGINS` 載入設定
- **THEN** 佇列位址為 `redis://localhost:6379`，背景工作不在行程內同步執行，這個部署沒有設定寄信服務

#### Scenario: LOG_LEVEL 未設時輸出等級為 INFO

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS`、不設 `LOG_LEVEL` 啟動服務，處理請求期間後端寫出一筆 `INFO` 紀錄與一筆 `DEBUG` 紀錄
- **THEN** 輸出含那一筆 `level=INFO` 的紀錄，不含那一筆 `DEBUG` 紀錄

#### Scenario: LOG_LEVEL 不分大小寫

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 分別加 `LOG_LEVEL=warning` 與 `LOG_LEVEL=WARNING` 啟動服務
- **THEN** 兩次都啟動成功，且輸出等級都是 `WARNING`（`INFO` 紀錄不輸出）

#### Scenario: LOG_LEVEL 不合法時啟動失敗

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `LOG_LEVEL=CANARY-verbose` 啟動服務
- **THEN** 服務拒絕啟動，程序以非零狀態結束
- **AND** 錯誤訊息含 `LOG_LEVEL`，且不含 `CANARY-verbose`

### Requirement: 依有無 DATABASE_URL 選擇資料庫層

系統 SHALL 在沒設 `DATABASE_URL` 時使用 Lite 層（`SQLITE_PATH` 指向的 SQLite 檔），設了時使用正式層（該 PostgreSQL）；每個請求 MUST 使用自己的資料庫工作階段，請求結束後連線 MUST 歸還。

來源：ADR-003 D7、backend-agent-rules B3、clarification Q1。

#### Scenario: 沒設 DATABASE_URL 時走 Lite 層

- **WHEN** 只設定 `CORS_ALLOWED_ORIGINS` 與 `SQLITE_PATH=<暫存目錄>/lite.db` 啟動服務並呼叫 `GET /api/v1/health`
- **THEN** 回覆 `200`，且 `<暫存目錄>/lite.db` 存在

#### Scenario: 設了 DATABASE_URL 時走正式層

- **WHEN** 以指向可連線 PostgreSQL 的 `DATABASE_URL`（分別用 `postgresql://`、`postgresql+asyncpg://` 與 `postgres://` 寫法）啟動服務並呼叫 `GET /api/v1/health`
- **THEN** 三次都回覆 `200`，且 `SQLITE_PATH` 指向的檔案沒有被建立

#### Scenario: 請求結束後連線歸還

- **WHEN** 連續送出 20 次 `GET /api/v1/health` 並全部完成
- **THEN** 資料庫連線池中被借出的連線數為 0

### Requirement: 允許來源設定決定跨來源回應

系統 SHALL 只對 `CORS_ALLOWED_ORIGINS` 列出的來源回應跨來源標頭，並帶 `Access-Control-Allow-Credentials: true`（依 `CORS_ALLOW_CREDENTIALS`）；允許的方法與標頭 MUST 逐一列出、MUST NOT 是 `*`。不在清單內的來源，請求照常處理，但回應 MUST NOT 帶 `Access-Control-Allow-Origin`。

來源：security-agent-rules S2、AGENTS.md Hard Rule 7、ADR-004 D1 §後果、clarification §不需維護者決定的結論（待決 3）。

#### Scenario: 允許來源的請求帶跨來源標頭

- **WHEN** 以 `CORS_ALLOWED_ORIGINS=http://localhost:5173` 啟動，呼叫端帶 `Origin: http://localhost:5173` 送出 `GET /api/v1/health`
- **THEN** 回應的 `Access-Control-Allow-Origin` 為 `http://localhost:5173`、`Access-Control-Allow-Credentials` 為 `true`

#### Scenario: 預檢回應明列方法與標頭

- **WHEN** 允許來源送出 `OPTIONS /api/v1/health` 預檢，`Access-Control-Request-Method: GET`、`Access-Control-Request-Headers: accept-language,x-correlation-id`
- **THEN** 回應的 `Access-Control-Allow-Methods` 列出 `GET, POST, PUT, PATCH, DELETE, OPTIONS`，不是 `*`
- **AND** `Access-Control-Allow-Headers` 含 `Accept-Language` 與 `X-Correlation-ID`，不是 `*`

#### Scenario: 不在清單內的來源不帶跨來源標頭

- **WHEN** 呼叫端帶 `Origin: http://evil.example` 送出 `GET /api/v1/health`
- **THEN** 回應為 `200`，但不帶 `Access-Control-Allow-Origin`

### Requirement: 內建 API 文件路由依設定提供

系統 SHALL 依 `API_DOCS_ENABLED` 決定是否提供四條內建、不在 `/api/v1` 底下的文件與介面描述路由：`/docs`、`/docs/oauth2-redirect`、`/redoc`、`/openapi.json`。設為 true 時，四條路由 MUST 如現況提供，不套成功回應 envelope；設為 false 時，四條路由 MUST 全部不提供，請求 MUST 得到與其他不存在路徑一致的 `404` 與共通錯誤 envelope（錯誤碼 `NOT_FOUND`，訊息依請求語系），回應 MUST NOT 帶內部識別碼或堆疊，且 MUST NOT 影響 `/api/v1` 底下任何端點。

來源：issue #592、archive infra-compose-e2e-ci clarification Q13、archive backend-skeleton clarification N6、clarification Q1、Q2。

#### Scenario: 正式層不提供內建 API 文件與介面描述路由

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `API_DOCS_ENABLED=false` 啟動服務，分別送出 `GET /docs`、`GET /docs/oauth2-redirect`、`GET /redoc`、`GET /openapi.json`
- **THEN** 四次都回覆 `404`，body 為共通 envelope，錯誤碼為 `NOT_FOUND`
- **AND** 回應內容與請求任一不存在路徑（例如 `GET /no-such-path`）的 `404` 形態一致，不含「文件」或路由註冊的線索

#### Scenario: Lite 層與本機開發維持提供內建 API 文件

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS`、不設 `DATABASE_URL`、不設 `API_DOCS_ENABLED` 啟動服務，分別送出 `GET /docs`、`GET /docs/oauth2-redirect`、`GET /redoc`、`GET /openapi.json`
- **THEN** 四次都回覆 `200`，且回應不是 envelope 的 JSON 外層
- **AND** 明確設 `API_DOCS_ENABLED=true` 時結果相同

#### Scenario: 關閉內建文件不影響業務端點

- **WHEN** 以 `API_DOCS_ENABLED=false` 啟動服務並送出 `GET /api/v1/health`
- **THEN** 回覆 `200`，成功回應仍為 envelope

### Requirement: 契約匯出不受內建文件設定影響

系統 SHALL 使匯出的 `backend/openapi.json` 與文件站副本在 `API_DOCS_ENABLED` 為 true 與 false 下內容位元組相同，且契約的 `paths` MUST NOT 含四條內建路由。

來源：api-agent-rules A4、A5、ADR-003 D6、clarification Q5。

#### Scenario: 契約匯出不受設定影響

- **WHEN** 在 `API_DOCS_ENABLED` 為 true 與 false 兩種環境下各執行契約匯出命令
- **THEN** 兩次都成功，產出的 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json` 與已提交版本位元組相同
- **AND** 契約的 `paths` 不含 `/docs`、`/redoc`、`/openapi.json`、`/docs/oauth2-redirect`

### Requirement: 正式層部署明確關閉內建文件

系統的正式層容器部署設定 MUST 明確將 `API_DOCS_ENABLED` 設為 false，且 `.env.example` MUST 說明該設定。

來源：ADR-008 D1、issue #592、clarification Q1。

#### Scenario: 正式層部署明確關閉內建文件

- **WHEN** 展開 `docker-compose.prod.yml` 的有效設定（以 `.env` 或環境提供必要變數）
- **THEN** 後端服務的 `API_DOCS_ENABLED` 為 `false`，且不受 `.env` 中同名設定影響
- **AND** `.env.example` 含 `API_DOCS_ENABLED` 的說明，並指出正式層 compose 固定該值為 false

### Requirement: 兩層編排檔把 LOG_LEVEL 傳進後端容器

兩層的容器編排檔 SHALL 把 `.env` 的 `LOG_LEVEL` 傳進後端容器、`worker` 容器與 `scheduler` 容器；`.env` 未設時 MUST 傳入 `INFO`。編排檔 MUST NOT 為此改用整份 `.env` 傳入的方式，其他傳進後端容器的設定不變。

來源：issue #567；ADR-008 D4；request-access-log clarification Q12、Q14；email-celery-worker clarification Q5；daily-scheduler clarification Q4。

#### Scenario: 編排檔把 LOG_LEVEL 傳進後端容器

- **WHEN** 以 `.env.example` 複製出 `.env` 並加上 `LOG_LEVEL=WARNING`，分別展開 `docker-compose.yml` 與 `docker-compose.prod.yml` 的有效設定（正式層另以環境提供 `POSTGRES_PASSWORD`）
- **THEN** 兩份的後端服務、`worker` 服務與 `scheduler` 服務 `environment` 都含 `LOG_LEVEL`，值為 `WARNING`
- **AND** `.env` 不設 `LOG_LEVEL` 時，兩份的後端服務、`worker` 服務與 `scheduler` 服務 `LOG_LEVEL` 都是 `INFO`

### Requirement: 信任代理的位址清單在啟動時驗證

系統 SHALL 在啟動時驗證 `FORWARDED_ALLOW_IPS`：值為逗號分隔的清單，項目前後空白會被去掉，每一項 MUST 是單一 IP 位址，或主機位元為零的 CIDR 網段。清單含 `*`、前綴長度為 0 的網段（`0.0.0.0/0`、`::/0`）、主機位元不為零的網段（`127.0.0.1/8`）、主機名稱（`localhost`）、空項目，或整個清單為空時，服務 MUST 拒絕啟動、以非零狀態結束。這些值在不驗證時會被靜默當成「信任所有人」或「靜默失效」。

來源：issue #566；ADR-004 D7；security-agent-rules S9；clarification Q12；`system-design.md` 實測 D4 至 D11。

#### Scenario: 受信任位址設定不合法時啟動失敗

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS`，分別以 `FORWARDED_ALLOW_IPS=*`、`0.0.0.0/0`、`::/0`、`127.0.0.1/8`、`localhost`、`1.2.3.4,,5.6.7.8` 與空字串啟動服務
- **THEN** 七次都拒絕啟動，程序以非零狀態結束，服務沒有開始接受請求

#### Scenario: 合法的信任清單可以啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS`，分別以 `FORWARDED_ALLOW_IPS=10.77.250.10`、`10.77.250.0/24`、`" 127.0.0.1 , ::1 "` 與 `127.0.0.1,10.0.0.0/8` 載入設定
- **THEN** 四次都載入成功，信任清單依序是 `["10.77.250.10"]`、`["10.77.250.0/24"]`、`["127.0.0.1", "::1"]`、`["127.0.0.1", "10.0.0.0/8"]`

### Requirement: 信任清單的錯誤訊息只指出變數名與原因

`FORWARDED_ALLOW_IPS` 驗證失敗時，錯誤訊息 MUST 指出 `FORWARDED_ALLOW_IPS` 這個名稱與原因，且 MUST NOT 印出設定值（含其中任何一項），比照 `CORS_ALLOWED_ORIGINS` 與 `DATABASE_URL`。

來源：issue #566；security-agent-rules S9；clarification Q12。

#### Scenario: 錯誤訊息含變數名且不含設定值

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `FORWARDED_ALLOW_IPS=CANARY-host.example` 啟動服務
- **THEN** 服務拒絕啟動，錯誤訊息含 `FORWARDED_ALLOW_IPS`，且不含 `CANARY-host.example`

#### Scenario: 含星號時以真實 uvicorn 啟動失敗並點名變數

- **WHEN** 以真實的 uvicorn 子行程設定 `FORWARDED_ALLOW_IPS=*` 啟動後端
- **THEN** 子行程以非零狀態結束，輸出含 `FORWARDED_ALLOW_IPS`，且沒有開始接受請求

### Requirement: `AUTH_SECRET` 的來源依資料庫層而定

有設 `AUTH_SECRET` 時，兩層都 SHALL 用它，長度不足 32 字元 MUST 拒絕啟動。沒設或為空字串時：正式層 MUST 拒絕啟動；Lite 層 SHALL 讀 SQLite 檔同目錄下的 `auth_secret`，不存在就產生一把並以只有擁有者可讀寫的權限存進去，之後重用。錯誤訊息與 log MUST 指出變數名，MUST NOT 印出秘密的值、長度或雜湊。

來源：login-auth-guard 決定表 PL1；ADR-004 D1；AGENTS.md Hard Rule 8；backend-agent-rules B10；security-agent-rules S9；`system-design.md` §`AUTH_SECRET` 的來源。

#### Scenario: 正式層沒設 AUTH_SECRET 時拒絕啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 與 `DATABASE_URL`、不設 `AUTH_SECRET` 啟動服務
- **THEN** 服務拒絕啟動，程序以非零狀態結束，錯誤訊息含 `AUTH_SECRET`

#### Scenario: AUTH_SECRET 太短時拒絕啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `AUTH_SECRET=CANARY-short` 啟動服務
- **THEN** 服務拒絕啟動，錯誤訊息含 `AUTH_SECRET`，且不含 `CANARY-short`

#### Scenario: Lite 層沒設時自動產生並重用

- **WHEN** 以 `SQLITE_PATH=<暫存目錄>/a.db`、不設 `AUTH_SECRET` 啟動服務並登入，停止後以同樣設定再啟動
- **THEN** `<暫存目錄>/auth_secret` 存在，權限為 `0600`
- **AND** 第一次啟動取得的登入 cookie 在第二次啟動後送出 `GET /api/v1/current-session` 仍回覆 `200`
- **AND** 兩次啟動的 log 都不含 `auth_secret` 檔案的內容

#### Scenario: 刪掉產生的秘密後所有登入狀態失效

- **WHEN** Lite 層以自動產生的秘密運作，登入後停止服務、刪掉 `auth_secret`、再啟動
- **THEN** 原本的登入 cookie 送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`

### Requirement: Google 登入的設定一起設或一起不設

`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_REDIRECT_URI` 三個 SHALL 一起設或一起不設：三個都設時這個部署有設定 Google；三個都不設時沒有設定；只設一部分時 MUST 拒絕啟動，錯誤訊息指出缺少的變數名且不印出任何設定值。

來源：ADR-004 D4；規格 01-01 §已確認決議 Q10；backend-agent-rules B10；security-agent-rules S9。

#### Scenario: 只設一部分時拒絕啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `GOOGLE_CLIENT_ID=CANARY-id`、不設另外兩個，啟動服務
- **THEN** 服務拒絕啟動，錯誤訊息含 `GOOGLE_CLIENT_SECRET` 與 `GOOGLE_REDIRECT_URI`，且不含 `CANARY-id`

#### Scenario: 三個都不設時沒有 Google

- **WHEN** 三個 Google 設定都不設，啟動服務後送出 `GET /api/v1/auth-options`
- **THEN** `data.googleEnabled` 為 `false`

### Requirement: 寄信服務只看有沒有設定

`RESEND_API_KEY` 與 `MAIL_FROM` SHALL 一起設或都不設：兩個都有設且不是空字串時，這個部署視為有設定寄信服務；兩個都沒設或為空字串時視為沒有；只設其中一個時服務與 worker MUST 拒絕啟動，錯誤訊息 MUST 指出缺少的變數名，MUST NOT 印出任何設定值。登入頁設定的 `selfRegistrationEnabled` MUST 等於這個判斷。API 與 worker MUST 以同一個判斷決定有沒有設定。

來源：規格 01-02 §已確認決議 Q10；規格 01-01 §登入頁 第 10 條；login-auth-guard 決定表 sa-6；backend-agent-rules B10；security-agent-rules S9；email-celery-worker clarification Q6。

#### Scenario: 有設寄信服務時開放自行註冊

- **WHEN** 以 `RESEND_API_KEY=re_test` 與 `MAIL_FROM=Label Suite <noreply@example.test>` 啟動服務後送出 `GET /api/v1/auth-options`
- **THEN** `data.selfRegistrationEnabled` 為 `true`

#### Scenario: 空字串視為沒有設定

- **WHEN** 以 `RESEND_API_KEY=` 與 `MAIL_FROM=` 啟動服務後送出 `GET /api/v1/auth-options`
- **THEN** `data.selfRegistrationEnabled` 為 `false`

#### Scenario: 只設金鑰時拒絕啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `RESEND_API_KEY=re_CANARY-key`、不設 `MAIL_FROM`，分別啟動服務與載入 worker 的設定
- **THEN** 兩者都拒絕啟動，錯誤訊息含 `MAIL_FROM`，且不含 `re_CANARY-key`

#### Scenario: 只設寄件人時拒絕啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `MAIL_FROM=CANARY-from@example.test`、不設 `RESEND_API_KEY`，啟動服務
- **THEN** 服務拒絕啟動，錯誤訊息含 `RESEND_API_KEY`，且不含 `CANARY-from`

### Requirement: 行程內同步執行背景工作只限 Lite 層

`CELERY_TASK_ALWAYS_EAGER` 為 true 時，背景工作 SHALL 在呼叫的行程內同步執行，不經佇列。設了 `DATABASE_URL` 時 `CELERY_TASK_ALWAYS_EAGER` 為 true，服務與 worker MUST 拒絕啟動，錯誤訊息 MUST 指出 `CELERY_TASK_ALWAYS_EAGER`，且 MUST NOT 印出 `DATABASE_URL` 的值。

來源：ADR-003 D8（不採用行程內執行的理由）；backend-agent-rules B10；security-agent-rules S9；email-celery-worker clarification 技術預設「本機、CI、e2e 的背景工作」。

#### Scenario: 正式層開啟 eager 時拒絕啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS`、`AUTH_SECRET`、`DATABASE_URL=postgresql://user:CANARY-pw@db/app` 加 `CELERY_TASK_ALWAYS_EAGER=true` 啟動服務
- **THEN** 服務拒絕啟動，程序以非零狀態結束，錯誤訊息含 `CELERY_TASK_ALWAYS_EAGER`，且不含 `CANARY-pw`

#### Scenario: Lite 層開啟 eager 時背景工作不經佇列

- **WHEN** 不設 `DATABASE_URL`、`CELERY_TASK_ALWAYS_EAGER=true`、有設定寄信服務、佇列位址指向沒有服務在聽的埠，呼叫端以排入背景交出一封信
- **THEN** 呼叫端得到「已排入」，寄信服務的替身收到一次請求，沒有對佇列位址的連線嘗試

### Requirement: 佇列位址在啟動時驗證

`REDIS_URL` SHALL 是 `redis://` 或 `rediss://` 加主機（可帶連接埠、帳密與查詢字串，例如 `rediss://` 的 `ssl_cert_reqs`），路徑 MUST 為空或只有 `/`，不得帶資料庫編號；未設或空字串時套用預設值。不合格時服務與 worker MUST 拒絕啟動，錯誤訊息 MUST 指出 `REDIS_URL` 與原因，MUST NOT 印出設定值。佇列與工作結果 SHALL 分別使用第 0、1 號資料庫（第 2 號留給快取，見 `architecture.mdx` §非同步任務）。

來源：backend-agent-rules B10；security-agent-rules S9；ADR-003 D8；`architecture.mdx` §非同步任務；email-celery-worker clarification Q6。

#### Scenario: 佇列位址不合格時拒絕啟動

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS`，分別以 `REDIS_URL=http://CANARY-host:6379` 與 `redis://CANARY-host:6379/3` 啟動服務
- **THEN** 兩次都拒絕啟動，錯誤訊息含 `REDIS_URL`，且不含 `CANARY-host`

#### Scenario: 佇列位址為空字串時套用預設值

- **WHEN** 以合法的 `CORS_ALLOWED_ORIGINS` 加 `REDIS_URL=` 載入設定
- **THEN** 載入成功，佇列位址為 `redis://localhost:6379/0`

#### Scenario: rediss 位址可帶查詢字串

- **WHEN** 以 `REDIS_URL=rediss://redis.example.test:6380?ssl_cert_reqs=required` 載入設定
- **THEN** 載入成功，佇列位址的 scheme 為 `rediss`、資料庫編號為 0，且保留 `ssl_cert_reqs=required`

#### Scenario: 佇列與工作結果使用不同的資料庫編號

- **WHEN** 以 `REDIS_URL=redis://redis:6379` 載入設定
- **THEN** 佇列位址為 `redis://redis:6379/0`，工作結果位址為 `redis://redis:6379/1`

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

### Requirement: 資料集替身只在非正式層可開啟

`DATASET_SOURCE_STAND_IN_ENABLED` SHALL 是布林值，未設時為 false。設了 `DATABASE_URL` 而它為 true，或值無法解析為布林時，服務 MUST 拒絕啟動、以非零狀態結束。錯誤訊息 MUST 指出 `DATASET_SOURCE_STAND_IN_ENABLED` 與原因，MUST NOT 印出任何設定值。worker、`scheduler` 與每日工作的觸發指令 MUST NOT 讀它。

來源：#1146 本文「資料集項目來源」；backend-agent-rules B10；security-agent-rules S9。

#### Scenario: 正式層打開資料集替身時拒絕啟動

- **WHEN** 以 `DATABASE_URL=postgresql://user:CANARY-pw@db/app` 加 `DATASET_SOURCE_STAND_IN_ENABLED=true` 與其他合法設定啟動服務
- **THEN** 以非零狀態結束，錯誤訊息含 `DATASET_SOURCE_STAND_IN_ENABLED`，且不含 `CANARY-pw`

#### Scenario: 資料集替身預設是關的

- **WHEN** 不設 `DATABASE_URL`，`DATASET_SOURCE_STAND_IN_ENABLED` 分別不設、設為 `false` 與 `true`；設了合法的 `DATABASE_URL` 時分別不設與設為 `false`
- **THEN** 都載入成功，只有設為 `true` 那一次是開的

#### Scenario: 資料集替身的值不是布林時拒絕啟動

- **WHEN** 以 `DATASET_SOURCE_STAND_IN_ENABLED=CANARY-maybe` 載入服務的設定
- **THEN** 載入失敗，錯誤訊息含 `DATASET_SOURCE_STAND_IN_ENABLED`，且不含 `CANARY-maybe`

### Requirement: 只有 Lite 層編排把資料集替身的設定傳給後端

Lite 層的編排檔 SHALL 把 `.env` 的 `DATASET_SOURCE_STAND_IN_ENABLED` 只傳給後端，未設或為空時傳 `false`。正式層的編排檔 MUST NOT 對任何服務傳入它。

來源：ADR-008 D3、D4；backend-agent-rules B10；#1146 本文「資料集項目來源」。

#### Scenario: Lite 層預設不開資料集替身

- **WHEN** 以 `.env.example` 複製出 `.env`、不修改任何值，展開 `docker-compose.yml` 的有效設定；再以空值展開一次
- **THEN** 兩次的 `backend` 都是 `false`，其他服務都沒有這個設定

#### Scenario: Lite 層以 .env 打開資料集替身

- **WHEN** 以 `--env-file` 疊加含 `DATASET_SOURCE_STAND_IN_ENABLED=true` 的檔案，展開 `docker-compose.yml` 的有效設定
- **THEN** 只有 `backend` 有這個設定，值是 `true`

#### Scenario: 正式層編排不傳資料集替身的設定

- **WHEN** 同樣疊加 `true`，展開 `docker-compose.prod.yml` 的有效設定
- **THEN** 所有服務都沒有 `DATASET_SOURCE_STAND_IN_ENABLED`
