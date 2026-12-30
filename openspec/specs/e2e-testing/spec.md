# e2e-testing Specification

## Purpose

定義根目錄 e2e 套件的位置、執行方式與撰寫約束，以及第一條全端旅程（健康檢查頁顯示正常），讓之後每個模組的角色旅程都有固定的放置規則、單一的位址設定與共用的擴充點。

## Requirements

### Requirement: e2e 是根目錄的獨立套件

e2e 測試 SHALL 放在根目錄 `e2e/`，是根目錄 pnpm 工作區的一個套件，從根目錄以 `pnpm --filter e2e test` 執行；spec 檔 SHALL 依 `e2e/<module>/<page>.spec.ts` 放置，共用的 fixture 放在 `e2e/shared/fixtures/`。只在容器公開入口才成立的旅程 SHALL 放在 `e2e/public-entry/`，預設跑法 MUST NOT 執行它們。前端映像 MUST NOT 含 e2e 套件的依賴。

來源：ADR-007 D1、D4；testing-agent-rules T1；nginx-security-headers clarification Q4。

#### Scenario: 從根目錄執行 e2e

- **WHEN** 根目錄依 lockfile 安裝依賴並裝好瀏覽器後，執行 `pnpm --filter e2e test`
- **THEN** 指令自行起後端與前端開發伺服器、跑完 `e2e/` 下 `e2e/public-entry/` 以外的所有 spec，全部通過時以結束碼 0 結束，結束後兩個伺服器都已關閉

#### Scenario: spec 檔依模組與頁面放置

- **WHEN** 列出 `e2e/` 下所有 `*.spec.ts`
- **THEN** 每個檔案的路徑都是 `e2e/<module>/<page>.spec.ts` 兩層結構，`e2e/shared/` 下沒有 spec 檔

#### Scenario: 預設跑法不執行公開入口旅程

- **WHEN** 不設 `E2E_TARGET`，執行 `pnpm --filter e2e exec playwright test --list`
- **THEN** 列出的旅程中沒有 `e2e/public-entry/` 下的檔案，`e2e/system-health/dev-health.spec.ts` 在其中

### Requirement: 位址設定只集中在一處

前端與後端的位址與跑法 SHALL 只由 e2e 設定檔讀取四個環境變數（`E2E_BASE_URL`、`E2E_API_URL`、`E2E_TARGET`、`E2E_WITHOUT_CHROMIUM`）決定，未設定時的本機預設值 MUST 只寫在該設定檔一處。`E2E_TARGET` 為 `compose` 時 SHALL 對準 `E2E_BASE_URL` 所指的既有公開入口、不自起任何伺服器；此時 `E2E_BASE_URL` 未設或為空 MUST 以錯誤結束，MUST NOT 退回預設值。`E2E_WITHOUT_CHROMIUM` 為 `true` 時，會改權限矩陣的專案 SHALL 接在 `setup` 之後依原順序執行，不先執行 `chromium` 專案；未設時 SHALL 接在 `chromium` 之後。spec 檔 MUST 以相對路徑導覽，MUST NOT 含主機名稱或埠號。

來源：testing-agent-rules T8；ADR-007 D4；nginx-security-headers clarification Q4、system-design D5；Issue #1165。

#### Scenario: spec 不含主機與埠

- **WHEN** 在 `e2e/` 下除設定檔以外的所有檔案搜尋 `localhost`、`127.0.0.1` 與 `:<四到五位數字>` 形式的埠號
- **THEN** 沒有任何命中

#### Scenario: 以環境變數改位址

- **WHEN** 設定 `E2E_BASE_URL` 與 `E2E_API_URL` 為與預設值不同的兩個本機埠，執行 `pnpm --filter e2e test`
- **THEN** 前端與後端開發伺服器分別在這兩個埠起來，旅程通過

#### Scenario: 對準容器入口時不自起伺服器

