# account-login Specification

## Purpose

定義登入頁與兩條登入路徑（Email 與密碼、Google）的可觀察行為：登入頁依部署能力顯示的入口、送出前後的畫面、各種失敗一律不揭露原因，以及 Google 只登入或連結既有帳號、不建立帳號。

## Requirements

### Requirement: 登入頁設定只回兩個部署開關

系統 SHALL 讓未登入的訪客取得登入頁設定，`data` 恰好含 `selfRegistrationEnabled`（這個部署有沒有設定寄信服務）與 `googleEnabled`（Google 登入的設定是否齊全）兩個布林，不含任何金鑰、網址或帳號資料。

來源：規格 01-01 §登入頁 第 10、11 條；規格 01-02 §已確認決議 Q10；規格 01-01 §已確認決議 Q10；`api-contract.md` §getAuthOptions。

#### Scenario: 未登入也取得登入頁設定

- **WHEN** 沒有任何 cookie 的呼叫端送出 `GET /api/v1/auth-options`，部署有設定寄信服務、沒有設定 Google
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"selfRegistrationEnabled": true, "googleEnabled": false}`

#### Scenario: 三個 Google 設定都設時開啟 Google

- **WHEN** 三個 Google 設定都已設定，呼叫端送出 `GET /api/v1/auth-options`
- **THEN** `data.googleEnabled` 為 `true`（三個都不設時為 `false`；只設一部分時服務拒絕啟動，見主規格 `runtime-config`「Google 登入的設定一起設或一起不設」）

### Requirement: 登入頁依部署能力顯示入口

登入頁 SHALL 依登入頁設定決定入口：`selfRegistrationEnabled` 為假時不顯示「還沒有帳號？ 前往註冊」整列；`googleEnabled` 為假時不顯示「使用 Google 帳號繼續」與「或」分隔線，Email 欄成為卡片第一個控制項；其餘照 prototype 的順序顯示，卡片排版不留空洞。

來源：規格 01-01 §登入頁 第 1–5、10、11 條；§卡控機制；§已確認決議 Q10；Scenario「登入頁顯示完整的登入入口」「沒有設定寄信服務時登入頁不顯示前往註冊」「沒有設定 Google 登入時登入頁不顯示 Google 入口」。

#### Scenario: 登入頁顯示完整的登入入口

- **WHEN** 這個部署有設定寄信服務與 Google 登入，未登入的訪客開啟 `/account/login`
- **THEN** 畫面依序有頁首（品牌與語言切換）、標題與副標、「使用 Google 帳號繼續」、「或」分隔線、Email 欄、密碼欄（標籤列有「忘記密碼？」）、「登入」按鈕，以及底部的「還沒有帳號？」與「前往註冊」
- **AND** 畫面上沒有「記住我」控制項

#### Scenario: 沒有設定寄信服務時登入頁不顯示前往註冊

- **WHEN** 這個部署沒有設定寄信服務、有設定 Google 登入，開啟 `/account/login`
- **THEN** 畫面上沒有「還沒有帳號？」與「前往註冊」
- **AND** Google 按鈕、Email 欄、密碼欄、「忘記密碼？」與「登入」照常顯示

#### Scenario: 沒有設定 Google 登入時登入頁不顯示 Google 入口

- **WHEN** 這個部署沒有設定 Google 登入，開啟 `/account/login`
- **THEN** 畫面上沒有「使用 Google 帳號繼續」，也沒有「或」分隔線
- **AND** 卡片標題區之後的第一個控制項是 Email 欄，其餘照常顯示

#### Scenario: 點忘記密碼前往重設

- **WHEN** 使用者在登入頁點「忘記密碼？」
- **THEN** 瀏覽器前往 `/account/forgot-password`

#### Scenario: 點前往註冊

- **WHEN** 這個部署有設定寄信服務，使用者在登入頁點「前往註冊」
- **THEN** 瀏覽器前往 `/account/register`

### Requirement: 送出前只檢查必填

登入表單 SHALL 在送出前只檢查兩欄必填：Email 去掉前後空白後為空、或密碼為空時擋下送出，在出問題的那一欄旁顯示必填說明；兩欄都為空時兩欄各自顯示。登入 MUST NOT 檢查 Email 格式或密碼組成規則。使用者在報錯的欄位重新輸入時，該欄的錯誤 SHALL 立刻消失。

來源：規格 01-01 §用 Email 與密碼登入 第 2–7 條；§卡控機制；§邊界情況；§已確認決議 Q8；Scenario「沒填 Email 就送出」「沒填密碼就送出」「兩欄都沒填」「只填空白字元的 Email」「重新輸入就清掉錯誤」。

#### Scenario: 沒填 Email 就送出

- **WHEN** 密碼已填、Email 空白，使用者點「登入」
- **THEN** Email 欄旁顯示必填的說明，停在登入頁，沒有送出任何登入請求

#### Scenario: 沒填密碼就送出

- **WHEN** Email 已填、密碼空白，使用者點「登入」
- **THEN** 密碼欄旁顯示必填的說明，停在登入頁，沒有送出任何登入請求

#### Scenario: 兩欄都沒填

- **WHEN** 兩欄都空白，使用者點「登入」
- **THEN** Email 欄與密碼欄旁各自顯示自己的必填說明

#### Scenario: 只填空白字元的 Email

- **WHEN** Email 只有空白字元、密碼已填，使用者點「登入」
- **THEN** Email 欄旁顯示必填的說明，沒有送出任何登入請求

#### Scenario: 重新輸入就清掉錯誤

- **WHEN** Email 欄正顯示必填的說明，使用者在 Email 欄輸入文字
- **THEN** 那一欄的錯誤立刻消失

### Requirement: 登入請求的欄位驗證

系統 SHALL 對 Email 與密碼登入請求只接受 `application/json` 的 body，恰好含 `email`（去掉前後空白後 1–320 字元）與 `password`（1–1024 字元，不去空白）；不符時回 `422 VALIDATION_FAILED`，逐欄列出錯誤且不回顯送出的值。Email 格式與密碼組成規則 MUST NOT 造成 `422`。

來源：規格 01-01 §資料欄位、§已確認決議 Q8；api-agent-rules A2、A7；`api-contract.md` §createSession。

#### Scenario: 空白 Email 回 422 且不回顯密碼

- **WHEN** 呼叫端送出 `POST /api/v1/sessions`，body 為 `{"email": "   ", "password": "CANARY-pw-1"}`
- **THEN** 系統回覆 `422`，`code` 為 `"VALIDATION_FAILED"`，`errors` 含一筆 `field` 為 `"email"` 的錯誤
- **AND** 回應 body 不含 `CANARY-pw-1`，也沒有設定任何 cookie

#### Scenario: 未宣告的欄位被拒收

- **WHEN** 呼叫端送出 `{"email": "a@example.com", "password": "x", "rememberMe": true}`
- **THEN** 系統回覆 `422`，`errors` 含一筆 `field` 為 `"rememberMe"`、`code` 為 `"extra_forbidden"` 的錯誤

#### Scenario: 不是 JSON 的 body 被拒收

- **WHEN** 呼叫端以 `Content-Type: application/x-www-form-urlencoded` 送出 `email=a%40example.com&password=x`
- **THEN** 系統回覆 `422`，`code` 為 `"VALIDATION_FAILED"`，`errors` 至少一筆 `location` 為 `"body"`

### Requirement: Email 與密碼對得上就開始一段登入狀態

Email 正規化後對到一個啟用中、未匿名化、有本地密碼的帳號，且密碼相符時，系統 SHALL 回 `201`、`Location: /api/v1/current-session`，設定登入憑證的 cookie，`data.user` 恰好含 `id`、`name`、`email`、`role`、`avatarUrl` 五欄；登入 MUST NOT 檢查密碼組成規則。畫面 SHALL 隨後前往落點 `/dashboard/dashboard`。

來源：規格 01-01 §用 Email 與密碼登入 第 11 條、§登入頁 第 8 條；§已確認決議 Q7、Q8；規格 01-05 §Email 的識別規則；Scenario「登入成功進入儀表板」「登入不檢查密碼組成規則」「用大寫寫自己的 Email 登入」。

#### Scenario: 登入成功進入儀表板

- **WHEN** 啟用中的帳號 `user@example.com`（名稱「王小明」、系統角色平台成員、沒有自訂頭像）在登入頁填入正確的 Email 與密碼並點「登入」
- **THEN** 登入請求回覆 `201`，`data` 恰好是 `{"user": {"id": <字串>, "name": "王小明", "email": "user@example.com", "role": "user", "avatarUrl": null}}`
- **AND** 回應設定 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 三個 cookie，body 中沒有任何 token
- **AND** 畫面以取代歷史紀錄的方式前往 `/dashboard/dashboard`

#### Scenario: 登入不檢查密碼組成規則

- **WHEN** 帳號的密碼只有 6 個小寫字元，使用者填對帳號與那個密碼並送出
- **THEN** 登入成功，沒有因為密碼不合註冊的組成規則被擋

#### Scenario: 用大寫寫自己的 Email 登入

- **WHEN** 帳號以 `user@example.com` 建立，使用者以 `USER@EXAMPLE.COM` 與正確密碼登入
- **THEN** 登入成功，`data.user.email` 為 `"user@example.com"`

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

### Requirement: 失敗後保留輸入並在任一欄輸入時收起訊息

登入失敗時畫面 SHALL 保留兩欄已填的內容；使用者在任一欄重新輸入時，失敗訊息 SHALL 消失。曾顯示過錯誤後再送出成功時，錯誤 SHALL 先清掉再進入送出中。

來源：規格 01-01 §用 Email 與密碼登入 第 13、14 條；§已確認決議 Q15；§邊界情況；Scenario「失敗時不清空已填的內容」「改在任一欄輸入就收起失敗訊息」「錯誤後再送出成功」。

#### Scenario: 失敗時不清空已填的內容

- **WHEN** 畫面剛顯示「帳號或密碼錯誤，請再試一次」
- **THEN** Email 欄與密碼欄的內容都還在

#### Scenario: 改在任一欄輸入就收起失敗訊息

- **WHEN** 畫面剛顯示「帳號或密碼錯誤，請再試一次」，使用者在密碼欄輸入文字
- **THEN** 失敗訊息消失

#### Scenario: 錯誤後再送出成功

- **WHEN** 畫面曾顯示必填的說明，使用者把兩欄填妥並以正確帳密點「登入」
- **THEN** 錯誤先消失，才進入送出中並前往落點

### Requirement: 送出中整頁凍結且只送出一次

兩欄通過必填檢查後，畫面 SHALL 進入送出中：「登入」按鈕停用並顯示進行中指示（輔助技術名稱為「載入中」／`Loading`），整頁其餘控制項（含語言切換、「忘記密碼？」、「前往註冊」、Google 按鈕）都不可互動；同一次送出只發出一個登入請求。

來源：規格 01-01 §用 Email 與密碼登入 第 8–10 條；§已確認決議 Q6、Q13；§卡控機制；§邊界情況；Scenario「送出中點語言切換沒反應」「送出中點底部連結沒反應」「送出中重複點擊只送出一次」「送出中的進行中指示有名稱」。

#### Scenario: 送出中點語言切換沒反應

- **WHEN** 兩欄都已填妥，使用者點「登入」後在回應前點語言切換
- **THEN** 介面語言沒有改變，頁面維持原狀

#### Scenario: 送出中點底部連結沒反應

- **WHEN** 這個部署有設定寄信服務，兩欄都已填妥，使用者點「登入」後在回應前點「前往註冊」
- **THEN** 沒有離開登入頁

#### Scenario: 送出中重複點擊只送出一次

- **WHEN** 兩欄都已填妥，使用者點「登入」後在回應前再連點「登入」三次
- **THEN** 只送出 1 個登入請求，成功後只導向一次

#### Scenario: 送出中的進行中指示有名稱

- **WHEN** 介面語言為繁體中文，兩欄都已填妥，使用者點「登入」後查看按鈕的進行中指示
- **THEN** 輔助技術讀到的名稱是「載入中」；介面語言為英文時是 `Loading`

### Requirement: 平台沒有回應時顯示可重試的說明

登入請求沒有收到有效回應（連線失敗、逾時、回應不是錯誤外層，或 `5xx`）時，畫面 SHALL 在錯誤橫幅顯示可重試的說明，並保留兩欄內容、結束送出中。

來源：規格 01-01 §用 Email 與密碼登入 第 16 條；§邊界情況；§已確認決議 Q1、Q13；Scenario「送出後平台沒有回應」。

#### Scenario: 送出後平台沒有回應

- **WHEN** 兩欄都已填妥，使用者點「登入」後平台沒有回應
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」（英文介面為 `The platform is not responding. Please try again later.`）
- **AND** 兩欄的內容都還在，「登入」按鈕恢復可點

#### Scenario: 伺服器錯誤也顯示同一句

- **WHEN** 登入請求收到 `500` 錯誤外層
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，不顯示「帳號或密碼錯誤，請再試一次」

### Requirement: 密碼欄可切換顯示

密碼欄 SHALL 預設遮住內容，右側切換按鈕可在顯示與遮住之間切換，按鈕的說明文字隨目前狀態改變；切換語言時密碼的顯示狀態不變。

來源：規格 01-01 §用 Email 與密碼登入 第 17–20 條；§邊界情況；Scenario「密碼可切換顯示」「密碼再點一次變回遮住」「密碼顯示中切換語言」。

#### Scenario: 密碼可切換顯示

- **WHEN** 密碼欄有內容且遮住，使用者點切換顯示的按鈕
- **THEN** 密碼變成看得見，按鈕的說明文字跟著改

#### Scenario: 密碼再點一次變回遮住

- **WHEN** 密碼正顯示中，使用者再點切換顯示的按鈕
- **THEN** 密碼變回遮住，按鈕的說明文字跟著改

#### Scenario: 密碼顯示中切換語言

- **WHEN** 密碼正顯示中，使用者點語言切換
- **THEN** 密碼仍然顯示中，只有說明文字換語言

### Requirement: 開始 Google 登入

部署有設定 Google 時，系統 SHALL 讓未登入的訪客取得一次性的 Google 授權網址（`data.authorizationUrl`），並設定 10 分鐘的流程 cookie；沒有設定 Google 時 SHALL 回 `409 ACCOUNT_GOOGLE_UNAVAILABLE`。畫面點「使用 Google 帳號繼續」時以整頁導覽前往該網址；快速連點不出現錯誤畫面。

來源：規格 01-01 §用 Google 帳號登入 第 1、2 條；§邊界情況；§已確認決議 Q4；ADR-004 D4；Scenario「點 Google 帳號登入」「快速連點 Google 按鈕」。

#### Scenario: 點 Google 帳號登入

- **WHEN** 部署有設定 Google，使用者在登入頁點「使用 Google 帳號繼續」
- **THEN** 前端取得的 `data` 恰好含 `authorizationUrl` 一個欄位，網址指向 Google 的授權端點並帶 `state`、`nonce` 與 `code_challenge_method=S256`
- **AND** 回應設定 `__Host-ls_oidc` cookie，瀏覽器以整頁導覽前往該網址

#### Scenario: 快速連點 Google 按鈕

- **WHEN** 使用者在登入頁連續快速點「使用 Google 帳號繼續」三次
- **THEN** 畫面沒有出現錯誤，瀏覽器只前往一次 Google 的授權網址

#### Scenario: 沒有設定 Google 時拒絕開始

- **WHEN** 部署沒有設定 Google，呼叫端送出 `GET /api/v1/google-authorization`
- **THEN** 系統回覆 `409`，`code` 為 `"ACCOUNT_GOOGLE_UNAVAILABLE"`，沒有設定 `__Host-ls_oidc`

### Requirement: Google 登入只登入或連結既有帳號

完成 Google 登入時，系統 SHALL 先找已連結這個 Google 帳號的帳號，不看 Email 是否相同；沒有時，若 Google 回報 Email 已驗證且有 Email 相同、啟用中、未匿名化、**還沒連結任何 Google 帳號**的既有帳號，SHALL 自動連結並登入（停用、已匿名化或已連結另一個 Google 帳號的不連結），不另外通知。被別的帳號換掉的舊 Google 帳號 SHALL 照同一條規則處理，系統 MUST NOT 另外記得它曾連結過哪個帳號。成功回 `201`，`data` 欄位同 Email 與密碼登入，`user.avatarUrl` 只屬於登入者。Google 登入 MUST NOT 建立帳號。

來源：規格 01-01 §用 Google 帳號登入 第 2、5 條；§業務流程「用 Google 帳號登入」A1；§卡控機制；§邊界情況「剛在個人設定把連結更換掉的舊 Google 帳號，它的 Email 與平台上另一個還沒連結 Google 帳號的帳號相同」；§已確認決議 Q11、Q18；規格 01-04 §連結 Google 帳號 第 13 條、§已確認決議 Q60；規格 01-05 §沒有本地密碼的帳號 第 1、4 條、§四種改動讓所有裝置重新登入、§已確認決議 Q18；ADR-004 D5；Scenario「已連結 Google 的帳號 Email 不同仍能登入」「Google 登入自動連結既有帳號」（01-01-S26）、「換掉的舊 Google 帳號自動連結到另一個帳號」（01-01-S56）、「舊的 Google 帳號自動連結到 Email 相同的另一個帳號」（01-04-S170）。

#### Scenario: 已連結 Google 的帳號 Email 不同仍能登入

- **WHEN** 某個帳號已連結這個 Google 帳號，平台上的 Email 與 Google 回報的 Email 不同，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `201`，`data.user.email` 是平台上的 Email，畫面前往落點

#### Scenario: Google 登入自動連結既有帳號

- **WHEN** 平台上有 Email 相同、還沒連結過 Google 的啟用帳號，Google 回報這個 Email 已驗證，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `201`，畫面前往落點，沒有顯示任何連結的通知
- **AND** 之後以這個帳號原本的 Email 與密碼送出登入，回覆 `401 ACCOUNT_INVALID_CREDENTIALS`

#### Scenario: 自動連結讓這個帳號其他裝置的登入狀態失效

- **WHEN** 上一個 Scenario 的帳號在另一台裝置 B 已登入著，這一台以 Google 自動連結並登入
- **THEN** B 下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`，B 延續登入狀態回覆 `401 ACCOUNT_SESSION_INVALID`
- **AND** 這一台剛開始的登入狀態可以通行

