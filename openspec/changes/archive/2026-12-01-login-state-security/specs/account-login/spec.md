## ADDED Requirements

### Requirement: 被擋住時錯誤橫幅顯示鎖定句

登入請求回覆 `429`、`code` 為 `ACCOUNT_LOGIN_LOCKED` 時，登入頁 SHALL 依錯誤碼在既有的錯誤橫幅顯示鎖定句（中文「登入嘗試次數過多，請 30 分鐘後再試」、英文 `Too many sign-in attempts. Try again in 30 minutes.`），不論 Email 有沒有註冊都相同；MUST NOT 顯示回應的 `message`、剩餘時間或次數；兩欄內容保留。

來源：規格 01-01 §用 Email 與密碼登入 第 15 條、§卡控機制、§邊界情況、§已確認決議 Q17；Scenario「連續失敗十次被擋住」「英文介面被擋住顯示英文那句」「沒有註冊的 Email 被擋住也是同一句」；`ui-design.md` §狀態與觸發；api-agent-rules A7。

#### Scenario: 連續失敗十次被擋住

- **WHEN** 介面語言為繁體中文，同一個人連續十次填錯密碼後第十一次送出，登入請求回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`
- **THEN** 錯誤橫幅顯示「登入嘗試次數過多，請 30 分鐘後再試」，停在登入頁
- **AND** 畫面上沒有「帳號或密碼錯誤，請再試一次」、沒有「平台暫時沒有回應，請稍後再試。」；除了鎖定句本身的「30」之外，橫幅與登入卡片上沒有上限次數 `10`、已嘗試次數、鎖定秒數 `1800`、剩餘秒數或剩餘分鐘數、解鎖時刻，也沒有任何表示該 Email 是否已註冊的文字
- **AND** Email 欄與密碼欄的內容都還在，「登入」按鈕與「使用 Google 帳號繼續」都可點

#### Scenario: 英文介面被擋住顯示英文那句

- **WHEN** 介面語言為英文，同一個人連續十次填錯密碼後第十一次送出，登入請求回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`
- **THEN** 錯誤橫幅顯示 `Too many sign-in attempts. Try again in 30 minutes.`

#### Scenario: 沒有註冊的 Email 被擋住也是同一句

- **WHEN** 有人用一個沒有註冊的 Email 連續失敗十次後第十一次送出，登入請求回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`
- **THEN** 錯誤橫幅顯示「登入嘗試次數過多，請 30 分鐘後再試」，與已註冊的 Email 被擋住時顯示的文字一字不差

#### Scenario: 鎖定句依錯誤碼而非回應訊息挑選

- **WHEN** 登入請求回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`，`message` 為任意其他文字
- **THEN** 錯誤橫幅顯示的是介面語言的鎖定句，不是回應的 `message`

#### Scenario: 其他 429 不顯示鎖定句

- **WHEN** 登入請求回覆 `429`，`code` 不是 `"ACCOUNT_LOGIN_LOCKED"`
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，不顯示鎖定句

#### Scenario: 改在任一欄輸入就收起鎖定句

- **WHEN** 畫面剛顯示「登入嘗試次數過多，請 30 分鐘後再試」，使用者在 Email 欄輸入文字
- **THEN** 鎖定句消失

## MODIFIED Requirements

### Requirement: 登入失敗一律同一句且不設憑證

未被擋住時，帳號不存在、密碼不符、帳號停用、帳號已匿名化、帳號沒有本地密碼，或 Email 正規化後超過 254 字時，系統 SHALL 一律回 `401`、`code` 為 `ACCOUNT_INVALID_CREDENTIALS`、`message` 為同一句，`data` 與 `errors` 為 `null`，不設定任何登入憑證的 cookie；回應 MUST NOT 透露是哪一種原因。被擋住期間這些情況改回 `429 ACCOUNT_LOGIN_LOCKED`，見 `login-lockout`。

來源：規格 01-01 §用 Email 與密碼登入 第 12、15 條、§卡控機制、§已確認決議 Q1、Q2、Q17；規格 01-05 §沒有本地密碼的帳號 第 2 條、§Email 的識別規則 第 4 條、§登入與申請的嘗試次數 第 5 條；Scenario「帳號或密碼不對」「停用的帳號無法登入」「沒有本地密碼的人只能用 Google」「正規化後超過上限就拒絕」。

#### Scenario: 帳號或密碼不對

- **WHEN** 使用者以不存在的 Email 登入一次、以存在帳號的錯誤密碼登入一次
- **THEN** 兩次都回覆 `401`、`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，兩次的 `message` 完全相同
- **AND** 畫面卡片上方顯示「帳號或密碼錯誤，請再試一次」，停在登入頁

#### Scenario: 停用的帳號無法登入

- **WHEN** 帳號存在、密碼正確，但帳號是停用中的，使用者送出登入
- **THEN** 回覆與「帳號或密碼不對」相同：`401`、`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`、同一句 `message`
- **AND** 回應沒有 `Set-Cookie` 設定 `__Host-ls_at`、`__Host-ls_rt` 或 `__Host-ls_csrf`

#### Scenario: 已匿名化的帳號無法登入

- **WHEN** 帳號已匿名化，使用者以它原本的 Email 與密碼送出登入
- **THEN** 回覆與「帳號或密碼不對」相同

#### Scenario: 沒有本地密碼的人只能用 Google

- **WHEN** 帳號已連結 Google、沒有本地密碼，使用者以它的 Email 與任意密碼送出登入
- **THEN** 回覆與「帳號或密碼不對」相同，沒有任何文字說明這個帳號只能用 Google

#### Scenario: 正規化後超過上限就拒絕

- **WHEN** 使用者送出的 Email 正規化後為 255 字元（未超過請求欄位的 320 字元上限）
- **THEN** 系統回覆 `401`、`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，不是 `422`

#### Scenario: 失敗回應不帶帳號資訊

- **WHEN** 以停用帳號的 Email 送出登入，取得回應 body
- **THEN** body 的頂層欄位恰好是 `success`、`code`、`message`、`data`、`timestamp`、`traceId`、`errors`，`data` 與 `errors` 為 `null`
- **AND** 序列化後的 body 不含該帳號的 Email、名稱或識別碼

#### Scenario: 被擋住期間不回帳號或密碼錯誤

- **WHEN** 同一個人連續十次登入失敗、正被擋住，以同一個 Email（不論是否註冊）從同一個來源位址再送出一次錯誤密碼
- **THEN** 回覆是 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`，不是 `401 ACCOUNT_INVALID_CREDENTIALS`
