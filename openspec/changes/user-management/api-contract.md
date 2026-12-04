# API Contract

規格 06-01 使用者管理的七個新端點，全部屬於 `account` 模組（ADR-003 D14），路徑前綴 `/api/v1`，成功回應包 envelope。設計與交易順序見 `system-design.md`；本份是前後端的交接依據。標「T*n*」的地方依 `system-design.md` §技術待決問題 的建議值寫，clarification 改了答案時本份一併回修。

## 端點總覽

| Method | Path                                          | operationId               | 模組（tag） | 角色                                         | 異動 |
| :----- | :-------------------------------------------- | :------------------------ | :---------- | :------------------------------------------- | :--- |
| `GET`  | `/api/v1/users`                               | `listUsers`               | `account`   | 系統管理員（`admin.user_management.view`）   | 新增 |
| `GET`  | `/api/v1/users/{userId}`                      | `getUser`                 | `account`   | 系統管理員（`admin.user_management.view`）   | 新增 |
| `POST` | `/api/v1/users`                               | `createUser`              | `account`   | 系統管理員（`admin.user_management.manage`） | 新增 |
| `PUT`  | `/api/v1/users/{userId}`                      | `updateUser`              | `account`   | 系統管理員（`admin.user_management.manage`） | 新增 |
| `PUT`  | `/api/v1/users/{userId}/account-status`       | `updateAccountStatus`     | `account`   | 系統管理員（`admin.user_management.manage`） | 新增 |
| `POST` | `/api/v1/users/{userId}/password-setup-mails` | `createPasswordSetupMail` | `account`   | 系統管理員（`admin.user_management.manage`） | 新增 |
| `GET`  | `/api/v1/users/{userId}/account-changes`      | `listAccountChanges`      | `account`   | 系統管理員（`admin.user_management.view`）   | 新增 |

- **operationId**：都由 `generate_unique_id_function`（`app/core/openapi.py` 的 `generate_operation_id`）從 method 與最後一個非參數路徑段算出，不手寫。`updateAccountStatus` 需要在 `_IRREGULAR_SINGULARS` 加 `"status": "status"`，否則會算成 `updateAccountStatu`（`system-design.md` §元件清單）。七個名字與既有的二十五個不重複
- **路徑命名**：停用與啟用寫成帳號底下的狀態資源 `account-status`（A1 的狀態轉移資源），不用動詞式路徑；重發寫成命令資源 `password-setup-mails`（每次呼叫產生一封新的信與一條新連結）；異動紀錄用 `account-changes` 而不是 `audit-events`，避開 06-02 之後的稽核紀錄端點撞名
- **沒有 BREAKING**：七個都是新端點，既有端點的 request、response 與錯誤碼都不變。前端新增 `features/` 的使用者管理呼叫，不影響既有畫面

### 共用約定

