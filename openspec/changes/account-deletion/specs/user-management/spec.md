# Spec Delta

## ADDED Requirements

### Requirement: 刪除已停用的帳號

停用中、不是 Seeder 管理員的帳號，系統管理員確認刪除後，`DELETE /api/v1/users/{userId}` SHALL 回 `204` 且沒有 body；帳號的狀態成為「已刪除」（`deleted`），配發一個 6 個字元的短碼，從「全部狀態」的列表消失，畫面顯示「帳號已刪除」。刪除 MUST NOT 可以復原：沒有任何請求能把已刪除的帳號改回啟用或停用。

來源：06-01 §刪除帳號 第 1、2 條與條下註、§業務流程「刪除帳號」、Q14、Q17；Scenario 06-01-S64；ADR-008 D7；`api-contract.md` §deleteUser。

#### Scenario: 刪除已停用的帳號

- **WHEN** 帳號 B 已停用，系統管理員對 B 點擊「刪除」，在確認視窗點擊「刪除」
- **THEN** `DELETE /api/v1/users/{B}` 回覆 `204`、沒有 body，畫面顯示「帳號已刪除」
- **AND** 以「全部狀態」重查的列表沒有 B；`GET /api/v1/users/{B}` 回覆 `200`，`data.status` 為 `"deleted"`

#### Scenario: 刪除後的帳號只回短碼

- **WHEN** 帳號 B（姓名 `Ann Lin`、Email `ann@example.com`、系統角色 `user`）已停用，系統管理員刪除 B，再送出 `GET /api/v1/users/{B}`
- **THEN** `data` 恰為 `{"id": "<B>", "name": null, "email": null, "role": "user", "status": "deleted", "createdAt": "<B 的建立時間>", "isSeeder": false, "passwordSetupPending": false, "setupMailUnsent": false, "deletedCode": "<6 個字元>"}`
- **AND** `deletedCode` 只由 `23456789ABCDEFGHJKMNPQRSTUVWXYZ` 組成；回應不含 `Ann Lin`、`ann@example.com`、「已刪除的使用者」或 `@invalid`

#### Scenario: 短碼同一個帳號固定、不同帳號不同

- **WHEN** 帳號 B 與 C 都已停用，系統管理員先後刪除 B 與 C，再兩次讀取 `GET /api/v1/users?status=deleted`
- **THEN** B 與 C 的 `deletedCode` 不同，兩次讀到的 B 的 `deletedCode` 相同，C 的也相同

#### Scenario: 短碼撞號時重抽

- **WHEN** 已刪除的帳號 C 的短碼為 `7KQ2MX`，刪除帳號 B 時第一次抽到的短碼也是 `7KQ2MX`
- **THEN** 刪除成功，B 的 `deletedCode` 不是 `7KQ2MX`，C 的 `deletedCode` 仍是 `7KQ2MX`

#### Scenario: 兩次刪除同時配發到同一個短碼

- **WHEN** 已刪除的帳號 C 的短碼為 `7KQ2MX`，刪除帳號 B 時配發前的查詢沒有看到 C 的短碼（兩個交易同時配發），B 也拿到 `7KQ2MX`
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_UPDATE_CONFLICT"`、`data` 為 `null`；B 維持停用、什麼都沒有清除、沒有刪除請求紀錄與異動紀錄，C 的短碼仍是 `7KQ2MX`

#### Scenario: 刪除不存在的帳號

- **WHEN** 系統管理員分別送出 `DELETE /api/v1/users/{不存在的 UUID}` 與 `DELETE /api/v1/users/not-a-uuid`
- **THEN** 依序回覆 `404 NOT_FOUND` 與 `422 VALIDATION_FAILED`，錯誤外層的 `data` 為 `null`，沒有任何帳號被改動

### Requirement: 列上的刪除只出現在停用中的帳號並先確認

只有停用中的帳號那一列 SHALL 出現「刪除」，位在「啟用」的右邊；點了 SHALL 先開確認視窗，標題「確定要刪除 {姓名} 的帳號嗎？」，說明「刪除後無法復原：姓名與 Email 會被清除，對方再也無法登入。他留下的紀錄會保留。」，按鈕為「取消」與「刪除」，不需要輸入對方的資料。點視窗外 MUST NOT 關閉確認視窗。

來源：06-01 §刪除帳號 第 1、3 條與條下註、Q14、Q16；Scenario 06-01-S65、S67。

#### Scenario: 啟用中的帳號沒有刪除

- **WHEN** 帳號 B 啟用中、帳號 C 停用中，系統管理員檢視列表
- **THEN** B 那一列沒有「刪除」；C 那一列的操作由左至右是「編輯」、查看異動紀錄、「啟用」、「刪除」；Seeder 管理員那一列沒有「刪除」

#### Scenario: 取消刪除

- **WHEN** 系統管理員對已停用的帳號 B 點擊「刪除」，確認視窗已開啟，點擊「取消」
- **THEN** 確認視窗關閉，沒有送出刪除請求，B 維持停用，焦點回到 B 那一列的「刪除」

#### Scenario: 確認視窗的文字

- **WHEN** 系統管理員對已停用的帳號「Ann Lin」點擊「刪除」
- **THEN** 開啟的確認視窗標題為「確定要刪除 Ann Lin 的帳號嗎？」，說明為「刪除後無法復原：姓名與 Email 會被清除，對方再也無法登入。他留下的紀錄會保留。」，按鈕為「取消」與「刪除」，焦點在「刪除」，沒有任何輸入欄
- **AND** 介面語言為英文時，標題為 `Delete Ann Lin's account?`，說明為 `This can't be undone. Their name and email are erased and they can no longer sign in. Records they left stay.`，按鈕為 `Cancel` 與 `Delete`

