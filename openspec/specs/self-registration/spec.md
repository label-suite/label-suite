# self-registration Specification

## Purpose

定義自行註冊的可觀察行為：註冊頁依部署有沒有設定寄信服務顯示表單或說明卡、送出只記待驗證的請求並寄信而不建立帳號、兩條 Email 路徑看不出差別、驗證連結的效期與作廢、點連結建立帳號並開始登入狀態，以及落地頁的成功、連結無法使用與平台沒有回應三種結果。

## Requirements

### Requirement: 註冊頁依部署設定顯示表單或說明卡

註冊頁 `/account/register` SHALL 依登入頁設定的 `selfRegistrationEnabled` 決定卡片內容：為真時顯示四欄表單，為假時顯示「目前不開放自行註冊」說明卡、不顯示任何欄位。讀不到登入頁設定（連線失敗、逾時、`5xx`）時 SHALL 先顯示四欄表單，由送出的結果決定後續。讀取中卡片顯示骨架，MUST NOT 先顯示表單或說明卡再換掉。

來源：01-02 §註冊頁 第 1–3、7、10 條、§已確認決議 Q10、Q20；Scenario「註冊頁顯示四個欄位與返回登入」「有設定寄信服務時註冊頁照舊」「沒有設定寄信服務時註冊頁顯示說明卡」「說明卡上沒有註冊表單」「讀不到寄信設定時先顯示表單」；clarification D12。

#### Scenario: 註冊頁顯示四個欄位與返回登入

- **WHEN** 這個部署有設定寄信服務，未登入的訪客開啟 `/account/register`
- **THEN** 卡片依序有標題「建立帳號」與副標、姓名欄、Email 欄、密碼欄（下方有組成規則提示）、確認密碼欄、「建立帳號」按鈕，底部有「已有帳號？」與「返回登入」

#### Scenario: 有設定寄信服務時註冊頁照舊

- **WHEN** 這個部署有設定寄信服務，開啟 `/account/register`
- **THEN** 畫面有四個欄位與「建立帳號」，沒有「目前不開放自行註冊」

#### Scenario: 沒有設定寄信服務時註冊頁顯示說明卡

- **WHEN** 這個部署沒有設定寄信服務，未登入的訪客直接開啟 `/account/register`
- **THEN** 卡片顯示標題「目前不開放自行註冊」、說明「這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫停自行註冊。」、提示「需要帳號的話，請聯絡系統管理員為你建立帳號。」與主要按鈕「回到登入」
- **AND** 說明卡沒有副標

#### Scenario: 說明卡上沒有註冊表單

- **WHEN** 這個部署沒有設定寄信服務，開啟 `/account/register` 查看整張卡片
- **THEN** 沒有姓名、Email、密碼、確認密碼四欄，沒有「建立帳號」按鈕，也沒有「已有帳號？」與「返回登入」那一列

#### Scenario: 讀不到寄信設定時先顯示表單

- **WHEN** 開啟 `/account/register`，`GET /api/v1/auth-options` 回覆 `503` 錯誤外層
- **THEN** 畫面顯示四個欄位與「建立帳號」，沒有說明卡，也沒有錯誤橫幅

#### Scenario: 讀取設定中只顯示骨架

- **WHEN** 開啟 `/account/register`，`GET /api/v1/auth-options` 尚未回應
- **THEN** 卡片內是無障礙名稱為「載入中」的骨架，沒有任何輸入欄位，也沒有「目前不開放自行註冊」

### Requirement: 註冊頁的導覽去路

註冊頁 SHALL 提供回登入頁的去路：表單底部的「返回登入」與說明卡的「回到登入」都前往 `/account/login`。註冊頁 MUST NOT 有任何選擇系統角色的控制項。

來源：01-02 §註冊頁 第 5、8 條、§使用角色、§已確認決議 Q9；Scenario「點返回登入」「說明卡點回到登入」「註冊頁沒有選角色的地方」。

#### Scenario: 點返回登入

- **WHEN** 使用者在註冊頁點「返回登入」
- **THEN** 網址變成 `/account/login`，畫面顯示登入卡

#### Scenario: 說明卡點回到登入

- **WHEN** 這個部署沒有設定寄信服務，使用者在說明卡點「回到登入」
- **THEN** 網址變成 `/account/login`

#### Scenario: 註冊頁沒有選角色的地方

- **WHEN** 未登入的訪客開啟 `/account/register`，列出卡片內所有輸入控制項
- **THEN** 只有姓名、Email、密碼、確認密碼四個，沒有任何單選、下拉或核取方塊

### Requirement: 送出前檢查四個欄位

點「建立帳號」時，畫面 SHALL 先檢查四欄並把每個有問題的欄位各自的說明顯示在該欄旁，有任何錯誤就 MUST NOT 送出。姓名與 Email 先去掉前後空白再檢查；姓名 1–100 字；Email 有 `@` 且兩側非空、沒有空白，最多 254 字；密碼至少 8 個字元並含大寫英文、小寫英文與數字；確認密碼與密碼完全一致。密碼與確認密碼不去空白。

來源：01-02 §填寫與送出 第 3–9 條、§卡控機制、§邊界情況、§資料欄位、§已確認決議 Q4、Q5；clarification D8、D13。

#### Scenario: 任一欄沒填就送出

- **WHEN** 姓名空白，其餘三欄已填妥，使用者點「建立帳號」
- **THEN** 姓名欄旁顯示「請輸入姓名」，沒有送出 `POST /api/v1/registrations`

#### Scenario: 姓名只填空白字元

- **WHEN** 姓名只有三個空白字元，其餘三欄已填妥，使用者點「建立帳號」
- **THEN** 姓名欄旁顯示「請輸入姓名」，沒有送出請求

#### Scenario: Email 格式不合法

- **WHEN** Email 填 `user.example.com`，使用者點「建立帳號」
- **THEN** Email 欄旁顯示「請輸入有效的電子郵件格式」，沒有送出請求

#### Scenario: Email 前後空白不影響檢查

- **WHEN** Email 填 `" user@example.com "`（前後各一個空白），其餘三欄合格，使用者點「建立帳號」
- **THEN** Email 欄沒有錯誤，送出的請求 body 的 `email` 為 `user@example.com`

#### Scenario: Email 超過 254 字視為格式不合法

- **WHEN** Email 填一個 255 字元、含 `@` 的字串，使用者點「建立帳號」
- **THEN** Email 欄旁顯示「請輸入有效的電子郵件格式」，沒有送出請求

#### Scenario: 密碼不符組成規則

