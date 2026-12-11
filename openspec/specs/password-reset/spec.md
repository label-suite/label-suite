# password-reset Specification

## Purpose

定義用一次性連結設定密碼的完整行為：忘記密碼的人在申請頁申請重設連結，申請的回應不透露帳號是否存在；重設的人與受邀者用同一個設定密碼頁、各自的文案設定密碼，成功後其餘連結作廢、所有裝置的登入狀態失效。

## Requirements

### Requirement: 申請頁的版面與導覽

`/account/forgot-password` SHALL 顯示頁首（品牌與語言切換）、卡片標題「忘記密碼」與副標、Email 欄、「寄送重設連結」按鈕與「返回登入」；表單與申請成功面板上的「返回登入」都 SHALL 前往 `/account/login`。登入頁的「忘記密碼？」到達這一頁時看到的就是這張表單。

來源：規格 01-03 §申請重設密碼 第 1、6、10 條；Scenario「申請頁顯示 Email 欄與返回登入」「成功面板有返回登入」「點返回登入」；規格 01-01 Scenario「點忘記密碼前往重設」（Issue #724 §從 #719 移交的驗收，到達端）。

#### Scenario: 申請頁顯示 Email 欄與返回登入

- **WHEN** 未登入的訪客開啟 `/account/forgot-password`
- **THEN** 畫面有頁首的品牌連結與語言切換、卡片標題「忘記密碼」、副標「輸入你的電子郵件，我們將寄送重設連結」、標籤為「電子郵件」的 Email 欄、「寄送重設連結」按鈕與「返回登入」

#### Scenario: 成功面板有返回登入

- **WHEN** 申請已送出成功，查看成功面板
- **THEN** 面板上有「返回登入」，點它網址變成 `/account/login`

#### Scenario: 點返回登入

- **WHEN** 使用者在申請頁的表單點「返回登入」
- **THEN** 網址變成 `/account/login`，畫面顯示登入卡

#### Scenario: 點忘記密碼前往重設

- **WHEN** 未登入的訪客在 `/account/login` 點「忘記密碼？」
- **THEN** 網址變成 `/account/forgot-password`，畫面顯示 Email 欄與「寄送重設連結」按鈕

### Requirement: 申請頁只檢查 Email 有沒有填

申請頁 SHALL 在按下送出時檢查 Email 去掉前後空白後是否為空：為空時在欄位旁顯示「請輸入電子郵件」、焦點移到 Email 欄、不送出任何請求；不為空時送出去掉前後空白後的值。申請頁 MUST NOT 檢查 Email 的格式。

來源：規格 01-03 §申請重設密碼 第 2 條與其下說明、§卡控機制「申請頁的 Email 為空」、§資料欄位；Scenario「沒填 Email 就申請」。

#### Scenario: 沒填 Email 就申請

- **WHEN** Email 欄空白（或只有空白字元），點「寄送重設連結」
- **THEN** Email 欄旁顯示「請輸入電子郵件」，欄位標成無效，網址仍是 `/account/forgot-password`
- **AND** 沒有送出 `POST /api/v1/password-reset-requests`

#### Scenario: 不檢查 Email 格式

- **WHEN** Email 欄填 `  not-an-email  `，點「寄送重設連結」
- **THEN** 送出 1 次 `POST /api/v1/password-reset-requests`，body 為 `{"email": "not-an-email"}`，畫面顯示申請成功面板

### Requirement: 申請成功一律顯示同一句通用訊息

申請送出成功後，畫面 SHALL 隱藏表單，副標換成「請查看你的信箱」，成功面板顯示「若此電子郵件已註冊，重設連結已寄出，請查收信箱。」與「返回登入」；不論 Email 有沒有帳號、帳號狀態、是否超過次數上限、信有沒有寄出，畫面都 MUST 相同，MUST NOT 顯示使用者填的 Email。

來源：規格 01-03 §申請重設密碼 第 4、5、7 條、§卡控機制「使用者想從申請頁得知某個 Email 有沒有註冊」「寄不出信」、§邊界情況、§已確認決議 Q5、Q8、Q19；Scenario「申請成功顯示通用訊息」「申請成功不透露帳號是否存在」「連續申請很多次都看到同一句話」「寄不出信也顯示同一句」。

#### Scenario: 申請成功顯示通用訊息

- **WHEN** Email 欄已填一個有帳號的 Email，點「寄送重設連結」
- **THEN** 表單隱藏，成功面板顯示「若此電子郵件已註冊，重設連結已寄出，請查收信箱。」，副標為「請查看你的信箱」

#### Scenario: 申請成功不透露帳號是否存在

- **WHEN** 分別以一個從來沒註冊過的 Email 與一個有帳號的 Email 送出申請
- **THEN** 兩次的卡片標題、副標、面板訊息與控制項完全相同，畫面上都沒有出現送出的 Email

#### Scenario: 連續申請很多次都看到同一句話

- **WHEN** 使用者對同一個 Email 連續申請三次，每次都點送出
- **THEN** 三次看到的成功面板訊息完全相同

#### Scenario: 寄不出信也顯示同一句

- **WHEN** 送出的 Email 有帳號，寄信佇列收不下這封信（或寄送最後失敗），等待結果
- **THEN** 畫面顯示同一句通用訊息，沒有錯誤橫幅，**沒有**透露寄信失敗或帳號存在

### Requirement: 申請端點一律回相同的受理回應

`POST /api/v1/password-reset-requests` 通過欄位驗證後 SHALL 一律回 `202`、成功外層、`data` 為空物件 `{}`，不設定任何 cookie、不帶 `Location`。有帳號、沒有帳號、帳號停用或匿名化、超過次數上限、寄信佇列收不下、沒有設定寄信服務時，回應 body 除 `timestamp` 與 `traceId` 外 MUST 位元組相同；系統 MUST NOT 有「帳號不存在」「寄信失敗」「申請太頻繁」這類錯誤碼。

來源：規格 01-03 §申請重設密碼 第 5、7、9 條、§已確認決議 Q5、Q8、Q17；`api-contract.md` §createPasswordResetRequest Response、§欄位遮蔽；clarification Q8、D2、D5、D13。

#### Scenario: 兩條 Email 路徑的回應位元組相同

- **WHEN** 分別以有可用帳號的 `owner@example.com` 與沒有帳號的 `nobody@example.com` 送出申請
- **THEN** 兩次都回覆 `202`，`data` 都是 `{}`，body 除 `timestamp` 與 `traceId` 外位元組相同，都沒有 `Set-Cookie` 與 `Location`

#### Scenario: 信在回應送出之後才排入

- **WHEN** 以有可用帳號的 Email 送出申請
- **THEN** 回應送出時重設密碼信尚未交給寄信能力；回應送出之後恰好交出 1 封種類為 `password_reset` 的信

#### Scenario: 寄信佇列收不下時回應不變且這次照算

- **WHEN** 寄信佇列無法連線，以有可用帳號的 Email 送出申請
- **THEN** 系統回覆 `202`、`data` 為 `{}`，body 與佇列正常時除 `timestamp` 與 `traceId` 外位元組相同
- **AND** 這次申請計入這個 Email 一小時內的次數；這個帳號在申請前那條可用的連結已作廢、不復原