- **WHEN** 正式層編排已在 `http://localhost:8080` 起好，以 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080` 執行 `pnpm --filter e2e test`
- **THEN** 沒有起後端或前端開發伺服器，只執行 `e2e/public-entry/` 下的旅程，全部通過時以結束碼 0 結束

#### Scenario: 對準容器入口卻沒有設位址時以錯誤結束

- **WHEN** 只設 `E2E_TARGET=compose`、不設 `E2E_BASE_URL`，執行 `pnpm --filter e2e test`
- **THEN** 指令在執行任何旅程之前以非 0 結束，錯誤訊息含 `E2E_BASE_URL`，沒有連到 `http://localhost:5173`

#### Scenario: 單獨執行會改權限矩陣的專案

- **WHEN** 設 `E2E_WITHOUT_CHROMIUM=true`，執行 `pnpm --filter e2e exec playwright test --list --project=matrix-corrupt`
- **THEN** 列出 `setup`、`matrix-exclusive`、`matrix-ceiling`、`matrix-corrupt` 的測試，沒有 `chromium` 的測試

### Requirement: 介面語言固定為 zh-TW

e2e 的瀏覽器 context SHALL 固定以 `zh-TW` 為介面語言與請求語言，不受執行機器的系統語言影響。

來源：testing-agent-rules T8；主規格 `frontend-i18n`；system-design D8a。

#### Scenario: 英文系統上仍以 zh-TW 執行

- **WHEN** 在系統語言為英文的機器上執行 `pnpm --filter e2e test`
- **THEN** 健康檢查頁以 zh-TW 文案呈現，旅程通過

### Requirement: 前端呼叫位址與後端允許來源由同一處推導

e2e 起的後端，其允許來源 SHALL 由前端位址推導；e2e 起的前端，其後端呼叫位址 SHALL 由後端位址推導。兩個值 MUST NOT 讀自根目錄 `.env`。

來源：testing-agent-rules T8；主規格 `runtime-config`、`dev-health-page`；system-design D8a。

#### Scenario: 根目錄 .env 不影響 e2e

- **WHEN** 根目錄 `.env` 的 `CORS_ALLOWED_ORIGINS` 與 `VITE_API_BASE_URL` 設成與 e2e 位址不符的值，執行 `pnpm --filter e2e test`
- **THEN** 旅程通過，頁面沒有出現「連不到後端」

### Requirement: 等待只用條件式

e2e spec MUST NOT 使用固定時間的等待；等待頁面狀態時 SHALL 以「直到條件成立」的斷言進行。每個 spec 檔 SHALL 只走一條旅程。

來源：testing-agent-rules T8。

#### Scenario: spec 不使用固定時間等待

- **WHEN** 在 `e2e/` 下所有 spec 檔搜尋固定時間等待的呼叫
- **THEN** 沒有任何命中

### Requirement: 共用 fixtures 不含資料檔

`e2e/shared/fixtures/` SHALL 只放共用的測試擴充程式，MUST NOT 含任何資料檔；e2e MUST NOT 含標準答案或測試集標記。

來源：`AGENTS.md` Hard Rule 6；testing-agent-rules T5、T6；clarification 第 10 面向。

#### Scenario: 共用 fixtures 目錄沒有資料檔

- **WHEN** 列出 `e2e/shared/fixtures/` 下的所有檔案
- **THEN** 只有 TypeScript 原始檔，沒有 `.json`、`.csv`、`.jsonl` 或其他資料檔

### Requirement: 健康檢查頁旅程

e2e SHALL 有一條旅程：在前端開發伺服器開啟健康檢查開發頁，看到後端與資料庫都正常。旅程只觀察既有頁面，MUST NOT 依賴新增的測試專用屬性；這條旅程不使用任何角色登入狀態。

來源：clarification Q1、Q3；ADR-007 D1；主規格 `frontend-routing`、`dev-health-page`；system-design D8b。

#### Scenario: 開發伺服器上的健康檢查頁顯示正常

- **WHEN** e2e 起後端（SQLite 暫存檔）與前端開發伺服器，瀏覽器以相對路徑開啟健康檢查開發頁
- **THEN** 頁面有標題「系統健康檢查」，等待後出現「後端與資料庫都可以用」
- **AND** 「服務」與「資料庫」兩項的值都是 `ok`，檢查時間與 traceId 兩項存在，頁面上沒有 `role="alert"` 的元素