### Requirement: 只能刪除已停用的帳號

刪除的帳號不是停用中（含確認前被另一位系統管理員重新啟用）時，系統 MUST 擋下：回 `409 ACCOUNT_USER_NOT_DEACTIVATED`，訊息依 `Accept-Language` 為「帳號未停用，無法刪除」或 `This account isn't deactivated, so it can't be deleted`，帳號維持原狀、沒有異動紀錄；不論是否經過頁面。頁面上確認視窗關閉、列表重查。

來源：06-01 §卡控機制「刪除的帳號不是停用狀態」、§邊界情況「系統管理員開著確認視窗時，帳號被另一位系統管理員重新啟用」；Scenario 06-01-S66、S68。

#### Scenario: 不經過頁面刪除啟用中的帳號

- **WHEN** 帳號 B 啟用中，系統管理員以 `Accept-Language: zh-TW` 不經過頁面送出 `DELETE /api/v1/users/{B}`
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_USER_NOT_DEACTIVATED"`、`message` 為「帳號未停用，無法刪除」、`data` 為 `null`，`Content-Language` 為 `zh-TW`
- **AND** B 維持啟用、姓名與 Email 不變，B 的異動紀錄沒有新增

#### Scenario: 確認前帳號被重新啟用

- **WHEN** 系統管理員對帳號 B 開著刪除的確認視窗，另一位系統管理員已把 B 重新啟用，點擊「刪除」
- **THEN** 確認視窗關閉，畫面顯示錯誤提示「帳號未停用，無法刪除」，沒有補充說明；列表重查後 B 那一列是「啟用」、出現「停用」、沒有「刪除」
- **AND** B 的異動紀錄沒有「刪除」

#### Scenario: 英文的擋下訊息

- **WHEN** 帳號 B 啟用中，系統管理員以 `Accept-Language: en` 送出 `DELETE /api/v1/users/{B}`
- **THEN** 回覆 `409 ACCOUNT_USER_NOT_DEACTIVATED`，`message` 為 `This account isn't deactivated, so it can't be deleted`，`Content-Language` 為 `en`

### Requirement: 對已刪除的帳號再刪除一次視為已完成

對已刪除的帳號送出刪除（含兩位系統管理員同時刪除同一個帳號的後到者）SHALL 回 `204`，MUST NOT 再改動帳號或短碼，MUST NOT 多留一筆「刪除」異動紀錄；頁面顯示與第一次刪除相同的「帳號已刪除」。

來源：06-01 §卡控機制「對已刪除的帳號再刪除一次」、§邊界情況「兩位系統管理員同時刪除同一個帳號」、Q20；Scenario 06-01-S69、S81。

#### Scenario: 兩位系統管理員同時刪除同一個帳號

- **WHEN** 帳號 B 已停用，兩位系統管理員同時對 B 送出刪除
- **THEN** 兩個請求都回覆 `204`；B 的狀態為 `deleted`，B 的短碼只配發一次，B 的異動紀錄恰有一筆 `deleted`
- **AND** 兩位系統管理員的頁面都顯示「帳號已刪除」，列表重查後沒有 B
- **AND** 在 SQLite 與 PostgreSQL 結果相同

#### Scenario: 不經過頁面再刪除一次

- **WHEN** 帳號 B 已刪除、`deletedCode` 為 `7KQ2MX`，系統管理員不經過頁面再送出 `DELETE /api/v1/users/{B}`
- **THEN** 回覆 `204`、沒有 body；B 的 `deletedCode` 仍是 `7KQ2MX`，B 的異動紀錄仍只有一筆 `deleted`

### Requirement: 刪除清掉帳號的所有個資

刪除 SHALL 在同一筆交易清掉這個帳號的姓名、Email、聯絡方式、頭像、本地密碼、Google 帳號回報的 Email、尚未驗證的新 Email，以及登入狀態紀錄裡的登入來源資訊，並作廢未使用的設定密碼連結與撤銷所有登入狀態；通知開關 MUST 照留。原本的 Email MUST 釋出。

來源：06-01 §刪除帳號 條下註、Q18；Scenario 06-01-S88；ADR-008 D7。

#### Scenario: 刪除時清掉其他個資

- **WHEN** 帳號 B 已停用，留有聯絡方式、頭像、Google 帳號回報的 Email、一筆尚未驗證的新 Email、三筆含登入來源資訊的登入狀態紀錄，以及兩個已關閉的通知開關，系統管理員刪除 B
- **THEN** B 不再保存原本的姓名、Email、聯絡方式、頭像參照、Google 帳號回報的 Email 與本地密碼；B 沒有待驗證的 Email 變更；B 的三筆登入狀態紀錄都還在、都已撤銷、登入來源資訊都為空
- **AND** B 的兩個通知開關仍是關閉
- **AND** 在 SQLite 與 PostgreSQL 結果相同

#### Scenario: 刪除讓設定密碼連結作廢