#### Scenario: 沒有設定寄信服務時連結交給專用管道

- **WHEN** 這個部署沒有設定寄信服務，以有可用帳號的 Email 送出申請
- **THEN** 系統回覆 `202`、`data` 為 `{}`；未寄出連結的專用紀錄管道收到一條種類為 `password_reset`、路徑為 `/account/reset-password`、fragment 為 `token=<非空字串>` 的連結
- **AND** 有設定 `PUBLIC_BASE_URL` 時連結以它開頭；沒有設定時連結以 `/account/reset-password` 開頭，不含主機
- **AND** 一般紀錄管道沒有這條連結

### Requirement: 申請端點的欄位驗證

`POST /api/v1/password-reset-requests` 的 body SHALL 只收 `email`：去掉前後空白後 1–1024 字元、不檢查形狀；正規化後超過 254 字元時照樣回 `202` 與相同的 body，且不記次數、不寄信。body 不是 JSON、缺 `email`、去空白後為空、超過 1024 字元或有未宣告的欄位時 MUST 回 `422 VALIDATION_FAILED`，`errors` 逐欄位。

來源：規格 01-03 §申請重設密碼 其下說明、§資料欄位；`api-contract.md` §createPasswordResetRequest Request、§錯誤；clarification D12；AGENTS.md Hard Rule 9。

#### Scenario: Email 缺少或空白時回 422

- **WHEN** 分別送出 body 為 `{}` 與 `{"email": "   "}` 的申請
- **THEN** 兩次都回覆 `422`，`code` 為 `VALIDATION_FAILED`，`errors` 含一筆 `location` 為 `"body"`、`field` 為 `"email"` 的錯誤（`code` 分別為 `"missing"` 與 `"string_too_short"`）

#### Scenario: Email 超過 1024 字元或有未宣告欄位時回 422

- **WHEN** 分別送出 `email` 為 1025 字元的申請，與 body 為 `{"email": "a@example.com", "name": "x"}` 的申請
- **THEN** 前者回覆 `422`、`errors` 含 `field` 為 `"email"`、`code` 為 `"string_too_long"` 的錯誤；後者回覆 `422`、`errors` 含 `field` 為 `"name"`、`code` 為 `"extra_forbidden"` 的錯誤

#### Scenario: 正規化後超過 254 字元仍回 202

- **WHEN** 送出一個正規化後為 255 字元的 `email`
- **THEN** 系統回覆 `202`、`data` 為 `{}`，沒有記下任何申請、沒有交出任何信

### Requirement: 哪些帳號會收到重設密碼信

Email 正規化後屬於啟用中且未匿名化的帳號時，系統 SHALL 作廢這個帳號所有可用的一次性連結、產生一條重設連結並寄出重設密碼信，不論這個帳號有沒有本地密碼（含只用 Google 登入的帳號與尚未設定密碼的受邀者）。Email 沒有帳號、或屬於停用中或已匿名化的帳號時，系統 MUST NOT 產生連結或寄信；畫面一律是同一句通用訊息。

來源：規格 01-03 §申請重設密碼 第 11 條、§卡控機制「送出的 Email 沒有帳號，或屬於停用中、已匿名化的帳號」、§邊界情況、§已確認決議 Q13；規格 01-05 §Email 的識別規則；Scenario「只用 Google 登入的帳號也收到重設信」「停用中的帳號申請不寄信」「已匿名化的帳號申請不寄信」「受邀者從失效面板重新申請收到重設信」。

#### Scenario: 只用 Google 登入的帳號也收到重設信

- **WHEN** 帳號只連結 Google、沒有本地密碼，送出這個帳號的 Email 申請重設
- **THEN** 系統回覆 `202`，恰好交出 1 封寄給這個 Email、種類為 `password_reset` 的信
- **AND** 用信裡的連結設定成功後，以這個 Email 與新密碼送出 `POST /api/v1/sessions` 回覆 `201`

#### Scenario: 停用中的帳號申請不寄信

- **WHEN** 帳號已停用，送出這個帳號的 Email 申請重設
- **THEN** 系統回覆 `202`、`data` 為 `{}`，畫面顯示同一句通用訊息，沒有交出任何信，也沒有產生任何一次性連結

#### Scenario: 已匿名化的帳號申請不寄信

- **WHEN** 帳號已匿名化，送出它原本的 Email 申請重設
- **THEN** 系統回覆 `202`、`data` 為 `{}`，畫面顯示同一句通用訊息，沒有交出任何信，也沒有產生任何一次性連結

#### Scenario: 受邀者從失效面板重新申請收到重設信

- **WHEN** 尚未設定密碼的受邀者在申請頁送出自己的 Email
- **THEN** 畫面顯示同一句通用訊息，並恰好交出 1 封寄給這個 Email、種類為 `password_reset` 的信

#### Scenario: Email 大小寫與前後空白不影響比對

- **WHEN** 帳號的 Email 是 `owner@example.com`，送出 ` Owner@Example.COM`
- **THEN** 恰好交出 1 封寄給 `owner@example.com` 的重設密碼信

### Requirement: 同一個 Email 每小時最多受理五次

同一個正規化後的 Email 在過去一小時內已有 5 次被受理的申請時，第 6 次起 SHALL 照樣回 `202` 與相同的 body、畫面照樣顯示同一句通用訊息，但 MUST NOT 記下申請、產生連結、作廢既有連結或寄信。有帳號與沒有帳號的 Email 同樣計次；寄信佇列收不下的那次照樣計入。

來源：規格 01-03 §申請重設密碼 第 9 條、§卡控機制、§邊界情況、§已確認決議 Q5、Q17；規格 01-05 §登入與申請的嘗試次數、§已確認決議 Q3；Scenario「每小時申請超過五次被擋」；規格 01-05 Scenario「申請重設密碼每小時五次」；clarification D1。

#### Scenario: 每小時申請超過五次被擋

- **WHEN** 同一個有帳號的 Email 在一小時內已申請五次，第六次送出
- **THEN** 系統回覆 `202`、body 與前五次除 `timestamp` 與 `traceId` 外位元組相同，畫面照樣顯示同一句通用訊息、沒有說明被擋
- **AND** 這一次沒有交出任何信，第五次寄出的連結仍可用

#### Scenario: 超過上限時有帳號與沒有帳號看不出差別

- **WHEN** 一個有帳號的 Email 與一個沒有帳號的 Email 都在一小時內各被受理 5 次，各再送出一次
- **THEN** 兩次都回覆 `202`、body 除 `timestamp` 與 `traceId` 外位元組相同，兩次都沒有交出任何信

#### Scenario: 一小時後恢復受理

- **WHEN** 同一個有帳號的 Email 第 1 次被受理後滿一小時，期間共被受理 5 次，再送出一次
- **THEN** 這一次產生新的重設連結並交出 1 封重設密碼信

### Requirement: 重設密碼信的內容