#### Scenario: 停用的同 Email 帳號不會被自動連結

- **WHEN** 平台上有 Email 相同、還沒連結過 Google、但已停用的帳號，Google 回報這個 Email 已驗證，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `401 ACCOUNT_GOOGLE_REJECTED`
- **AND** 該帳號的 Google 連結仍為空，本地密碼沒有被清掉

#### Scenario: Google 登入不建立帳號

- **WHEN** 任一次 Google 登入完成（成功或被拒）
- **THEN** 帳號總數與完成前相同

#### Scenario: 兩種登入取得同一張已儲存的頭像

- **WHEN** 有自訂頭像、可用本地密碼或已連結 Google 登入的同一帳號，分別由兩條路徑成功登入
- **THEN** 兩者的 `data.user` 恰好為 id、name、email、role、avatarUrl 五欄，最後一欄為此人的同一個目前版本網址；沒有檔名、檔案儲存鍵或任務資料。

來源：01-04「上傳頭像後側欄立刻更新」、01-01 §用 Google 帳號登入。

#### Scenario: 換掉的舊 Google 帳號自動連結到另一個帳號

- **WHEN** 帳號 A 在個人設定把 Google 帳號甲換成乙；帳號 B 的 Email 與甲回報的 Email 相同、啟用中、還沒連結 Google 帳號，Google 回報甲的 Email 已驗證，使用者用 Google 帳號甲完成登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，`data.user.id` 是帳號 B，畫面前往儀表板
- **AND** 之後以甲登入進入的是 B；帳號 A 仍連結乙，以乙登入進入的是 A

