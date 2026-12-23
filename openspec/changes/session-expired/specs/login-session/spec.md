# login-session

## MODIFIED Requirements

### Requirement: 登入憑證只放在 cookie

開始或延續一段登入狀態時，系統 SHALL 以 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 三個 cookie 交付憑證，三者都帶 `Secure`、`Path=/`、不帶 `Domain`、`SameSite=Lax`；`__Host-ls_at` 與 `__Host-ls_rt` MUST 帶 `HttpOnly`，`__Host-ls_csrf` MUST NOT 帶 `HttpOnly`。回應 body MUST NOT 含任何 token。`__Host-ls_at` 與 `__Host-ls_csrf` SHALL 留到這段登入狀態的到期時間；`__Host-ls_rt` SHALL 再多留 30 天，讓平台說得出登入狀態已過期。多留的憑證 MUST NOT 延長登入狀態，也 MUST NOT 讓任何需要登入的操作通過；延續因過期或無效被拒絕，或登出時，三個 cookie SHALL 一起清掉。

來源：ADR-004 D1、D3；security-agent-rules S1、S2；規格 01-05 §一次登入是一段登入狀態、§不能通行的登入狀態不說明原因 第 4 條、§邊界情況「剛剛還在操作，卻突然被要求重新登入」；clarification Q10；`api-contract.md` §共用約定。

#### Scenario: 登入回應的 cookie 屬性

- **WHEN** 以正確的 Email 與密碼送出 `POST /api/v1/sessions`
- **THEN** 回應的 `Set-Cookie` 有 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 三個，三者都含 `Secure`、`Path=/`、`SameSite=Lax`，都不含 `Domain`
- **AND** `__Host-ls_at` 與 `__Host-ls_rt` 含 `HttpOnly`，`__Host-ls_csrf` 不含 `HttpOnly`
- **AND** 回應 body 序列化後不含三個 cookie 的任何一個值

#### Scenario: 逾時的人回來時平台說得出已過期

- **WHEN** 使用者登入後 8 天沒有使用平台，瀏覽器照每個 cookie 的 `Max-Age` 丟掉到期的，再送出 `GET /api/v1/current-session`，接著送出延續
- **THEN** 瀏覽器只剩 `__Host-ls_rt`；查詢目前登入狀態回覆 `401 AUTH_REQUIRED`，延續回覆 `401 ACCOUNT_SESSION_EXPIRED` 並清掉三個 cookie

#### Scenario: 多留的時間過了就只剩需要登入

- **WHEN** 使用者登入後 38 天沒有使用平台，瀏覽器照每個 cookie 的 `Max-Age` 丟掉到期的，再送出延續
- **THEN** 瀏覽器一個登入 cookie 都不剩，延續回覆 `401 AUTH_REQUIRED`

#### Scenario: 逾時之後別的帳號登入就蓋掉舊的憑證

- **WHEN** 瀏覽器只剩帳號 A 過期的 `__Host-ls_rt`，帳號 B 在這個瀏覽器登入
- **THEN** 三個 cookie 都是 B 的新值，之後的延續回覆 `201`、`data.user` 是 B

### Requirement: 兩條期限先到先生效

一段登入狀態 SHALL 在兩條限制內有效：從登入起算 90 天的絕對上限，以及連續 7 天沒有使用的閒置限制。延續成功 SHALL 讓閒置那條線往後延，但 MUST NOT 越過絕對上限；任一條到了，下一次操作與延續都被拒絕；因此失效的登入狀態，之後以同一張憑證再延續時 SHALL 仍回 `ACCOUNT_SESSION_EXPIRED`。期限到之前就已失效，或帳號已停用、刪除時，SHALL 回 `ACCOUNT_SESSION_INVALID`。沒有用過的 refresh token 超過它自己的期限時，SHALL 回 `ACCOUNT_SESSION_EXPIRED`，MUST NOT 改變任何登入狀態或憑證；已用過的依「多個分頁同時延續不互相踢掉」與「疑似被盜用時所有裝置一起登出」處理。期限一律在伺服器端判定。