- **WHEN** 尚未設定密碼的帳號 A 有一條有效的設定密碼連結，系統管理員停用並刪除 A
- **THEN** 那條連結的檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`

### Requirement: 刪除解除 Google 連結

刪除 SHALL 一併解除這個帳號連結的 Google 帳號；之後那個 Google 帳號 SHALL 可以再連結到其他帳號，用它登入不會進入已刪除的帳號。

來源：06-01 §刪除帳號 條下註、Q19；Scenario 06-01-S89、S90；01-01-S28。

#### Scenario: 刪除時解除 Google 連結

- **WHEN** 帳號 B 已停用，連結了 Google 帳號 G，系統管理員刪除 B
- **THEN** B 不再連結任何 Google 帳號；以 G 完成 Google 登入回覆 `401 ACCOUNT_GOOGLE_REJECTED`，沒有進入平台

#### Scenario: 解除後的 Google 帳號可以連到新帳號

- **WHEN** 帳號 B 刪除前連結 Google 帳號 G、Email 為 `ann@example.com`；系統管理員以 `ann@example.com` 建立新帳號 C，C 設定密碼並登入後在個人設定連結 G
- **THEN** 連結成功；C 之後用 G 登入，進入平台的是 C

### Requirement: 刪除中途失敗不留部分結果

刪除的任何一步失敗（異動紀錄或稽核個資清除寫不進去、資料庫錯誤、短碼連續撞號）時，整筆刪除 MUST 一併失敗：回 `500 INTERNAL_ERROR`（寫入衝突，含兩個交易同時配發到同一個短碼，回 `409 ACCOUNT_UPDATE_CONFLICT`），帳號維持停用，個資、Google 連結、登入狀態與稽核紀錄都與刪除前相同。

來源：06-01 §卡控機制「帳號異動的異動紀錄沒有留下」；06-02 §卡控機制；`api-contract.md` §deleteUser §錯誤。

#### Scenario: 刪除的紀錄寫不進去

- **WHEN** 異動紀錄無法寫入，帳號 B 已停用並連結 Google 帳號，系統管理員在確認視窗點擊「刪除」
- **THEN** 回覆 `500 INTERNAL_ERROR`；確認視窗不關閉，畫面顯示「這次的變更沒有儲存」與「平台暫時沒有回應，帳號維持原狀。請稍後再試。」
- **AND** B 維持停用，姓名、Email、聯絡方式、頭像參照、Google 連結都與刪除前相同，`deletedCode` 為 `null`，稽核紀錄的筆數與內容都與刪除前相同
- **AND** 在 SQLite 與 PostgreSQL 結果相同

#### Scenario: 短碼連續撞號

- **WHEN** 刪除帳號 B 時連續 5 次抽到的短碼都已被其他已刪除的帳號使用
- **THEN** 回覆 `500 INTERNAL_ERROR`，B 維持停用、什麼都沒有清除

### Requirement: 已刪除的帳號無法登入

已刪除的帳號 MUST NOT 以刪除前的 Email 與密碼、Google 帳號或刪除前留下的登入狀態進入平台；以刪除前的登入狀態操作 SHALL 回 `401 AUTH_REQUIRED`，畫面回到登入頁。

來源：06-01 §卡控機制「已刪除的帳號以任何方式登入」；Scenario 06-01-S70、S85。

#### Scenario: 已刪除的帳號無法登入

- **WHEN** 帳號 B 已刪除，以 B 刪除前的 Email 與密碼送出登入
- **THEN** 回覆 `401`，`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，`message` 與 Email 或密碼打錯時相同，沒有設定任何登入憑證

#### Scenario: 以刪除前的登入狀態操作

- **WHEN** 帳號 B 已刪除，手上留有 B 停用前取得的登入 cookie，以它開啟任何需要登入的頁面
- **THEN** 請求回覆 `401 AUTH_REQUIRED`，畫面回到登入頁

### Requirement: 刪除後原 Email 可以再用

已刪除帳號原本的 Email SHALL 可以再拿來新增帳號；新帳號與已刪除的帳號 MUST NOT 相連，新帳號的異動紀錄只有它自己的紀錄。

來源：06-01 §刪除帳號 條下註、§邊界情況「刪除後用同一個 Email 新增帳號」、Q14；Scenario 06-01-S75。

#### Scenario: 刪除後重用 Email

- **WHEN** 已刪除的帳號 B 原本使用 `ann@example.com`，系統管理員新增帳號並填寫 `ann@example.com`
- **THEN** 回覆 `201`，新帳號的 `id` 不是 B 的 `id`、`deletedCode` 為 `null`；新帳號的異動紀錄恰有一筆 `created`，看不到 B 的任何紀錄

### Requirement: 已刪除的帳號在列表上只剩查看異動紀錄

在「已刪除」篩選下，已刪除帳號那一列 SHALL 顯示姓名「已刪除的使用者 #{短碼}」（英文介面 `Deleted user #{code}`，一般字重、次要文字色）、Email「—」、狀態「已刪除」，系統角色與建立時間照舊；那一列 MUST 只有「查看異動紀錄」。

來源：06-01 §帳號列表 條下註「已刪除的帳號」、§資料欄位「帳號狀態」、Q17；Scenario 06-01-S71。

#### Scenario: 已刪除的帳號沒有其他操作

- **WHEN** 帳號 B 已刪除、短碼為 `7KQ2MX`，系統管理員在「已刪除」篩選下檢視 B 那一列
- **THEN** 姓名格為「已刪除的使用者 #7KQ2MX」、Email 格為「—」、狀態為「已刪除」，系統角色與建立時間照常
- **AND** 那一列只有「查看異動紀錄」，可讀名稱為「查看 已刪除的使用者 #7KQ2MX 的異動紀錄」；沒有編輯、重發設定密碼信、停用、啟用或刪除

#### Scenario: 英文介面的已刪除帳號

- **WHEN** 介面語言為英文，帳號 B 已刪除、短碼為 `7KQ2MX`，系統管理員在 `Deleted` 篩選下檢視 B 那一列
- **THEN** 姓名格為 `Deleted user #7KQ2MX`，狀態為 `Deleted`

### Requirement: 已刪除的帳號不能再變更

