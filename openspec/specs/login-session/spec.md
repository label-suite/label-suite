# login-session Specification

## Purpose

定義一段登入狀態從開始到結束的可觀察行為：登入憑證只放在 httpOnly cookie、90 天絕對上限與 7 天閒置兩條期限、延續（含多分頁同時延續與疑似盜用）、被動登出時顯示的兩句，以及只結束這一台的登出。

## Requirements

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

### Requirement: 每次登入是一段獨立的登入狀態

每次登入成功 SHALL 開始一段新的登入狀態，記下開始時間；同一帳號在兩台裝置登入就是兩段，一段失效不影響另一段。

來源：規格 01-05 §一次登入是一段登入狀態 第 1–3 條；Scenario「兩段登入狀態互不相干」。

#### Scenario: 兩段登入狀態互不相干

- **WHEN** 同一帳號在裝置 A 與裝置 B 各自登入，之後 A 從這一台登出
- **THEN** 兩段登入狀態各有自己的開始時間
- **AND** B 送出 `GET /api/v1/current-session` 仍回覆 `200`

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

### Requirement: 延續登入狀態

持有有效 `__Host-ls_rt` 的呼叫端 SHALL 能以 `POST /api/v1/session-refreshes`、body `{}` 延續同一段登入狀態：成功回 `201`、`Location: /api/v1/current-session`，重設三個 cookie（新的 refresh token），`data` 欄位同登入，頭像取自目前本人資料。請求沒有 refresh cookie 時 SHALL 回 `401 AUTH_REQUIRED`（沒有登入狀態可延續，不是被動登出）；帳號停用或已匿名化時 MUST 拒絕且不發新憑證。

來源：01-04「上傳頭像後側欄立刻更新」，規格 01-05 §延續登入狀態與疑似被盜用、§帳號被停用或重新啟用 第 2 條；ADR-004 D1；`api-contract.md` §createSessionRefresh。

#### Scenario: 延續成功

- **WHEN** 使用者的 access token 已過期、refresh token 仍有效，送出 `POST /api/v1/session-refreshes`，body 為 `{}`
- **THEN** 系統回覆 `201`，`data.user` 恰好含 `id`、`name`、`email`、`role`、`avatarUrl` 五欄，最後一欄為目前版本，沒有自訂圖時為 null
- **AND** 回應設定的 `__Host-ls_rt` 與請求帶來的不同，之後以新 cookie 送出 `GET /api/v1/current-session` 回覆 `200`

#### Scenario: 停用的帳號不能延續

- **WHEN** 帳號在登入後被停用，它的 refresh token 尚未用過，送出延續
- **THEN** 系統回覆 `401`，`code` 為 `"ACCOUNT_SESSION_INVALID"`，回應清掉三個登入 cookie，沒有發新憑證

#### Scenario: 延續的 body 只收空物件

- **WHEN** 送出延續，body 為 `{"sid": "x"}`
- **THEN** 系統回覆 `422`，`code` 為 `"VALIDATION_FAILED"`

#### Scenario: 沒有 refresh cookie 時延續回 AUTH_REQUIRED

- **WHEN** 沒有任何 cookie 的呼叫端送出 `POST /api/v1/session-refreshes`，body 為 `{}`
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，不是 `ACCOUNT_SESSION_EXPIRED` 或 `ACCOUNT_SESSION_INVALID`

#### Scenario: 延續登入狀態失敗不計次

- **WHEN** 同一個呼叫端以同一張已失效的 refresh token 連續送出 20 次延續
- **THEN** 20 次都回覆 `401 ACCOUNT_SESSION_INVALID`，沒有任何一次回覆 `429` 或其他鎖定的碼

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

### Requirement: 疑似被盜用時所有裝置一起登出

同一張 refresh token 在寬限期外又被使用時，系統 SHALL 讓該帳號所有登入狀態失效並回 `401 ACCOUNT_SESSION_INVALID`。因登出或安全撤銷而失效的登入狀態 MUST NOT 有寬限資格，再次使用只會被拒，不觸發全部登出。

