# login-lockout Specification

## Purpose

定義用 Email 與密碼登入時的失敗鎖定：同一個人（同一個正規化 Email 從同一個來源網路位址）連續失敗 10 次就擋住 30 分鐘，怎麼計次、怎麼歸零、哪些登入方式不受影響，以及被擋住時的回應不透露帳號存不存在。

## Requirements

### Requirement: 連續十次嘗試後擋住三十分鐘

同一個正規化 Email 從同一個來源網路位址送出的 Email 與密碼登入，前 10 次 SHALL 照常判定；第 10 次那一刻起 30 分鐘內，之後的每一次 SHALL 回 `429`、`code` 為 `ACCOUNT_LOGIN_LOCKED`，`data` 與 `errors` 為 `null`，不設定、也不清除任何登入憑證的 cookie。被擋住的那一次 MUST NOT 計入，也 MUST NOT 延長 30 分鐘。

來源：規格 01-05 §登入與申請的嘗試次數 第 2 條「登入」列、第 5 條；§卡控機制「登入連續失敗 10 次」；§已確認決議 Q3、Q21；Scenario「登入連續失敗十次被擋」「失敗隔很久也接著算」；規格 01-01 §用 Email 與密碼登入 第 15 條。

#### Scenario: 登入連續失敗十次被擋

- **WHEN** 同一個人從同一個來源網路位址以已註冊帳號的錯誤密碼連續送出 10 次登入，接著送出第 11 次
- **THEN** 前 10 次都回覆 `401`、`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`
- **AND** 第 11 次回覆 `429`，`code` 為 `"ACCOUNT_LOGIN_LOCKED"`，`data` 與 `errors` 為 `null`，回應沒有任何 `Set-Cookie`

#### Scenario: 失敗隔很久也接著算

- **WHEN** 同一個人在 9 天內每天以錯誤密碼失敗 1 至 2 次、相鄰兩次失敗之間都不滿 30 天、中間沒有成功過，累計滿 10 次後送出第 11 次
- **THEN** 第 11 次回覆 `429`，`code` 為 `"ACCOUNT_LOGIN_LOCKED"`

#### Scenario: 被擋住期間的嘗試不延長三十分鐘

- **WHEN** 第 10 次嘗試發生在時刻 T，同一個人在 T 加 29 分鐘時再送出一次（被擋住），接著在 T 加 30 分鐘又送出一次錯誤密碼
- **THEN** T 加 29 分鐘那一次回覆 `429`
- **AND** T 加 30 分鐘那一次回覆 `401`、`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`

### Requirement: 被擋住期間正確密碼也擋

被擋住的 30 分鐘內，同一個正規化 Email 從同一個來源網路位址送出的登入即使密碼正確，系統 SHALL 回與錯誤密碼被擋住時相同的 `429`，MUST NOT 開始登入狀態或設定登入憑證的 cookie；被擋住時 MUST NOT 查詢帳號或驗證密碼。

來源：規格 01-05 §登入與申請的嘗試次數 第 5 條；§卡控機制「被擋住的 30 分鐘內用 Email 與密碼登入」；§邊界情況「連續十次登入失敗後被擋住，這段期間想起正確的密碼」；§已確認決議 Q21；Scenario「被擋住期間密碼正確也進不去」；規格 01-01 §卡控機制。

#### Scenario: 被擋住期間密碼正確也進不去

- **WHEN** 同一個人連續十次登入失敗、正被擋住，在 30 分鐘內以正確的 Email 與密碼送出登入
- **THEN** 回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`，回應沒有任何 `Set-Cookie`
- **AND** 該帳號的登入狀態數量與送出前相同

#### Scenario: 被擋住時不查帳號

- **WHEN** 同一個人正被擋住，再送出一次登入
- **THEN** 回覆 `429`，處理這一次請求期間沒有對資料庫送出任何查詢

### Requirement: 登入成功一次就歸零

被擋住之前，同一個正規化 Email 從同一個來源網路位址登入成功一次，系統 SHALL 把該 Email 與位址的失敗次數歸零；第 10 次嘗試本身密碼正確時，該次 SHALL 照常登入成功並歸零。

來源：規格 01-05 §登入與申請的嘗試次數 第 5 條；§卡控機制「被擋住之前登入成功一次」；§邊界情況「失敗了九次，第十次登入成功」；§已確認決議 Q21；Scenario「登入成功一次失敗次數就歸零」。

#### Scenario: 登入成功一次失敗次數就歸零

- **WHEN** 同一個人連續失敗九次後登入成功一次，之後又以錯誤密碼失敗九次，再以錯誤的密碼送出一次
- **THEN** 最後這一次回覆 `401`、`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，沒有被擋住