#### Scenario: 舊的 Google 帳號自動連結到 Email 相同的另一個帳號

- **WHEN** 帳號 A 已從 Google 帳號甲更換成 Google 帳號乙；平台上另一個帳號 B 的 Email 與甲相同、還沒連結 Google 帳號，Google 回報甲的 Email 已驗證，使用者用 Google 帳號甲登入
- **THEN** 甲自動連結到帳號 B，回應 `data.user.id` 是 B
- **AND** 帳號 A 的 Google 連結仍是乙、本地密碼與登入狀態沒有因這次登入而改變

### Requirement: Google 登入被拒一律同一句

沒有帳號連結這個 Google 帳號且（沒有 Email 相同的既有帳號，或 Google 回報 Email 未驗證，或 Email 相同的帳號已連結另一個 Google 帳號，含原本連結的帳號已被刪除、連結隨刪除解除，以及剛在個人設定被換掉的舊 Google 帳號），或對應的帳號已停用、已匿名化時，系統 SHALL 一律回 `401 ACCOUNT_GOOGLE_REJECTED`、同一句 `message`，不建立帳號、不設登入憑證，Email 相同的那個帳號 MUST 不變；畫面 SHALL 回到登入頁，以錯誤橫幅顯示同一句，不導向註冊，也不因有沒有設定寄信服務而換句子。