重設密碼信 SHALL 同一封裡先寫繁體中文、後寫英文，不看申請時的介面語言；有純文字內文；只含一條 `{PUBLIC_BASE_URL}/account/reset-password#token=<權杖>` 形式的連結。信 MUST NOT 寫連結有效期、帳號狀態（停用、只用 Google、尚未設定密碼）、姓名或任何內部識別碼；HTML 內文中的連結 MUST 經跳脫。

來源：規格 01-03 §申請重設密碼 第 12 條、§已確認決議 Q18；Scenario「重設密碼信是中英雙語」；`system-design.md` §重設密碼信；AGENTS.md Hard Rule 9。

#### Scenario: 重設密碼信是中英雙語

- **WHEN** 以 `Accept-Language: en` 用啟用中帳號的 Email 申請重設，讀取交出的信
- **THEN** 主旨與純文字內文都同時含繁體中文與英文，繁體中文在前
- **AND** 內文恰好有一條連結，以 `PUBLIC_BASE_URL` 開頭、路徑為 `/account/reset-password`、fragment 為 `token=<非空字串>`，沒有查詢字串，fragment 沒有 `purpose`

#### Scenario: 信裡不寫有效期與帳號狀態

- **WHEN** 分別以只用 Google 登入的帳號與尚未設定密碼的受邀者的 Email 申請，讀取兩封信的主旨、純文字與 HTML 內文
- **THEN** 都不含「30 分鐘」「30 minutes」「分鐘」「minutes」「停用」「disabled」「Google」、帳號姓名，也不含帳號或連結的識別碼（只比對連結以外的文字）
- **AND** 兩封信除連結中的權杖外內容相同

### Requirement: 重設連結三十分鐘內有效且只能用一次

重設連結 SHALL 自產生起 30 分鐘內、且只能成功設定密碼一次；受邀者的設定密碼連結依它產生時寫定的 24 小時有效期判斷。過期或已用過的連結 MUST 被當成不能用，不論原因都回同一個錯誤。

來源：規格 01-03 §連結無法使用 第 1 條、§資料欄位「重設連結的狀態」、§邊界情況、§已確認決議 Q1；規格 06-01 §規格 › 新增帳號（24 小時）；Scenario「連結有效期三十分鐘」「同一個連結被點開兩次」「改完密碼後再點舊連結」。

#### Scenario: 連結有效期三十分鐘

- **WHEN** 重設連結寄出已超過 30 分鐘，開啟那個連結
- **THEN** 檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`，畫面顯示「連結無法使用，請重新申請」
- **AND** 寄出後第 29 分鐘開啟同一條連結時，檢查回覆 `200`

#### Scenario: 同一個連結被點開兩次

- **WHEN** 連結已經用來設定成功一次，再點開同一個連結
- **THEN** 檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`，畫面顯示連結無法使用的面板

#### Scenario: 改完密碼後再點舊連結

- **WHEN** 使用者剛用該連結改過密碼，再點開同一個連結並繞過畫面以另一個合格密碼送出 `POST /api/v1/password-link-redemptions`
- **THEN** 畫面顯示連結無法使用的面板；送出回覆 `400 ACCOUNT_LINK_UNUSABLE`，以剛改的密碼仍能登入

#### Scenario: 受邀者的設定密碼連結 24 小時內可用

- **WHEN** 一條受邀者的設定密碼連結產生後第 23 小時與第 25 小時各送出一次檢查
- **THEN** 前者回覆 `200`、`data.purpose` 為 `"invite"`；後者回覆 `400 ACCOUNT_LINK_UNUSABLE`

### Requirement: 每個帳號同一時間只有一條可用的連結

同一個帳號同一時間 SHALL 只有最新那一條一次性連結能用，不分重設連結還是設定密碼連結：再申請一次時先前的連結全部作廢；任何一條設定成功時這個帳號其餘的連結全部作廢，尚未設定密碼的受邀者視同完成設定密碼。兩個請求同時用同一條連結送出時，最多一個成功。

來源：規格 01-03 §連結無法使用 第 5–7 條、§卡控機制「使用者再申請一次」「任一條一次性連結設定成功」、§邊界情況「尚未設定密碼的受邀者從申請頁申請重設」、§已確認決議 Q7、Q13；Scenario「再申請讓先前的連結作廢」「受邀者用重設連結設定成功即完成設定密碼」；clarification D7。

#### Scenario: 再申請讓先前的連結作廢