#### Scenario: 第十次密碼正確就照常登入

- **WHEN** 同一個人連續失敗九次，第十次以正確的 Email 與密碼送出
- **THEN** 回覆 `201`，設定登入憑證的三個 cookie
- **AND** 之後再以錯誤密碼送出一次，回覆 `401`，沒有被擋住

### Requirement: 擋住的三十分鐘過後從零重算

被擋住的 30 分鐘過了之後，同一個正規化 Email 從同一個來源網路位址的失敗次數 SHALL 從 0 重新算。

來源：規格 01-05 §登入與申請的嘗試次數 第 5 條；§卡控機制「擋住的 30 分鐘過了」；§已確認決議 Q21；Scenario「擋住的三十分鐘過後重新從零算」。

#### Scenario: 擋住的三十分鐘過後重新從零算

- **WHEN** 同一個人被擋住，30 分鐘已經過去，以錯誤的密碼送出一次
- **THEN** 回覆 `401`、`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，沒有被擋住
- **AND** 之後再以錯誤密碼送出 8 次，每次都回覆 `401`；第 10 次之後的第 11 次才回覆 `429`

### Requirement: 未滿十次的失敗三十天沒再失敗就歸零

還沒到 10 次的失敗，同一個正規化 Email 從同一個來源網路位址 30 天都沒有再嘗試時，系統 SHALL 把失敗次數歸零，下一次失敗當作第一次；30 天內每多一次嘗試，這 30 天 SHALL 從那一次重新起算。

來源：規格 01-05 §登入與申請的嘗試次數 第 5 條「唯一的例外」；§卡控機制「還沒到 10 次的失敗，30 天都沒再失敗」；§邊界情況「失敗了九次，之後 30 天都沒再失敗，才又失敗一次」；§已確認決議 Q23；Scenario「失敗隔滿三十天沒再失敗就歸零」。

#### Scenario: 失敗隔滿三十天沒再失敗就歸零

- **WHEN** 同一個人失敗了九次，之後 30 天都沒有再嘗試、中間沒有成功過，再以錯誤的密碼送出一次，接著又以錯誤密碼送出 8 次
- **THEN** 這 9 次都回覆 `401`、`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，沒有被擋住

#### Scenario: 未滿三十天再失敗就接著算

- **WHEN** 同一個人失敗了九次，最後一次失敗後第 29 天再以錯誤密碼失敗一次（第 10 次），接著送出第 11 次
- **THEN** 第 11 次回覆 `429`，`code` 為 `"ACCOUNT_LOGIN_LOCKED"`

### Requirement: 每一次 Email 與密碼登入失敗都計次且回應相同

帳號不存在、沒有本地密碼、已停用、已匿名化、密碼錯誤，以及 Email 正規化後超過 254 字的登入失敗，系統 SHALL 一律計入同一個正規化 Email 加來源網路位址的次數。這些情況在同樣的次數之後得到的 `429` 回應，HTTP 狀態、header 與 body 除 `timestamp`、`traceId` 外 MUST 完全相同。

來源：規格 01-05 §登入與申請的嘗試次數 第 3、5 條；§已確認決議 Q21；Scenario「帳號不存在的失敗同樣計次」「沒有本地密碼或已停用的帳號失敗同樣計次」；規格 01-01 §用 Email 與密碼登入 第 15 條；§已確認決議 Q1。

#### Scenario: 帳號不存在的失敗同樣計次

- **WHEN** 有人以一個沒有註冊的 Email 從同一個來源網路位址連續失敗十次，送出第 11 次；另一個已註冊的 Email 以錯誤密碼連續失敗十次，也送出第 11 次
- **THEN** 兩個第 11 次都回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`
- **AND** 兩個回應去掉 `timestamp` 與 `traceId` 後，狀態、header 與 body 逐字相同

#### Scenario: 沒有本地密碼或已停用的帳號失敗同樣計次

- **WHEN** 一個沒有本地密碼的帳號與一個已停用的帳號，各自以 Email 與密碼從同一個來源網路位址連續失敗十次，各送出第 11 次
- **THEN** 兩個第 11 次都回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`，去掉 `timestamp` 與 `traceId` 後與已註冊帳號被擋住時的回應逐字相同