來源：規格 01-05 §登入狀態能撐多久 第 1–5 條、§卡控機制、§已確認決議 Q1、Q2、Q12；Scenario「達到絕對上限就要重新登入」「閒置超過限制就要重新登入」「持續使用會延長閒置那條線」「延長不會越過絕對上限」。

#### Scenario: 達到絕對上限就要重新登入

- **WHEN** 一段登入狀態從登入起算已滿 90 天，即使前一分鐘還延續成功過，使用者送出延續
- **THEN** 系統回覆 `401`，`code` 為 `"ACCOUNT_SESSION_EXPIRED"`，回應清掉三個登入 cookie
- **AND** 畫面回到登入頁，顯示「登入已過期，請重新登入」

#### Scenario: 閒置超過限制就要重新登入

- **WHEN** 一段登入狀態最後一次延續是 7 天又 1 分鐘之前，使用者送出延續
- **THEN** 系統回覆 `401`，`code` 為 `"ACCOUNT_SESSION_EXPIRED"`

#### Scenario: 持續使用會延長閒置那條線

- **WHEN** 使用者在登入後第 1 天到第 10 天每天延續一次，第 10 天送出 `GET /api/v1/current-session`
- **THEN** 系統回覆 `200`，沒有被要求重新登入

#### Scenario: 延長不會越過絕對上限

- **WHEN** 距絕對上限只剩一天，使用者延續成功
- **THEN** 新發出的 `__Host-ls_at` 與 `__Host-ls_csrf` 的到期時間不晚於登入起算滿 90 天的那一刻，`__Host-ls_rt` 不晚於那一刻再加 30 天
- **AND** 滿 90 天之後以新發出的 `__Host-ls_rt` 送出延續，回覆 `401 ACCOUNT_SESSION_EXPIRED`

#### Scenario: 兩個分頁同時發現逾時，兩邊都說已過期

- **WHEN** 登入狀態閒置超過 7 天，同一台的兩個分頁帶著同一張 `__Host-ls_rt` 先後送出延續，後一個在前一個的回應清掉 cookie 之前就已送出
- **THEN** 兩次都回覆 `401 ACCOUNT_SESSION_EXPIRED` 並清掉三個 cookie，兩個分頁的登入頁都顯示「登入已過期，請重新登入」
- **AND** 這段登入狀態仍是失效的，失效時間與第一次延續之後相同，登出時間為空

#### Scenario: 沒用過的憑證超過自己的期限

- **WHEN** 同一段登入狀態有兩張 refresh token，一張發出後超過 7 天都沒有用過，另一張持續延續，以沒用過的那一張送出延續
- **THEN** 系統回覆 `401`，`code` 為 `"ACCOUNT_SESSION_EXPIRED"`，沒有發新憑證
- **AND** 這段登入狀態沒有失效，最後一次使用時間不變，以另一張 refresh token 送出延續仍回覆 `201`

### Requirement: 多個分頁同時延續不互相踢掉

同一張 refresh token 在寬限期內第二次使用時，系統 SHALL 再發一次同一段登入狀態的新憑證；第三次以上 SHALL 回 `409 ACCOUNT_REFRESH_CONFLICT`，不發新憑證、不清 cookie、不撤銷任何登入狀態。畫面遇到 `409` 時 SHALL 短暫等候後以目前的 cookie 重送原請求一次；仍不通就最多再延續一次，成功就再重送一次，還是不行就重新確認登入狀態：已經不能用才帶回登入頁，還能用或平台沒有回應時 MUST NOT 把人帶走，畫面顯示那次操作原本的失敗。確認之前，延續至多 2 次、原請求的重送至多 2 次；確認登入狀態那一次的延續另計。

來源：規格 01-05 §多個分頁同時延續登入狀態 第 1–4 條、§已確認決議 Q13；§邊界情況；Scenario「兩個分頁同時延續不會互相踢掉」「慢的那個分頁自動重試一次」「重試仍失敗就帶回登入頁」「同一次延續用第三次就不給」；Scenario「重試不通時再延續一次就成功」驗的是 01-05 §規格「多個分頁同時延續登入狀態」第 3 條（仍不通就最多再延續一次，成功就再重送一次）的成功分支，規格書 §驗收標準沒有同名的一列；clarification Q11、Q12。