### Requirement: 公開入口不擋前端自己的資源旅程

e2e SHALL 有一條只在 `E2E_TARGET=compose` 時執行的旅程：瀏覽器開啟公開入口的 `/`，依主規格 `security-headers`「CSP 不擋前端自己的資源」的判準判定。頁面殼回應不帶 `Content-Security-Policy` 時 MUST 失敗；旅程 MUST NOT 比對 CSP 的值、MUST NOT 依賴頁面文案或新增的測試專用屬性，也不使用任何角色登入狀態。

來源：issue #568 §驗收條件 3；nginx-security-headers clarification Q4、Q5、system-design D4、D5；testing-agent-rules T8。

#### Scenario: 容器公開入口上的頁面殼載入正常

- **WHEN** 正式層編排已起，以 `E2E_TARGET=compose` 與指向公開入口的 `E2E_BASE_URL` 執行這條旅程
- **THEN** 頁面殼回應帶 `Content-Security-Policy`，頁面殼與它引用的每一支 `/assets/` 資源都回 `200`，CSP 違規 0 次、請求失敗 0 次，頁面內同源呼叫 `/api/v1/health` 回 `200`，旅程通過

#### Scenario: 目標沒有 CSP 時旅程失敗

- **WHEN** 公開入口的頁面殼回應不帶 `Content-Security-Policy`，執行這條旅程
- **THEN** 旅程失敗，失敗訊息指出頁面殼缺少 `Content-Security-Policy`

#### Scenario: 載入時有 CSP 違規則旅程失敗

- **WHEN** 公開入口提供的頁面殼含一段內嵌 `<script>`，執行這條旅程
- **THEN** 旅程失敗，失敗訊息列出被擋的指令（`script-src` 或 `script-src-elem`）

### Requirement: 登入到落點再登出的旅程

e2e SHALL 有一條旅程：在前端開發伺服器以初始化指令建立的帳號，從登入頁用 Email 與密碼登入，到達儀表板看到系統管理員的版面，再從這一台登出回到登入頁。帳號 MUST 由初始化指令在旅程開始前建立，密碼 MUST NOT 寫在 `e2e/shared/fixtures/` 的資料檔裡；旅程不連真的 Google。

來源：規格 01-01 Scenario「登入成功進入儀表板」「已登入的人開登入頁直接進儀表板」；規格 01-05 Scenario「從這一台登出只影響這一台」；規格 02-01 §這一頁顯示哪一種版面 第 1、6 條、Scenario「系統管理員的平台使用者統計」；testing-agent-rules T1、T6、T8；ADR-007 D1；主規格 `user-management`「Seeder 管理員只能由初始化指令建立」；Issue #719 落點確認；dashboard-shell clarification「交給後續產出」（暫時落點由儀表板取代，初始化指令建立的是系統管理員）。

#### Scenario: 登入、到落點、再登出

- **WHEN** e2e 起後端（SQLite 暫存檔）與前端開發伺服器，旅程以初始化指令建立的帳號開啟 `/`
- **THEN** 網址變成 `/account/login`；填入 Email 與密碼並點「登入」後，網址變成 `/dashboard/dashboard`，頁面的一級標題是「儀表板」，並有「平台使用者統計」區塊
- **AND** 再開啟 `/account/login` 時網址變回 `/dashboard/dashboard`
- **AND** 點「登出」後網址變成 `/account/login`，再開啟 `/dashboard/dashboard` 時被帶回 `/account/login`

#### Scenario: 帳密錯誤停在登入頁

- **WHEN** 旅程在登入頁以同一個 Email 與錯誤的密碼送出
- **THEN** 頁面顯示「帳號或密碼錯誤，請再試一次」，網址仍是 `/account/login`，Email 欄的內容還在

#### Scenario: 旅程檔依模組與頁面放置

- **WHEN** 列出 `e2e/` 下所有 `*.spec.ts`
- **THEN** 其中有 `e2e/account/login.spec.ts`