#### Scenario: 正規化後超過上限的 Email 同樣計次

- **WHEN** 有人以一個正規化後為 255 字元的 Email 從同一個來源網路位址連續失敗十次，送出第 11 次
- **THEN** 前 10 次回覆 `401`，第 11 次回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`

#### Scenario: 寫法不同的同一個 Email 共用次數

- **WHEN** 同一個人以 `user@example.com` 失敗 5 次、以 `USER@Example.com` 失敗 5 次，都從同一個來源網路位址，接著以 `user@example.com` 送出第 11 次
- **THEN** 第 11 次回覆 `429`

### Requirement: 被擋住的回應不帶計數資訊

被擋住時的 `429` 回應 SHALL 是錯誤外層，頂層欄位恰好是 `success`、`code`、`message`、`data`、`timestamp`、`traceId`、`errors`；MUST NOT 帶 `Retry-After` header，MUST NOT 在任何欄位或 header 帶失敗次數、剩餘時間、解鎖時刻、來源網路位址或帳號資訊。`message` SHALL 依 `Accept-Language` 為「登入嘗試次數過多，請 30 分鐘後再試」或 `Too many sign-in attempts. Try again in 30 minutes.`。

來源：規格 01-05 §登入與申請的嘗試次數 第 3 條；§不能通行的登入狀態不說明原因 第 2、3 條；規格 01-01 §用 Email 與密碼登入 第 15 條、§已確認決議 Q17；`api-contract.md` §createSession；api-agent-rules A7。

#### Scenario: 被擋住的回應只有錯誤外層

- **WHEN** 已註冊帳號 `user@example.com`（名稱「王小明」）被擋住，以 `Accept-Language: zh-TW` 再送出一次登入
- **THEN** 回應 body 恰好是 `{"success": false, "code": "ACCOUNT_LOGIN_LOCKED", "message": "登入嘗試次數過多，請 30 分鐘後再試", "data": null, "errors": null, "timestamp": <字串>, "traceId": <字串>}`
- **AND** 回應沒有 `Retry-After` header
- **AND** 序列化後的 body 不含 `user@example.com`、「王小明」、該帳號的識別碼、送出請求的來源網路位址，不含上限次數 `10`、目前次數 `11`、鎖定秒數 `1800`、剩餘秒數或剩餘分鐘數（`message` 文字本身的「30」除外）、解鎖時刻，也沒有任何表示該 Email 是否已註冊的欄位或文字

#### Scenario: 英文介面收到英文訊息

- **WHEN** 被擋住的人以 `Accept-Language: en` 再送出一次登入
- **THEN** 回應的 `message` 為 `"Too many sign-in attempts. Try again in 30 minutes."`

### Requirement: 次數依來源網路位址分開計算

同一個正規化 Email 從另一個來源網路位址送出的登入 SHALL 有自己的次數，不受其他位址被擋住影響。來源網路位址取信任的反向代理之後的用戶端位址。

來源：規格 01-05 §登入與申請的嘗試次數 第 5 條；§已確認決議 Q21；Scenario「換一個來源網路位址不受擋住影響」；既有 capability `trusted-proxy-client-ip`。

#### Scenario: 換一個來源網路位址不受擋住影響

- **WHEN** 某個 Email 從來源網路位址 A 連續失敗十次、正被擋住，同一個 Email 從來源網路位址 B 以正確的密碼送出登入
- **THEN** 從 B 送出的登入回覆 `201`，設定登入憑證的三個 cookie
- **AND** 之後從 A 再送出一次，仍回覆 `429`

### Requirement: Google 登入、延續與欄位驗證失敗不受鎖定影響也不計次

用 Google 登入 SHALL 不受 Email 與密碼的擋住影響，MUST NOT 計入次數，成功時也 MUST NOT 把 Email 與密碼的失敗次數歸零；延續登入狀態與欄位驗證失敗（`422`）的請求 MUST NOT 計入次數，被擋住的人送出欄位驗證失敗的請求 SHALL 仍得到 `422`。

來源：規格 01-05 §登入與申請的嘗試次數 第 2 條「延續登入狀態」列、第 4、5 條，其中第 5 條「用 Google 登入不受影響」（解讀為 Google 登入不經過、也不改動 Email 與密碼的失敗計數，成功時同樣不歸零）；§卡控機制「用 Google 登入」「延續登入狀態失敗」；§邊界情況「連續十次登入失敗後被擋住」；§已確認決議 Q21；Scenario「被擋住時仍能用 Google 登入」「延續登入狀態失敗不計次」；`api-contract.md` §createSession §Request。

#### Scenario: 被擋住時仍能用 Google 登入

- **WHEN** 同一個人用 Email 與密碼連續失敗十次、正被擋住，帳號已連結 Google，從同一個來源網路位址完成 Google 登入
- **THEN** Google 登入成功，設定登入憑證的三個 cookie，落點為 `/dashboard/dashboard`

#### Scenario: Google 登入成功不讓 Email 與密碼的失敗次數歸零

- **WHEN** 同一個人從同一個來源網路位址以錯誤密碼失敗 9 次，接著完成一次 Google 登入，再以錯誤密碼送出 1 次，接著送出第 11 次 Email 與密碼登入
- **THEN** Google 登入成功
- **AND** Google 登入之後的第 1 次回覆 `401`、`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，第 11 次回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`

#### Scenario: 欄位驗證失敗不計次

- **WHEN** 同一個人從同一個來源網路位址送出 20 次缺少 `password` 欄位的登入請求，接著以正確的 Email 與密碼送出
- **THEN** 前 20 次都回覆 `422`、`code` 為 `"VALIDATION_FAILED"`
- **AND** 最後一次回覆 `201`

#### Scenario: 被擋住時欄位驗證失敗仍回 422

- **WHEN** 同一個人正被擋住，送出一個缺少 `password` 欄位的登入請求
- **THEN** 回覆 `422`、`code` 為 `"VALIDATION_FAILED"`，不是 `429`

### Requirement: 同時送出多筆不能多試

同一個正規化 Email 從同一個來源網路位址同時送出多筆登入時，一個擋住週期內 SHALL 最多只有 10 筆被判定帳號與密碼，其餘 SHALL 回 `429`。

來源：規格 01-05 §登入與申請的嘗試次數 第 1、5 條；`clarification.md` §檢查結論「邊界情況」（同時送出多筆以原子的檢查加計入防止繞過）。

#### Scenario: 同時送出二十筆只判定十筆

- **WHEN** 同一個人從同一個來源網路位址同時送出 20 筆錯誤密碼的登入
- **THEN** 恰好 10 筆回覆 `401`，其餘 10 筆回覆 `429`、`code` 為 `"ACCOUNT_LOGIN_LOCKED"`

### Requirement: 計數服務無法使用時放行登入

失敗次數的計數服務連不上或逾時時，系統 SHALL 照常判定這一次登入（回 `201` 或 `401`），MUST NOT 回 `429` 或 `5xx`，這一次 MUST NOT 計入；並 SHALL 寫一行 `WARNING` 紀錄，內容 MUST NOT 含 Email、來源網路位址、計數鍵或計數服務的位址。

來源：`clarification.md` Q1（維護者 2026-11-30 裁定）；ADR-004 D7；backend-agent-rules B9；`api-contract.md` §createSession「計數規則摘要」。

#### Scenario: 計數服務無法使用時放行登入、不計數並留下紀錄

- **WHEN** 計數服務連不上，使用者以正確的 Email 與密碼送出登入；另一個人以錯誤密碼送出 11 次
- **THEN** 正確密碼那一次回覆 `201`；錯誤密碼的 11 次都回覆 `401`，沒有任何一次是 `429` 或 `5xx`
- **AND** 每一次都寫出一行等級為 `WARNING` 的紀錄，紀錄不含送出的 Email、來源網路位址或計數服務的位址

### Requirement: 鎖定不新增任何角色可用的操作

登入失敗鎖定 SHALL 只作用在未登入的訪客以 Email 與密碼登入這一條路；任何角色都 MUST NOT 有查看失敗次數、查看被擋住的名單或解除擋住的操作。

來源：規格 01-05 §使用角色；§已確認決議 Q5；PRD `docs/specs/00-prd.mdx` §權限矩陣「01 帳號」列；`api-contract.md` §端點總覽。

#### Scenario: 沒有查看或解除擋住的端點

- **WHEN** 讀取匯出的 OpenAPI 文件
- **THEN** 除了 `createSession` 多宣告一個 `429` 回應之外，沒有任何操作的路徑、參數或回應欄位涉及失敗次數、擋住或解除擋住