- **WHEN** 密碼填 `Ab1cde`（6 個字元），使用者點「建立帳號」
- **THEN** 密碼欄旁顯示「密碼至少需 8 個字元，含大寫英文、小寫英文與數字」，沒有送出請求

#### Scenario: 密碼長度夠但缺大寫

- **WHEN** 密碼填 `abcdefg1`，使用者點「建立帳號」
- **THEN** 密碼欄旁顯示「密碼至少需 8 個字元，含大寫英文、小寫英文與數字」，沒有送出請求

#### Scenario: 兩次密碼不一致

- **WHEN** 密碼填 `Secret123`、確認密碼填 `Secret124`，使用者點「建立帳號」
- **THEN** 確認密碼欄旁顯示「密碼不一致，請重新確認」，密碼欄沒有錯誤，沒有送出請求

#### Scenario: 多個欄位同時出錯

- **WHEN** 姓名空白且 Email 填 `abc`，使用者點「建立帳號」
- **THEN** 姓名欄旁顯示「請輸入姓名」，Email 欄旁顯示「請輸入有效的電子郵件格式」，兩句同時在畫面上

#### Scenario: 姓名超過一百字

- **WHEN** 姓名填 101 個字，其餘三欄合格，使用者點「建立帳號」
- **THEN** 姓名欄旁顯示「姓名最多 100 字」，沒有送出請求

#### Scenario: 送出被擋時焦點移到第一個有錯誤的欄位

- **WHEN** Email 與確認密碼都有錯誤，使用者點「建立帳號」
- **THEN** 焦點在 Email 欄

### Requirement: 密碼規則常駐顯示與改正時清掉錯誤

密碼欄下方 SHALL 常駐顯示組成規則「至少 8 個字元，含大寫英文、小寫英文與數字」。使用者在某一欄輸入時，該欄的錯誤與卡片上方的錯誤橫幅 SHALL 立刻清掉，其他欄的錯誤留著；畫面 MUST NOT 提供關閉橫幅的按鈕。

來源：01-02 §填寫與送出 第 1、10 條、§已確認決議 Q8；Scenario「密碼規則常駐顯示」「重新輸入就清掉錯誤」。

#### Scenario: 密碼規則常駐顯示

- **WHEN** 未登入的訪客開啟有表單的註冊頁，還沒有輸入任何內容
- **THEN** 密碼欄下方顯示「至少 8 個字元，含大寫英文、小寫英文與數字」

#### Scenario: 重新輸入就清掉錯誤

- **WHEN** 姓名欄與 Email 欄都正顯示錯誤，使用者在姓名欄輸入一個字
- **THEN** 姓名欄的錯誤立刻消失，Email 欄的錯誤仍在

#### Scenario: 輸入時清掉錯誤橫幅

- **WHEN** 卡片上方正顯示「平台暫時沒有回應，請稍後再試。」，使用者在密碼欄輸入一個字
- **THEN** 錯誤橫幅消失

### Requirement: 密碼欄與確認密碼欄可各自切換顯示

密碼欄與確認密碼欄 SHALL 預設遮住內容，各自右側的切換鈕只切換自己那一欄；切換鈕的無障礙名稱隨狀態改變（「顯示密碼」／「隱藏密碼」、「顯示確認密碼」／「隱藏確認密碼」）。切換語言時兩欄的顯示狀態 MUST 維持，只有名稱換語言。

來源：01-02 §填寫與送出 第 16–19 條；Scenario「密碼可切換顯示」「兩個密碼欄各自獨立切換」「密碼顯示中切換語言」。

#### Scenario: 密碼可切換顯示

- **WHEN** 密碼欄有內容且遮住，使用者點密碼欄的「顯示密碼」
- **THEN** 密碼欄的內容看得見，切換鈕的名稱變成「隱藏密碼」

#### Scenario: 兩個密碼欄各自獨立切換

- **WHEN** 兩欄都遮住，使用者只點「顯示確認密碼」
- **THEN** 確認密碼欄的內容看得見，密碼欄仍然遮住

#### Scenario: 密碼顯示中切換語言

- **WHEN** 密碼欄正顯示內容，使用者切換為英文
- **THEN** 密碼欄仍然顯示內容，切換鈕的名稱變成 `Hide password`

### Requirement: 送出中只停用按鈕且只送出一次

四欄通過檢查後，「建立帳號」按鈕 SHALL 停用並以進行中指示取代文字（無障礙名稱「載入中」），同一次操作 MUST 只送出一個 `POST /api/v1/registrations`。送出中四欄、語言切換與「返回登入」照常可用。請求 body 只含 `name`、`email`、`password`，MUST NOT 含確認密碼或角色。

來源：01-02 §填寫與送出 第 11 條、§卡控機制「正在送出中」、§已確認決議 Q7；Scenario「送出中按鈕停用」；`api-contract.md` §共用約定「未知欄位」。

#### Scenario: 送出中按鈕停用

- **WHEN** 四欄都已填妥，使用者點「建立帳號」後在回應前再連點兩次
- **THEN** 按鈕已停用並顯示名稱為「載入中」的進行中指示，整個過程只送出 1 次 `POST /api/v1/registrations`

#### Scenario: 送出的 body 不含確認密碼

- **WHEN** 使用者以姓名「王小明」、Email `user@example.com`、密碼 `Secret123` 送出
- **THEN** 請求 body 恰好是 `{"name": "王小明", "email": "user@example.com", "password": "Secret123"}`

### Requirement: 送出成功一律顯示驗證信已寄出

送出得到 `202` 時，畫面 SHALL 把卡片標題換成「驗證信已寄出」、隱藏副標與「建立帳號」按鈕，顯示「我們已經寄了一封信到 {email}。請打開信件並點裡面的連結，你的帳號會在那時候建立。」與「沒收到的話，看一下垃圾郵件匣。」，四欄停用但內容看得見。{email} 是按下送出那一刻的 Email、以純文字呈現。不論那個 Email 原本有沒有帳號，畫面 MUST 完全相同。

來源：01-02 §驗證信已寄出 第 1–3 條、§填寫與送出 第 13、14 條、§卡控機制、§邊界情況、§已確認決議 Q1；Scenario「送出成功顯示驗證信已寄出」「已有帳號的 Email 看不出差別」。

#### Scenario: 送出成功顯示驗證信已寄出

- **WHEN** 四欄都通過檢查，使用者點「建立帳號」，後端回覆 `202`
- **THEN** 卡片標題是「驗證信已寄出」，成功訊息含使用者輸入的 Email，四個欄位都停用，畫面上沒有「建立帳號」按鈕
- **AND** 焦點在成功訊息上

#### Scenario: 已有帳號的 Email 看不出差別