對已刪除的帳號編輯、啟用、停用或重發設定密碼信 MUST 回 `409 ACCOUNT_USER_DELETED`，在比較任何值之前判斷，什麼都不寫、沒有異動紀錄、不寄信、不產生連結。頁面上（列表過時）遇到時 SHALL 關閉對話框、重查列表，顯示「這次的變更沒有儲存」與「同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。」。

來源：06-01 §刪除帳號 條下註、§卡控機制「對已刪除的帳號編輯、啟用、停用或重發設定密碼信」；Scenario 06-01-S72、S78、S79、S80。

#### Scenario: 不經過頁面啟用已刪除的帳號

- **WHEN** 帳號 B 已刪除，系統管理員不經過頁面送出 `PUT /api/v1/users/{B}/account-status`，body 為 `{"status": "active"}`
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_USER_DELETED"`、`data` 為 `null`；B 的 `status` 仍為 `"deleted"`，異動紀錄沒有新增

#### Scenario: 不經過頁面編輯已刪除的帳號

- **WHEN** 帳號 B 已刪除，系統管理員不經過頁面送出 `PUT /api/v1/users/{B}`，body 為 `{"name": "Ann", "email": "ann2@example.com", "role": "user"}`
- **THEN** 回覆 `409 ACCOUNT_USER_DELETED`；B 的 `status` 仍為 `"deleted"`、`name` 與 `email` 仍為 `null`，`ann2@example.com` 仍可用來新增帳號，異動紀錄沒有新增

#### Scenario: 不經過頁面停用已刪除的帳號

- **WHEN** 帳號 B 已刪除，系統管理員不經過頁面送出 `PUT /api/v1/users/{B}/account-status`，body 為 `{"status": "inactive"}`
- **THEN** 回覆 `409 ACCOUNT_USER_DELETED`（不是 `200`），B 的 `status` 仍為 `"deleted"`，異動紀錄沒有新增

#### Scenario: 不經過頁面對已刪除的帳號重發

- **WHEN** 帳號 B 刪除前尚未設定密碼，B 已刪除，系統管理員不經過頁面送出 `POST /api/v1/users/{B}/password-setup-mails`，body 為 `{}`
- **THEN** 回覆 `409 ACCOUNT_USER_DELETED`（不是 `ACCOUNT_SETUP_NOT_PENDING`），沒有寄信、沒有產生任何連結、異動紀錄沒有新增

#### Scenario: 列表過時時對已刪除的帳號寫入

- **WHEN** 列表仍顯示帳號 B 為停用，B 其實已被另一位系統管理員刪除，系統管理員點 B 的「啟用」
- **THEN** 請求回覆 `409 ACCOUNT_USER_DELETED`；畫面顯示錯誤提示「這次的變更沒有儲存」與「同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。」，列表重查後沒有 B

### Requirement: 刪除後異動紀錄的個資顯示已清除

帳號刪除後，這個帳號的異動紀錄 SHALL 仍可開啟；「新增」與「編輯」紀錄裡的姓名與 Email 每一個都顯示「已清除」，與保留期滿的外觀相同、不透露原因；最上面多一筆只有時間、操作類型「刪除」與操作者的紀錄，沒有變更前後的差異。

來源：06-01 §異動紀錄 條下註、§刪除帳號 條下註、Q13；Scenario 06-01-S74；06-02-S73。

#### Scenario: 刪除時一併清除紀錄裡的個資

- **WHEN** 帳號 B（姓名 `Ann Lin`、Email `ann@example.com`）有一筆「新增」紀錄，系統管理員 `Ben Chen` 刪除 B 後開啟 B 的異動紀錄
- **THEN** `GET /api/v1/users/{B}/account-changes` 回覆 `200`；最上面一筆 `action` 為 `deleted`、`changes` 為空陣列、`actor` 為 `{"id": "<Ben 的 id>", "name": "Ben Chen", "deletedCode": null}`；`created` 那一筆 `name`、`email` 兩項的 `after` 為 `null`、`afterRemoved` 為 `true`，`role` 與 `status` 兩項照原值
- **AND** 面板副標為「目標帳號：已刪除的使用者 #<B 的短碼>」，最上面是錯誤色徽章「刪除」與「操作者：Ben Chen」、沒有差異區塊；「新增」那一筆顯示「姓名：已清除」「電子郵件：已清除」
- **AND** 回應與畫面都不含 `Ann Lin` 或 `ann@example.com`

### Requirement: 列表涵蓋全平台帳號並標出已刪除

帳號列表 SHALL 涵蓋全平台的帳號，不受任務成員關係限制；每列顯示姓名、Email、系統角色（「平台成員」或「系統管理員」）、狀態（「啟用」「停用」或「已刪除」）、建立時間（YYYY-MM-DD）與操作。列表與單一帳號回應的每一筆 MUST 恰好是十個欄位：`id`、`name`、`email`、`role`、`status`、`createdAt`、`isSeeder`、`passwordSetupPending`、`setupMailUnsent`、`deletedCode`。`status` 為 `deleted` 時 `name`、`email` MUST 為 `null`、`deletedCode` 為短碼；其他狀態 `deletedCode` MUST 為 `null`。

來源：06-01 §帳號列表、§資料欄位、Q15、Q17；Scenario 06-01-S09；`api-contract.md` §共用的回應形狀 `ManagedUserData`。

#### Scenario: 列出所有帳號

- **WHEN** 平台上有未參與任何任務的帳號，系統管理員開啟帳號列表
- **THEN** 列表包含每個未刪除的帳號，每列顯示姓名、Email、系統角色、狀態與建立時間；停用的帳號留在列表、狀態為「停用」

#### Scenario: 帳號回應只含十個欄位