- **認證與 CSRF**：身分只來自 httpOnly cookie；四個寫入端點不在 CSRF 放行清單，帶 access cookie 時要帶 CSRF 標頭（`csrf-protection`）
- **授權**：依序 `401 AUTH_REQUIRED`（沒有可通行的登入狀態，含剛被停用或 Email 被改的人）→ `403 PERMISSION_DENIED`（當下的系統角色是平台成員，含剛被降級的系統管理員）→ 端點本身的檢查。平台成員拿到的 `403` 外層 `data` 為 `null`，不含任何帳號資料（S05、S06、S07）
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功外層的 `message` 固定 `Success`、`Content-Language: en`；錯誤外層的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`，`Content-Language` 標實際語言。前端直接顯示錯誤 `message`、以 `code` 判斷，不改寫文字；新錯誤碼的字面見下一條
- **新錯誤碼的訊息**：五個新碼的外層 `message` 是維護者 2026-12-04 核可的 ui-design §文案 中歸後端的那一句，寫進 `backend/app/i18n/{zh-TW,en}/messages.json`，每個碼一個訊息鍵、與操作無關；`error-codes.mdx` §account 的訊息欄與下表同字。錯誤 toast 的**標題**是前端依這次的操作選的介面字串（ER-01、ER-02、ER-05 除外，見下表），**補充說明**就是後端 `message` 原文；前端不依碼重寫 `message`（A8）。`ACCOUNT_UPDATE_CONFLICT`、`INTERNAL_ERROR`、`NOT_FOUND` 沿用全站既有訊息、不改（`account.update_conflict`、`common.internal_error`、`common.not_found`）；本頁的 ER-13、ER-14、ER-15、ER-16、ER-17 都是前端的標題或補充字串，不是後端訊息

  | `code`                      | 訊息鍵                      | 文案編號 | zh-TW                                                                       | en                                                                                                                                       | toast 怎麼用                                      |
  | :-------------------------- | :-------------------------- | :------- | :-------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
  | `ACCOUNT_USER_EMAIL_EXISTS` | `account.user_email_exists` | ER-01    | Email 已存在                                                                | Email already exists                                                                                                                     | 標題；補充說明是前端帶的填入 Email                |
  | `ACCOUNT_SETUP_MAIL_FAILED` | `account.setup_mail_failed` | ER-02    | 設定密碼信寄送失敗                                                          | Set-password email could not be sent                                                                                                     | 標題；補充說明是前端依新增或重發選的 ER-03、ER-04 |
  | `ACCOUNT_SETUP_NOT_PENDING` | `account.setup_not_pending` | ER-05    | 無法重發設定密碼信                                                          | The password setup email cannot be resent                                                                                                | 標題；補充說明是前端的 ER-06                      |
  | `ACCOUNT_SEEDER_PROTECTED`  | `account.seeder_protected`  | ER-09    | Seeder 管理員是平台部署時建立的第一位系統管理員，讓平台永遠保有一位管理者。 | The Seeder admin is the first system administrator, created when the platform was deployed, so the platform always has an administrator. | 補充說明；標題是前端依停用或降級選的 ER-07、ER-08 |
  | `ACCOUNT_LAST_ADMIN`        | `account.last_admin`        | ER-12    | 平台至少要保留一位啟用中的系統管理員。                                      | The platform must keep at least one active system administrator.                                                                         | 補充說明；標題是前端依停用或降級選的 ER-10、ER-11 |

- **`422`**：`VALIDATION_FAILED`，逐欄位錯誤在外層 `errors[]`（`field` 為 camelCase、`message` 固定英文）。06-01 的「請填寫姓名與有效 Email」是表單層的畫面字串，由前端在收到 `422` 或前端自己驗證不過時顯示
- **未知欄位**：body 一律 `extra="forbid"`，多一個欄位就 `422`；query 只接受下表列出的參數，沒列的被忽略（A2）
- **識別碼與時間**：帳號 `id` 是 UUID 字串；異動紀錄的 `id` 是資料庫的 `bigint`，以**字串**回傳；時間一律 UTC ISO 8601 加毫秒與 `Z`（`2026-11-04T01:00:00.000Z`），前端依瀏覽者裝置時區顯示（06-01 Q2、S57）
- **測試集答案隔離**：七個端點只碰帳號、一次性連結與帳號的異動紀錄，不讀任務、資料集、標記或答案；標記員是平台成員，在授權第 3 步就被擋。各端點的「測試集答案隔離」欄因此都是「無」

### 共用的回應形狀 `ManagedUserData`

`listUsers` 的每一列、`getUser` 的 `data`，以及三個寫入端點回應裡的 `user` 都是這個形狀。

| 欄位                   | 型別                        | nullable | 說明                                                                                                                         |
| :--------------------- | :-------------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `id`                   | string（UUID）              | 否       | 帳號識別碼                                                                                                                   |
| `name`                 | string                      | 否       | 姓名，1–100 字                                                                                                               |
| `email`                | string                      | 否       | 完整 Email，存的是正規化後的值（系統管理員看得到完整值，06-01 §資料欄位）                                                    |
| `role`                 | `"user"` \| `"super_admin"` | 否       | 系統角色：平台成員、系統管理員                                                                                               |
| `status`               | `"active"` \| `"inactive"`  | 否       | 帳號狀態                                                                                                                     |
| `createdAt`            | string（date-time）         | 否       | 建立時間（UTC）；列表顯示到日，依裝置時區                                                                                    |
| `isSeeder`             | boolean                     | 否       | 是否為 Seeder 管理員；為 `true` 時列上「停用」不可用並說明原因（S38）                                                        |
| `passwordSetupPending` | boolean                     | 否       | 尚未設定密碼：沒有本地密碼且沒有連結 Google（T2）；為 `true` 且 `status` 為 `active` 時列上出現「重發設定密碼信」（S44、T3） |
| `setupMailUnsent`      | boolean                     | 否       | 信未寄出：`passwordSetupPending`、`status` 為 `active`、部署沒有設定寄信服務三者同時成立（S50、T3）；不是新的帳號狀態        |

不回：`hashed_password`、`google_subject`、`google_email`、`credential_version`、`contact_info`、`avatar_url`、`anonymized_at`、`updated_at`，以及任何設定密碼連結或權杖。

```json
{
  "id": "6f1c2b9e-1d0a-4c7e-9a51-0b8d3e2f4a10",
  "name": "Ann Lin",
  "email": "ann@example.com",
  "role": "user",
  "status": "active",
  "createdAt": "2026-11-04T01:00:00.000Z",
  "isSeeder": false,
  "passwordSetupPending": true,
  "setupMailUnsent": false
}
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                     | 異動       | 摘要                                                                                                                                                                               |
| :--------------------------- | :--------------------- | :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §account               | 新增       | 五個碼：`ACCOUNT_USER_EMAIL_EXISTS`（409）、`ACCOUNT_SETUP_MAIL_FAILED`（503）、`ACCOUNT_SEEDER_PROTECTED`（409）、`ACCOUNT_LAST_ADMIN`（409）、`ACCOUNT_SETUP_NOT_PENDING`（409） |
| `error-codes.mdx`            | §account               | 修改       | 五個新碼的訊息欄改成核可的 ER-01、ER-02、ER-05、ER-09、ER-12 兩語字面（取代暫訂句）；`ACCOUNT_UPDATE_CONFLICT` 的端點欄加 `updateUser`、`updateAccountStatus`，訊息不變            |
| `error-codes.mdx`            | §通用碼                | 修改       | `NOT_FOUND`、`VALIDATION_FAILED`、`AUTH_REQUIRED`、`CSRF_FAILED`、`PERMISSION_DENIED` 的端點欄加使用者管理的端點                                                                   |
| `error-codes.mdx`            | §決策紀錄、frontmatter | 新增、修改 | 一列記本次；`updatedAt`                                                                                                                                                            |
| `endpoint-authorization.mdx` | §端點                  | 新增、修改 | 七列新端點；開頭段的端點數（三十二）、`users.py` 與 CSRF 說明                                                                                                                      |
| `endpoint-authorization.mdx` | §已知限制              | 修改       | 掛 `require_permission` 的平台層端點加上使用者管理                                                                                                                                 |
| `endpoint-authorization.mdx` | §決策紀錄、frontmatter | 新增、修改 | 一列記本次，註明沒有超出 PRD 權限矩陣；`updatedAt`                                                                                                                                 |