- **WHEN** 使用者已經申請過一次，又再申請一次，開啟**第一封**信的連結
- **THEN** 檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`，畫面顯示「連結無法使用，請重新申請」
- **AND** 開啟第二封信的連結時檢查回覆 `200`

#### Scenario: 受邀者用重設連結設定成功即完成設定密碼

- **WHEN** 尚未設定密碼的受邀者手上有重設密碼信與設定密碼信，先申請重設（使設定密碼連結作廢）後用重設密碼信的連結設定成功
- **THEN** 以這個 Email 與新密碼送出 `POST /api/v1/sessions` 回覆 `201`
- **AND** 之後開啟設定密碼信的連結，畫面顯示「連結無法使用，請重新申請」

#### Scenario: 兩個分頁同時送出同一條連結

- **WHEN** 兩個請求幾乎同時以同一條可用的連結與各自的合格密碼送出 `POST /api/v1/password-link-redemptions`
- **THEN** 恰好一個回覆 `200`，另一個回覆 `400 ACCOUNT_LINK_UNUSABLE`；帳號的密碼是回覆 `200` 那一次送出的密碼

### Requirement: 開啟時檢查連結不消耗連結

`POST /api/v1/password-link-checks` SHALL 只判斷連結能不能用、不改任何東西：能用時回 `200`、`data` 恰好是 `{"purpose": "reset"}` 或 `{"purpose": "invite"}`；權杖查不到、形狀不對、已過期、已用過、已作廢，或所屬帳號停用或已匿名化時，一律回 `400`、`code` 為 `ACCOUNT_LINK_UNUSABLE`、`message` 為「連結無法使用，請重新申請」，錯誤外層的 `data` 為 `null`、不帶用途。

來源：規格 01-03 §業務流程「用連結設定新密碼」第 1 步、§連結無法使用 第 3、5 條與其下說明、§已確認決議 Q2；`api-contract.md` §createPasswordLinkCheck；clarification D9、D11。

#### Scenario: 檢查可以重複且不消耗連結

- **WHEN** 對同一條可用的重設連結連續送出 3 次檢查，再以它與合格密碼送出設定
- **THEN** 3 次檢查都回覆 `200`、`data` 為 `{"purpose": "reset"}`，設定回覆 `200`

#### Scenario: 檢查失敗不說明原因也不帶用途

- **WHEN** 分別以查不到的權杖、過期的重設連結、已用過的連結、被作廢的受邀者連結送出檢查
- **THEN** 四次都回覆 `400`、`code` 為 `ACCOUNT_LINK_UNUSABLE`、`data` 為 `null`，四個 body 除 `timestamp` 與 `traceId` 外位元組相同，都不含 `reset`、`invite` 或 `purpose`

#### Scenario: 使用當下帳號已停用時連結不能用

- **WHEN** 帳號申請到一條重設連結後被停用，送出檢查與設定
- **THEN** 兩者都回覆 `400 ACCOUNT_LINK_UNUSABLE`，帳號的密碼不變

#### Scenario: 檢查的權杖長度驗證

- **WHEN** 分別送出 body 為 `{}`、`{"token": ""}`、`token` 為 513 字元、`{"token": "x", "purpose": "invite"}` 的檢查
- **THEN** 四次都回覆 `422`、`code` 為 `VALIDATION_FAILED`；`token` 為 512 字元而查不到時回覆 `400 ACCOUNT_LINK_UNUSABLE`

### Requirement: 用連結設定密碼的端點

`POST /api/v1/password-link-redemptions` 收 `token` 與 `password`，連結能用時 SHALL 在同一件事裡使用這條連結、寫入新密碼、作廢這個帳號其餘的連結並讓這個帳號全部登入狀態失效，回 `200`、`data` 恰好是 `{"purpose": "reset"}` 或 `{"purpose": "invite"}`，不發也不清任何 cookie。任何一步失敗 MUST 全部回到原狀。連結不能用時回 `400 ACCOUNT_LINK_UNUSABLE`，密碼、連結與登入狀態都不變。

來源：規格 01-03 §設定新密碼 第 5、15 條、§卡控機制「連結被作廢但沒被用過」、§已確認決議 Q10、Q15；規格 01-05 §這些改動要麼全部生效、要麼全部不生效；`api-contract.md` §createPasswordLinkRedemption；clarification D16。

#### Scenario: 作廢的連結不會顯示成功

- **WHEN** 連結被作廢但從來沒用過，點開它並嘗試設定密碼（畫面開啟後才作廢，或繞過畫面直接送出）
- **THEN** 送出回覆 `400 ACCOUNT_LINK_UNUSABLE`，帳號的密碼沒有改變，畫面顯示連結無法使用的面板、沒有顯示重設成功

#### Scenario: 設定成功的回應

- **WHEN** 以可用的重設連結與 `NewSecret123` 送出設定
- **THEN** 系統回覆 `200`、`data` 為 `{"purpose": "reset"}`，回應沒有 `Set-Cookie`
- **AND** 以這個 Email 與 `NewSecret123` 送出 `POST /api/v1/sessions` 回覆 `201`，以舊密碼送出回覆 `401`

#### Scenario: 改動中途失敗全部回到原狀

- **WHEN** 以可用的連結送出設定，讓登入狀態失效的那一步失敗
- **THEN** 這次設定沒有生效：帳號的密碼仍是舊密碼，這條連結仍可用，帳號原本的登入狀態仍可通行

#### Scenario: 繞過畫面送出不合規的新密碼

- **WHEN** 以可用的連結分別送出 `password` 為 `Ab1cde`（6 字元）、`abcdefg1`（缺大寫）、1025 字元的設定
- **THEN** 三次都回覆 `422`、`code` 為 `VALIDATION_FAILED`、`errors` 含 `field` 為 `"password"` 的錯誤（缺大寫那次 `code` 為 `"password_policy"`）
- **AND** 之後以同一條連結送出檢查仍回覆 `200`

#### Scenario: 不收確認密碼與用途欄位

- **WHEN** 以可用的連結送出 body 為 `{"token": <權杖>, "password": "NewSecret123", "confirmPassword": "NewSecret123"}` 的設定
- **THEN** 系統回覆 `422`、`errors` 含 `field` 為 `"confirmPassword"`、`code` 為 `"extra_forbidden"` 的錯誤，連結仍可用

### Requirement: 用連結設定成功後受邀者的所有裝置重新登入

受邀者用設定密碼連結設定成功時，系統 SHALL 讓這個帳號在每一台裝置的登入狀態失效，包含先前用 Google 登入著的裝置；這些裝置下一次操作被帶回登入頁。

來源：規格 01-03 §設定新密碼 第 15 條、§卡控機制「受邀者設定密碼成功」、§邊界情況「受邀者設定成功時，帳號已在別的裝置用 Google 登入著」、§已確認決議 Q15；Scenario「受邀者設定成功後所有裝置重新登入」。

#### Scenario: 受邀者設定成功後所有裝置重新登入

- **WHEN** 受邀者的帳號已在另一台裝置用 Google 登入著，用設定密碼連結設定成功
- **THEN** 那一台下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`，延續也被拒，畫面被帶回 `/account/login`

### Requirement: 設定密碼頁讀出連結後先檢查

`/account/reset-password` SHALL 從網址 fragment 只讀出 `token`（fragment 的其他值一律不讀）後，立即以取代歷史紀錄的方式把網址換成不帶 fragment 的 `/account/reset-password`，再送 1 次檢查；檢查中顯示貼合表單尺寸的骨架、不顯示副標。網址沒有權杖、值為空或超過 512 字元時不送請求，直接顯示失效面板。重新整理後顯示失效面板。

來源：規格 01-03 §業務流程「用連結設定新密碼」第 1 步、§設定新密碼 第 1 條、§連結無法使用 第 2、3 條、§資料欄位、§已確認決議 Q2；Scenario「連結有效時顯示兩個密碼欄」「連結已經不能用」「連結不能用不分原因」；clarification D11、D20、D21、D24。

#### Scenario: 連結有效時顯示兩個密碼欄

- **WHEN** 使用者點開一個還能用的重設連結，頁面載入
- **THEN** 網址變成不帶 fragment 的 `/account/reset-password`，恰好送出 1 次 `POST /api/v1/password-link-checks`，body 只有 `token`
- **AND** 顯示新密碼、確認密碼兩欄（預設遮住）、新密碼欄下方常駐的「至少 8 個字元，含大寫英文、小寫英文與數字」、「更新密碼」按鈕與表單底部的「返回登入」

#### Scenario: 連結已經不能用

- **WHEN** 使用者點開一個過期、用過或被作廢的連結，頁面載入
- **THEN** 兩個密碼欄沒有出現，畫面顯示說明面板「連結無法使用，請重新申請」與「重新申請」，副標為「連結無效」

#### Scenario: 連結不能用不分原因

- **WHEN** 分別開啟一條已過期與一條已使用的連結
- **THEN** 兩次都顯示「連結無法使用，請重新申請」，畫面**沒有**說是過期還是已使用，兩次畫面完全相同

#### Scenario: 檢查中顯示骨架

- **WHEN** 開啟一條連結，檢查的回應尚未回來
- **THEN** 卡片內是兩個欄位與按鈕的骨架，無障礙名稱為「載入中」，沒有副標、沒有密碼欄

#### Scenario: 網址沒有連結值時不送請求

- **WHEN** 分別開啟 `/account/reset-password`（沒有 fragment）與 fragment 的 `token` 為 513 字元的網址
- **THEN** 兩次都沒有送出 `POST /api/v1/password-link-checks`，直接顯示連結無法使用的面板

#### Scenario: 連結能用時重新整理顯示失效面板

- **WHEN** 開啟一條可用的連結、看到兩個密碼欄後重新整理頁面
- **THEN** 畫面顯示連結無法使用的面板，沒有送出檢查；那條連結仍可用（以原始網址再開一次時檢查回覆 `200`）