- **WHEN** 系統管理員送出 `GET /api/v1/users`、`GET /api/v1/users?status=deleted` 與 `GET /api/v1/users/{userId}`
- **THEN** 列表 `data.items` 的每一筆與單一帳號的 `data` 都恰好有上述十個鍵，沒有密碼雜湊、Google 識別、Google Email、憑證版本、聯絡方式、頭像、匿名化時間、更新時間、存放的改寫姓名或改寫 Email，或任何設定密碼連結

#### Scenario: 未刪除的帳號沒有短碼

- **WHEN** 帳號 B 啟用中、帳號 C 停用中，系統管理員送出 `GET /api/v1/users`
- **THEN** B 與 C 的 `deletedCode` 都是 `null`，`name`、`email` 都是字串

### Requirement: 只有不存在的帳號回 404

`GET /api/v1/users/{userId}`、`PUT /api/v1/users/{userId}`、`PUT /api/v1/users/{userId}/account-status`、`POST /api/v1/users/{userId}/password-setup-mails`、`GET /api/v1/users/{userId}/account-changes`、`DELETE /api/v1/users/{userId}` 對不存在的帳號 SHALL 回 `404 NOT_FOUND`，訊息與路由找不到相同；`userId` 不是 UUID 時回 `422 VALIDATION_FAILED`。已刪除的帳號 MUST NOT 回 `404`：讀取單一帳號與異動紀錄回 `200`，寫入依「已刪除的帳號不能再變更」與「對已刪除的帳號再刪除一次視為已完成」處理。

來源：06-01 §帳號列表、§異動紀錄 條下註「已刪除帳號的異動紀錄仍然可以開啟」、§卡控機制；`api-contract.md` §getUser、§listAccountChanges。

#### Scenario: 讀取單一帳號

- **WHEN** 系統管理員送出 `GET /api/v1/users/{userId}`，`userId` 是一個啟用中的帳號
- **THEN** 回覆 `200`，`data` 是該帳號的十個欄位，值與列表中那一列相同

#### Scenario: 已刪除的帳號可以讀取

- **WHEN** 帳號 X 已刪除，系統管理員分別送出 `GET /api/v1/users/{X}` 與 `GET /api/v1/users/{X}/account-changes`
- **THEN** 兩個請求都回覆 `200`；前者的 `data.status` 為 `"deleted"`、`name` 與 `email` 為 `null`、`deletedCode` 為 X 的短碼，後者的 `data.items` 第一筆 `action` 為 `deleted`

#### Scenario: 不存在的帳號回找不到

- **WHEN** 系統管理員對一個不存在的 UUID 分別送出讀取、編輯、停用、重發、讀取異動紀錄與刪除
- **THEN** 六個請求都回覆 `404`，`code` 為 `"NOT_FOUND"`，`message` 與路由找不到相同，`data` 為 `null`

#### Scenario: 帳號識別碼不是 UUID

- **WHEN** 系統管理員送出 `GET /api/v1/users/not-a-uuid`
- **THEN** 回覆 `422 VALIDATION_FAILED`

## MODIFIED Requirements

### Requirement: 讀取帳號須具備目前的系統管理員角色與查看權限

`GET /api/v1/users`、`GET /api/v1/users/{userId}`、`GET /api/v1/users/{userId}/account-changes` SHALL 只讓請求當下在資料庫中仍是系統管理員（含 Seeder 管理員）的帳號讀取。系統 MUST 依資料庫當下的角色判斷，不信任登入憑證內的角色；沒有可通行的登入狀態回 `401 AUTH_REQUIRED`，平台成員回 `403 PERMISSION_DENIED`，兩者錯誤外層的 `data` 都 MUST 為 `null`。

來源：06-01 §存取與分頁切換、§卡控機制 第 2、3 條；Scenario 06-01-S05、S06。

#### Scenario: 平台成員直接讀取

- **WHEN** 平台成員不經過頁面，分別送出 `GET /api/v1/users`、`GET /api/v1/users/{userId}`、`GET /api/v1/users/{userId}/account-changes`
- **THEN** 三個請求都回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，`data` 為 `null`，回應中沒有任何帳號的姓名、Email 或異動紀錄

#### Scenario: 被降級的系統管理員以有效憑證讀取

- **WHEN** 系統管理員 A 仍在登入中，另一位系統管理員已把 A 降為平台成員，A 重新整理帳號列表
- **THEN** `GET /api/v1/users` 回覆 `403 PERMISSION_DENIED`，畫面導向 `/dashboard/dashboard`，看不到任何帳號資料，不必等登入狀態到期

#### Scenario: 未登入直接讀取