來源：規格 01-05 §疑似被盜用時所有裝置一起登出 第 1–4 條；§卡控機制；Scenario「疑似被盜用時所有裝置一起登出」「安全撤銷的登入狀態沒有寬限資格」。

#### Scenario: 疑似被盜用時所有裝置一起登出

- **WHEN** 帳號在裝置 A、B 都登入著，A 的某一張 refresh token 已在寬限期外被用過，有人再用它送出延續
- **THEN** 系統回覆 `401`，`code` 為 `"ACCOUNT_SESSION_INVALID"`
- **AND** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`，延續也都被拒

#### Scenario: 安全撤銷的登入狀態沒有寬限資格

- **WHEN** 裝置 A 從這一台登出後，立刻（寬限期內）以登出前的 refresh token 送出延續，同帳號的裝置 B 仍登入著
- **THEN** 系統回覆 `401 ACCOUNT_SESSION_INVALID`
- **AND** B 送出 `GET /api/v1/current-session` 仍回覆 `200`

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

### Requirement: 從這一台登出

`DELETE /api/v1/current-session` SHALL 一律回 `204`、沒有 body，並清掉三個登入 cookie。refresh cookie 可驗證且登入狀態有效時，該段登入狀態失效並記下登出時間；cookie 不在、查不到或已失效時什麼都不寫、不記登出，回應完全相同。其他裝置 MUST 不受影響。登入後外殼側欄的登出控制項呼叫它，不論結果都回到登入頁。

來源：規格 01-05 §從這一台登出 第 1–4 條、§登出紀錄只記真正的登出 第 1、4 條；§卡控機制；Scenario「從這一台登出只影響這一台」「登出不影響其他裝置」「登入狀態已經不能驗證時登出」；Issue #719 落點確認；規格 07-01 §登出；clarification Q2。

#### Scenario: 從這一台登出只影響這一台

- **WHEN** 同一帳號在 A、B 都登入著，A 在側欄點「登出」
- **THEN** 登出請求回覆 `204`、沒有 body，回應清掉三個登入 cookie，畫面以取代歷史紀錄的方式回到 `/account/login`
- **AND** A 這段登入狀態記有登出時間，以 A 原本的 cookie 送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`

#### Scenario: 登出不影響其他裝置

- **WHEN** 上一個 Scenario 中 A 登出成功之後，B 送出 `GET /api/v1/current-session`
- **THEN** 系統回覆 `200`

#### Scenario: 登入狀態已經不能驗證時登出

- **WHEN** 呼叫端沒有任何登入 cookie，送出 `DELETE /api/v1/current-session`
- **THEN** 系統回覆 `204`、沒有 body，與可驗證時的回應狀態與標頭相同
- **AND** 沒有任何登入狀態被記上登出時間

#### Scenario: 登出失敗時畫面仍回到登入頁

- **WHEN** 使用者在側欄點「登出」，登出請求沒有收到回應
- **THEN** 畫面仍回到 `/account/login`

### Requirement: 只有真正的登出才記成登出

只有可驗證的明確登出 SHALL 記下登出時間；自然到期、安全撤銷（疑似被盜用、Google 自動連結、用一次性連結設定密碼成功、在個人設定改密碼或補設密碼讓其他裝置失效、在個人設定連結 Google 帳號或更換連結的 Google 帳號、換 Email 驗證成功）與被同一台新註冊的帳號取代，都讓登入狀態失效，但 MUST NOT 記成登出。

來源：規格 01-05 §登出紀錄只記真正的登出 第 1–3 條、§四種改動讓所有裝置重新登入 第 4 條（連結 Google 帳號那一列含更換）；Scenario「登入狀態自然到期不記成登出」「安全撤銷不記成登出」；規格 01-02 §已確認決議 Q15；self-register clarification D11；規格 01-05 §已確認決議 Q9、Q24；reset-password clarification D16；規格 01-05 §帳號被改動時登入狀態失效；profile-settings `system-design.md` §關鍵情境「改密碼成功只踢掉其他裝置」「連結 Google 帳號後所有裝置重新登入」；規格 01-04 §換 Email 第 8 條、§連結 Google 帳號 第 13 條。