- **WHEN** 分別以一個已有帳號的 Email 與一個沒有帳號的 Email 送出註冊
- **THEN** 兩次畫面的文字、控制項與停用狀態完全相同，畫面上沒有任何地方提到那個 Email 已經註冊過

#### Scenario: 驗證信已寄出時切換語言不消失

- **WHEN** 畫面正顯示「驗證信已寄出」，使用者切換為英文
- **THEN** 標題變成 `Verification email sent`，成功訊息改用英文且仍含同一個 Email，四欄仍停用

#### Scenario: Email 以純文字呈現

- **WHEN** 使用者以 `<b>x</b>@example.com` 為 Email 送出且後端回覆 `202`
- **THEN** 成功訊息中顯示的是字面 `<b>x</b>@example.com`，頁面上沒有因此多出 `b` 元素

### Requirement: 送出時平台沒有回應顯示可重試的說明

送出連線失敗、逾時、回應不是外層、回 `5xx`（含 `503 ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE`）、`403 CSRF_FAILED`，或前端檢查都通過卻收到 `422` 時，畫面 SHALL 在卡片上方的錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」（英文 `The platform is not responding. Please try again later.`），四欄內容保留、按鈕恢復可按。錯誤橫幅 MUST NOT 顯示後端回的 `message`。

來源：01-02 §填寫與送出 第 12 條與附註、§邊界情況、§已確認決議 Q3、Q17、Q18；Scenario「送出後沒有回應保留已填」「送出後平台沒有回應」「無法受理寄信時顯示平台沒有回應」「無法受理寄信時已有帳號的 Email 看不出差別」「英文介面的平台沒有回應顯示英文那句」；clarification D16。

#### Scenario: 送出後沒有回應保留已填

- **WHEN** 四欄都已填妥，使用者點「建立帳號」後請求逾時
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，四欄的內容都還在，「建立帳號」恢復可按

#### Scenario: 送出後平台沒有回應

- **WHEN** 四欄都已填妥，使用者點「建立帳號」後請求連線失敗
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，四欄的內容都還在

#### Scenario: 無法受理寄信時顯示平台沒有回應

- **WHEN** 四欄已填妥，後端回覆 `503`、`code` 為 `ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE`、`message` 為任意一句
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，不顯示後端的 `message`，四欄的內容都還在

#### Scenario: 無法受理寄信時已有帳號的 Email 看不出差別

- **WHEN** 寄信佇列無法使用，分別以一個已有帳號的 Email 與一個沒有帳號的 Email 送出註冊
- **THEN** 兩次的 HTTP 狀態都是 `503`，回應 body 除 `timestamp` 與 `traceId` 外位元組相同，畫面都顯示「平台暫時沒有回應，請稍後再試。」

#### Scenario: 英文介面的平台沒有回應顯示英文那句

- **WHEN** 介面語言為英文，四欄已填妥，使用者送出後平台沒有回應
- **THEN** 錯誤橫幅顯示 `The platform is not responding. Please try again later.`

#### Scenario: 後端欄位錯誤不轉述後端訊息

- **WHEN** 前端檢查全部通過，後端回覆 `422 VALIDATION_FAILED`
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，畫面上沒有後端 `message` 或 `errors[].message` 的文字

### Requirement: 送出時才發現沒有設定寄信服務就換成說明卡

送出得到 `409 ACCOUNT_REGISTRATION_UNAVAILABLE` 時，畫面 SHALL 把卡片換成「目前不開放自行註冊」說明卡、焦點移到說明卡標題，並重新取得登入頁設定。

來源：01-02 §註冊頁 第 10 條、§業務流程「送出註冊表單」E3、§已確認決議 Q20；Scenario「讀不到寄信設定而部署沒有寄信服務時送出被拒」。

#### Scenario: 讀不到寄信設定而部署沒有寄信服務時送出被拒

- **WHEN** 開啟註冊頁時 `GET /api/v1/auth-options` 失敗而顯示表單，這個部署其實沒有設定寄信服務，使用者填妥四欄並點「建立帳號」
- **THEN** 後端回覆 `409`、`code` 為 `ACCOUNT_REGISTRATION_UNAVAILABLE`，卡片換成「目前不開放自行註冊」說明卡，焦點在說明卡標題
- **AND** 沒有任何信被交給寄信服務，`users` 與待驗證的註冊請求都沒有新增

### Requirement: 註冊頁的語言切換

使用者切換語言時，註冊頁 SHALL 即時換掉標題、欄位標籤、placeholder、密碼規則提示、按鈕、說明卡、所有無障礙名稱與瀏覽器頁籤名稱，不重新整理；畫面上的欄位錯誤與錯誤橫幅 SHALL 一併清掉。語言切換鈕只顯示目前語言的代號。選擇記住後回到登入頁沿用同一種語言；沒有記住或記住的值無效時為繁體中文。

來源：01-02 §語言切換 第 1–4 條、§註冊頁 第 4、8 條、§邊界情況；Scenario「語言切換鈕只顯示代號」「切換語言清掉所有錯誤」「切換語言整頁即時更新」「說明卡的文字隨語言切換」「切換語言後回到登入頁仍是同一種語言」「第一次來的訪客看到繁體中文」「記住的語言值無效時用繁體中文」。

#### Scenario: 語言切換鈕只顯示代號

- **WHEN** 介面語言為繁體中文，查看註冊頁頁首的語言切換鈕
- **THEN** 鈕上可見文字只有 `ZH`

#### Scenario: 切換語言清掉所有錯誤

- **WHEN** 畫面上有姓名欄的錯誤與卡片上方的錯誤橫幅，使用者點語言切換
- **THEN** 欄位錯誤與錯誤橫幅都消失，文字換成英文

#### Scenario: 切換語言整頁即時更新

- **WHEN** 介面語言為繁體中文，使用者在註冊頁點語言切換
- **THEN** 標題、欄位標籤、密碼規則提示與按鈕文字都變成英文，瀏覽器標題為「Label Suite — Create Account」，頁面沒有重新載入

#### Scenario: 說明卡的文字隨語言切換

- **WHEN** 這個部署沒有設定寄信服務，畫面顯示說明卡，介面語言為繁體中文，使用者點語言切換
- **THEN** 標題變成 `Self-registration is closed`，說明、提示與按鈕（`Back to sign in`）都變成英文，說明卡沒有消失

#### Scenario: 切換語言後回到登入頁仍是同一種語言

- **WHEN** 使用者在註冊頁切換為英文後點 `Sign in`
- **THEN** 登入頁以英文顯示

#### Scenario: 第一次來的訪客看到繁體中文