#### Scenario: 兩個分頁同時延續不會互相踢掉

- **WHEN** 同一台的兩個分頁在寬限期內各用同一張 refresh token 送出延續
- **THEN** 兩次都回覆 `201`，兩個回應屬於同一段登入狀態
- **AND** 該帳號其他裝置的登入狀態都還能通行，沒有新增第二段登入狀態

#### Scenario: 同一次延續用第三次就不給

- **WHEN** 同一張 refresh token 在寬限期內已用過兩次，第三次送出延續
- **THEN** 系統回覆 `409`，`code` 為 `"ACCOUNT_REFRESH_CONFLICT"`，回應沒有任何 `Set-Cookie`
- **AND** 該帳號所有裝置的登入狀態都還能通行

#### Scenario: 慢的那個分頁自動重試一次

- **WHEN** 畫面的某個請求收到 `401 AUTH_REQUIRED`，接著延續收到 `409 ACCOUNT_REFRESH_CONFLICT`，等候後以目前 cookie 重送的原請求回覆 `200`
- **THEN** 畫面沒有顯示錯誤，也沒有離開目前的頁面

#### Scenario: 重試仍失敗就帶回登入頁

- **WHEN** 延續收到 `409 ACCOUNT_REFRESH_CONFLICT`，等候後重送的原請求仍回覆 `401 AUTH_REQUIRED`，再延續一次回覆 `401 ACCOUNT_SESSION_INVALID`
- **THEN** 畫面回到 `/account/login`，整個過程中延續請求恰好 2 次、原請求的重送恰好 1 次，沒有第三次延續

#### Scenario: 重試不通時再延續一次就成功

- **WHEN** 延續收到 `409 ACCOUNT_REFRESH_CONFLICT`，等候後重送的原請求仍回覆 `401 AUTH_REQUIRED`，再延續一次回覆 `201`，第二次重送的原請求回覆 `200`
- **THEN** 畫面沒有顯示錯誤，也沒有離開目前的頁面；延續共 2 次、原請求的重送共 2 次

#### Scenario: 兩次延續都衝突而登入狀態已經不能用

- **WHEN** 任務列表的讀取收到 `401 AUTH_REQUIRED`，兩次延續都收到 `409 ACCOUNT_REFRESH_CONFLICT`，重新確認的 `GET /api/v1/current-session` 也通不過
- **THEN** 畫面回到 `/account/login`；這個分頁不知道原因時沒有錯誤橫幅

#### Scenario: 兩次延續都衝突而登入狀態還能用

- **WHEN** 任務列表的讀取收到 `401 AUTH_REQUIRED`，兩次延續都收到 `409 ACCOUNT_REFRESH_CONFLICT`，重新確認的 `GET /api/v1/current-session` 回覆 `200`、是同一個帳號
- **THEN** 畫面留在任務列表，顯示它的讀取失敗與「重試」

### Requirement: 被動登出時顯示對應的一句

延續回 `401 ACCOUNT_SESSION_EXPIRED` 時，畫面 SHALL 回到登入頁並在錯誤橫幅顯示「登入已過期，請重新登入」（英文 `Session expired, please sign in again`）；回 `401 ACCOUNT_SESSION_INVALID` 時顯示「驗證失敗，請重新登入」（英文 `Authentication failed, please sign in`）。不論是頁面的讀取、寫入，還是查詢目前登入狀態的那一次先得知原因，登入頁 SHALL 顯示同一句，而且只顯示一次；先得知的原因優先於之後的 `AUTH_REQUIRED`、延續衝突與平台沒有回應。延續回 `401 AUTH_REQUIRED`，而且這個分頁不知道原因時，回到登入頁、MUST NOT 顯示任何錯誤橫幅。使用者自己登出時（包含登出還沒完成時）MUST NOT 顯示這兩句；重新登入或換成別的帳號之後，前一段的原因 MUST NOT 再出現。原因只留在這個分頁的記憶體，不通知其他分頁，MUST NOT 寫進網址、瀏覽器儲存空間或紀錄。兩句 MUST NOT 帶出任何帳號或裝置資訊，也不放在網址裡。