### Requirement: 路由攔截器依情境階段回應，不依請求順序

e2e 的路由攔截器（stub）決定「回假回應或放行」時，SHALL 依情境的狀態（例如延續已被呼叫幾次）決定；MUST NOT 依請求到達的先後順序或被叫的次數決定。情境狀態 SHALL 在攔截器回應之前更新，讓之後的請求看到確定的階段。開發模式下被取消的請求 MUST NOT 影響畫面實際使用的那一份請求所得到的回應。

來源：testing-agent-rules T5 禁止欄「測試結果隨執行時間變化」；同屬 E2E 等待紀律，T8 未直接涵蓋攔截器；clarification Q6；#804。

#### Scenario: 被取消的查詢先到攔截器也不改變情境結果

- **WHEN** 開發模式的雙重掛載送出兩份登入狀態查詢、第一份被取消，且不論第一份有沒有先進到查詢攔截器，延續攔截器第一次回覆 `409 ACCOUNT_REFRESH_CONFLICT`
- **THEN** 畫面實際使用的那一份查詢在延續被呼叫前一律拿到 `401 AUTH_REQUIRED`，延續恰好被呼叫 1 次，重送的查詢放行並回 `200`，畫面沒有離開目前的頁面；測試 1 的計數維持延續 1 次、原請求 2 次

#### Scenario: 攔截器的決定只讀情境階段

> 驗證方式：靠審查，沒有機械檢查涵蓋。

- **WHEN** 檢視 `e2e/` 下的測試中，依延續次數決定是否回 `401 AUTH_REQUIRED` 的查詢攔截器
- **THEN** 它的判斷條件只讀「延續攔截器已被呼叫的次數」，不讀「查詢被叫的次數」；該次數在延續攔截器回應之前遞增

### Requirement: e2e 自起的後端在行程內執行背景工作

e2e 預設跑法自起的後端 SHALL 帶 `CELERY_TASK_ALWAYS_EAGER=true`，在自己的行程內同步執行背景工作，不需要 Redis 或 worker；這個值 SHALL 寫在 e2e 設定檔，MUST NOT 讀自根目錄 `.env`。`E2E_TARGET=compose` 時 SHALL 使用容器裡真正的 worker，e2e 設定檔 MUST NOT 對容器傳入這個值。

來源：testing-agent-rules T8；ADR-007 D4；email-celery-worker clarification 技術預設「本機、CI、e2e 的背景工作」。

#### Scenario: e2e 自起的後端帶 eager

- **WHEN** 不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境
- **THEN** 環境中 `CELERY_TASK_ALWAYS_EAGER` 為 `true`

#### Scenario: 根目錄 .env 不影響 e2e 的背景工作設定

- **WHEN** 根目錄 `.env` 設 `CELERY_TASK_ALWAYS_EAGER=false`，不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境
- **THEN** 環境中 `CELERY_TASK_ALWAYS_EAGER` 仍為 `true`

#### Scenario: 對準容器入口時不起後端也不帶 eager

- **WHEN** 以 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080` 讀取 e2e 設定檔
- **THEN** 設定中沒有任何自起的伺服器，因此沒有任何地方帶 `CELERY_TASK_ALWAYS_EAGER`

### Requirement: e2e 自起的部署有設定寄信服務與 Google 登入

e2e 預設跑法自起的後端 SHALL 設定齊全的寄信服務（`RESEND_API_KEY`、`MAIL_FROM`）、三個 Google 設定與 `PUBLIC_BASE_URL`（等於前端位址），並以 `RESEND_API_BASE_URL` 指向 e2e 自起的收信替身；所有值 SHALL 寫在 e2e 設定檔，MUST NOT 讀自根目錄 `.env`。收信替身的位址只寫在 e2e 設定檔一處。旅程 MUST NOT 連到真的寄信服務或真的 Google。`E2E_TARGET=compose` 時不起收信替身、不傳這些值。

來源：self-register clarification D2；Issue #723 §從 #719 移交的驗收；testing-agent-rules T8；ADR-007 D4；主規格 `runtime-config`「寄信服務位址只在非正式層可覆寫」。

#### Scenario: e2e 自起的後端帶寄信、Google 與收信替身的設定

- **WHEN** 不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境
- **THEN** 環境中 `RESEND_API_KEY`、`MAIL_FROM`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_REDIRECT_URI` 都非空，`PUBLIC_BASE_URL` 等於前端位址的 origin，`RESEND_API_BASE_URL` 等於收信替身的位址
- **AND** 設定中有一個自起的收信替身伺服器