來源：規格 01-01 §用 Google 帳號登入 第 4 條、§業務流程「用 Google 帳號登入」E2、§卡控機制、§邊界情況、§已確認決議 Q12、Q18；規格 01-04 §連結 Google 帳號 第 13 條、§邊界情況「更換 Google 帳號成功後用舊的 Google 帳號登入」；規格 01-05 §已確認決議 Q18；Scenario「Google 帳號沒有對應的平台帳號」「Google 回報 Email 未驗證」「沒有設定寄信服務時 Google 沒有對應帳號仍是同一句」「停用的帳號用 Google 登入」「匿名化的帳號用 Google 登入」（01-01-S28）、「已連結另一個 Google 帳號時不自動連結」（01-01-S54）、「更換 Google 帳號後舊的不能登入」（01-04-S145）；規格 06-01 §刪除帳號 條下註、Q19；Scenario 06-01-S89。

#### Scenario: Google 帳號沒有對應的平台帳號

- **WHEN** 沒有任何帳號連結這個 Google 帳號，平台上也沒有 Email 相同的既有帳號，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `401`、`code` 為 `"ACCOUNT_GOOGLE_REJECTED"`，沒有建立任何帳號
- **AND** 畫面回到 `/account/login`，錯誤橫幅顯示「無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。」，沒有導向註冊頁