## listUsers

- **Method / Path**：`GET /api/v1/users`
- **模組（tag）**：`account`
- **角色**：系統管理員（含 Seeder 管理員），權限鍵 `admin.user_management.view`；PRD「06 使用者管理」系統管理員 `R`。平台成員 `403`、未登入 `401`
- **測試集答案隔離**：無

### Request

| 位置  | 欄位     | 型別                        | 必填 | 驗證                                                                                                       |
| :---- | :------- | :-------------------------- | :--- | :--------------------------------------------------------------------------------------------------------- |
| query | `q`      | string                      | 否   | 去前後空白後 0–254 字元；空字串視同沒給。比對姓名或 Email 的部分字串，不分大小寫；`%`、`_`、`\` 當一般字元 |
| query | `role`   | `"user"` \| `"super_admin"` | 否   | 其他值 `422`；不給是「全部角色」                                                                           |
| query | `status` | `"active"` \| `"inactive"`  | 否   | 其他值 `422`；不給是「全部狀態」                                                                           |
| query | `limit`  | integer                     | 否   | 預設 20，1–100；畫面提供 20、50、100                                                                       |
| query | `offset` | integer                     | 否   | 預設 0，不小於 0                                                                                           |

範例：`GET /api/v1/users?q=lin&role=super_admin&status=active&limit=20&offset=20`

### Response

`200`，`data` 是 A3 的七欄分頁：

| 欄位         | 型別                | nullable | 說明                                       |
| :----------- | :------------------ | :------- | :----------------------------------------- |
| `items`      | `ManagedUserData[]` | 否       | 這一頁的帳號；已匿名化的帳號不列出（T6）   |
| `total`      | integer             | 否       | 符合條件的總數                             |
| `limit`      | integer             | 否       | 實際套用的每頁筆數                         |
| `offset`     | integer             | 否       | 實際套用的位移                             |
| `hasMore`    | boolean             | 否       | `offset + limit < total`                   |
| `totalPages` | integer             | 否       | `ceil(total / limit)`，`total` 為 0 時是 0 |
| `nextOffset` | integer             | 是       | 有下一頁時為 `offset + limit`，否則 `null` |

- **排序**：`createdAt` 由新到舊，同一時間再依 `id` 由大到小（唯一尾鍵），翻頁不重複不漏列（S16）
- **空頁**：沒有符合的帳號、或 `offset` 不小於 `total` 時 `items` 為空陣列、`hasMore` 為 `false`，回 `200`（S11）
- **上限**：`limit` 最大 100

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "items": [
      {
        "id": "6f1c2b9e-1d0a-4c7e-9a51-0b8d3e2f4a10",
        "name": "Ann Lin",
        "email": "ann@example.com",
        "role": "super_admin",
        "status": "active",
        "createdAt": "2026-11-04T01:00:00.000Z",
        "isSeeder": false,
        "passwordSetupPending": false,
        "setupMailUnsent": false
      }
    ],
    "total": 24,
    "limit": 20,
    "offset": 20,
    "hasMore": false,
    "totalPages": 2,
    "nextOffset": null
  },
  "timestamp": "2026-12-04T03:15:30.123Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

### 欄位遮蔽

| 欄位                                                                | 誰看不到               | 遮蔽後的值                                            |
| :------------------------------------------------------------------ | :--------------------- | :---------------------------------------------------- |
| 全部帳號資料                                                        | 平台成員、未登入的訪客 | 拿不到回應：`403`／`401` 的錯誤外層，`data` 為 `null` |
| 密碼雜湊、Google 識別與 Email、憑證版本、聯絡方式、頭像、匿名化時間 | 所有角色               | 不在回應裡                                            |

### 錯誤

| HTTP | 觸發條件                                                                                            |
| :--- | :-------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`：沒有可通行的登入狀態                                                               |
| 403  | `PERMISSION_DENIED`：當下的系統角色是平台成員                                                       |
| 422  | `VALIDATION_FAILED`：`q` 超過 254 字元、`role` 或 `status` 不是列舉值、`limit` 或 `offset` 超出範圍 |

