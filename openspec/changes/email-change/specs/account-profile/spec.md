# Spec Delta

## MODIFIED Requirements

### Requirement: 個人資料只回本人可見且遮蔽過的欄位

`GET /api/v1/current-profile` SHALL 回 `200`，`data` 恰好含 `name`、`contactInfo`、`maskedEmail`、`hasPassword`、`googleLinked`、`googleEmail`、`pendingEmailChange`、`emailChangeAvailable` 八個欄位，內容都屬於呼叫者自己的帳號。回應 MUST NOT 含目前的完整 Email、密碼雜湊、Google 帳號的內部識別、憑證版本、系統角色、帳號狀態、換 Email 連結的權杖、雜湊或到期時間，或任何帳號、登入狀態識別碼。三種系統角色讀到的欄位相同。

來源：規格 01-04 §個人資料 第 1 條、§換 Email 第 10、14 條、§資料欄位、§資料欄位 的註「這一頁不顯示也不編輯系統角色、帳號狀態」、Q46；PRD §權限矩陣「01 帳號」`R (o)`；`api-contract.md` §getCurrentProfile Response、§欄位遮蔽；security-agent-rules S4。

#### Scenario: 個人資料的回應只含六個欄位

- **WHEN** Email 為 `ms.chen@gmail.com`、姓名「陳小明」、聯絡方式為空、有本地密碼、沒有連結 Google、沒有待驗證的 Email 變更的平台成員，在有設定寄信服務的部署送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"name": "陳小明", "contactInfo": "", "maskedEmail": "ms.***@gmail.com", "hasPassword": true, "googleLinked": false, "googleEmail": null, "pendingEmailChange": null, "emailChangeAvailable": true}`
- **AND** 回應 body 序列化後不含 `ms.chen@gmail.com`，也沒有 `email`、`hashedPassword`、`googleSubject`、`credentialVersion`、`role`、`isActive`、`isSeeder`、`id` 任何一個頂層鍵

#### Scenario: Email 遮住本地部分

- **WHEN** 帳號 Email 分別為 `ms.chen@gmail.com`、`abcd@example.org`、`abc@example.org`、`a@example.org`，各自送出 `GET /api/v1/current-profile`
- **THEN** `data.maskedEmail` 依序是 `ms.***@gmail.com`、`abc***@example.org`、`a***@example.org`、`a***@example.org`

#### Scenario: 系統管理員讀到相同形狀的個人資料

- **WHEN** 系統管理員與 Seeder 管理員各自送出 `GET /api/v1/current-profile`
- **THEN** 兩者的 `data` 都恰好含同樣八個鍵，內容是各自帳號的資料

#### Scenario: 個人設定頁的 Email 只顯示遮蔽字串

- **WHEN** Email 為 `ms.chen@gmail.com` 的使用者開啟 `/account/profile`
- **THEN** 個人資料區塊的 Email 列顯示 `ms.***@gmail.com`，值是唯讀的，可存取名稱為「電子郵件（已遮蔽）」，同一列右側有「變更」按鈕（可存取名稱「變更電子郵件」）
- **AND** 整個頁面找不到 `ms.chen@gmail.com` 這個字串

#### Scenario: 讀取權限被關掉時回 403

- **WHEN** 角色權限設定把平台成員的 `account.profile.view` 關掉，平台成員送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，`data` 為 `null`

## ADDED Requirements

### Requirement: 個人資料帶出待驗證的 Email 變更

`GET /api/v1/current-profile` 與 `PATCH /api/v1/current-profile` 的 `data.pendingEmailChange` SHALL 在這個帳號有沒過期的待驗證 Email 變更時為 `{"email": <完整、正規化後的新 Email>, "resendAvailableInSeconds": <0–60 的整數>}`，以平台當下時間算，`0` 表示可以重新寄送；沒有、已過期、已用掉或已被取消時為 `null`。`data.emailChangeAvailable` SHALL 表示這個部署有沒有設定寄信服務，為 `false` 時 `pendingEmailChange` 照常回。

來源：規格 01-04 §換 Email 第 3、10、14 條、§資料欄位「待驗證的 Email」、§邊界情況「有待驗證的 Email 變更時重新整理，或換一台裝置開這一頁」、Q22、Q46；`api-contract.md` §getCurrentProfile（修改）、§與 ui-design 的對齊。

#### Scenario: 有待驗證變更時個人資料帶出新 Email 與剩餘秒數

- **WHEN** 帳號在 20 秒前送出新 Email `new@example.com`，同一帳號在另一台裝置送出 `GET /api/v1/current-profile`
- **THEN** `data.pendingEmailChange` 恰好是 `{"email": "new@example.com", "resendAvailableInSeconds": 40}`，`data.maskedEmail` 仍是目前 Email 的遮蔽字串

#### Scenario: 待驗證變更過期或被取消後回 null

- **WHEN** 帳號的待驗證變更分別已超過 30 分鐘、已因改密碼被取消，各自送出 `GET /api/v1/current-profile`
- **THEN** 兩者的 `data.pendingEmailChange` 都為 `null`

#### Scenario: 沒有寄信服務時能不能換 Email 為否

- **WHEN** 這個部署沒有設定寄信服務，有一筆待驗證變更的帳號送出 `GET /api/v1/current-profile`
- **THEN** `data.emailChangeAvailable` 為 `false`，`data.pendingEmailChange` 仍是那一筆的內容

#### Scenario: 儲存姓名的回應也帶兩個欄位

- **WHEN** 有一筆待驗證變更的使用者送出 `PATCH /api/v1/current-profile` 改姓名
- **THEN** 回覆 `200`，`data` 恰好含八個鍵，`pendingEmailChange` 與讀取時相同