來源：規格 01-05 §不能通行的登入狀態不說明原因 第 4 條、§已確認決議 Q4、Q19；§邊界情況；clarification Q1、Q2、Q3、P2、P3；Scenario「英文介面的登入已過期顯示英文那句」「英文介面的驗證失敗顯示英文那句」。

#### Scenario: 登入已過期顯示中文那句

- **WHEN** 介面語言為繁體中文，畫面的請求收到 `401 AUTH_REQUIRED`，接著延續收到 `401 ACCOUNT_SESSION_EXPIRED`
- **THEN** 畫面回到 `/account/login`，錯誤橫幅顯示「登入已過期，請重新登入」，網址沒有 query string

#### Scenario: 英文介面的登入已過期顯示英文那句

- **WHEN** 介面語言為英文，登入狀態因為絕對上限到了而結束，使用者回到登入頁
- **THEN** 錯誤橫幅顯示 `Session expired, please sign in again`

#### Scenario: 英文介面的驗證失敗顯示英文那句

- **WHEN** 介面語言為英文，延續收到 `401 ACCOUNT_SESSION_INVALID`，使用者回到登入頁
- **THEN** 錯誤橫幅顯示 `Authentication failed, please sign in`

#### Scenario: 沒有登入狀態時回到登入頁不顯示橫幅

- **WHEN** 畫面的請求收到 `401 AUTH_REQUIRED`，接著延續也收到 `401 AUTH_REQUIRED`，而且這個分頁先前沒有得知登入狀態結束的原因
- **THEN** 畫面回到 `/account/login`，登入頁沒有錯誤橫幅

#### Scenario: 重新整理後不再顯示被動登出那句

- **WHEN** 登入頁正顯示「驗證失敗，請重新登入」，使用者重新整理頁面
- **THEN** 登入頁沒有錯誤橫幅

#### Scenario: 頁面的請求先得知原因時登入頁仍有說明

- **WHEN** 任務列表已載入，使用者搜尋，讀取的延續收到 `401 ACCOUNT_SESSION_EXPIRED`，之後查詢目前登入狀態與它的延續都只收到 `401 AUTH_REQUIRED`
- **THEN** 畫面回到 `/account/login`，錯誤橫幅顯示「登入已過期，請重新登入」

#### Scenario: 已知原因時平台沒有回應也顯示那一句

- **WHEN** 頁面的延續收到 `401 ACCOUNT_SESSION_INVALID`，之後查詢目前登入狀態回覆 `503`
- **THEN** 畫面回到 `/account/login`，錯誤橫幅顯示「驗證失敗，請重新登入」，不是「平台暫時沒有回應，請稍後再試。」

#### Scenario: 登出還沒完成時別的請求被拒絕

- **WHEN** 使用者點「登出」，回應還沒回來，頁面的讀取或查詢目前登入狀態的延續收到 `401 ACCOUNT_SESSION_INVALID`
- **THEN** 畫面回到 `/account/login`，登入頁沒有錯誤橫幅

#### Scenario: 重新登入再登出後不出現前一次的原因

- **WHEN** 登入頁顯示過「登入已過期，請重新登入」，使用者以同一個或另一個帳號登入，再點「登出」
- **THEN** 登入頁沒有錯誤橫幅

#### Scenario: 另一個分頁不知道原因

- **WHEN** 分頁甲的延續收到 `401 ACCOUNT_SESSION_EXPIRED` 並清掉 cookie，之後分頁乙做下一次操作
- **THEN** 分頁甲的登入頁顯示「登入已過期，請重新登入」；分頁乙回到登入頁，沒有錯誤橫幅

#### Scenario: 原因不留在瀏覽器裡

- **WHEN** 登入頁正顯示「驗證失敗，請重新登入」
- **THEN** 網址、`history.state`、`localStorage` 與 `sessionStorage` 都沒有這個原因或它的錯誤碼