#### Scenario: Google 回報 Email 未驗證

- **WHEN** 沒有任何帳號連結這個 Google 帳號，平台上有 Email 相同的帳號，但 Google 回報這個 Email 沒有驗證
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，畫面沒有任何文字說明是未驗證，該帳號沒有被連結

#### Scenario: 沒有設定寄信服務時 Google 沒有對應帳號仍是同一句

- **WHEN** 這個部署沒有設定寄信服務，沒有任何帳號連結這個 Google 帳號，平台上也沒有 Email 相同的既有帳號，使用者以這個 Google 帳號完成登入
- **THEN** 畫面顯示同一句「無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。」，沒有提到註冊

#### Scenario: 停用的帳號用 Google 登入

- **WHEN** 已連結這個 Google 帳號的帳號是停用中的，使用者以這個 Google 帳號完成登入
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，沒有進入平台

#### Scenario: 匿名化的帳號用 Google 登入

- **WHEN** 原本連結這個 Google 帳號的帳號 B 已被系統管理員刪除、連結隨刪除解除，平台上沒有其他帳號連結它、也沒有 Email 與它相同的帳號，使用者以這個 Google 帳號完成登入
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，沒有進入平台，也沒有登入成 B
- **AND** 沒有建立任何帳號，B 仍沒有連結任何 Google 帳號

#### Scenario: 已連結另一個 Google 帳號時不自動連結

- **WHEN** 帳號已連結 Google 帳號乙、有本地密碼，在裝置 A 登入著；Google 帳號甲回報的 Email 與這個帳號的 Email 相同、Google 回報已驗證，甲沒有連結任何帳號，使用者用 Google 帳號甲完成登入
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，沒有設定任何登入 cookie，畫面回到 `/account/login` 並顯示「無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。」
- **AND** 這個帳號仍連結乙、本地密碼仍可登入，A 下一次送出 `GET /api/v1/current-session` 回覆 `200`，沒有寫任何連結的稽核紀錄

#### Scenario: 更換 Google 帳號後舊的不能登入

- **WHEN** 帳號已從 Google 帳號甲更換成 Google 帳號乙；甲回報的 Email 與這個帳號的 Email 相同、已驗證，平台上沒有另一個 Email 與甲相同、還沒連結 Google 帳號的帳號，使用者用 Google 帳號甲完成登入
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，畫面顯示「無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。」
- **AND** 這個帳號仍連結乙

#### Scenario: 被拒的回應不帶原因

- **WHEN** 分別以上述五種情況與「已連結另一個 Google 帳號時不自動連結」完成 Google 登入，取得六個回應 body
- **THEN** 六個回應的 `code` 與 `message` 都相同，`data` 與 `errors` 為 `null`，都不含任何 Email 或帳號識別碼

### Requirement: Google 驗證沒通過時安靜回到登入頁

登入用途的回程（`state` 不以 `link.` 開頭）時，使用者在 Google 那一側取消或驗證沒通過、流程 cookie 不在或過期、`state` 不符，或授權碼換不到有效身分時，畫面 SHALL 回到登入頁、不顯示錯誤，使用者可以改用 Email 與密碼登入；流程中的後端回應為 `400 ACCOUNT_GOOGLE_FLOW_INVALID`，並清掉流程 cookie。