## getUser

- **Method / Path**：`GET /api/v1/users/{userId}`
- **模組（tag）**：`account`
- **角色**：系統管理員，`admin.user_management.view`；PRD 06 系統管理員 `R`
- **測試集答案隔離**：無

### Request

| 位置 | 欄位     | 型別           | 必填 | 驗證               |
| :--- | :------- | :------------- | :--- | :----------------- |
| path | `userId` | string（UUID） | 是   | 不是 UUID 時 `422` |

### Response

`200`，`data` 是 `ManagedUserData`。`createUser` 與 `createPasswordSetupMail` 的 `Location` 指到這個端點；前端也可用它在異動後重讀單一列。

### 欄位遮蔽

同 `listUsers`。

### 錯誤

| HTTP | 觸發條件                                                                               |
| :--- | :------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                        |
| 403  | `PERMISSION_DENIED`：平台成員                                                          |
| 404  | `NOT_FOUND`：帳號不存在或已匿名化（T6）；訊息沿用 `common.not_found`，與路由找不到相同 |
| 422  | `VALIDATION_FAILED`：`userId` 不是 UUID                                                |

## createUser

- **Method / Path**：`POST /api/v1/users`
- **模組（tag）**：`account`
- **角色**：系統管理員，`admin.user_management.manage`；PRD 06 系統管理員 `C`
- **測試集答案隔離**：無

### Request

| 位置 | 欄位    | 型別                        | 必填 | 驗證                                                                                             |
| :--- | :------ | :-------------------------- | :--- | :----------------------------------------------------------------------------------------------- |
| body | `name`  | string                      | 是   | 去前後空白後 1–100 字（S22、S24）；可以和其他帳號重複                                            |
| body | `email` | string                      | 是   | 有效的 Email 格式；正規化（NFKC 加 casefold）後 1–254 字（S23、S24）；回應與儲存的是正規化後的值 |
| body | `role`  | `"user"` \| `"super_admin"` | 是   | 沒有預設值；其他值 `422`，帳號不會被建立（S25）                                                  |

不收帳號狀態（一律啟用，06-01 Q5）、密碼、`isSeeder` 或任何其他欄位，多了就 `422`（S20）。

```json
{ "name": "Ann Lin", "email": "Ann@Example.com", "role": "user" }
```

### Response

`201`，`Location: /api/v1/users/{id}`。