#### Scenario: 連結值不出現在網址或儲存空間

- **WHEN** 開啟一條可用的連結，頁面顯示兩個密碼欄
- **THEN** `location.href`、瀏覽器歷史紀錄的目前項目、`localStorage` 與 `sessionStorage` 都不含權杖的值

### Requirement: 開頁檢查沒有回應時可以重試

開頁檢查連不上平台、逾時、回應不是外層或收到 `5xx` 時，設定密碼頁 SHALL 顯示可重試的狀態而不是失效面板：卡片標題與頁籤頁名一律為重設的「重設密碼」／`Reset Password`（重設連結與受邀者連結相同）、副標「連結尚未確認」、錯誤橫幅「平台暫時沒有回應，請稍後再試。」與橫幅內的「重試」。按「重試」以記憶體中同一個權杖再送一次檢查，送出中「重試」停用；結果依同一套規則分流。

來源：規格 01-03 §業務流程「用連結設定新密碼」第 1 步、§申請重設密碼 第 8 條（可以重試）、§已確認決議 Q5；`ui-design.md` UQ-3；規格 01-03 §資料欄位「連結的種類」；clarification Q10（畫面以維護者確認的 artifact 為準，確認前不合併）、D24。

#### Scenario: 檢查沒有回應時顯示重試

- **WHEN** 開啟一條連結，檢查回覆 `503`
- **THEN** 畫面顯示卡片標題「重設密碼」、副標「連結尚未確認」、錯誤橫幅「平台暫時沒有回應，請稍後再試。」與「重試」，沒有顯示「連結無法使用，請重新申請」，也沒有兩個密碼欄

#### Scenario: 重試後連結能用就顯示表單

- **WHEN** 檢查第一次連線失敗、畫面顯示重試狀態後點「重試」，第二次檢查回覆 `200`
- **THEN** 第二次檢查的 body 與第一次相同，送出中「重試」停用且無障礙名稱為「載入中」；回應後顯示兩個密碼欄

#### Scenario: 重試仍沒有回應時留在重試狀態

- **WHEN** 在重試狀態點「重試」，第二次檢查仍連線失敗
- **THEN** 畫面仍是重試狀態，「重試」恢復可按，焦點在錯誤橫幅

#### Scenario: 受邀者連結的重試狀態也用重設標題

- **WHEN** 開啟一條可用的受邀者設定密碼連結，第一次檢查回覆 `503`，點「重試」後第二次檢查回覆 `200`、`data.purpose` 為 `"invite"`
- **THEN** 重試狀態的卡片標題為「重設密碼」、瀏覽器標題為「Label Suite — 重設密碼」；第二次檢查回應後卡片標題與按鈕變成「設定密碼」，瀏覽器標題變成「Label Suite — 設定密碼」

### Requirement: 設定密碼頁的兩欄檢查

按下送出時，設定密碼頁 SHALL 檢查兩欄（都不去空白）：新密碼沒填顯示「請輸入新密碼」，不符組成規則（至少 8 個字元、含大寫英文、小寫英文與數字、不超過 1024 字元）顯示「密碼至少需 8 個字元，含大寫英文、小寫英文與數字」；確認密碼沒填顯示「請輸入確認密碼」，新密碼有填而兩者不同時顯示「密碼不一致」、新密碼欄不因此報錯。有錯誤時 MUST NOT 送出請求，焦點移到第一個有錯誤的欄位；在某欄輸入時只清掉那一欄的錯誤。

來源：規格 01-03 §設定新密碼 第 2–4 條、§卡控機制、§邊界情況「兩個密碼欄都填了但不一致」、§資料欄位、§已確認決議 Q3；規格 01-02 §填寫與送出；Scenario「新密碼沒填」「確認密碼沒填」「兩次密碼不一致」「新密碼不符組成規則」。

#### Scenario: 新密碼沒填

- **WHEN** 新密碼空白、確認密碼已填，點「更新密碼」
- **THEN** 新密碼欄旁顯示「請輸入新密碼」，焦點在新密碼欄，沒有送出 `POST /api/v1/password-link-redemptions`

#### Scenario: 確認密碼沒填

- **WHEN** 新密碼已填 `NewSecret123`、確認密碼空白，點「更新密碼」
- **THEN** 確認密碼欄旁顯示「請輸入確認密碼」，沒有送出請求

#### Scenario: 兩次密碼不一致

- **WHEN** 新密碼填 `NewSecret123`、確認密碼填 `NewSecret124`，點「更新密碼」
- **THEN** 確認密碼欄旁顯示「密碼不一致」，新密碼欄沒有錯誤，沒有送出請求

#### Scenario: 新密碼不符組成規則

- **WHEN** 新密碼只有 6 個字元（`Ab1cde`）、確認密碼相同，點「更新密碼」
- **THEN** 新密碼欄旁顯示「密碼至少需 8 個字元，含大寫英文、小寫英文與數字」，沒有送出請求

#### Scenario: 送出時只帶權杖與新密碼

- **WHEN** 兩欄都填 `NewSecret123`（前後各一個空白），點「更新密碼」
- **THEN** 送出 1 次 `POST /api/v1/password-link-redemptions`，body 恰好有 `token` 與 `password` 兩個欄位，`password` 為 `NewSecret123`（未去空白）

### Requirement: 兩個密碼欄可各自切換顯示

新密碼欄與確認密碼欄 SHALL 預設遮住，各自右側有一個切換鈕；點某一個只有那一欄變成看得見，再點一次變回遮住。切換鈕的無障礙名稱隨狀態改變：新密碼欄「顯示密碼／隱藏密碼」，確認密碼欄「顯示確認密碼／隱藏確認密碼」。

來源：規格 01-03 §設定新密碼 第 8–10 條；Scenario「新密碼可切換顯示」「兩個密碼欄各自獨立切換」；clarification D22。

#### Scenario: 新密碼可切換顯示

- **WHEN** 新密碼欄有內容且遮住，點它的切換顯示按鈕
- **THEN** 新密碼變成看得見，按鈕的無障礙名稱由「顯示密碼」變成「隱藏密碼」

#### Scenario: 兩個密碼欄各自獨立切換

- **WHEN** 兩欄都遮住，只點確認密碼欄的切換顯示按鈕
- **THEN** 只有確認密碼變成看得見、按鈕名稱變成「隱藏確認密碼」，新密碼欄仍然遮住

### Requirement: 重設成功面板

用重設連結設定成功時，設定密碼頁 SHALL 把表單換成成功面板：副標「密碼已更新」，訊息「密碼重設成功，請重新登入。」，其下一行「所有裝置上的登入狀態都已失效，請用新密碼重新登入。」，以及「前往登入」；焦點移到卡片標題。點「前往登入」前往 `/account/login`。

來源：規格 01-03 §設定新密碼 第 5–7 條、§已確認決議 Q4、Q16；Scenario「重設成功顯示成功面板」「成功面板說所有裝置會被登出」「英文介面的所有裝置那一句」。

#### Scenario: 重設成功顯示成功面板