來源：規格 01-01 §業務流程「用 Google 帳號登入」E1；Scenario「Google 驗證沒通過回到登入頁」；ADR-004 D4；issue #809；agent-rules R4、R1（本次只新增三個以時間控制的 Scenario，要求本身不變）；profile-settings `api-contract.md` §createGoogleSession（修改行為）、§createGoogleLinkAuthorization 回程頁的分流；`system-design.md` D3。

#### Scenario: Google 驗證沒通過回到登入頁

- **WHEN** 使用者在 Google 那一側取消，Google 帶著 `error` 與不以 `link.` 開頭的 `state` 回到 `/account/google/callback`
- **THEN** 畫面以取代歷史紀錄的方式回到 `/account/login`，沒有錯誤橫幅，沒有送出完成 Google 登入的請求

#### Scenario: state 不符時回 400

- **WHEN** 呼叫端送出 `POST /api/v1/google-sessions`，body 的 `state` 與流程 cookie 內的不同
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有設定任何登入憑證的 cookie

#### Scenario: 同一組回調只送出一次

- **WHEN** Google 帶著 `code` 與 `state` 回到 `/account/google/callback`，頁面被掛載兩次
- **THEN** 完成 Google 登入的請求只送出 1 次

#### Scenario: Google 登入流程在到期前完成

- **WHEN** 登入流程自簽發時起經過 599 秒（流程有效 600 秒），呼叫端送出 `POST /api/v1/google-sessions`，簽章、`state` 與其餘條件都正確
- **THEN** 系統不以流程過期拒絕這次請求

#### Scenario: Google 登入流程剛好到期即視為過期

- **WHEN** 登入流程自簽發時起剛好經過 600 秒（整數秒相同，不論當秒的小數部分），呼叫端送出 `POST /api/v1/google-sessions`，簽章與 `state` 都正確。簽發時刻與檢查時刻各自捨去小數、以整數秒比較，不是以實際經過的時間比較：簽發於 T.9 秒、檢查於 (T+600).1 秒，也算剛好到期
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有設定任何登入憑證的 cookie

#### Scenario: Google 登入流程過期

- **WHEN** 登入流程自簽發時起已超過 600 秒（例如 601 秒），呼叫端送出 `POST /api/v1/google-sessions`，簽章與 `state` 都正確
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應與簽章不符、`state` 不符的回應相同（不洩漏原因），回應清掉 `__Host-ls_oidc`

### Requirement: 登入頁的語言切換

登入頁 SHALL 讓使用者在繁體中文與英文之間即時切換，不必重新整理；切換時整頁文字、圖示型控制項的說明文字、`<html lang>` 與瀏覽器頁籤標題一起換，欄位錯誤先清掉。語言切換鈕只顯示目前語言的代號（`ZH`／`EN`），其說明文字 MUST 包含該代號。

來源：規格 01-01 §語言切換 第 1、2、4 條；§登入頁 第 5 條；§已確認決議 Q14；Scenario「語言切換鈕只顯示代號」「語言切換鈕的說明文字包含代號」「Google 按鈕的文字隨語言切換」「切換語言整頁即時更新」「切換語言可以切回來」「切換語言會清掉欄位錯誤」。

#### Scenario: 語言切換鈕只顯示代號

- **WHEN** 介面語言為繁體中文，查看頁首的語言切換鈕
- **THEN** 鈕上可見文字只有 `ZH`

#### Scenario: 語言切換鈕的說明文字包含代號

- **WHEN** 介面語言為繁體中文，語言切換鈕上顯示 `ZH`，讀取它的無障礙名稱
- **THEN** 無障礙名稱包含 `ZH`

#### Scenario: Google 按鈕的文字隨語言切換

- **WHEN** 部署有設定 Google，介面語言為繁體中文，使用者切換為英文
- **THEN** 按鈕文字變成 `Continue with Google`，說明文字一起換

#### Scenario: 切換語言整頁即時更新

- **WHEN** 介面語言為繁體中文，使用者點語言切換
- **THEN** 標題、欄位標籤、按鈕文字都變成英文，瀏覽器標題變成「Label Suite — Sign In」，`<html lang>` 為 `en`，頁面沒有重新載入

#### Scenario: 切換語言可以切回來

- **WHEN** 介面語言為英文，使用者點語言切換
- **THEN** 全部文字與說明文字都回到繁體中文，瀏覽器標題為「Label Suite — 登入」

#### Scenario: 切換語言會清掉欄位錯誤

- **WHEN** Email 欄正顯示必填的說明，使用者點語言切換
- **THEN** 錯誤消失

### Requirement: 登入頁在三種螢幕寬度都能完整操作

登入頁 SHALL 在手機、平板與桌機寬度都看得完整、每個控制項都點得到，不出現文字重疊、控制項被遮住或左右捲動。

來源：規格 01-01 §不同螢幕寬度的呈現；Scenario「桌機能完整操作登入頁」「平板能完整操作登入頁」「手機能完整操作登入頁」。

#### Scenario: 桌機能完整操作登入頁

- **WHEN** 以 1280×800 的視窗開啟登入頁
- **THEN** 頁面沒有水平捲軸，每個控制項都在可視範圍內且可點擊

#### Scenario: 平板能完整操作登入頁

- **WHEN** 以 768×1024 的視窗開啟登入頁
- **THEN** 頁面沒有水平捲軸，每個控制項都在可視範圍內且可點擊