- **WHEN** 沒有登入 cookie 的請求送出 `GET /api/v1/users`
- **THEN** 回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`

#### Scenario: 標記員拿不到任何帳號或任務資料

- **WHEN** 只有標記員任務角色的平台成員送出本頁八個端點中的任何一個
- **THEN** 每個請求都回覆 `403 PERMISSION_DENIED`、`data` 為 `null`，回應不含任何帳號、短碼、任務、資料集、標準答案或測試集標記；`DELETE /api/v1/users/{userId}` 的目標帳號維持原狀

### Requirement: 窄螢幕仍可完成帳號管理

在 767px 以下的寬度，系統管理員 SHALL 仍能完成搜尋、篩選、新增、編輯、停用、啟用與刪除帳號；頁面本身 MUST NOT 出現橫向捲軸，表格放不下時由表格容器橫向捲動。刪除的確認視窗在這個寬度 SHALL 貼齊兩側留白，「刪除」在上、「取消」在下，各自整寬。

來源：06-01 §存取與分頁切換、§邊界情況「以手機寬度開啟」；Scenario 06-01-S08、S86、S87。

#### Scenario: 以手機寬度管理帳號

- **WHEN** 系統管理員以 390px 寬度開啟頁面，依序搜尋、篩選、新增、編輯、停用並啟用帳號
- **THEN** 每項操作都完成且畫面反映結果，文件寬度不大於視窗寬度

#### Scenario: 以手機寬度開啟刪除

- **WHEN** 系統管理員以 390px 寬度開啟頁面，帳號 B 已停用，捲動表格容器點擊 B 的「刪除」
- **THEN** 顯示刪除的確認視窗，「刪除」在「取消」上方、兩者各自整寬，都完整落在視窗內、可以點擊；文件寬度不大於視窗寬度

#### Scenario: 以手機寬度完成刪除

- **WHEN** 系統管理員以 390px 寬度開啟頁面，已對停用的帳號 B 點擊「刪除」，確認視窗已開啟，點擊確認視窗的「刪除」
- **THEN** `DELETE /api/v1/users/{B}` 回覆 `204`，畫面顯示「帳號已刪除」，B 的狀態為「已刪除」、從「全部狀態」的列表消失

### Requirement: 以關鍵字搜尋帳號

系統 SHALL 以關鍵字同時比對未刪除帳號的姓名與 Email，採部分符合、不分大小寫；關鍵字中的 `%`、`_`、`\` MUST 當一般字元。已刪除的帳號 MUST NOT 被關鍵字比對到，也不比對它存放的改寫值。沒有符合的帳號時，系統 SHALL 顯示「找不到符合條件的使用者」「請嘗試清除篩選條件或使用不同的關鍵字」與「清除篩選」，不顯示錯誤；點「清除篩選」清空關鍵字與兩個篩選。

來源：06-01 §帳號列表 第 1、4、5 條與條下註「關鍵字搜尋比對不到已刪除的帳號」、§邊界情況「篩選後沒有任何帳號」；Scenario 06-01-S10、S11、S84。

#### Scenario: 不分大小寫的部分比對

- **WHEN** 列表中有姓名含「Lin」的帳號，系統管理員搜尋「lin」
- **THEN** 只顯示姓名或 Email 含「lin」的帳號，不分大小寫

#### Scenario: 沒有符合的帳號

- **WHEN** 沒有任何帳號符合關鍵字，系統管理員送出搜尋
- **THEN** `GET /api/v1/users` 回覆 `200`、`data.items` 為空陣列，畫面顯示「找不到符合條件的使用者」與「清除篩選」，不顯示錯誤
- **AND** 點「清除篩選」後搜尋框清空、兩個篩選回到「全部角色」「全部狀態」，網址沒有 `q`、`role`、`status`

#### Scenario: 關鍵字中的萬用字元當一般字元

- **WHEN** 沒有任何帳號的姓名或 Email 含 `%`，系統管理員搜尋 `%`
- **THEN** `data.items` 為空陣列，`data.total` 為 0

#### Scenario: 搜尋比對不到已刪除的帳號

- **WHEN** 帳號 B 原本姓名含「Lin」，B 已被刪除，系統管理員在「已刪除」篩選下搜尋「lin」，再分別搜尋「已刪除」與 `invalid`
- **THEN** 三次的 `GET /api/v1/users` 都回覆 `200`，`data.items` 不含 B；畫面顯示「找不到符合條件的使用者」與「清除篩選」，不顯示錯誤

### Requirement: 依帳號狀態篩選

系統 SHALL 支援依帳號狀態篩選，畫面選項依序為「全部狀態」「啟用」「停用」「已刪除」，對應 API 與網址的不給、`active`、`inactive`、`deleted`；「全部狀態」 MUST 只含啟用與停用，已刪除的帳號只在選「已刪除」時出現。API MUST 以 `422 VALIDATION_FAILED` 拒絕其他值；換頁時與其他條件一併保留。

來源：06-01 §帳號列表 第 3 條、§邊界情況「狀態篩選選已刪除但沒有任何已刪除的帳號」、§已確認決議 Q3、Q15；Scenario 06-01-S13、S73、S82、S83；clarification 技術預設 UI-12。

#### Scenario: 只看停用的帳號

- **WHEN** 列表中同時有啟用與停用的帳號，系統管理員在狀態篩選選擇「停用」
- **THEN** 列表只顯示停用的帳號，網址帶 `status=inactive`

#### Scenario: 換頁後保留狀態篩選

- **WHEN** 系統管理員篩選「停用」後換頁
- **THEN** 狀態篩選條件不變，網址仍帶 `status=inactive`

#### Scenario: 預設列表不列已刪除的帳號

- **WHEN** 帳號 B 已刪除、帳號 C 停用，系統管理員以「全部狀態」開啟列表
- **THEN** 列表看到 C、看不到 B；`GET /api/v1/users`（沒有 `status`）的 `data.items` 不含 B，`data.total` 不計 B

#### Scenario: 只看已刪除的帳號

- **WHEN** 帳號 B 已刪除、帳號 C 停用，系統管理員在狀態篩選選擇「已刪除」
- **THEN** 列表只看到 B，網址帶 `status=deleted`；狀態篩選的選項由上而下為「全部狀態」「啟用」「停用」「已刪除」

#### Scenario: 沒有已刪除的帳號

- **WHEN** 平台上沒有任何已刪除的帳號，系統管理員在狀態篩選選擇「已刪除」
- **THEN** `GET /api/v1/users?status=deleted` 回覆 `200`、`data.items` 為空陣列、`data.total` 為 0；畫面顯示「找不到符合條件的使用者」與「清除篩選」，不顯示錯誤

#### Scenario: 不存在的狀態篩選值

- **WHEN** 系統管理員送出 `GET /api/v1/users?status=removed`
- **THEN** 回覆 `422`，`code` 為 `"VALIDATION_FAILED"`

### Requirement: 每次帳號異動都寫入異動紀錄

新增、編輯、角色變更、停用、啟用、生效的重發設定密碼信與刪除 SHALL 各寫一筆異動紀錄（時間、操作類型、操作者、變更前後的差異；「刪除」沒有差異），與異動在同一筆交易；一次儲存同時改了姓名或 Email 與系統角色時寫「編輯」與「角色變更」兩筆。紀錄寫不進去時異動 MUST 一併失敗、回 `500 INTERNAL_ERROR`，帳號維持原狀。

來源：06-01 §異動紀錄 條下註（七種操作類型）、§卡控機制「帳號異動的異動紀錄沒有留下」；Scenario 06-01-S51、S52、S53、S74。

#### Scenario: 五種異動各留一筆

- **WHEN** 系統管理員對帳號 B 依序新增、編輯姓名、停用、啟用，並變更 B 的系統角色，開啟 B 的異動紀錄
- **THEN** 看到五筆紀錄，`action` 依新到舊為 `roleChanged`、`activated`、`deactivated`、`updated`、`created`，各含時間、操作類型、操作者與變更前後的差異；畫面上的操作類型依序顯示「角色變更」「啟用」「停用」「編輯」「新增」（AL-05、AL-04、AL-03、AL-02、AL-01），每筆有「操作者：{名稱}」（AL-07）

#### Scenario: 重發成功留下紀錄

- **WHEN** 系統管理員已成功對帳號 A 重發設定密碼信，開啟 A 的異動紀錄
- **THEN** 最新一筆的 `action` 為 `setupMailResent`、`changes` 為空陣列；畫面顯示「重發設定密碼信」與「已產生新的設定密碼連結，舊連結已失效。」（AL-06、AL-15），不含連結

#### Scenario: 紀錄寫入失敗

- **WHEN** 異動紀錄無法寫入，系統管理員停用帳號 B
- **THEN** 回覆 `500 INTERNAL_ERROR`，畫面顯示「這次的變更沒有儲存」與「平台暫時沒有回應，帳號維持原狀。請稍後再試。」（ER-13、ER-15），B 維持「啟用」，B 的登入狀態沒有失效

#### Scenario: 刪除留下一筆沒有差異的紀錄

- **WHEN** 系統管理員刪除已停用的帳號 B，開啟 B 的異動紀錄
- **THEN** 最新一筆的 `action` 為 `deleted`、`changes` 為空陣列；畫面的操作類型徽章為「刪除」（英文介面 `Deleted`），只有時間、操作類型與「操作者：{名稱}」，沒有差異區塊

### Requirement: 其他異動不受清除影響

「停用」「啟用」「角色變更」「重發設定密碼信」「刪除」五種紀錄與操作者 MUST NOT 因個資清除而改變；`role`、`status` 兩個欄位的 `beforeRemoved`、`afterRemoved` MUST 永遠是 `false`。操作者是未刪除的帳號時顯示他目前的姓名；操作者的帳號已被刪除時，`actor.name` MUST 為 `null`、`actor.deletedCode` 為他的短碼，畫面顯示「已刪除的使用者 #{短碼}」。

來源：規格 06-01 §異動紀錄 條下註「操作者的帳號後來被刪除時」、§邊界情況「停用、啟用、角色變更、重發設定密碼信的紀錄寫下已超過 13 個月」「做過操作的系統管理員後來被刪除」、Q13、Q17；Scenario 06-01-S63、S76；規格 06-02 §稽核事件與保存期限 第 4 條。

#### Scenario: 其他異動不受清除影響

- **WHEN** 帳號 B 的「停用」紀錄寫下已超過 13 個月，每天的清除跑完後，系統管理員開啟 B 的異動紀錄
- **THEN** 該筆 `changes` 恰為 `[{"field": "status", "before": "active", "after": "inactive", "beforeRemoved": false, "afterRemoved": false}]`
- **AND** 面板那一筆照舊顯示「停用」與狀態的前後值，沒有任何「已清除」

#### Scenario: 操作者名稱不受清除影響

- **WHEN** 系統管理員 A（目前姓名 `Ben Chen`）寫下的「編輯」紀錄已被清除姓名與 Email，系統管理員開啟該帳號的異動紀錄
- **THEN** 該筆 `actor` 為 `{"id": "<A 的 id>", "name": "Ben Chen", "deletedCode": null}`，面板顯示「操作者：Ben Chen」

#### Scenario: 已刪除的操作者

- **WHEN** 系統管理員 A 停用過帳號 C，之後 A 被停用並刪除、短碼為 `R4TW9P`，系統管理員開啟 C 的異動紀錄
- **THEN** 那筆 `deactivated` 的 `actor` 恰為 `{"id": "<A 的 id>", "name": null, "deletedCode": "R4TW9P"}`，與 A 在 `GET /api/v1/users?status=deleted` 的 `deletedCode` 相同
- **AND** 面板那一筆顯示「操作者：已刪除的使用者 #R4TW9P」，與 A 在「已刪除」篩選下那一列的姓名相同；回應與畫面不含 A 原本的姓名

### Requirement: 異動帳號須另具備管理權限才會被接受

`POST /api/v1/users`、`PUT /api/v1/users/{userId}`、`PUT /api/v1/users/{userId}/account-status`、`POST /api/v1/users/{userId}/password-setup-mails`、`DELETE /api/v1/users/{userId}` SHALL 只接受請求當下是系統管理員的帳號；兩項使用者管理權限對系統管理員固定同開（06-01 Q12）。平台成員回 `403 PERMISSION_DENIED`，帶登入 cookie 卻沒有有效 CSRF 標頭回 `403 CSRF_FAILED`，沒有可通行的登入狀態回 `401 AUTH_REQUIRED`，三者都 MUST NOT 改動任何資料。

來源：06-01 §存取與分頁切換 條下註、§卡控機制 第 3 條、§已確認決議 Q12；Scenario 06-01-S07；PRD §權限矩陣「06 使用者管理」系統管理員 `D`。

#### Scenario: 被降級的系統管理員送出異動

- **WHEN** 系統管理員 A 仍在登入中，另一位系統管理員已把 A 降為平台成員，A 停用某個帳號
- **THEN** 回覆 `403 PERMISSION_DENIED`，該帳號維持「啟用」；畫面導向 `/dashboard/dashboard`

#### Scenario: 沒有 CSRF 標頭的異動

- **WHEN** 系統管理員帶著登入 cookie、不帶 CSRF 標頭送出 `POST /api/v1/users`
- **THEN** 回覆 `403`，`code` 為 `"CSRF_FAILED"`，沒有建立帳號、沒有寄信

#### Scenario: 沒有權限的刪除

- **WHEN** 帳號 B 已停用；平台成員送出 `DELETE /api/v1/users/{B}`，系統管理員帶登入 cookie 但不帶 CSRF 標頭送出同一個請求，沒有登入 cookie 的請求也送出同一個請求
- **THEN** 依序回覆 `403 PERMISSION_DENIED`、`403 CSRF_FAILED`、`401 AUTH_REQUIRED`，錯誤外層的 `data` 都為 `null`；B 維持停用，姓名與 Email 不變，異動紀錄沒有新增

### Requirement: Seeder 管理員不能被停用、降級或移除保護

系統 MUST 拒絕停用、降級或刪除 Seeder 管理員，也 MUST 拒絕取消其 Seeder 管理員身分：經由 API 回 `409 ACCOUNT_SEEDER_PROTECTED`、什麼都不寫；繞過 API 直接寫入資料庫時，SQLite 與 PostgreSQL 都 MUST 拒絕。頁面上 Seeder 管理員那一列的「停用」 SHALL 呈不可用並說明「Seeder 管理員不可停用」，點了不開確認視窗；那一列 MUST NOT 有「刪除」。

來源：06-01 §停用與啟用 條下註、§刪除帳號 條下註、§卡控機制「停用、降級、刪除 Seeder 管理員」；Scenario 06-01-S33、S38、S39；ui-design §已核可例外 E-5。

#### Scenario: 降級 Seeder 管理員

- **WHEN** 系統管理員把 Seeder 管理員的系統角色改為平台成員並儲存
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_SEEDER_PROTECTED"`；畫面顯示「Seeder 管理員不可降為平台成員」與「Seeder 管理員是平台部署時建立的第一位系統管理員，讓平台永遠保有一位管理者。」（ER-08、ER-09），表單保留，系統角色不變