#### Scenario: 真實後端回報兩個開關都開

- **WHEN** e2e 自起的前端開啟 `/account/login`，讀取 `GET /api/v1/auth-options` 的真實回應
- **THEN** `data` 為 `{"selfRegistrationEnabled": true, "googleEnabled": true}`

#### Scenario: 對準容器入口時不起收信替身

- **WHEN** 以 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080` 讀取 e2e 設定檔
- **THEN** 設定中沒有自起的收信替身，也沒有任何地方帶 `RESEND_API_BASE_URL`

### Requirement: 自行註冊旅程

e2e SHALL 有一條旅程：訪客從登入頁點「前往註冊」，在註冊頁填妥四欄送出看到「驗證信已寄出」，從收信替身取得驗證信裡的連結，以相對路徑開啟連結，看到「帳號已建立」並進入儀表板，再以剛設定的 Email 與密碼重新登入成功。另一條旅程以已有帳號的 Email 送出，畫面同樣是「驗證信已寄出」，收信替身收到的信不含驗證連結，唯一的連結指向申請頁。Email 每次執行 MUST 不同，密碼 MUST NOT 寫在資料檔裡。

來源：規格 01-02 Scenario「送出成功顯示驗證信已寄出」「點驗證連結後帳號才建立」「點驗證連結後直接進儀表板」「已有帳號的 Email 看不出差別」；規格 01-01 Scenario「點前往註冊」；testing-agent-rules T1、T6、T8；self-register clarification D2；reset-password clarification D18。

#### Scenario: 從登入頁註冊到進入儀表板

- **WHEN** e2e 起後端、前端與收信替身，旅程開啟 `/account/login` 點「前往註冊」，以一個新 Email 填妥四欄並點「建立帳號」
- **THEN** 網址為 `/account/register`，卡片標題變成「驗證信已寄出」
- **AND** 收信替身恰好收到一封寄給該 Email 的信；旅程取出信裡連結的路徑與 fragment 並以相對路徑開啟後，畫面顯示「帳號已建立」，接著網址變成 `/dashboard/dashboard`
- **AND** 登出後以同一組 Email 與密碼在登入頁登入，網址變成 `/dashboard/dashboard`

#### Scenario: 已有帳號的 Email 送出時畫面相同且信不帶連結

- **WHEN** 旅程以初始化指令建立的帳號的 Email 在註冊頁送出
- **THEN** 卡片標題變成「驗證信已寄出」，畫面與新 Email 送出時相同
- **AND** 收信替身收到的那封信的內文沒有 `/account/verify-email`，唯一的連結路徑是 `/account/forgot-password`、沒有 fragment

#### Scenario: 旅程檔依模組與頁面放置

- **WHEN** 列出 `e2e/` 下所有 `*.spec.ts`
- **THEN** 其中有 `e2e/account/register.spec.ts` 與 `e2e/account/verify-email.spec.ts`

### Requirement: 登入頁的註冊入口與 Google 按鈕在真實部署下驗證

e2e SHALL 以真實後端（不攔截登入頁設定）驗證登入頁在桌機、平板、手機三種寬度都看得到、點得到「使用 Google 帳號繼續」與「前往註冊」，並驗證點「前往註冊」到達註冊頁、語言在登入頁與註冊頁之間來回沿用。旅程 MUST NOT 點擊 Google 按鈕之後連到真的 Google。

來源：Issue #723 §從 #719 移交的驗收；規格 01-01 Scenario「點前往註冊」「切換語言後到註冊頁仍是同一種語言」「從註冊頁回到登入頁仍是同一種語言」「桌機能完整操作登入頁」「平板能完整操作登入頁」「手機能完整操作登入頁」；主規格 `account-login`「登入頁在三種螢幕寬度都能完整操作」；主規格 `frontend-i18n`「介面語言預設繁體中文並記住使用者的選擇」。

#### Scenario: 三種寬度都看得到並點得到 Google 與前往註冊

- **WHEN** 分別以 1280×800、768×1024、375×667 的視窗開啟 `/account/login`，不攔截任何請求
- **THEN** 三次都看得到「使用 Google 帳號繼續」與「前往註冊」，兩者都在可視範圍內且可點擊，頁面沒有水平捲軸

#### Scenario: 點前往註冊到達註冊頁

- **WHEN** 在登入頁點「前往註冊」，不攔截任何請求
- **THEN** 網址變成 `/account/register`，畫面顯示四個欄位與「建立帳號」

#### Scenario: 語言在登入頁與註冊頁之間沿用

- **WHEN** 在登入頁切換為英文、點 `Register` 到註冊頁，再點 `Sign in` 回到登入頁
- **THEN** 註冊頁的標題是 `Create Account`，回到的登入頁仍是英文

### Requirement: 重設密碼旅程

e2e SHALL 有一條旅程：訪客從登入頁點「忘記密碼？」到達申請頁，以已有帳號的 Email 送出看到同一句通用訊息，從收信替身取得重設密碼信裡的連結，以相對路徑開啟、設定新密碼看到成功面板，點「前往登入」以新密碼登入成功；再開同一條連結看到失效面板。Email 每次執行 MUST 不同，密碼 MUST NOT 寫在資料檔裡。

來源：規格 01-03 Scenario「申請成功顯示通用訊息」「連結有效時顯示兩個密碼欄」「重設成功顯示成功面板」「成功面板說所有裝置會被登出」「同一個連結被點開兩次」「從失效面板重新申請」；規格 01-01 Scenario「點忘記密碼前往重設」（Issue #724 §從 #719 移交的驗收）；testing-agent-rules T1、T6、T8；reset-password clarification D6。

#### Scenario: 點忘記密碼前往重設

- **WHEN** e2e 起後端、前端與收信替身，旅程開啟 `/account/login` 點「忘記密碼？」，不攔截任何請求
- **THEN** 網址變成 `/account/forgot-password`，畫面顯示 Email 欄與「寄送重設連結」

#### Scenario: 從申請到用新密碼登入

- **WHEN** 旅程以每次不同的 Email 建立一個帳號，在申請頁送出它的 Email
- **THEN** 畫面顯示「若此電子郵件已註冊，重設連結已寄出，請查收信箱。」
- **AND** 收信替身恰好收到一封寄給該 Email 的信；旅程取出信裡連結的路徑與 fragment 並以相對路徑開啟後，網址變成不帶 fragment 的 `/account/reset-password`，畫面顯示兩個密碼欄
- **AND** 設定新密碼後顯示「密碼重設成功，請重新登入。」與所有裝置那一句，點「前往登入」後以同一個 Email 與新密碼登入，網址變成 `/dashboard/dashboard`

#### Scenario: 用過的連結再開顯示失效面板

- **WHEN** 旅程登出後以同一條連結的路徑與 fragment 再開一次
- **THEN** 畫面顯示「連結無法使用，請重新申請」，點「重新申請」網址變成 `/account/forgot-password`

#### Scenario: 沒有帳號的 Email 畫面相同且不寄信

- **WHEN** 旅程以一個沒有帳號的 Email 在申請頁送出
- **THEN** 畫面與有帳號時相同，收信替身沒有收到寄給該 Email 的信

#### Scenario: 旅程檔依模組與頁面放置

- **WHEN** 列出 `e2e/` 下所有 `*.spec.ts`
- **THEN** 其中有 `e2e/account/forgot-password.spec.ts` 與 `e2e/account/reset-password.spec.ts`

### Requirement: 設定密碼頁以測試資料產生的連結驗證

受邀者的連結在產生端落地前，e2e SHALL 以直接寫入本次執行資料庫的測試資料產生受邀者的設定密碼連結與過期的連結，驗證設定密碼頁的受邀者文案、設定成功與失效面板；這份測試資料只寫一次性連結與帳號，MUST NOT 發出任何登入 cookie。

來源：規格 01-03 Scenario「受邀者開啟可用連結看到設定密碼文案」「受邀者設定成功顯示設定完成」「受邀者的失效連結與重設同一面板」「連結有效期三十分鐘」；reset-password clarification D6、D24；testing-agent-rules T6。

#### Scenario: 受邀者用設定密碼連結設定密碼

- **WHEN** 旅程以測試資料建立一個沒有本地密碼的帳號與一條受邀者連結，以相對路徑開啟 `/account/reset-password#token=<權杖>`
- **THEN** 標題與按鈕是「設定密碼」；設定後顯示「密碼設定完成，請登入。」且沒有所有裝置那一句，之後以這個 Email 與新密碼登入，網址變成 `/dashboard/dashboard`