#### Scenario: 登入狀態自然到期不記成登出

- **WHEN** 一段登入狀態因為超過閒置限制，在延續時被判定失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空

#### Scenario: 安全撤銷不記成登出

- **WHEN** 一段登入狀態因為疑似被盜用而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空

#### Scenario: 被新註冊的帳號取代不記成登出

- **WHEN** 一段登入狀態因為同一台以驗證連結建立了新帳號而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空

#### Scenario: 用連結設定密碼撤銷的登入狀態不記成登出

- **WHEN** 一段登入狀態因為這個帳號用重設連結或設定密碼連結設定密碼成功而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空

#### Scenario: 在個人設定改密碼撤銷的登入狀態不記成登出

- **WHEN** 一段登入狀態因為同一帳號在另一台裝置從個人設定改密碼成功而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空；改密碼的那一段登入狀態沒有被標成失效

#### Scenario: 連結 Google 撤銷的登入狀態不記成登出

- **WHEN** 這個帳號的每一段登入狀態因為從個人設定連結 Google 帳號成功而失效
- **THEN** 每一段都被標成已失效，登出時間都為空

#### Scenario: 更換 Google 帳號撤銷的登入狀態不記成登出

- **WHEN** 這個帳號的每一段登入狀態因為從個人設定更換連結的 Google 帳號成功而失效
- **THEN** 每一段都被標成已失效，登出時間都為空

#### Scenario: 換 Email 撤銷的登入狀態不記成登出

- **WHEN** 這個帳號的每一段登入狀態因為換 Email 驗證成功而失效
- **THEN** 每一段都被標成已失效，登出時間都為空

### Requirement: 沒有登出別人裝置的操作

系統 MUST NOT 提供任何讓某個帳號結束另一個帳號某一段登入狀態的操作，也不提供列出某帳號各裝置登入狀態的操作。

來源：規格 01-05 §從這一台登出、§卡控機制「想登出別人的某一台裝置」、§已確認決議 Q5；Scenario「沒有登出別人裝置的操作」。

#### Scenario: 沒有登出別人裝置的操作

- **WHEN** 列出介面描述檔 `openapi.json` 中的所有操作
- **THEN** 沒有任何操作的 path 或 body 接受另一個帳號的識別碼或登入狀態的識別碼來結束或列出登入狀態

### Requirement: 用驗證連結建立帳號時開始的登入狀態與登入相同

`POST /api/v1/registration-verifications` 成功時開始的登入狀態 SHALL 與登入開始的登入狀態相同：三個 cookie 的名稱與屬性相同、記下開始時間、適用同樣的 90 天絕對上限與 7 天閒置限制，之後可照常延續與從這一台登出。回應 body MUST NOT 含任何 token。

來源：規格 01-02 §註冊成功 第 2 條、§已確認決議 Q2；規格 01-05 §一次登入是一段登入狀態；ADR-004 D1、D3；security-agent-rules S1、S2；`api-contract.md` §createRegistrationVerification Response。

#### Scenario: 驗證成功回應的 cookie 屬性

- **WHEN** 以可用的驗證連結權杖送出 `POST /api/v1/registration-verifications`
- **THEN** 回應的 `Set-Cookie` 有 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 三個，屬性與 `POST /api/v1/sessions` 成功時相同
- **AND** 回應 body 序列化後不含三個 cookie 的任何一個值

#### Scenario: 驗證開始的登入狀態可以延續與登出

- **WHEN** 以驗證成功拿到的 cookie 依序送出 `POST /api/v1/session-refreshes`（body `{}`）與 `DELETE /api/v1/current-session`
- **THEN** 延續回覆 `201`，登出回覆 `204`，這段登入狀態記有登出時間

### Requirement: 新註冊的帳號取代這一台原本的登入狀態