#### Scenario: 停用 Seeder 管理員

- **WHEN** 系統管理員檢視 Seeder 管理員那一列並點「停用」，另外不經過頁面送出停用該帳號的請求
- **THEN** 「停用」為 `aria-disabled="true"`、可讀名稱與滑鼠提示為「Seeder 管理員不可停用」，沒有開啟確認視窗；不經頁面的請求回覆 `409 ACCOUNT_SEEDER_PROTECTED`，帳號維持「啟用」

#### Scenario: 移除 Seeder 管理員的保護

- **WHEN** 平台有 Seeder 管理員，不經過頁面直接對資料庫刪除該帳號、把其 Seeder 標記改為否、把其停用或把其系統角色改為 `user`，在 SQLite 與 PostgreSQL 各試一次
- **THEN** 每一次寫入都被資料庫拒絕，Seeder 管理員維持不變
- **AND** `PUT /api/v1/users/{userId}` 的 body 帶 `isSeeder` 時回覆 `422 VALIDATION_FAILED`

#### Scenario: 刪除 Seeder 管理員

- **WHEN** 系統管理員不經過頁面送出 `DELETE /api/v1/users/{Seeder 管理員的 id}`
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_SEEDER_PROTECTED"`；Seeder 管理員維持啟用，姓名、Email 與 Seeder 身分不變，`deletedCode` 為 `null`，異動紀錄沒有新增

## REMOVED Requirements

### Requirement: 列表涵蓋全平台帳號

**Reason**: 帳號多了「已刪除」狀態，回應由九個欄位改為十個（加 `deletedCode`，已刪除時 `name`、`email` 為 `null`），既有 Scenario「帳號回應只含九個欄位」不再成立（06-01 Q15、Q17）。

**Migration**: 改由「列表涵蓋全平台帳號並標出已刪除」取代；「列出所有帳號」（06-01-S09）原樣移入，九個欄位的斷言改為十個欄位。

### Requirement: 找不到或已匿名化的帳號回 404

**Reason**: 已刪除（已匿名化）的帳號不再回 `404`：讀取回 `200`，寫入回 `409 ACCOUNT_USER_DELETED` 或視為已完成的 `204`（06-01 §異動紀錄、§卡控機制、Q20），既有 Scenario「已匿名化的帳號不在列表且回找不到」不再成立。

**Migration**: 改由「只有不存在的帳號回 404」「已刪除的帳號不能再變更」「對已刪除的帳號再刪除一次視為已完成」取代；「讀取單一帳號」「帳號識別碼不是 UUID」原樣移入，已匿名化的操作者改由「其他異動不受清除影響」顯示短碼。