#### Scenario: 過期的受邀者連結顯示同一個失效面板

- **WHEN** 旅程以測試資料建立一條已經過期的受邀者連結，開啟它
- **THEN** 畫面顯示「連結無法使用，請重新申請」與「重新申請」，卡片標題是「重設密碼」、瀏覽器標題是「Label Suite — 重設密碼」，畫面沒有出現「設定密碼」

#### Scenario: 過期的重設連結顯示失效面板

- **WHEN** 旅程以測試資料建立一條已經過期的重設連結，開啟它
- **THEN** 畫面顯示「連結無法使用，請重新申請」，卡片標題是「重設密碼」

### Requirement: 呼叫 route.fetch() 的攔截器在測試結束前收乾淨

e2e 套件中凡是在路由回呼內呼叫 `route.fetch()` 的 spec 檔，SHALL 在該檔層級的 `test.afterEach` 內以 `page.unrouteAll({ behavior: "wait" })` 解除該頁面的所有攔截器並等進行中的回呼完整結束。收尾 SHALL 發生在即使斷言失敗也會執行的位置（測試鉤子），MUST NOT 只寫在測試本體的結尾；MUST NOT 使用 `ignoreErrors`，也 MUST NOT 以固定時間的等待代替。本條適用於目前 `e2e/` 下所有 spec 檔。