已登入的人在同一台以可用的驗證連結建立帳號時，系統 SHALL 讓這一台原本那段登入狀態失效，回應的三個 cookie 蓋掉舊的；同一帳號在其他裝置的登入狀態 MUST 不受影響。驗證失敗時這一台原本的登入狀態與 cookie MUST 不變。

來源：規格 01-02 §註冊成功 第 6 條、§已確認決議 Q15；規格 01-05 §登出紀錄只記真正的登出；clarification D11；`system-design.md` §點連結：步驟與交易 第 6 步。

#### Scenario: 原本的登入狀態被取代

- **WHEN** 帳號 A 在裝置 X 與裝置 Y 都登入著，裝置 X 帶著 A 的 cookie 以可用的驗證連結建立帳號 B
- **THEN** 驗證回覆 `201`，以 A 在裝置 X 原本的 cookie 送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`
- **AND** 裝置 Y 送出 `GET /api/v1/current-session` 仍回覆 `200`，`data.user` 是 A

#### Scenario: 驗證失敗時原本的登入狀態不變

- **WHEN** 帳號 A 在裝置 X 登入著，裝置 X 以已作廢的權杖送出驗證
- **THEN** 驗證回覆 `400 ACCOUNT_LINK_UNUSABLE`、沒有 `Set-Cookie`，以 A 原本的 cookie 送出 `GET /api/v1/current-session` 仍回覆 `200`

### Requirement: 用一次性連結設定密碼成功後所有裝置重新登入

重設的人或受邀者用一次性連結設定密碼成功時，系統 SHALL 讓這個帳號在每一台裝置的登入狀態都失效（含送出設定的這一台）：每一台的 access token 從下一個請求起不能通行，refresh token 不能延續。這次失效與密碼寫入在同一件事裡完成，MUST NOT 記成登出；設定的回應 MUST NOT 發出或清除任何 cookie。

來源：規格 01-05 §四種改動讓所有裝置重新登入（「密碼重設成功」與「受邀者用設定密碼連結設定密碼成功」兩列）、§業務流程「安全事件撤銷」A1、E1、§已確認決議 Q9；Scenario「密碼重設成功後所有裝置重新登入」「受邀者設定密碼成功後所有裝置重新登入」；規格 01-03 §已確認決議 Q4、Q15；reset-password clarification D8、D16。

#### Scenario: 密碼重設成功後所有裝置重新登入

- **WHEN** 帳號在裝置 A、B 兩台都登入著，使用者以重設連結設定密碼成功
- **THEN** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`，各自以 refresh token 送出延續也都被拒，兩台都被帶回 `/account/login`

#### Scenario: 受邀者設定密碼成功後所有裝置重新登入

- **WHEN** 受邀者的帳號已在另一台裝置用 Google 登入著，受邀者用設定密碼連結設定密碼成功
- **THEN** 那一台下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`，延續被拒，畫面被帶回 `/account/login`

#### Scenario: 設定成功的回應不碰 cookie

- **WHEN** 帶著同一個帳號有效登入 cookie 的呼叫端繞過畫面，以這個帳號的可用連結送出 `POST /api/v1/password-link-redemptions`
- **THEN** 回覆 `200`，回應沒有 `Set-Cookie`；同一組 cookie 下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`

#### Scenario: 連結不能用時登入狀態不變

- **WHEN** 帳號在裝置 A 登入著，有人以這個帳號已作廢的連結送出設定
- **THEN** 回覆 `400 ACCOUNT_LINK_UNUSABLE`，A 送出 `GET /api/v1/current-session` 仍回覆 `200`

### Requirement: 改密碼只讓其他裝置的登入狀態失效

已登入者在個人設定改密碼或補設密碼成功時，系統 SHALL 讓同一帳號**其他**裝置的登入狀態全部失效：它們的 access token 從下一個請求起不能通行，refresh token 不能延續。送出的這一段登入狀態 MUST 維持有效，手上的 cookie 照常可用、不必重新登入。