- **WHEN** 重設連結能用，兩欄都通過檢查，點「更新密碼」且設定回覆 `200`、`data.purpose` 為 `"reset"`
- **THEN** 表單消失，顯示「密碼重設成功，請重新登入。」與「前往登入」；點「前往登入」網址變成 `/account/login`

#### Scenario: 成功面板說所有裝置會被登出

- **WHEN** 新密碼設定成功，查看成功面板
- **THEN** 除了「密碼重設成功，請重新登入。」，還看到「所有裝置上的登入狀態都已失效，請用新密碼重新登入。」

#### Scenario: 英文介面的所有裝置那一句

- **WHEN** 介面是英文，新密碼設定成功，查看成功面板
- **THEN** 顯示 `You have been signed out on all devices. Please sign in with your new password.`

### Requirement: 受邀者的設定密碼文案

開頁檢查回覆 `200` 且 `data.purpose` 為 `"invite"` 時，設定密碼頁 SHALL 使用受邀者文案：卡片標題、頁籤頁名與送出鈕「設定密碼」／`Set Password`，副標「設定密碼以啟用你的帳號」／`Set a password to activate your account`；成功面板副標「密碼已設定」／`Password set`、訊息「密碼設定完成，請登入。」／`Your password has been set. Please sign in.` 與「前往登入」，MUST NOT 顯示所有裝置那一句。檢查中、檢查沒有回應與連結無法使用時不分連結種類，標題 MUST 一律為「重設密碼」；fragment 的其他值不影響文案。

來源：規格 01-03 §設定新密碼 第 13、14 條、§資料欄位「連結的種類」、§已確認決議 Q6、Q14、Q15；Scenario「受邀者開啟可用連結看到設定密碼文案」「英文介面的受邀者文案」「受邀者設定成功顯示設定完成」；clarification D24。

#### Scenario: 受邀者開啟可用連結看到設定密碼文案

- **WHEN** 受邀的使用者點開設定密碼信裡還能用的連結，頁面載入，檢查回覆 `200`、`data.purpose` 為 `"invite"`
- **THEN** 標題與按鈕是「設定密碼」，副標是「設定密碼以啟用你的帳號」；檢查請求的 body 只有 `token`

#### Scenario: 英文介面的受邀者文案

- **WHEN** 介面是英文，受邀者點開還能用的設定密碼連結，頁面載入
- **THEN** 標題與按鈕是 `Set Password`，副標是 `Set a password to activate your account`

#### Scenario: 受邀者設定成功顯示設定完成

- **WHEN** 受邀者的兩個密碼欄都通過檢查，點「設定密碼」且設定回覆 `200`、`data.purpose` 為 `"invite"`
- **THEN** 顯示「密碼已設定」、「密碼設定完成，請登入。」與「前往登入」，**沒有**「所有裝置上的登入狀態都已失效，請用新密碼重新登入。」

#### Scenario: 檢查回應前受邀者連結也用重設標題

- **WHEN** 開啟一條可用的受邀者設定密碼連結，檢查的回應尚未回來
- **THEN** 卡片標題為「重設密碼」，瀏覽器標題為「Label Suite — 重設密碼」；檢查回覆 `200`、`data.purpose` 為 `"invite"` 後，卡片標題與按鈕才變成「設定密碼」

#### Scenario: 網址片段的其他值不影響文案

- **WHEN** 開啟 fragment 為 `token=<可用的重設連結權杖>&purpose=invite` 的網址，檢查回覆 `200`、`data.purpose` 為 `"reset"`
- **THEN** 檢查請求的 body 只有 `token`；卡片標題與按鈕分別是「重設密碼」與「更新密碼」，沒有出現「設定密碼」

### Requirement: 失效面板與重新申請

連結不能用時（開頁檢查回 `400 ACCOUNT_LINK_UNUSABLE` 或 `422`、送出時回 `400 ACCOUNT_LINK_UNUSABLE`，或網址沒有可送的連結值），設定密碼頁 SHALL 隱藏兩個密碼欄，顯示「連結無法使用，請重新申請」與「重新申請」；畫面不分連結種類，重設與受邀者的失效面板 MUST 完全相同，卡片標題與頁籤頁名一律為「重設密碼」／`Reset Password`。點「重新申請」前往 `/account/forgot-password`。

來源：規格 01-03 §連結無法使用 第 2–4、8 條、§卡控機制「受邀者的設定密碼連結已經不能用」、§邊界情況「受邀者點開已超過 24 小時的設定密碼連結」、§資料欄位「連結的種類」、§已確認決議 Q2、Q11、Q12；Scenario「從失效面板重新申請」「受邀者的失效連結與重設同一面板」；clarification D24。

#### Scenario: 從失效面板重新申請

- **WHEN** 畫面上顯示連結無法使用，點「重新申請」
- **THEN** 網址變成 `/account/forgot-password`，畫面顯示空白的 Email 欄

#### Scenario: 受邀者的失效連結與重設同一面板

- **WHEN** 受邀者點開已過期的設定密碼連結，頁面載入
- **THEN** 顯示「連結無法使用，請重新申請」與「重新申請」，卡片標題「重設密碼」、瀏覽器標題「Label Suite — 重設密碼」，面板的句子、按鈕、副標與標題和重設的失效面板完全相同；點「重新申請」前往 `/account/forgot-password`

#### Scenario: 送出時連結已失效就換成失效面板

- **WHEN** 開頁檢查回覆 `200` 後連結被作廢，兩欄填妥點「更新密碼」，設定回覆 `400 ACCOUNT_LINK_UNUSABLE`
- **THEN** 表單換成「連結無法使用，請重新申請」面板，沒有顯示成功面板，焦點移到卡片標題

### Requirement: 送出中全頁不可互動

申請頁送出申請、設定密碼頁送出新密碼時，畫面 SHALL 立即顯示進行中的指示（送出鈕以轉圈取代文字、無障礙名稱「載入中」），整頁其餘控制項（欄位、切換鈕、語言切換、品牌連結、「返回登入」）MUST 不可互動；同一次送出只發出一個請求。

來源：規格 01-03 §送出中的狀態 第 1–3 條、§卡控機制「正在送出中」、§邊界情況「送出中點語言切換或『返回登入』」、§已確認決議 Q9；Scenario「送出中全頁不可互動」「送出中重複點擊只送出一次」「送出中點返回登入沒反應」「送出中顯示進行中的指示」。

#### Scenario: 送出中全頁不可互動

- **WHEN** 申請頁的 Email 已填，點送出後在送出中點語言切換
- **THEN** 語言沒有改變，頁面維持原狀

#### Scenario: 送出中重複點擊只送出一次

- **WHEN** 申請頁的 Email 已填，點送出後再連點
- **THEN** 只送出 1 次 `POST /api/v1/password-reset-requests`

#### Scenario: 送出中點返回登入沒反應

- **WHEN** 申請頁的 Email 已填，點送出後在送出中點「返回登入」
- **THEN** 網址仍是 `/account/forgot-password`

#### Scenario: 送出中顯示進行中的指示