- **WHEN** 瀏覽器語言為 `en-US`、沒有記住過語言，開啟 `/account/register`
- **THEN** 註冊頁以繁體中文顯示，標題是「建立帳號」

#### Scenario: 記住的語言值無效時用繁體中文

- **WHEN** 瀏覽器記住的語言值為 `ja`，開啟 `/account/register`
- **THEN** 註冊頁以繁體中文顯示，畫面沒有錯誤

### Requirement: 註冊頁在三種螢幕寬度都能完整操作

註冊頁的表單、驗證信已寄出與說明卡 SHALL 在手機、平板與桌機寬度都看得完整、每個控制項都點得到，不出現文字重疊、控制項被遮住或左右捲動；很長的 Email 在成功訊息裡換行，不撐破卡片。

來源：01-02 §不同螢幕寬度的呈現 第 1、2 條；Scenario「桌機能完整操作註冊頁」「平板能完整操作註冊頁」「手機能完整操作註冊頁」。

#### Scenario: 桌機能完整操作註冊頁

- **WHEN** 以 1280×800 的視窗開啟註冊頁並操作
- **THEN** 頁面沒有水平捲軸，每個控制項都在可視範圍內且可點擊

#### Scenario: 平板能完整操作註冊頁

- **WHEN** 以 768×1024 的視窗開啟註冊頁並操作
- **THEN** 頁面沒有水平捲軸，每個控制項都在可視範圍內且可點擊

#### Scenario: 手機能完整操作註冊頁

- **WHEN** 以 375×667 的視窗開啟註冊頁，送出一個 100 字元的 Email 並看到「驗證信已寄出」
- **THEN** 頁面沒有水平捲軸，卡片內的欄位、按鈕與文字都沒有超出卡片

### Requirement: 送出註冊的端點

未登入的訪客 SHALL 能以 `POST /api/v1/registrations`、JSON body `{name, email, password}` 送出註冊；受理時回 `202`、不帶 `Location`、不設定 cookie，`data` 恰好是 `{"email": <正規化後的 Email>}`。送出 MUST NOT 建立帳號。端點不讀登入身分：已登入者送出的結果與訪客相同。

來源：01-02 §業務流程「送出註冊表單」、§卡控機制「送出表單」、§驗證信已寄出；01-05 §Email 的識別規則；Scenario「送出表單不建立帳號」；clarification Q12；`api-contract.md` §createRegistration。

#### Scenario: 受理時只回正規化後的 Email

- **WHEN** 有設定寄信服務，沒有任何 cookie 的呼叫端送出 `{"name": "王小明", "email": " User@Example.com ", "password": "Secret123"}`
- **THEN** 系統回覆 `202`，沒有 `Location` 標頭也沒有 `Set-Cookie`，`data` 恰好是 `{"email": "user@example.com"}`
- **AND** `users` 沒有新增任何列

#### Scenario: 送出表單不建立帳號

- **WHEN** 以同一個 Email 連續送出兩次註冊，兩次都回覆 `202`
- **THEN** `users` 中沒有那個 Email 的帳號

#### Scenario: 回應不含任何內部資料

- **WHEN** 分別以已有帳號與沒有帳號的 Email 送出註冊並取得回應
- **THEN** 兩個回應的 `data` 都只有 `email` 一個鍵，沒有帳號是否存在、帳號狀態、請求識別碼、權杖、密碼雜湊或信件識別碼

### Requirement: 送出註冊的欄位驗證

`POST /api/v1/registrations` SHALL 以與畫面相同的規則再驗一次：`name` 去空白後 1–100 字元；`email` 去空白後符合「有 `@`、兩側非空、沒有空白」且正規化後不超過 254 字元；`password` 8–1024 字元並含大寫、小寫英文與數字，不去空白。不通過、body 不是 JSON、缺欄位或有未宣告的欄位（含 `confirmPassword`、`role`）時 SHALL 回 `422 VALIDATION_FAILED` 並逐欄列出 `errors`，什麼都不寫、不寄。

來源：01-02 §卡控機制、§資料欄位、§已確認決議 Q4、Q5、Q9；`api-contract.md` §createRegistration Request；clarification D8。

#### Scenario: 密碼不合規則被後端擋下

- **WHEN** 有設定寄信服務，繞過畫面送出 `password` 為 `abcdefgh` 的註冊
- **THEN** 系統回覆 `422`，`code` 為 `VALIDATION_FAILED`，`errors` 有一筆 `field` 為 `password`、`code` 為 `password_policy`
- **AND** 沒有寫入任何待驗證的請求，也沒有任何信被交出

#### Scenario: 姓名與 Email 的邊界

- **WHEN** 分別送出 `name` 為三個空白、`name` 為 101 字元、`email` 為 `a b@example.com`、`email` 正規化後為 255 字元的註冊
- **THEN** 四次都回覆 `422 VALIDATION_FAILED`，`errors` 分別指向 `name`、`name`、`email`、`email`

#### Scenario: 不能自己選角色也不能送確認密碼

- **WHEN** 分別送出多帶 `"role": "super_admin"` 與多帶 `"confirmPassword": "Secret123"` 的註冊
- **THEN** 兩次都回覆 `422 VALIDATION_FAILED`

#### Scenario: 非 JSON 的 body 被拒絕

- **WHEN** 以 `Content-Type: application/x-www-form-urlencoded` 送出註冊
- **THEN** 系統回覆 `422 VALIDATION_FAILED`

### Requirement: 沒有設定寄信服務時一律拒絕送出

這個部署沒有設定寄信服務時，`POST /api/v1/registrations` SHALL 先於欄位驗證回 `409`、`code` 為 `ACCOUNT_REGISTRATION_UNAVAILABLE`，`message` 為「目前不開放自行註冊」（英文 `Self-registration is closed`），MUST NOT 建立帳號、記待驗證的請求或交出任何信，也 MUST NOT 把連結寫進任何紀錄。body 連 JSON 都解析不了時回 `422 VALIDATION_FAILED`，同樣 MUST NOT 寫入任何資料。

來源：01-02 §註冊頁 第 9 條、§業務流程「開啟註冊頁」E2、§卡控機制、§邊界情況、§已確認決議 Q10 第 3 條；Scenario「沒有設定寄信服務時繞過畫面的註冊被拒絕」「沒有設定寄信服務時 body 能否解析決定 409 或 422」；`api-contract.md` §createRegistration 錯誤。

#### Scenario: 沒有設定寄信服務時繞過畫面的註冊被拒絕

- **WHEN** 這個部署沒有設定寄信服務，不經過畫面分別送出一筆合格的註冊與一筆 body 為 `{}` 的註冊
- **THEN** 兩次都回覆 `409`，`code` 為 `ACCOUNT_REGISTRATION_UNAVAILABLE`，`message` 為「目前不開放自行註冊」
- **AND** `users` 與待驗證的註冊請求都沒有新增，沒有任何信被交出，未寄出連結的專用紀錄管道沒有輸出