來源：規格 01-05 §帳號被改動時登入狀態失效（改密碼只踢掉其他裝置）、§業務流程「安全事件撤銷」主流程、§已確認決議 Q9；Scenario「改密碼保留目前這一台」（01-05-S13）、「改密碼後其他裝置不能延續」（01-05-S14）；規格 01-04 §密碼設定 第 6 條、§已確認決議 Q2、Q13。

#### Scenario: 改密碼保留目前這一台

- **WHEN** 同一帳號在 A、B 兩台都登入著，在 A 以 `PUT /api/v1/current-password` 改密碼成功（回覆 `204`）
- **THEN** A 以原本的 cookie 送出 `GET /api/v1/current-session` 回覆 `200`，之後以 A 的 refresh token 送出 `POST /api/v1/session-refreshes` 回覆 `201`
- **AND** B 下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`

#### Scenario: 改密碼後其他裝置不能延續

- **WHEN** 承上，B 的登入狀態已失效，B 以自己的 refresh token 送出 `POST /api/v1/session-refreshes`
- **THEN** 系統回覆 `401`，`code` 為 `"ACCOUNT_SESSION_INVALID"`
- **AND** B 的畫面回到 `/account/login`

#### Scenario: 補設密碼同樣保留目前這一台

- **WHEN** 沒有本地密碼的帳號在 A、B 兩台都以 Google 登入著，在 A 補設密碼成功
- **THEN** A 下一次送出 `GET /api/v1/current-session` 回覆 `200`，B 回覆 `401 AUTH_REQUIRED`

### Requirement: 連結 Google 後所有裝置重新登入

已登入者在個人設定連結 Google 帳號成功，或把連結的 Google 帳號更換成另一個成功時，系統 SHALL 讓這個帳號每一台裝置的登入狀態都失效，含送出的這一台；之後每一台都要重新登入。只有第一次連結清掉本地密碼；更換 MUST NOT 清本地密碼，重新登入時仍可用 Email 與原本的密碼。

來源：規格 01-05 §四種改動讓所有裝置重新登入（連結 Google 帳號，含更換）、§沒有本地密碼的帳號 第 4、5 條、§業務流程「安全事件撤銷」A1、§邊界情況「更換連結的 Google 帳號之後想用密碼登入」、§已確認決議 Q7、Q9、Q24；Scenario「連結 Google 後所有裝置重新登入」（01-05-S19）、「更換 Google 帳號後仍能用密碼登入」（01-05-S57）；規格 01-04 §連結 Google 帳號 第 3、13 條、§已確認決議 Q29、Q53。

#### Scenario: 連結 Google 後所有裝置重新登入

- **WHEN** 帳號在 A、B 兩台都登入著，在 A 從個人設定成功連結 Google 帳號（`POST /api/v1/google-links` 回覆 `204`）
- **THEN** A 以連結前的 cookie、B 以自己的 cookie 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`，兩台以自己的 refresh token 延續都回覆 `401`
- **AND** A 的畫面前往 `/account/login` 且沒有錯誤橫幅；B 的畫面在下一次操作後回到 `/account/login`

#### Scenario: 更換 Google 帳號後仍能用密碼登入