來源：testing-agent-rules T5、T8；issue #972。

#### Scenario: 每個呼叫 route.fetch() 的 spec 都有檔案層級收尾

- **WHEN** 掃描 `e2e/` 下所有 `*.spec.ts`，找出在路由回呼內呼叫 `route.fetch()` 的檔案（目前為 `account/google-change.spec.ts` 與 `account/profile-avatar.spec.ts`）
- **THEN** 每個檔案都有檔案層級的 `test.afterEach`，其內呼叫 `page.unrouteAll({ behavior: "wait" })`，且檔案內沒有 `ignoreErrors`

#### Scenario: 收尾在鉤子內，斷言失敗時仍會執行

- **WHEN** 檢查上述檔案中解除攔截器的位置
- **THEN** 呼叫位於 `test.afterEach` 內，而不是某個測試本體的結尾；因此測試因斷言失敗中止時該鉤子照樣執行，失敗訊息只含該斷言的失敗，不含 `route.fetch: Test ended`

#### Scenario: 測試結束時沒有進行中的攔截回呼

- **WHEN** 在本機對 `account/google-change.spec.ts` 與 `account/profile-avatar.spec.ts` 以 `--repeat-each=20 --retries=0` 執行
- **THEN** 0 個失敗，輸出沒有 `Test ended`

### Requirement: e2e 的任務帶真的資料集

需要發布試標的 e2e 旅程 SHALL 用經過同一套匯入與定版寫入的資料集，內容都是編造的；MUST NOT 直接插入資料集的資料列，也 MUST NOT 依賴任何假的資料來源設定。