#### Scenario: 沒有設定寄信服務時 body 能否解析決定 409 或 422

- **WHEN** 這個部署沒有設定寄信服務，以 `Content-Type: application/json` 分別送出 body 為 `{"name": 1}`（可解析的 JSON、欄位不合格）與 body 為 `{"name":`（JSON 解析失敗）的註冊
- **THEN** 前者回覆 `409`、`code` 為 `ACCOUNT_REGISTRATION_UNAVAILABLE`；後者回覆 `422`、`code` 為 `VALIDATION_FAILED`
- **AND** 兩次之後 `users` 與待驗證的註冊請求都沒有新增，沒有任何信被交出

### Requirement: 兩條 Email 路徑的回應與工作量相同

Email 已有帳號（含停用中、只用 Google 登入）與沒有帳號時，`POST /api/v1/registrations` SHALL 回相同的狀態碼與相同的 body，並做相同的工作：都記一筆待驗證的請求、都交出一封種類為 `registration` 的信；差別只在信的內容。已有帳號的那一筆的權杖 MUST NOT 寄出。

來源：01-02 §驗證信已寄出 第 2 條、§卡控機制「Email 已經有人使用」、§已確認決議 Q1、Q12；01-05 §Email 的識別規則；Scenario「已有帳號的 Email 看不出差別」「停用中的帳號也收到已有帳號的信」「只用 Google 登入的帳號也收到已有帳號的信」；clarification Q13、D9；reset-password clarification D18。

#### Scenario: 兩條路徑的回應位元組相同

- **WHEN** 以已有帳號的 `taken@example.com` 與沒有帳號的 `fresh@example.com` 各送出一次註冊（`name`、`password` 相同）
- **THEN** 兩次都回覆 `202`，`data` 分別只差在 `email` 的值，其餘回應 body 除 `timestamp` 與 `traceId` 外位元組相同
- **AND** 兩次都各新增一筆待驗證的請求、各交出恰好一封種類為 `registration` 的信

#### Scenario: 停用中的帳號也收到已有帳號的信

- **WHEN** 以一個停用中帳號的 Email 送出註冊
- **THEN** 系統回覆 `202`；交出的信是說明已有帳號的信，唯一的連結是 `{PUBLIC_BASE_URL}/account/forgot-password`（沒有查詢字串與 fragment），也不提帳號停用

#### Scenario: 只用 Google 登入的帳號也收到已有帳號的信

- **WHEN** 以一個只連結 Google、沒有本地密碼的帳號的 Email 送出註冊
- **THEN** 系統回覆 `202`；交出的信是說明已有帳號的信，內容與停用中帳號收到的那封相同

### Requirement: 兩種信的內容

驗證信與說明已有帳號的信 SHALL 同一封裡先寫繁體中文、後寫英文，不看送出時的介面語言；兩者都有純文字內文。驗證信含姓名與一條 `{PUBLIC_BASE_URL}/account/verify-email#token=<權杖>` 形式的連結；說明已有帳號的信只含一條 `{PUBLIC_BASE_URL}/account/forgot-password` 形式、不帶權杖的連結，MUST NOT 含其他連結、送出者填的姓名或密碼。兩種信 MUST NOT 寫連結有效期、帳號狀態或任何內部識別碼；HTML 內文中使用者輸入的值 MUST 經跳脫。

來源：01-02 §驗證信已寄出 附註、§已確認決議 Q16；Scenario「驗證信同時有中文與英文」「已有帳號的信同時有中文與英文」；`system-design.md` §兩種信；clarification Q6、D9；AGENTS.md Hard Rule 9；reset-password clarification D18（01-02 Q16 寫明信件內容不在規格頁定義）。

#### Scenario: 驗證信同時有中文與英文

- **WHEN** 以 `Accept-Language: en` 用沒有帳號的 Email 送出註冊，讀取交出的信
- **THEN** 主旨與純文字內文都同時含繁體中文與英文，繁體中文在前
- **AND** 內文含一條以 `PUBLIC_BASE_URL` 開頭、路徑為 `/account/verify-email`、fragment 為 `token=<非空字串>` 的連結，沒有查詢字串

#### Scenario: 已有帳號的信同時有中文與英文

- **WHEN** 以 `Accept-Language: zh-TW` 用已有帳號的 Email 送出註冊，讀取交出的信
- **THEN** 主旨與純文字內文都同時含繁體中文與英文，也不含送出時填的姓名
- **AND** 純文字與 HTML 內文各恰好有一條連結，以 `PUBLIC_BASE_URL` 開頭、路徑為 `/account/forgot-password`，沒有查詢字串與 fragment；內文沒有 `/account/verify-email`

#### Scenario: 信裡不寫有效期與帳號狀態

- **WHEN** 讀取兩種信的主旨、純文字與 HTML 內文
- **THEN** 都不含「30 分鐘」「30 minutes」「分鐘」「minutes」「停用」「disabled」「Google」，也不含帳號或請求的識別碼（只比對連結以外的文字，連結中的權杖不列入比對）

#### Scenario: 姓名在 HTML 內文中被跳脫

- **WHEN** 以姓名 `<script>alert(1)</script>` 用沒有帳號的 Email 送出註冊
- **THEN** 驗證信的 HTML 內文含 `&lt;script&gt;`，不含字面 `<script>`

### Requirement: 同一個 Email 每小時最多寄五次

同一個正規化後的 Email 在一小時內已有 5 次被受理的送出時，第 6 次起 SHALL 照樣回 `202` 與相同的 body，但 MUST NOT 記待驗證的請求、MUST NOT 交出任何信，畫面照樣顯示「驗證信已寄出」。已有帳號與沒有帳號的 Email 同樣計次；因寄信佇列無法使用而回 `503` 的那一次不計。

來源：01-02 §驗證信已寄出 第 4 條、§卡控機制、§邊界情況、§已確認決議 Q14；01-05 §登入與申請的嘗試次數；Scenario「同一個 Email 每小時第六次不寄信」「超過上限時已有帳號的 Email 看不出差別」；clarification D6、D7。

#### Scenario: 同一個 Email 每小時第六次不寄信

- **WHEN** 同一個沒有帳號的 Email 在一小時內已被受理 5 次，再送出一次
- **THEN** 系統回覆 `202`，body 與前 5 次相同；這一次沒有新增待驗證的請求，也沒有交出任何信
- **AND** 畫面顯示「驗證信已寄出」

