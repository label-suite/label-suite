# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