#### Scenario: 手機能完整操作登入頁

- **WHEN** 以 375×667 的視窗開啟登入頁
- **THEN** 頁面沒有水平捲軸，卡片內的欄位、按鈕與文字都沒有超出卡片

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

### Requirement: Google 登入時記下連結的 Google 帳號 Email

Google 登入成功時，系統 SHALL 把這次 Google 回報的 Email 記為該帳號連結的 Google 帳號 Email：已連結的帳號更新成這次的值，自動連結的帳號一併寫入；之後個人設定讀到的是最新那一個。登入的回應內容 MUST 不變。

來源：規格 01-04 §連結 Google 帳號 第 5 條、§資料欄位「連結的 Google 帳號」、§已確認決議 Q28；Scenario「用 Google 登入後顯示的 Email 跟著更新」（01-04-S71）；`api-contract.md` §createGoogleSession（修改行為）第 2 條。

#### Scenario: 用 Google 登入後顯示的 Email 跟著更新

- **WHEN** 帳號已連結某個 Google 帳號，個人設定原本顯示 `old.name@gmail.com`，那個 Google 帳號在 Google 那一側把 Email 換成 `new.name@gmail.com`，使用者以它完成 Google 登入後開啟個人設定頁
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，回應 `data` 的欄位與換 Email 前相同
- **AND** `GET /api/v1/current-profile` 的 `data.googleEmail` 為 `"new.name@gmail.com"`，Google 區塊顯示 `new.name@gmail.com`

#### Scenario: 自動連結時記下 Google 帳號的 Email

- **WHEN** 平台 Email 為 `amy@example.com`、還沒連結 Google 的帳號以 Google 回報已驗證的 `amy@example.com` 完成登入並自動連結
- **THEN** 之後 `GET /api/v1/current-profile` 的 `data.googleLinked` 為 `true`、`data.googleEmail` 為 `"amy@example.com"`

### Requirement: 連結用途的 Google 流程不能拿來登入

從個人設定開始的連結流程 SHALL 只能用來完成連結：拿它的流程 cookie 與 `state` 完成 Google 登入時，系統 SHALL 回 `400 ACCOUNT_GOOGLE_FLOW_INVALID`、清掉流程 cookie、不登入也不連結。登入流程發出的 `state` MUST NOT 以 `link.` 開頭。

來源：規格 01-04 §連結 Google 帳號 第 2、7 條；`api-contract.md` §createGoogleSession（修改行為）第 1 條、§createGoogleLinkAuthorization `state` 的形狀；`system-design.md` D3、T1。

#### Scenario: 連結用途的流程不能拿來登入

- **WHEN** 已登入的使用者從個人設定開始連結取得流程 cookie 與以 `link.` 開頭的 `state`，呼叫端以同一組 cookie、`state` 與 Google 回傳的 `code` 送出 `POST /api/v1/google-sessions`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有設定任何新的登入憑證 cookie，帳號沒有連結 Google

#### Scenario: 登入流程的 state 不帶連結前綴

- **WHEN** 部署有設定 Google，未登入的訪客送出 `GET /api/v1/google-authorization`
- **THEN** `data.authorizationUrl` 的 `state` 不以 `link.` 開頭

### Requirement: Google 登入自動連結時取消待驗證的 Email 變更

Google 登入走自動連結（Email 相同、還沒連結 Google 的既有帳號第一次用 Google 登入並被連上）成功時，系統 SHALL 在同一件事裡取消那個帳號待驗證的 Email 變更；之後點那封換 Email 驗證信的連結 MUST 顯示連結無法使用的面板。已連結 Google 的帳號一般登入 MUST NOT 動到它的待驗證變更。

來源：規格 01-04 §換 Email 第 16 條（連結 Google 成功取消待驗證的變更）、Q48；email-change `system-design.md` T3、`api-contract.md` §給 01-01 的移交。本 requirement 不對應規格 01-01 的驗收標準列，以後端整合測試覆蓋。

#### Scenario: Google 自動連結取消待驗證的換 Email

- **WHEN** 有本地密碼、還沒連結 Google 的帳號有一筆待驗證的 Email 變更，同一個 Email 的 Google 帳號（Email 已驗證）完成登入而自動連結
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，之後點那封換 Email 驗證信的連結回覆 `400 ACCOUNT_LINK_UNUSABLE`，Email 沒有換掉

#### Scenario: 已連結 Google 的一般登入不取消待驗證變更