#### Scenario: 超過上限時已有帳號的 Email 看不出差別

- **WHEN** 一個已有帳號的 Email 與一個沒有帳號的 Email 都在一小時內各被受理 5 次，各再送出一次
- **THEN** 兩次都回覆 `202`、body 除 `email`、`timestamp`、`traceId` 外位元組相同，兩次都沒有交出任何信

#### Scenario: 一小時後恢復寄信

- **WHEN** 同一個 Email 第 1 次被受理後滿一小時，期間共被受理 5 次，再送出一次
- **THEN** 這一次新增一筆待驗證的請求並交出一封信

#### Scenario: 排不進佇列的那次不計次

- **WHEN** 同一個 Email 被受理 4 次後，有 3 次因寄信佇列無法使用而回 `503`，佇列恢復後再送出一次
- **THEN** 這一次新增一筆待驗證的請求並交出一封信

### Requirement: 寄信佇列無法使用時撤回這次送出

寄信佇列收不下信時，`POST /api/v1/registrations` SHALL 回 `503`、`code` 為 `ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE`、`message` 為「平台暫時沒有回應，請稍後再試。」，並撤回這次記下的待驗證請求。兩條 Email 路徑失敗得一模一樣。這次送出讓先前連結作廢的效果不復原。

來源：01-02 §填寫與送出 附註、§卡控機制「平台當下無法受理寄出驗證信」、§已確認決議 Q17、Q18；clarification D6；`api-contract.md` §createRegistration 錯誤。

#### Scenario: 排不進佇列時回 503 且不留請求

- **WHEN** 寄信佇列無法連線，送出一筆合格的註冊
- **THEN** 系統回覆 `503`，`code` 為 `ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE`，`message` 為「平台暫時沒有回應，請稍後再試。」
- **AND** 這次送出沒有在待驗證的註冊請求中留下任何一筆

#### Scenario: 排不進佇列時舊連結不復原

- **WHEN** 同一個 Email 先被受理一次並收到連結 A，之後寄信佇列無法連線時再送出一次（回 `503`），接著點連結 A
- **THEN** 點連結 A 回覆 `400 ACCOUNT_LINK_UNUSABLE`

### Requirement: 背景寄送最後失敗不另外通知

信已被受理交出、背景寄送最後失敗時，系統 SHALL 不另外通知送出者；畫面維持「驗證信已寄出」，送出者可以再送出一次。

來源：01-02 §驗證信已寄出 第 5 條、§邊界情況、§已確認決議 Q17；Scenario「信最後寄不到時不另外通知」。

#### Scenario: 信最後寄不到時不另外通知

- **WHEN** 送出得到 `202`，寄信服務對那封信每次都回 `503` 直到重試用盡，使用者繼續停在註冊頁
- **THEN** 畫面維持「驗證信已寄出」，沒有出現錯誤橫幅或其他通知，註冊頁在送出之後沒有再送出任何請求

### Requirement: 驗證連結的效期與作廢

一條驗證連結 SHALL 只在寄出後 30 分鐘內、而且只能用一次。同一個 Email 再被受理一次時，先前所有尚未使用的連結 SHALL 作廢，只有最新那一條能用；帳號用某一條連結建立後，這個 Email 其餘的連結全部作廢。兩人幾乎同時用同一個 Email 送出時，帳號最多建立一個。

來源：01-02 §註冊成功 第 4、5 條、§卡控機制、§邊界情況、§已確認決議 Q11；Scenario「驗證連結有效期三十分鐘」「同一個驗證連結點兩次」「再送出讓先前的驗證連結作廢」「帳號建立後同一個 Email 的其他連結都不能用」「兩人同時用同一個 Email 註冊」「連結過期後再送出照常寄信」；01-03 §已確認決議 Q1、Q7。

#### Scenario: 驗證連結有效期三十分鐘

- **WHEN** 驗證信寄出已超過 30 分鐘，使用者點信裡的連結
- **THEN** 落地頁顯示「連結無法使用，請重新申請」與「重新註冊」，沒有建立帳號

#### Scenario: 同一個驗證連結點兩次

- **WHEN** 已經用這個連結建立了帳號，再以同一個權杖送出 `POST /api/v1/registration-verifications`
- **THEN** 系統回覆 `400`，`code` 為 `ACCOUNT_LINK_UNUSABLE`，落地頁顯示連結無法使用的面板

#### Scenario: 再送出讓先前的驗證連結作廢

- **WHEN** 同一個 Email 送出過兩次並收到兩封信，使用者點第一封信的連結
- **THEN** 顯示連結無法使用的面板，沒有建立帳號；之後點第二封信的連結則建立帳號

#### Scenario: 帳號建立後同一個 Email 的其他連結都不能用

- **WHEN** 帳號已經用一封驗證信的連結建立，再以這個 Email 先前另一筆尚未作廢的請求的權杖送出驗證
- **THEN** 系統回覆 `400 ACCOUNT_LINK_UNUSABLE`

#### Scenario: 兩人同時用同一個 Email 註冊

- **WHEN** 兩位使用者幾乎同時用同一個 Email 送出註冊，接著分別幾乎同時點各自收到的連結
- **THEN** 兩次送出都回覆 `202`、畫面都顯示「驗證信已寄出」
- **AND** 那個 Email 在 `users` 中最多只有一個帳號，沒建立帳號的那一方看到連結無法使用的面板

#### Scenario: 連結過期後再送出照常寄信

- **WHEN** 同一個 Email 第一次送出已被受理超過 30 分鐘、未滿 1 小時，那條連結沒有用過，以這個 Email 再送出一筆合格的註冊
- **THEN** 系統回覆 `202`
- **AND** 待驗證的註冊請求新增一列，交出一封信

### Requirement: 用驗證連結建立帳號並開始登入狀態

持有可用權杖的呼叫端 SHALL 能以 `POST /api/v1/registration-verifications`、body `{"token": <權杖>}` 完成註冊：這一刻才建立帳號（系統角色一律平台成員、啟用、有本地密碼，姓名、Email 與密碼取自送出時的值），並開始一段登入狀態，回 `201`、`Location: /api/v1/current-session`、設定三個登入 cookie，`data.user` 恰好含 `id`、`name`、`email`、`role`、`avatarUrl`；新帳號的 `avatarUrl` 為 null。端點不檢查部署現在有沒有設定寄信服務。

來源：01-02 §註冊成功 第 1、2 條、§業務流程「用驗證連結完成註冊」、§已確認決議 Q2、Q9、Q10 第 4 條；Scenario「點驗證連結後帳號才建立」「寄信服務後來被拿掉時已寄出的連結仍可用」；`api-contract.md` §createRegistrationVerification。