| 欄位        | 型別                           | nullable | 說明                                                                                                                                                                                                                      |
| :---------- | :----------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `user`      | `ManagedUserData`              | 否       | 新帳號：`status` 為 `active`、`passwordSetupPending` 為 `true`                                                                                                                                                            |
| `setupMail` | `"sent"` \| `"not_configured"` | 否       | `sent`：設定密碼信已寄出（顯示「使用者已建立」與「設定密碼信已寄出」）；`not_configured`：部署沒有設定寄信服務，帳號照樣建立、連結在伺服器紀錄裡（畫面告知信沒有寄出、原因與去處，S48；`user.setupMailUnsent` 為 `true`） |

設定密碼連結**不在回應裡**，在任何情況下都不上畫面（§卡控機制 第 11 條）。

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "user": {
      "id": "0b7e6d2a-58f4-4f6b-8c1e-2a9d7c3b5e61",
      "name": "Ann Lin",
      "email": "ann@example.com",
      "role": "user",
      "status": "active",
      "createdAt": "2026-12-04T03:15:30.120Z",
      "isSeeder": false,
      "passwordSetupPending": true,
      "setupMailUnsent": true
    },
    "setupMail": "not_configured"
  },
  "timestamp": "2026-12-04T03:15:30.123Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

### 欄位遮蔽