- **WHEN** 帳號有本地密碼、已連結 Google 帳號，在 A、B 兩台都登入著，在 A 從個人設定把連結更換成另一個 Google 帳號成功（`POST /api/v1/google-link-changes` 回覆 `204`）
- **THEN** A 以更換前的 cookie、B 以自己的 cookie 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`，兩台以自己的 refresh token 延續都回覆 `401`
- **AND** 以這個帳號的 Email 與原本的密碼送出 `POST /api/v1/sessions` 回覆 `201`

### Requirement: 改密碼的各項後果全部生效或全部不生效

改密碼或補設密碼時，換密碼、讓還沒用過的一次性連結失效、讓其他裝置的登入狀態失效三件事 SHALL 一起生效；過程中任何一步失敗時 MUST 全部回到原狀：密碼沒換、一次性連結仍可用、沒有任何一台裝置被踢掉，失敗以 `500 INTERNAL_ERROR` 回覆。連結 Google 的連結寫入、清掉本地密碼與所有登入狀態失效同樣一起生效或一起不生效；更換 Google 帳號的連結改寫、取消待驗證的 Email 變更、所有登入狀態失效與稽核紀錄也一樣。更換成功後的通知信不屬於這件事：寄不出去時更換 MUST 照樣生效。

來源：規格 01-05 §帳號被改動時登入狀態失效（這些改動要麼全部生效、要麼全部不生效 第 4 條）、§業務流程「安全事件撤銷」E1、§卡控機制「安全事件的任何一步失敗」；Scenario「改動中途失敗就全部回到原狀」（01-05-S21）；規格 01-04 §已確認決議 Q33、Q59；`system-design.md` §交易邊界與 session 生命週期。

#### Scenario: 改動中途失敗就全部回到原狀

- **WHEN** 使用者在 A、B 兩台都登入著，申請了重設密碼信還沒用，在 A 送出改密碼，讓其他裝置失效的那一步失敗
- **THEN** 改密碼以失敗結束，以舊密碼登入回覆 `201`、以新密碼登入回覆 `401 ACCOUNT_INVALID_CREDENTIALS`
- **AND** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `200`，那封重設密碼信的連結開頁檢查回覆 `200`

#### Scenario: 連結 Google 失敗時兩個帳號都不變

- **WHEN** 帳號在 A、B 兩台都登入著，在 A 連結 Google 時那個 Google 帳號已連到另一個帳號
- **THEN** 這個帳號的本地密碼仍可登入、仍未連結 Google，A 與 B 都仍可通行；另一個帳號的 Google 連結不變

#### Scenario: 更換 Google 帳號中途失敗就全部回到原狀

- **WHEN** 帳號已連結 Google 帳號甲、有本地密碼與一筆待驗證的 Email 變更，在 A、B 兩台都登入著，在 A 完成更換成乙時，讓所有登入狀態失效的那一步失敗
- **THEN** `POST /api/v1/google-link-changes` 回覆 `500 INTERNAL_ERROR`，帳號仍連結甲，以甲登入回覆 `201`、以乙登入回覆 `401 ACCOUNT_GOOGLE_REJECTED`
- **AND** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `200`，`GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆，沒有寫任何更換的稽核紀錄、沒有信排進寄信佇列

### Requirement: 換 Email 驗證成功後所有裝置重新登入

換 Email 驗證成功時，系統 SHALL 讓被換 Email 的帳號在每一台裝置的登入狀態都失效（含點連結的這一台）：每一台的 access token 從下一個請求起不能通行，refresh token 不能延續。點連結的瀏覽器登入的是另一個帳號時，那個帳號的登入狀態 MUST NOT 受影響。

來源：規格 01-05 §帳號被改動時登入狀態失效（四種改動讓所有裝置重新登入）；規格 01-04 §換 Email 第 8 條、Q12、Q29、Q50；Scenario 01-05-S15。

#### Scenario: 換 Email 驗證成功後所有裝置重新登入

- **WHEN** 帳號在裝置 A、B 都登入著，在 A 點開有效的換 Email 驗證連結並成功
- **THEN** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`，各自延續都回覆 `401`
- **AND** 兩台都被帶回登入頁，以新 Email 重新登入回覆 `201`

#### Scenario: 另一個帳號的登入狀態不受換 Email 影響

- **WHEN** 瀏覽器 C 登入著帳號乙，在 C 點開帳號甲的有效換 Email 驗證連結並成功
- **THEN** 帳號乙在 C 的登入狀態沒有被標成失效，C 下一次送出 `GET /api/v1/current-session` 回覆 `200`

### Requirement: 換 Email 的各項後果全部生效或全部不生效

換 Email 驗證時，換掉 Email、刪掉待驗證變更、讓這個帳號還沒用過的一次性連結失效、讓所有登入狀態失效 SHALL 一起生效；過程中任何一步失敗時 MUST 全部回到原狀：Email 沒換、待驗證變更與它的連結仍可用、一次性連結仍可用、沒有任何一台裝置被踢掉。

來源：規格 01-05 §帳號被改動時登入狀態失效（這些改動要麼全部生效、要麼全部不生效）；規格 01-04 §換 Email 第 6 條、Q33、Q49；`api-contract.md` §createEmailChangeVerification Response。

#### Scenario: 撤銷登入狀態失敗時換 Email 整件事回到原狀

- **WHEN** 帳號在兩台裝置登入著、有一條還沒用的重設連結與一筆待驗證的 Email 變更，點連結時讓所有登入狀態失效那一步失敗
- **THEN** 換 Email 沒有完成：以原本的 Email 與密碼登入回覆 `201`、以新 Email 登入回覆 `401 ACCOUNT_INVALID_CREDENTIALS`，兩台的 `GET /api/v1/current-session` 都回覆 `200`，那條重設連結的檢查回覆 `200`，`GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆
- **AND** 之後用同一個驗證連結再送一次，回覆 `204`，Email 換成新的