#### Scenario: 點驗證連結後帳號才建立

- **WHEN** 以姓名「王小明」、Email `User@Example.com`、密碼 `Secret123` 送出註冊後，以驗證信裡的權杖送出 `POST /api/v1/registration-verifications`
- **THEN** 系統回覆 `201`，`Location` 為 `/api/v1/current-session`，`data` 恰好是 `{"user": {"id": <字串>, "name": "王小明", "email": "user@example.com", "role": "user", "avatarUrl": null}}`
- **AND** `users` 多了這個帳號，系統角色為平台成員、啟用；以 `user@example.com` 與 `Secret123` 登入成功
- **AND** 回應中沒有 `hashedPassword`、`googleSubject`、`credentialVersion`、`isSeeder`、登入狀態識別碼、請求識別碼或權杖雜湊

#### Scenario: 驗證成功時設定三個登入 cookie

- **WHEN** 以可用的權杖送出驗證
- **THEN** 回應的 `Set-Cookie` 有 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf`，之後以這組 cookie 送出 `GET /api/v1/current-session` 回覆 `200`

#### Scenario: 寄信服務後來被拿掉時已寄出的連結仍可用

- **WHEN** 使用者收到驗證信後，部署改成不設定寄信服務並重新啟動，使用者點信裡還可用的連結
- **THEN** 驗證回覆 `201`，帳號建立完成，畫面進入儀表板

### Requirement: 驗證連結不能用時不說明原因

權杖查不到、形狀不對、已過期、已用過、已作廢，或點的當下那個 Email 已經有帳號時，`POST /api/v1/registration-verifications` SHALL 一律回 `400`、`code` 為 `ACCOUNT_LINK_UNUSABLE`、`message` 為「連結無法使用，請重新申請」，MUST NOT 建立帳號、發出或清除任何 cookie，也 MUST NOT 讓這一台原本的登入狀態失效。body 不是 JSON、缺 `token`、`token` 為空或超過 512 字元時回 `422 VALIDATION_FAILED`。

來源：01-02 §註冊成功 第 3 條、§卡控機制、§邊界情況、§已確認決議 Q13；01-03 §連結無法使用 第 3 條、§已確認決議 Q2；Scenario「驗證連結不能用時的訊息」「點連結時那個 Email 已經有帳號」；`api-contract.md` §createRegistrationVerification 錯誤。

#### Scenario: 驗證連結不能用時的訊息

- **WHEN** 分別以已過期、已用過、已作廢與從未發出的權杖送出驗證
- **THEN** 四次都回覆 `400`，`code` 為 `ACCOUNT_LINK_UNUSABLE`，`message` 都是「連結無法使用，請重新申請」，回應都沒有 `Set-Cookie`
- **AND** 四個回應 body 除 `timestamp` 與 `traceId` 外位元組相同

#### Scenario: 點連結時那個 Email 已經有帳號

- **WHEN** 送出註冊後、點連結前，那個 Email 已經由別的途徑建立了帳號，使用者點信裡還沒過期的連結
- **THEN** 系統回覆 `400 ACCOUNT_LINK_UNUSABLE`，`users` 中那個 Email 仍只有原本那一個帳號
- **AND** 落地頁顯示連結無法使用的面板

#### Scenario: 權杖的長度驗證

- **WHEN** 分別以 `{}`、`{"token": ""}` 與 513 字元的 `token` 送出驗證
- **THEN** 三次都回覆 `422 VALIDATION_FAILED`

#### Scenario: 連結不能用時不動這一台原本的登入狀態

- **WHEN** 已登入的使用者以已過期的權杖送出驗證
- **THEN** 系統回覆 `400 ACCOUNT_LINK_UNUSABLE`，回應沒有 `Set-Cookie`，以原本的 cookie 送出 `GET /api/v1/current-session` 仍回覆 `200`

### Requirement: 已登入的人點驗證連結照常處理

點驗證連結的人已經登入時，落地頁 SHALL 照常送出驗證；連結可用時建立新帳號，新帳號的登入狀態取代這一台原本的登入狀態，畫面進入儀表板並以新帳號的身分顯示。前一位使用者的資料 MUST NOT 留在畫面或查詢快取裡。

來源：01-02 §使用角色、§註冊成功 第 6 條、§業務流程「用驗證連結完成註冊」A1、§邊界情況、§已確認決議 Q15；Scenario「已登入者點驗證連結照常建立帳號」；clarification D11。

#### Scenario: 已登入者點驗證連結照常建立帳號

- **WHEN** 使用者已經用帳號 A 登入，在同一個瀏覽器點一條還可用的驗證連結（Email 為 B）
- **THEN** 驗證回覆 `201`，帳號 B 建立，畫面進入 `/dashboard/dashboard`，`GET /api/v1/current-session` 回覆的 `data.user.email` 是 B 的 Email
- **AND** 以帳號 A 原本的 cookie 送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`

### Requirement: 驗證連結落地頁讀出權杖後只送一次

落地頁 `/account/verify-email` SHALL 從網址 fragment 的 `token` 讀出權杖，讀到後立刻以取代歷史紀錄的方式把網址換成不帶 fragment 的 `/account/verify-email`，再以讀到的權杖送出一次驗證；同一個權杖在頁面重複掛載時 MUST 只送一次。網址沒有權杖、為空字串或超過 512 字元時 MUST NOT 送出請求，直接顯示連結無法使用的面板。權杖 MUST NOT 出現在畫面或紀錄。

來源：01-02 §註冊成功 第 1、9 條；clarification D4；`ui-design.md` §資料來源、§進入、離開與返回；`system-design.md` §連結權杖。

#### Scenario: 讀到權杖後網址不再帶它

- **WHEN** 開啟 `/account/verify-email#token=abc123`
- **THEN** 網址變成 `/account/verify-email`、沒有 fragment，送出的驗證 body 為 `{"token": "abc123"}`，瀏覽器上一頁不會回到帶權杖的網址

#### Scenario: 頁面掛載兩次也只送一次

- **WHEN** 開發模式下開啟帶權杖的落地頁，頁面被掛載兩次
- **THEN** `POST /api/v1/registration-verifications` 只送出 1 次

#### Scenario: 網址沒有權杖時直接顯示連結無法使用

- **WHEN** 開啟 `/account/verify-email`，沒有 fragment
- **THEN** 沒有送出任何驗證請求，畫面顯示「連結無法使用，請重新申請」與「重新註冊」

#### Scenario: 網址權杖超過 512 字元時不送請求並顯示連結無法使用

