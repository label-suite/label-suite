# Spec Delta

## ADDED Requirements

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

e2e SHALL 有一條旅程：訪客從登入頁點「前往註冊」，在註冊頁填妥四欄送出看到「驗證信已寄出」，從收信替身取得驗證信裡的連結，以相對路徑開啟連結，看到「帳號已建立」並進入儀表板，再以剛設定的 Email 與密碼重新登入成功。另一條旅程以已有帳號的 Email 送出，畫面同樣是「驗證信已寄出」，收信替身收到的信不含連結。Email 每次執行 MUST 不同，密碼 MUST NOT 寫在資料檔裡。

來源：規格 01-02 Scenario「送出成功顯示驗證信已寄出」「點驗證連結後帳號才建立」「點驗證連結後直接進儀表板」「已有帳號的 Email 看不出差別」；規格 01-01 Scenario「點前往註冊」；testing-agent-rules T1、T6、T8；self-register clarification D2。

#### Scenario: 從登入頁註冊到進入儀表板

- **WHEN** e2e 起後端、前端與收信替身，旅程開啟 `/account/login` 點「前往註冊」，以一個新 Email 填妥四欄並點「建立帳號」
- **THEN** 網址為 `/account/register`，卡片標題變成「驗證信已寄出」
- **AND** 收信替身恰好收到一封寄給該 Email 的信；旅程取出信裡連結的路徑與 fragment 並以相對路徑開啟後，畫面顯示「帳號已建立」，接著網址變成 `/dashboard/dashboard`
- **AND** 登出後以同一組 Email 與密碼在登入頁登入，網址變成 `/dashboard/dashboard`

#### Scenario: 已有帳號的 Email 送出時畫面相同且信不帶連結

- **WHEN** 旅程以初始化指令建立的帳號的 Email 在註冊頁送出
- **THEN** 卡片標題變成「驗證信已寄出」，畫面與新 Email 送出時相同
- **AND** 收信替身收到的那封信的內文沒有 `/account/verify-email`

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
