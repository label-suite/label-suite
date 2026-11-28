# Spec Delta

## MODIFIED Requirements

### Requirement: 介面文字只取自語言檔

每個頁面的所有介面文字 SHALL 取自語言檔的翻譯鍵，依模組分為 `common`、`auth`、`appShell`、`dashboard`、`systemHealth`、`devGallery` 六組；`common` 放跨頁共用與共用元件的文字，`auth` 放登入頁、Google 回調、註冊頁、驗證連結落地頁、申請頁、設定密碼頁（含受邀者文案）與一次性連結共用的「連結無法使用」那一句，`appShell` 放登入後外殼的文字，`dashboard` 放儀表板的文字，這四組啟動時載入；`systemHealth`、`devGallery` 只在對應的開發頁載入時才載入，正式建置輸出 MUST NOT 含這兩組的文字；`zh-TW` 與 `en` 兩份語言檔的鍵集 MUST 完全相同，任何一份多出或缺少鍵時測試失敗。元件展示頁上 variant 的值名稱原樣顯示、不翻譯。驗證信、說明已有帳號的信與重設密碼信的文字 MUST NOT 放在前端語言檔。

來源：architecture.mdx §i18n 兩層；api-agent-rules A8；`brand.md` 鐵律 10；login-auth-guard `ui-design.md` §元件樹；規格 07-01 §語言切換 第 1、4 條；sidebar-nav `ui-design.md` §文案；規格 02-01 §這一頁顯示哪一種版面 第 8 條、§導覽、語言與登出不在這一頁 第 3 條；dashboard-shell `ui-design.md` §文案、§交給 `planner`／`sd` 的明確事項（新增啟動時載入的 `dashboard`，暫時落點的文字隨暫時落點移除）；規格 01-02 §語言切換、§驗證信已寄出 附註、§已確認決議 Q16；規格 01-03 §連結無法使用；self-register `ui-design.md` §i18n 字串、clarification D10；規格 01-03 §語言切換、§設定新密碼 第 13、14 條、§已確認決議 Q14、Q16、Q18、Q19；reset-password `ui-design.md` §i18n 字串。

#### Scenario: 兩份語言檔的鍵集一致

- **WHEN** 比對 `zh-TW` 與 `en` 六組語言檔的所有鍵
- **THEN** 兩份語言檔的鍵集完全相同

#### Scenario: 語言檔缺鍵時測試失敗

- **WHEN** `en` 的 `auth` 語言檔少了一個 `zh-TW` 有的鍵，執行鍵集一致測試
- **THEN** 測試失敗，訊息列出缺少的鍵名

#### Scenario: 開發頁的語言檔不進正式建置

- **WHEN** 執行正式建置後搜尋建置輸出的所有 JavaScript 與 HTML 檔案
- **THEN** 找不到 `systemHealth`、`devGallery` 兩組語言檔的文字，例如 `DEV ONLY`、「系統健康檢查」、「元件展示」
- **AND** 找得到 `appShell` 的文字，例如「一般使用者」，也找得到 `dashboard` 的文字，例如「掌握任務進度與團隊協作狀態」

#### Scenario: 開發頁載入後才有該頁的文字

- **WHEN** 應用啟動後尚未開啟任何開發頁，查詢 `systemHealth` 的任一個翻譯鍵
- **THEN** 查不到該鍵的翻譯
- **AND** 開啟健康檢查頁後，頁面以 `systemHealth` 的文字顯示，h1 為「系統健康檢查」

#### Scenario: 儀表板的語言檔啟動時就在

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `dashboard` 的頁首主標題翻譯鍵
- **THEN** 分別查到「儀表板」與「Dashboard」
- **AND** `auth` 語言檔沒有「你已登入」或「儀表板還在建置中」的文字

#### Scenario: 註冊頁與落地頁的文字在 auth 語言檔

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `auth` 語言檔中註冊頁標題、說明卡標題、落地頁卡片標題與「連結無法使用」那一句的鍵
- **THEN** 分別查到「建立帳號」／`Create Account`、「目前不開放自行註冊」／`Self-registration is closed`、「完成註冊」／`Finish Signing Up`、「連結無法使用，請重新申請」／`This link can no longer be used. Please request a new one.`
- **AND** 兩份 `auth` 語言檔都沒有驗證信或說明已有帳號的信的主旨

#### Scenario: 申請頁與設定密碼頁的文字在 auth 語言檔

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `auth` 語言檔中申請頁標題、申請成功那一句、設定密碼頁標題、所有裝置那一句與受邀者標題的鍵
- **THEN** 分別查到「忘記密碼」／`Forgot Password`、「若此電子郵件已註冊，重設連結已寄出，請查收信箱。」／`If this email is registered, a reset link has been sent. Please check your inbox.`、「重設密碼」／`Reset Password`、「所有裝置上的登入狀態都已失效，請用新密碼重新登入。」／`You have been signed out on all devices. Please sign in with your new password.`、「設定密碼」／`Set Password`
- **AND** 兩份 `auth` 語言檔都沒有重設密碼信的主旨

### Requirement: 後端回的訊息原樣顯示

畫面要顯示後端錯誤外層的說明時，SHALL 原樣顯示 `message`，不經前端翻譯；它的語言由送出的語言偏好決定。帳號頁（登入頁、Google 回調、註冊頁、驗證連結落地頁、申請頁、設定密碼頁）的錯誤橫幅與面板只顯示語言檔的句子，MUST NOT 顯示後端的 `message`。

來源：architecture.mdx §i18n 兩層；api-agent-rules A8；`ui-design.md` §資料來源；`docs/diagrams/architecture/frontend-routes.mdx` §登入相關頁面的行為；self-register clarification D16；reset-password `ui-design.md` §送出結果對到畫面、§刻意不揭露。

#### Scenario: 英文介面顯示後端回的英文訊息

- **WHEN** 介面語言為 `en`，後端以 `503` 回應 `message` 為 `The database is temporarily unavailable. Please try again later.` 的錯誤外層
- **THEN** 健康檢查頁顯示的後端說明正好是 `The database is temporarily unavailable. Please try again later.`

#### Scenario: 註冊頁的錯誤橫幅不顯示後端訊息

- **WHEN** 註冊送出收到 `503`、`message` 為 `CANARY-backend-message` 的錯誤外層
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，畫面上沒有 `CANARY-backend-message`

#### Scenario: 設定密碼頁的橫幅與面板不顯示後端訊息

- **WHEN** 設定密碼頁送出新密碼收到 `503`、`message` 為 `CANARY-backend-message` 的錯誤外層，之後另一次開頁檢查收到 `400 ACCOUNT_LINK_UNUSABLE`、`message` 為 `CANARY-link-message`
- **THEN** 前者顯示「平台暫時沒有回應，請稍後再試。」，後者顯示「連結無法使用，請重新申請」，畫面上沒有出現 `CANARY-backend-message` 或 `CANARY-link-message`