### Requirement: 系統管理員停用帳號後所有裝置立刻失效

系統管理員停用一個帳號時，系統 SHALL 在同一件事裡讓這個帳號每一段未失效的登入狀態失效；被停用的人每一台裝置的下一次操作 MUST 回 `401 AUTH_REQUIRED`，延續、以密碼重新登入與以 Google 帳號登入都 MUST NOT 成功。這種失效 MUST NOT 記成登出：每一段的登出時間都為空。

來源：規格 01-05 §帳號被停用或重新啟用 第 1–3、5 條、§登出紀錄只記真正的登出 第 2 條；Scenario 01-05-S11「停用帳號讓所有裝置立刻失效」、01-05-S38「安全撤銷不記成登出」；規格 06-01 §停用與啟用。

#### Scenario: 停用帳號讓所有裝置立刻失效

- **WHEN** 帳號 B 在兩台裝置都登入著，系統管理員以 `PUT /api/v1/users/{userId}/account-status` 送出 `{"status": "inactive"}` 停用 B 並得到 `200`
- **THEN** 兩台裝置下一次送出的請求都回覆 `401`，`code` 為 `"AUTH_REQUIRED"`
- **AND** 兩台以 refresh cookie 延續都不成功；B 以正確的 Email 與密碼登入、以 Google 帳號登入都不成功

#### Scenario: 安全撤銷不記成登出

- **WHEN** 帳號 B 的一段登入狀態因為 B 被系統管理員停用而失效，查看這段登入狀態的紀錄
- **THEN** 這段登入狀態被標成已失效，登出時間為空

### Requirement: 系統管理員改 Email 後所有裝置重新登入

系統管理員改掉一個帳號的 Email 時，系統 SHALL 在同一件事裡讓這個帳號每一段未失效的登入狀態失效，被改的人每一台裝置的下一次操作 MUST 回 `401 AUTH_REQUIRED` 並回到登入頁；這種失效 MUST NOT 記成登出。只改姓名或系統角色 MUST NOT 讓登入狀態失效。

來源：規格 01-05 §四種改動讓所有裝置重新登入 第 1、2、4 條；Scenario 01-05-S18「管理員改了 Email 後所有裝置重新登入」；規格 06-01 §編輯帳號、Scenario 06-01-S31。

#### Scenario: 管理員改了 Email 後所有裝置重新登入

- **WHEN** 帳號 B 在兩台裝置都登入著，系統管理員以 `PUT /api/v1/users/{userId}` 把 B 的 Email 改成另一個未使用的 Email 並得到 `200`
- **THEN** 兩台裝置下一次送出的請求都回覆 `401 AUTH_REQUIRED`，畫面都回到 `/account/login`
- **AND** 這兩段登入狀態被標成已失效，登出時間都為空

#### Scenario: 只改姓名或系統角色不讓登入狀態失效

- **WHEN** 帳號 B 正在登入中，系統管理員只改 B 的姓名，或只把 B 的系統角色由 `user` 改為 `super_admin`
- **THEN** B 下一次送出的請求不回覆 `401`，B 的登入狀態沒有被標成失效