- **WHEN** 已連結 Google 的帳號有一筆待驗證的 Email 變更，以那個 Google 帳號完成登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，之後 `GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆

### Requirement: Google 登入自動連結寫稽核紀錄

Google 登入走自動連結成功時，系統 SHALL 在同一件事裡寫一筆動作為 `user.google_linked` 的稽核紀錄：操作者與對象都是被連結的帳號、操作者角色是那個帳號當下的系統角色、之前的 Google 帳號 Email 為空、之後是這次 Google 回報的 Email（標為個資）。已連結帳號的一般 Google 登入與被拒的登入 MUST NOT 寫這種紀錄；登入回應 MUST 不提示連結發生過。

來源：規格 01-01 §用 Google 帳號登入 第 5 條、§業務流程「用 Google 帳號登入」A1、§卡控機制；規格 01-04 §連結 Google 帳號 第 17 條、§已確認決議 Q57；規格 06-02 §稽核事件與保存期限 第 4、6 條；Scenario「Google 登入自動連結寫稽核紀錄」（01-01-S55）；`api-contract.md` §createGoogleSession（修改行為）。

#### Scenario: Google 登入自動連結寫稽核紀錄

- **WHEN** 平台上有 Email 為 `amy@example.com`、還沒連結過 Google 的啟用帳號，Google 回報 `amy@example.com` 已驗證，使用者用這個 Google 帳號完成登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，回應 `data` 的欄位與一般登入相同、不含任何連結資訊
- **AND** 稽核紀錄恰好多一筆：動作 `user.google_linked`、操作者與對象都是這個帳號、時間等於這次登入的時刻、之前的 Google 帳號 Email 為空、之後為 `amy@example.com`

#### Scenario: 已連結帳號的一般 Google 登入不寫連結紀錄

- **WHEN** 已連結這個 Google 帳號的帳號以它完成登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，動作為 `user.google_linked` 或 `user.google_changed` 的稽核紀錄筆數與登入前相同

### Requirement: 更換用途的 Google 流程不能拿來登入

從個人設定開始的更換流程 SHALL 只能用來完成更換：拿它的流程 cookie 與 `state` 完成 Google 登入時，系統 SHALL 回 `400 ACCOUNT_GOOGLE_FLOW_INVALID`、清掉流程 cookie、不登入也不連結。登入流程發出的 `state` MUST NOT 以 `change.` 開頭。

來源：規格 01-04 §連結 Google 帳號 第 11、16 條；`api-contract.md` §createGoogleSession（修改行為）Request、§共用約定 `state` 的形狀；`system-design.md` §技術決定 D1。

#### Scenario: 更換用途的流程不能拿來登入

- **WHEN** 已連結 Google、有本地密碼的使用者從個人設定開始更換，取得流程 cookie 與以 `change.` 開頭的 `state`，呼叫端以同一組 cookie、`state` 與 Google 回傳的 `code` 送出 `POST /api/v1/google-sessions`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有設定任何新的登入憑證 cookie，帳號連結的 Google 帳號沒有變

#### Scenario: 登入流程的 state 不帶更換前綴

- **WHEN** 部署有設定 Google，未登入的訪客送出 `GET /api/v1/google-authorization`
- **THEN** `data.authorizationUrl` 的 `state` 不以 `change.` 開頭

### Requirement: 帶任務邀請參數的登入成功後先送出接受邀請

登入頁的網址帶 `taskInvitation` 參數時，以 Email 與密碼登入成功，或以 Google 登入回到平台而登入成功之後，畫面 SHALL 照規格 01-01 §登入頁 第 8 條前往 `/dashboard/dashboard`，並在畫出那一頁之前以那個參數值送出一次接受邀請；不論接受是否成立、接受的請求是否失敗，都 MUST 停在同一個落點。登入頁 MUST NOT 顯示任何與邀請有關的文字；落點頁只在連結失效時說明，見 `task-invitations`「失效的邀請連結在儀表板說明一次」。`taskInvitation` 的值 MUST NOT 出現在落點頁的網址。網址沒有 `taskInvitation` 時登入的行為與請求都不變。登入失敗時不送出接受邀請，參數留在網址上供下一次登入使用。

來源：規格 01-01 §登入頁 第 8、9 條；規格 03-03 §成員管理 第 11、29 條、Q50、Q51；Scenario 03-03-S169、S170、S347；ui-design §元件樹「任務角色來源與登入頁（非畫面）」；clarification Q6；規格 03-03 §邀請的期限與重寄 第 5 條；invitation-expiry clarification Q6、Q9。

#### Scenario: 密碼登入成功後先接受邀請

- **WHEN** 沒有登入的人打開 `/account/login?taskInvitation=abc123`，以 Email 與密碼登入成功
- **THEN** 網址是 `/dashboard/dashboard`，沒有 `taskInvitation`；送出了一次 `POST /api/v1/task-invitation-acceptances`，body 是 `{ "token": "abc123" }`，回應之前只有頁面底色，之後才畫出儀表板

#### Scenario: Google 登入回來後先接受邀請

- **WHEN** 沒有登入的人打開 `/account/login?taskInvitation=abc123`，按「使用 Google 帳號繼續登入」並在 Google 完成登入
- **THEN** 回到平台後網址是 `/dashboard/dashboard`，畫出儀表板之前送出了一次 body 為 `{ "token": "abc123" }` 的接受邀請

#### Scenario: 登入失敗不送接受邀請

- **WHEN** 沒有登入的人打開 `/account/login?taskInvitation=abc123`，輸入錯的密碼送出
- **THEN** 顯示登入失敗的那一句，沒有送出接受邀請，網址仍帶 `taskInvitation=abc123`

#### Scenario: 登入頁不顯示邀請說明

- **WHEN** 沒有登入的人打開 `/account/login?taskInvitation=abc123`
- **THEN** 登入卡的文字與打開 `/account/login` 時相同

#### Scenario: 沒有邀請參數時行為不變

- **WHEN** 沒有登入的人打開 `/account/login` 並登入成功
- **THEN** 沒有送出接受邀請，網址是 `/dashboard/dashboard`