- **WHEN** 開啟 `/account/verify-email#token=` 後接 513 個 `a` 的網址
- **THEN** 沒有送出任何驗證請求，網址變成 `/account/verify-email`，畫面顯示「連結無法使用，請重新申請」與「重新註冊」

### Requirement: 落地頁的成功與連結無法使用

落地頁確認中 SHALL 顯示卡片標題「完成註冊」與骨架。驗證成功時顯示副標「連結確認完成」與「帳號已建立」「正在帶你前往儀表板…」「前往儀表板」，2 秒後以取代歷史紀錄的方式前往儀表板。連結不能用（驗證回 `400 ACCOUNT_LINK_UNUSABLE` 或 `422`）時顯示副標「連結無效」、「連結無法使用，請重新申請」與「重新註冊」按鈕，點它前往註冊頁；不分原因。

來源：01-02 §註冊成功 第 1–3 條與文案、§已確認決議 Q2、Q19；01-03 §連結無法使用 第 3 條；Scenario「點驗證連結後直接進儀表板」「從失效面板重新註冊」「失效面板的按鈕隨語言切換」「驗證回 `422` 時顯示連結無法使用」；clarification D10、D12。

#### Scenario: 點驗證連結後直接進儀表板

- **WHEN** 使用者點還可用的驗證連結，驗證回覆 `201`
- **THEN** 畫面顯示「帳號已建立」，接著網址變成 `/dashboard/dashboard`，畫面沒有出現登入頁，瀏覽器上一頁不會回到 `/account/verify-email`

#### Scenario: 點前往儀表板立即前往

- **WHEN** 畫面正顯示「帳號已建立」，使用者在跳轉前點「前往儀表板」
- **THEN** 網址立即變成 `/dashboard/dashboard`

#### Scenario: 從失效面板重新註冊

- **WHEN** 畫面上顯示連結無法使用的面板，使用者點「重新註冊」
- **THEN** 網址變成 `/account/register`

#### Scenario: 驗證回 `422` 時顯示連結無法使用

- **WHEN** 開啟帶權杖的落地頁，驗證請求回覆 `422 VALIDATION_FAILED`
- **THEN** 畫面顯示副標「連結無效」、「連結無法使用，請重新申請」與「重新註冊」，不顯示「重試」，也不顯示後端的 `message`

#### Scenario: 失效面板的按鈕隨語言切換

- **WHEN** 畫面上顯示連結無法使用的面板，介面語言為繁體中文，使用者點語言切換
- **THEN** 按鈕變成 `Sign up again`，說明變成 `This link can no longer be used. Please request a new one.`

### Requirement: 落地頁平台沒有回應時可以重試

驗證請求連線失敗、逾時、回應不是外層或回 `5xx` 時，落地頁 SHALL 保留卡片標題「完成註冊」，顯示副標「連結尚未確認」、「平台暫時沒有回應，請稍後再試。」與「重試」按鈕，MUST NOT 顯示連結無法使用的面板。點「重試」以同一個權杖再送一次，送出中按鈕停用；結果依連結可用、不能用、仍無回應分別進入成功面板、失效面板或停在原畫面。重新整理 MUST NOT 再送出同一個權杖。

來源：01-02 §註冊成功 第 7–9 條與文案、§業務流程「用驗證連結完成註冊」E2、§邊界情況、§已確認決議 Q21；Scenario「落地頁平台沒有回應時可以重試」「落地頁點重試再檢查一次」「重試中按鈕停用」「重試時連結已不能用」「重試後平台仍沒有回應」「重新整理不會重試」「落地頁沒有回應的文字隨語言切換」；clarification Q11。

#### Scenario: 落地頁平台沒有回應時可以重試

- **WHEN** 使用者點還可用的驗證連結，驗證請求回覆 `503` 錯誤外層
- **THEN** 卡片標題是「完成註冊」，副標是「連結尚未確認」，畫面顯示「平台暫時沒有回應，請稍後再試。」與「重試」，沒有「連結無法使用，請重新申請」

#### Scenario: 落地頁點重試再檢查一次

- **WHEN** 落地頁顯示「重試」，平台已經恢復，連結還可用，使用者點「重試」
- **THEN** 以同一個權杖再送出 1 次驗證，回覆 `201`，畫面顯示「帳號已建立」並進入儀表板

#### Scenario: 重試中按鈕停用

- **WHEN** 落地頁顯示「重試」，使用者點「重試」後在回應前再連點兩次
- **THEN** 「重試」已停用，這段期間只送出 1 次驗證請求

#### Scenario: 重試時連結已不能用

- **WHEN** 落地頁顯示「重試」，連結已經過期，使用者點「重試」
- **THEN** 驗證回覆 `400 ACCOUNT_LINK_UNUSABLE`，畫面顯示連結無法使用的面板與「重新註冊」

#### Scenario: 重試後平台仍沒有回應

- **WHEN** 落地頁顯示「重試」，平台仍然沒有回應，使用者點「重試」
- **THEN** 畫面停在副標「連結尚未確認」與「平台暫時沒有回應，請稍後再試。」，「重試」恢復可按

#### Scenario: 重新整理不會重試

- **WHEN** 落地頁因平台沒有回應而顯示「重試」，使用者重新整理這一頁
- **THEN** 沒有送出任何驗證請求，沒有建立帳號，畫面顯示連結無法使用的面板

#### Scenario: 落地頁沒有回應的文字隨語言切換

- **WHEN** 落地頁顯示「重試」，介面語言為繁體中文，使用者點語言切換
- **THEN** 副標變成 `Link not yet confirmed`，按鈕變成 `Try again`，說明變成 `The platform is not responding. Please try again later.`

### Requirement: 註冊不碰任務資料

兩個註冊端點與兩種信 SHALL 只處理本人的註冊、驗證及啟用登入所需的帳號資料；驗證成功時另回新帳號的空頭像；回應與信件 MUST NOT 含任何任務、資料集、標記、標準答案或測試集辨識資訊，也 MUST NOT 讀取這些資料。

來源：01-02「點驗證連結後帳號才建立」、01-04 §頭像，AGENTS.md Hard Rule 5、6；security-agent-rules S6；`api-contract.md` §測試集答案隔離；clarification 第 9、10 面向。

#### Scenario: 註冊的回應與信件只有帳號資料

- **WHEN** 走完一次送出註冊與點驗證連結，收集兩個回應的 `data` 與交出的信的所有欄位
- **THEN** 回應 `data` 的鍵只有 `email`（送出）與 `user.id`、`user.name`、`user.email`、`user.role`、`user.avatarUrl`（驗證，頭像為 null），信件只含收件者、主旨、內文與種類 `registration`，沒有任何任務、資料集或答案相關的鍵或值