- **WHEN** 設定密碼頁兩個密碼欄都已填妥，點送出
- **THEN** 畫面立即出現進行中的指示，送出鈕無障礙名稱為「載入中」，兩欄與兩個切換鈕、語言切換都停用，只送出 1 次 `POST /api/v1/password-link-redemptions`

### Requirement: 送出後平台沒有回應

申請或設定的請求連不上平台、逾時、回應不是外層，或收到 `5xx`、`403 CSRF_FAILED`、預期之外的 `4xx` 時，畫面 SHALL 在卡片上方顯示錯誤橫幅「平台暫時沒有回應，請稍後再試。」，已填的內容全部保留、送出鈕恢復可按，焦點移到橫幅；橫幅與面板 MUST NOT 顯示後端的 `message`。設定時收到 `422` 先重跑前端檢查，前端檢查全部通過時同樣顯示這一條橫幅。

來源：規格 01-03 §申請重設密碼 第 8 條、§邊界情況「送出後平台沒有回應」、§已確認決議 Q5；規格 01-02 §已確認決議 Q18（全站同一句）；Scenario「送出後平台沒有回應」；clarification D12。

#### Scenario: 送出後平台沒有回應

- **WHEN** 設定密碼頁兩個密碼欄都已填妥，點送出後平台沒有回應（連線失敗）
- **THEN** 顯示「平台暫時沒有回應，請稍後再試。」，兩欄已填的內容都還在，送出鈕可以再按

#### Scenario: 申請頁平台沒有回應時保留 Email

- **WHEN** 申請頁送出收到 `503`、`message` 為 `CANARY-backend-message`
- **THEN** 顯示「平台暫時沒有回應，請稍後再試。」，Email 欄保留已填的值，畫面上沒有 `CANARY-backend-message`

#### Scenario: 申請頁收到 422 也當成平台沒有回應

- **WHEN** 申請頁送出收到 `422 VALIDATION_FAILED`
- **THEN** 顯示「平台暫時沒有回應，請稍後再試。」，沒有顯示成功面板，Email 欄保留已填的值

### Requirement: 兩頁的語言切換

點語言切換時，兩頁 SHALL 不重新整理就把卡片標題、副標、欄位標籤、按鈕、成功面板與失效面板的文字、頁籤頁名與圖示控制項的無障礙名稱換成另一種語言；正顯示的欄位錯誤與橫幅先清掉，密碼欄的顯示與遮住維持。語言在兩頁與登入頁之間沿用；第一次來或記住的值不是兩種語言之一時用繁體中文。

來源：規格 01-03 §語言切換 第 1–4 條與其下說明、§設定新密碼 第 11 條、§邊界情況；規格 01-01 §已確認決議 Q5；Scenario「密碼顯示中切換語言」「切換語言整頁即時更新」「失效面板的文字也換語言」「切換語言會清掉欄位錯誤」「切換語言後回到登入頁仍是同一種語言」「第一次來的訪客看到繁體中文」「記住的語言值無效時用繁體中文」。

#### Scenario: 切換語言整頁即時更新

- **WHEN** 目前是繁體中文，在設定密碼頁點語言切換
- **THEN** 標題、副標、欄位標籤、按鈕文字在 1 秒內都變成英文（`Reset Password`、`New Password`、`Confirm New Password`、`Update Password`），頁面沒有重新整理

#### Scenario: 失效面板的文字也換語言

- **WHEN** 畫面上顯示連結無法使用，點語言切換
- **THEN** 面板的說明變成 `This link can no longer be used. Please request a new one.`，按鈕變成 `Request New Link`

#### Scenario: 切換語言會清掉欄位錯誤

- **WHEN** 新密碼欄正顯示「請輸入新密碼」，點語言切換
- **THEN** 錯誤消失

#### Scenario: 密碼顯示中切換語言

- **WHEN** 新密碼正顯示中，點語言切換
- **THEN** 新密碼仍然顯示中，只有切換鈕的無障礙名稱由「隱藏密碼」換成 `Hide password`

#### Scenario: 切換語言後回到登入頁仍是同一種語言

- **WHEN** 使用者在申請頁已切換為英文，點 `Back to Login`
- **THEN** 登入頁也是英文

#### Scenario: 第一次來的訪客看到繁體中文

- **WHEN** 瀏覽器沒有記住過語言，開啟申請頁
- **THEN** 顯示繁體中文，卡片標題為「忘記密碼」

#### Scenario: 記住的語言值無效時用繁體中文

- **WHEN** 瀏覽器記住的語言值是 `fr`，開啟申請頁
- **THEN** 顯示繁體中文，沒有錯誤畫面

### Requirement: 兩頁在三種螢幕寬度都能完整操作

申請頁與設定密碼頁 SHALL 在桌機、平板與手機寬度都看得完整、每個控制項都點得到，沒有重疊、遮擋或左右捲動；成功面板與失效面板的文字換行而不截斷，按鈕不被遮住。

來源：規格 01-03 §不同螢幕寬度的呈現 第 1、2 條；Scenario「桌機能完整操作這兩頁」「平板能完整操作這兩頁」「手機能完整操作這兩頁」。

#### Scenario: 桌機能完整操作這兩頁

- **WHEN** 以 1280×800 的視窗開啟申請頁與設定密碼頁並操作
- **THEN** 每個控制項都在可視範圍內且可點擊，頁面沒有水平捲軸，控制項沒有互相重疊

#### Scenario: 平板能完整操作這兩頁

- **WHEN** 以 768×1024 的視窗開啟申請頁與設定密碼頁並操作
- **THEN** 每個控制項都在可視範圍內且可點擊，頁面沒有水平捲軸，控制項沒有互相重疊

#### Scenario: 手機能完整操作這兩頁

- **WHEN** 以 375×667 的視窗開啟申請頁、設定密碼頁的重設成功面板與英文的失效面板
- **THEN** 每個控制項都可點擊，頁面沒有水平捲軸，面板文字完整顯示不被截斷，「前往登入」與「重新申請」不被遮住

### Requirement: 兩頁與三個端點不揭露帳號資料

兩頁 SHALL 不顯示任何帳號的既有資料（含姓名與 Email）；三個端點的成功回應 `data` MUST 只有上述欄位（申請為 `{}`，檢查與設定恰好只有 `purpose`），MUST NOT 含帳號的任何欄位、密碼雜湊、憑證版本、權杖原文或雜湊、連結與申請紀錄的識別碼、到期時間、是否被擋或寄信成敗。權杖 MUST NOT 出現在任何一般紀錄。

來源：規格 01-03 §資料欄位 其下說明、§卡控機制；規格 06-01 §卡控機制（連結不得出現在畫面）；`api-contract.md` 各端點 §欄位遮蔽；security-agent-rules S4。

#### Scenario: 檢查與設定的回應只有用途

- **WHEN** 以可用的受邀者連結依序送出檢查與設定
- **THEN** 兩個成功回應的 `data` 都恰好是 `{"purpose": "invite"}`，body 序列化後不含帳號的 Email、姓名、`hashedPassword`、`credentialVersion`、`expiresAt`、`id` 或權杖的值

#### Scenario: 設定密碼頁不顯示帳號資料