來源：testing-agent-rules T8；規格 05-03 Q20；ADR-007 D4。

#### Scenario: 準備好的任務可以發布

- **WHEN** 測試準備一個 100 筆、抽樣 20 筆、人數足夠的草稿任務，由畫面發布 R1
- **THEN** 發布成功，概覽是 `20 / 100`

#### Scenario: 設定檔沒有替身

- **WHEN** 不設與設成 `E2E_TARGET=compose` 各讀一次 e2e 設定檔解析後的環境
- **THEN** 都沒有 `DATASET_SOURCE_STAND_IN_ENABLED`

### Requirement: 準備任務資料的指令只寫 e2e 自己的資料庫

直接寫入資料庫來準備任務資料的 e2e 指令 SHALL 只接受 e2e 執行目錄底下的 SQLite 檔；環境有 `DATABASE_URL`，或檔案在別處時 SHALL 以錯誤結束、什麼都不寫。這些指令 MUST NOT 是產品的一部分，也 MUST NOT 有對應的端點或環境變數開關。

來源：testing-agent-rules T8；`AGENTS.md` Hard Rule 6。

#### Scenario: 指到別的資料庫時拒絕

- **WHEN** 環境有 `DATABASE_URL`，另一次 SQLite 檔在執行目錄以外，各執行一個準備資料的指令
- **THEN** 兩次都以非零結束碼與說明結束，指定的資料庫沒有改變

#### Scenario: 產品程式沒有準備資料的指令

- **WHEN** 檢查後端的產品程式與介面描述
- **THEN** 沒有引用這些指令，也沒有寫入回合完成、提交或排除的測試專用路徑

### Requirement: 沒有資料集的舊草稿由測試工具準備

需要沒有資料集的草稿時，e2e SHALL 由測試工具直接準備；MUST NOT 為了測試保留不帶資料集的建立入口。瀏覽器走不出來的回應（筆數不同、結果不明）SHALL 只在網路邊界替換，平台那一半由後端測試以真的檔案驗。

來源：testing-agent-rules T4、T8；system-design §測試怎麼接；clarification P9。

#### Scenario: 舊草稿準備得出來

- **WHEN** 測試準備一個沒有資料集的草稿，專案負責人打開它
- **THEN** 檢視狀態的資料集是 `—`，發布的條件寫「這個任務還沒有資料集」；以 API 不帶資料集建立任務則是 `400`

### Requirement: e2e 自起的後端用真的 IAA 算法

e2e 預設跑法自起的後端 SHALL 帶 `IAA_STAND_IN_ENABLED=false`，試標回合的 IAA 由旅程真的送出的標記算出來；這個值 SHALL 寫在 e2e 設定檔，MUST NOT 讀自根目錄 `.env` 或執行時的環境。需要指定結果的旅程 SHALL 在回合真的算完之後才寫入那個結果。`E2E_TARGET=compose` 時 e2e 設定檔 MUST NOT 對容器傳入這個值。

來源：testing-agent-rules T8；ADR-007 D4；`clarification.md` Q11；主規格 `runtime-config`「IAA 替身只在非正式層可開啟」。

#### Scenario: e2e 自起的後端不開替身

- **WHEN** 不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境
- **THEN** 環境中 `IAA_STAND_IN_ENABLED` 為 `false`

#### Scenario: 執行時的環境不影響 e2e 的替身設定

- **WHEN** 執行時的環境設 `IAA_STAND_IN_ENABLED=true`，不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境
- **THEN** 環境中 `IAA_STAND_IN_ENABLED` 仍為 `false`

#### Scenario: 從試標走到正式標記看得到真的數值

- **WHEN** 兩位標記員送出試標、審核與仲裁都完成，專案負責人打開任務詳情
- **THEN** 那一回合的 IAA 是兩位小數的數值，不是「無法計算」

#### Scenario: 對準容器入口時不帶替身設定

- **WHEN** 以 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080` 讀取 e2e 設定檔
- **THEN** 設定中沒有任何自起的伺服器，也沒有任何地方帶 `IAA_STAND_IN_ENABLED`