| 欄位                     | 誰看不到                 | 遮蔽後的值                                                   |
| :----------------------- | :----------------------- | :----------------------------------------------------------- |
| 設定密碼連結、權杖、雜湊 | 所有角色（含系統管理員） | 不在回應裡；有寄信服務時只在信中，沒有時只在伺服器的專用紀錄 |
| 其餘                     | 同 `listUsers`           | 同 `listUsers`                                               |

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                           |
| :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                                                                                                                                                                    |
| 403  | `PERMISSION_DENIED`：平台成員（含剛被降級的人）；`CSRF_FAILED`：帶 access cookie 但 CSRF 驗不過                                                                                                                                    |
| 409  | `ACCOUNT_USER_EMAIL_EXISTS`：正規化後的 Email 已有帳號（大小寫不同也算，含停用的帳號），不寄信（S26、01-05-S31）；或信寄出後寫入時撞到唯一限制（同時有人新增同一個 Email，T1），什麼都不寫。訊息見 [§共用約定](#共用約定)（ER-01） |
| 422  | `VALIDATION_FAILED`：缺欄位、`name` 空白或超過 100 字、`email` 格式不符或超過 254 字、`role` 不是列舉值、多了欄位（S21～S23、S25）                                                                                                 |
| 503  | `ACCOUNT_SETUP_MAIL_FAILED`：已設定寄信服務，但設定密碼信當場寄不出（寄信服務拒絕、逾時、連線錯誤；只試一次）；**沒有建立帳號**（S27）。訊息見 [§共用約定](#共用約定)（ER-02）；表單保留內容由前端負責                             |

沒有設定寄信服務**不是錯誤**，回 `201` 與 `setupMail: "not_configured"`；不會出現 `ACCOUNT_SETUP_MAIL_FAILED`（S48）。回應最慢約 10 秒（寄信服務的逾時）。

## updateUser

- **Method / Path**：`PUT /api/v1/users/{userId}`
- **模組（tag）**：`account`
- **角色**：系統管理員，`admin.user_management.manage`；PRD 06 系統管理員 `E`。附加條件：Seeder 管理員不能降級、降級後至少保留一位啟用中的系統管理員
- **測試集答案隔離**：無

### Request

`PUT` 一次送出「編輯使用者」表單的三個欄位；值與目前相同的欄位不算改動。

| 位置 | 欄位     | 型別                        | 必填 | 驗證                                              |
| :--- | :------- | :-------------------------- | :--- | :------------------------------------------------ |
| path | `userId` | string（UUID）              | 是   | 不是 UUID 時 `422`                                |
| body | `name`   | string                      | 是   | 同 `createUser`                                   |
| body | `email`  | string                      | 是   | 同 `createUser`；正規化後與目前相同就不算改 Email |
| body | `role`   | `"user"` \| `"super_admin"` | 是   | 同 `createUser`                                   |

不收 `status`、`isSeeder` 或其他欄位（S20、S39）。

```json
{ "name": "Ann Lin", "email": "ann.lin@example.com", "role": "super_admin" }
```

### Response

`200`。

| 欄位                  | 型別              | nullable | 說明                                                                                                              |
| :-------------------- | :---------------- | :------- | :---------------------------------------------------------------------------------------------------------------- |
| `user`                | `ManagedUserData` | 否       | 儲存後的帳號                                                                                                      |
| `thisDeviceSignedOut` | boolean           | 否       | 改的是操作者**自己的 Email** 時為 `true`：回應同時清掉這一台的三個登入 cookie，前端回登入頁（T5）；其餘為 `false` |

效果（同一筆交易）：

- 改了 Email：該帳號所有登入狀態失效（不記為登出）、`credential_version` 加一、未使用的設定密碼與重設連結作廢、待驗證的 Email 變更被取消（S31、01-05-S18、01-04-S89）；不自動重發設定密碼信（T4）
- 改了系統角色：對方下一次操作起依新角色判斷，登入狀態不失效（S32）
- 異動紀錄：姓名或 Email 有改時一筆 `updated`，系統角色有改時一筆 `roleChanged`，兩者都改時兩筆；三個都沒變時什麼都不寫，照樣回 `200`

### 欄位遮蔽

同 `listUsers`。

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                                                                  |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 401  | `AUTH_REQUIRED`                                                                                                                                                                                                                                                           |
| 403  | `PERMISSION_DENIED`：平台成員（含剛被降級的人，S07）；`CSRF_FAILED`                                                                                                                                                                                                       |
| 404  | `NOT_FOUND`：帳號不存在或已匿名化                                                                                                                                                                                                                                         |
| 409  | `ACCOUNT_USER_EMAIL_EXISTS`：新 Email 已被別的帳號使用；`ACCOUNT_SEEDER_PROTECTED`：把 Seeder 管理員改成 `user`（S33）；`ACCOUNT_LAST_ADMIN`：把啟用中的系統管理員改成 `user`，而其餘啟用中的系統管理員為 0（S34）；`ACCOUNT_UPDATE_CONFLICT`：寫入衝突。四種都什麼都不寫 |
| 422  | `VALIDATION_FAILED`：同 `createUser`，另加 `userId` 不是 UUID                                                                                                                                                                                                             |

## updateAccountStatus

- **Method / Path**：`PUT /api/v1/users/{userId}/account-status`
- **模組（tag）**：`account`
- **角色**：系統管理員，`admin.user_management.manage`；PRD 06 系統管理員 `E`。附加條件：Seeder 管理員不能停用、停用後至少保留一位啟用中的系統管理員
- **測試集答案隔離**：無

### Request

| 位置 | 欄位     | 型別                       | 必填 | 驗證                                 |
| :--- | :------- | :------------------------- | :--- | :----------------------------------- |
| path | `userId` | string（UUID）             | 是   | 不是 UUID 時 `422`；可以是操作者自己 |
| body | `status` | `"active"` \| `"inactive"` | 是   | 其他值 `422`；多了欄位 `422`         |

```json
{ "status": "inactive" }
```

停用前的確認視窗是畫面的事，後端不另收確認欄位。

### Response

`200`，形狀同 `updateUser`（`user`、`thisDeviceSignedOut`）。

- **停用**：帳號 `status` 變 `inactive`，所有登入狀態失效（不記為登出，01-05-S38）、`credential_version` 加一、未使用的設定密碼與重設連結作廢、待驗證的 Email 變更被取消；對方下一次操作 `401`，重新登入與 Google 登入都不成功（S35、01-05-S11）。停用的是操作者自己時 `thisDeviceSignedOut` 為 `true`，回應清掉這一台的登入 cookie（S42）
- **啟用**：`status` 變 `active`；停用前的登入狀態不恢復，對方要重新登入（S37）
- 已經是要求的狀態時什麼都不寫，照樣回 `200`；只有真的改變時才留一筆 `deactivated` 或 `activated`

### 欄位遮蔽

同 `listUsers`。

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                                                                                                                             |
| :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                                                                                                                                                                                                                                                                      |
| 403  | `PERMISSION_DENIED`：平台成員（含剛被降級的人，S07）；`CSRF_FAILED`                                                                                                                                                                                                                                                                  |
| 404  | `NOT_FOUND`：帳號不存在或已匿名化                                                                                                                                                                                                                                                                                                    |
| 409  | `ACCOUNT_SEEDER_PROTECTED`：停用 Seeder 管理員（含停用自己，S38）；`ACCOUNT_LAST_ADMIN`：停用後平台沒有啟用中的系統管理員（S40；S41 的後到者在 PostgreSQL 與 SQLite 都是它：SQLite 上後到者在寫鎖等前一個 commit，busy timeout 5 秒）；`ACCOUNT_UPDATE_CONFLICT`：寫入衝突，含 SQLite 上等寫鎖超過 busy timeout（T13）。都什麼都不寫 |
| 422  | `VALIDATION_FAILED`：`status` 不是列舉值、多了欄位、`userId` 不是 UUID                                                                                                                                                                                                                                                               |
| 500  | `INTERNAL_ERROR`：異動紀錄寫不進去，停用一併 rollback，帳號維持原狀（S53）                                                                                                                                                                                                                                                           |

## createPasswordSetupMail

- **Method / Path**：`POST /api/v1/users/{userId}/password-setup-mails`
- **模組（tag）**：`account`
- **角色**：系統管理員，`admin.user_management.manage`；06-01 §使用角色 把重發歸在 C／E，對到 PRD 06 系統管理員 `C`。附加條件：帳號尚未設定密碼且啟用中
- **測試集答案隔離**：無

### Request

| 位置 | 欄位     | 型別           | 必填 | 驗證               |
| :--- | :------- | :------------- | :--- | :----------------- |
| path | `userId` | string（UUID） | 是   | 不是 UUID 時 `422` |
| body | —        | 空物件 `{}`    | 是   | 任何欄位都 `422`   |

### Response

`201`，`Location: /api/v1/users/{userId}`。

| 欄位        | 型別                           | nullable | 說明                                                                                                                                             |
| :---------- | :----------------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| `setupMail` | `"sent"` \| `"not_configured"` | 否       | `sent`：新連結已寄出（顯示「設定密碼信已寄出」，S45）；`not_configured`：部署沒有設定寄信服務，新連結只在伺服器紀錄裡（畫面告知信沒有寄出，S49） |

兩種情況都已產生新連結（24 小時、只能用一次）、作廢舊連結（S46），並留一筆 `setupMailResent` 異動紀錄（S52、S49）。連結不在回應裡。

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": { "setupMail": "sent" },
  "timestamp": "2026-12-04T03:15:30.123Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

### 欄位遮蔽

| 欄位                     | 誰看不到 | 遮蔽後的值 |
| :----------------------- | :------- | :--------- |
| 設定密碼連結、權杖、雜湊 | 所有角色 | 不在回應裡 |

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                                                          |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                                                                                                                                                                                                   |
| 403  | `PERMISSION_DENIED`：平台成員；`CSRF_FAILED`                                                                                                                                                                                                                      |
| 404  | `NOT_FOUND`：帳號不存在或已匿名化                                                                                                                                                                                                                                 |
| 409  | `ACCOUNT_SETUP_NOT_PENDING`：帳號已設定密碼、已連結 Google（T2），或停用中（T3）；寄信之前判斷時不寄。寄出後鎖列重讀才發現（這段時間內對方設好密碼、被停用，或 Email 被改掉、和寄出的收件地址不同）時也回它，什麼都不寫：舊連結照常可用、沒有新連結、沒有異動紀錄 |
| 422  | `VALIDATION_FAILED`：body 不是空物件、`userId` 不是 UUID                                                                                                                                                                                                          |
| 503  | `ACCOUNT_SETUP_MAIL_FAILED`：已設定寄信服務但當場寄不出；舊連結照常可用、沒有新連結、沒有異動紀錄（S47）                                                                                                                                                          |

## listAccountChanges

- **Method / Path**：`GET /api/v1/users/{userId}/account-changes`
- **模組（tag）**：`account`
- **角色**：系統管理員，`admin.user_management.view`（06-01 §異動紀錄「查看紀錄同樣需要進入使用者管理頁權限」）；PRD 06 系統管理員 `R`
- **測試集答案隔離**：無

### Request

| 位置  | 欄位     | 型別           | 必填 | 驗證                                                       |
| :---- | :------- | :------------- | :--- | :--------------------------------------------------------- |
| path  | `userId` | string（UUID） | 是   | 不是 UUID 時 `422`                                         |
| query | `limit`  | integer        | 否   | 預設 20，1–100（T12：面板可用 100 一次讀完一般帳號的紀錄） |
| query | `offset` | integer        | 否   | 預設 0，不小於 0                                           |

### Response

`200`，`data` 是七欄分頁，`items` 為 `AccountChangeData[]`；只含目標是這個帳號的紀錄（S55）。

| 欄位                                                              | 型別                                                                                                     | nullable | 說明                                                                                         |
| :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- | :------- | :------------------------------------------------------------------------------------------- |
| `items[].id`                                                      | string                                                                                                   | 否       | 紀錄識別碼（資料庫 `bigint` 以字串回傳）                                                     |
| `items[].occurredAt`                                              | string（date-time）                                                                                      | 否       | 發生時間（UTC），前端依裝置時區顯示（S57）                                                   |
| `items[].action`                                                  | `"created"` \| `"updated"` \| `"deactivated"` \| `"activated"` \| `"roleChanged"` \| `"setupMailResent"` | 否       | 六種操作類型：新增、編輯、停用、啟用、角色變更、重發設定密碼信                               |
| `items[].actor`                                                   | object                                                                                                   | 是       | 操作者；06-01 的六種都是人員操作，不會是 `null`，保留 `null` 給日後的系統事件                |
| `items[].actor.id`                                                | string（UUID）                                                                                           | 否       | 操作者帳號                                                                                   |
| `items[].actor.name`                                              | string                                                                                                   | 否       | 操作者**目前的**姓名；已匿名化的操作者會是「已刪除的使用者」（T6）                           |
| `items[].changes`                                                 | `AccountChangeFieldData[]`                                                                               | 否       | 變更前後的差異；`setupMailResent` 為空陣列                                                   |
| `items[].changes[].field`                                         | `"name"` \| `"email"` \| `"role"` \| `"status"`                                                          | 否       | 改了哪一欄                                                                                   |
| `items[].changes[].before`                                        | string                                                                                                   | 是       | 改前的值；新增時為 `null`。`role` 為 `user`／`super_admin`，`status` 為 `active`／`inactive` |
| `items[].changes[].after`                                         | string                                                                                                   | 是       | 改後的值                                                                                     |
| `total`、`limit`、`offset`、`hasMore`、`totalPages`、`nextOffset` | —                                                                                                        | —        | 同 `listUsers`                                                                               |

- **排序**：`occurredAt` 由新到舊，同時間依 `id` 由大到小
- **空頁**：帳號沒有任何紀錄時 `items` 為空陣列，回 `200`（S58）
- **上限**：`limit` 最大 100

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "items": [
      {
        "id": "1042",
        "occurredAt": "2026-11-04T01:00:00.000Z",
        "action": "updated",
        "actor": { "id": "6f1c2b9e-1d0a-4c7e-9a51-0b8d3e2f4a10", "name": "Ben Chen" },
        "changes": [
          { "field": "email", "before": "ann@example.com", "after": "ann.lin@example.com" }
        ]
      },
      {
        "id": "1041",
        "occurredAt": "2026-11-03T08:30:00.000Z",
        "action": "setupMailResent",
        "actor": { "id": "6f1c2b9e-1d0a-4c7e-9a51-0b8d3e2f4a10", "name": "Ben Chen" },
        "changes": []
      }
    ],
    "total": 2,
    "limit": 20,
    "offset": 0,
    "hasMore": false,
    "totalPages": 1,
    "nextOffset": null
  },
  "timestamp": "2026-12-04T03:15:30.123Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

### 欄位遮蔽

| 欄位                                                      | 誰看不到               | 遮蔽後的值                                                                         |
| :-------------------------------------------------------- | :--------------------- | :--------------------------------------------------------------------------------- |
| 全部紀錄                                                  | 平台成員、未登入的訪客 | 拿不到回應：`403`／`401`                                                           |
| 請求識別碼、操作者當時的系統角色、`details`（含寄信結果） | 所有角色               | 不在回應裡                                                                         |
| 密碼、設定密碼連結、權杖與任何登入用資料                  | 所有角色               | 稽核摘要本來就沒有這些欄位（登錄的欄位名經禁用片段檢查），回應也不會有（S52、S54） |

Email 與姓名的前後值照原值回給系統管理員（S54 要看得到改前改後的 Email）；它們在稽核紀錄裡標為個資，過了保留期由 #934 去識別化。

### 錯誤

| HTTP | 觸發條件                                                  |
| :--- | :-------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                           |
| 403  | `PERMISSION_DENIED`：平台成員                             |
| 404  | `NOT_FOUND`：帳號不存在或已匿名化                         |
| 422  | `VALIDATION_FAILED`：`userId` 不是 UUID、分頁參數超出範圍 |