- **WHEN** 開啟一條屬於「王小明」`wang@example.com` 的可用連結
- **THEN** 頁面文字不含「王小明」與 `wang@example.com`

#### Scenario: 權杖不進一般紀錄

- **WHEN** 有設定寄信服務，以有可用帳號的 Email 申請、再以信中的權杖檢查並設定，同時有一個接在一般紀錄管道上的收集器
- **THEN** 收集器的輸出不含權杖的值，也不含收件者的 Email

### Requirement: 用一次性連結設定密碼不碰任務資料

三個端點與重設密碼信 SHALL 只處理 Email、密碼與連結權杖；回應與信件 MUST NOT 含任何任務、資料集、標記、標準答案或測試集辨識資訊，也 MUST NOT 讀取這些資料。

來源：AGENTS.md Hard Rule 5、6；security-agent-rules；`api-contract.md` 各端點 §測試集答案隔離；clarification 第 9、10 面向。

#### Scenario: 三個回應與重設密碼信只有帳號與連結的欄位

- **WHEN** 走完一次申請、檢查與設定，收集三個成功回應的 `data` 與重設密碼信送進佇列的工作參數
- **THEN** 申請回應 `data` 的鍵集恰為空集合，檢查與設定回應 `data` 的鍵集恰為 `{purpose}`
- **AND** 工作參數的鍵恰為信件識別碼與收件者、主旨、純文字內文、HTML 內文、種類（與 `mail-delivery`「寄信參數只有信件識別碼與內容欄位」相同），種類為 `password_reset`，沒有其他鍵

#### Scenario: 帳號模組不引用任何業務模組

- **WHEN** 加入三個端點與重設密碼信後執行後端分層檢查
- **THEN** 「業務模組之間不得互相 import」通過，帳號模組沒有新增任何引用其他業務模組的豁免

#### Scenario: 三個端點不讀任務資料

- **WHEN** 列出 `openapi.json` 中三個端點的 request 與 response schema
- **THEN** 都沒有任何與任務、資料集、標記或答案有關的欄位

### Requirement: 換 Email 讓還沒用過的一次性連結失效

換 Email 驗證成功時，這個帳號所有還沒用過的一次性連結（重設密碼、設定密碼的連結）SHALL 在同一件事裡全部失效；之後點開它們 MUST 顯示「連結無法使用，請重新申請」。換 Email 沒有成功時這些連結 MUST 維持可用。

來源：規格 01-03 §連結無法使用 第 5 條、§已確認決議 Q2、Q7；規格 01-04 §換 Email 第 6 條、§卡控機制「在這一頁改密碼成功、第一次設密碼成功，或換 Email 成功」、Q33；Scenario 01-04-S87。

#### Scenario: 換 Email 讓沒用過的一次性連結失效

- **WHEN** 使用者申請了重設密碼信還沒用，之後用驗證連結換好 Email，再點開那封重設密碼信的連結
- **THEN** `POST /api/v1/password-link-checks` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，設定密碼頁顯示「連結無法使用，請重新申請」

#### Scenario: 換 Email 沒有成功時重設連結仍可用

- **WHEN** 使用者有一條還沒用的重設連結，點了一條已過期的換 Email 驗證連結（回覆 `400`），再開啟那條重設連結
- **THEN** `POST /api/v1/password-link-checks` 回覆 `200`，`data` 為 `{"purpose": "reset"}`

### Requirement: 用一次性連結設定密碼成功取消待驗證的 Email 變更

用重設連結或受邀者連結設定密碼成功時，系統 SHALL 在同一件事裡取消這個帳號待驗證的 Email 變更；之後點那封換 Email 驗證信的連結 MUST 顯示連結無法使用的面板、Email 沒有換掉。設定失敗時待驗證的變更 MUST 維持可用。

來源：規格 01-03 §設定新密碼 第 16 條、§卡控機制、§邊界情況「重設之前在個人設定送出了新 Email、還沒驗證」；規格 01-04 Q48；Scenario 01-03-S54；`api-contract.md` §createPasswordLinkRedemption（修改行為）。

#### Scenario: 重設密碼取消待驗證的換 Email

- **WHEN** 使用者有一筆待驗證的 Email 變更，之後用重設密碼信的連結設定成功（`POST /api/v1/password-link-redemptions` 回覆 `200`），再點開那封換 Email 驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 設定密碼失敗時待驗證的變更還在

- **WHEN** 使用者有一筆待驗證的 Email 變更，以過期的重設連結送出 `POST /api/v1/password-link-redemptions` 回覆 `400`
- **THEN** 那封換 Email 驗證信的連結點開後照常換成新的 Email

### Requirement: 用連結設定密碼與同一帳號的其他改動依先後生效

`POST /api/v1/password-link-redemptions` SHALL 先取得帳號、確認帳號仍可登入，才用掉連結並寫入新密碼；同一帳號的另一筆改動先完成時，設定 MUST 以那筆改動之後的帳號狀態判斷與寫入，不覆蓋那筆改動。帳號已停用或已刪除時回 `400 ACCOUNT_LINK_UNUSABLE`，連結與密碼都不變。回應與錯誤碼不變。

來源：規格 01-03 §設定新密碼 第 5、15 條、§連結無法使用、§卡控機制「任一條一次性連結設定成功」、Q13、Q15；規格 01-05 §帳號被改動時登入狀態失效、§這些改動要麼全部生效、要麼全部不生效；規格 01-04 Q33（連結 Google 帳號不作廢一次性連結）；issue #1017 §預期調整；維護者決議 10（clarification Q10）；backend-agent-rules B16（新）。

#### Scenario: 用連結設定密碼時先鎖帳號再用掉連結

- **WHEN** 設定請求讀到一條可用的重設連結之後、用掉連結之前，系統管理員停用這個帳號並完成
- **THEN** 設定回覆 `400`，`code` 為 `"ACCOUNT_LINK_UNUSABLE"`，`data` 為 `null`；帳號的密碼仍是舊密碼
- **AND** 記錄這次設定在 SQLite 與 PostgreSQL 上送出的語句時，鎖定這個帳號的語句排在任何寫到一次性連結的語句之前

#### Scenario: 與連結 Google 帳號交錯時不覆蓋憑證版本

- **WHEN** 設定請求讀到一條可用的重設連結之後、用掉連結之前，本人在另一台裝置完成連結 Google 帳號
- **THEN** 設定回覆 `200`，`data` 為 `{"purpose": "reset"}`；帳號的密碼是這次送出的新密碼，Google 連結仍在
- **AND** 帳號的憑證版本是兩件事發生之前的值加二，兩件事之前簽出的登入狀態都不能通行

#### Scenario: 停用帳號與用連結設定密碼同時進行時不會互相等待成死結

- **WHEN** 在 PostgreSQL 上，系統管理員停用一個帳號的交易已經鎖住這個帳號，同時有人以這個帳號的可用連結送出設定
- **THEN** 停用回覆 `200`；設定等停用完成後回覆 `400`，`code` 為 `"ACCOUNT_LINK_UNUSABLE"`
- **AND** 兩個請求都在逾時之內結束，沒有任何一個以資料庫死結的錯誤結束
