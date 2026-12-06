# API Contract

規格 06-01 的帳號刪除：一個新端點 `deleteUser`，以及使用者管理既有七個端點的形狀或錯誤異動（七個都有，見端點總覽）。全部屬於 `account` 模組（ADR-003 D14），路徑前綴 `/api/v1`。設計、交易順序與權限檢查點見 `system-design.md`；本份是前後端的交接依據。引用的 M1～M4、T1～T5 是已定案的裁定與技術決定（`system-design.md` 開頭與 §技術決定），本份沒有待決項。

## 端點總覽

| Method   | Path                                          | operationId               | 模組（tag） | 角色                                         | 異動                                                                                 |
| :------- | :-------------------------------------------- | :------------------------ | :---------- | :------------------------------------------- | :----------------------------------------------------------------------------------- |
| `DELETE` | `/api/v1/users/{userId}`                      | `deleteUser`              | `account`   | 系統管理員（`admin.user_management.manage`） | 新增                                                                                 |
| `GET`    | `/api/v1/users`                               | `listUsers`               | `account`   | 系統管理員（`admin.user_management.view`）   | 修改，**BREAKING**                                                                   |
| `GET`    | `/api/v1/users/{userId}`                      | `getUser`                 | `account`   | 系統管理員（`admin.user_management.view`）   | 修改，**BREAKING**                                                                   |
| `GET`    | `/api/v1/users/{userId}/account-changes`      | `listAccountChanges`      | `account`   | 系統管理員（`admin.user_management.view`）   | 修改，**BREAKING**                                                                   |
| `PUT`    | `/api/v1/users/{userId}`                      | `updateUser`              | `account`   | 系統管理員（`admin.user_management.manage`） | 修改（新錯誤；回應的 `user` 換成新的 `ManagedUserData`）                             |
| `PUT`    | `/api/v1/users/{userId}/account-status`       | `updateAccountStatus`     | `account`   | 系統管理員（`admin.user_management.manage`） | 修改（新錯誤；request 的 `status` 換型別、值不變；回應同上）                         |
| `POST`   | `/api/v1/users/{userId}/password-setup-mails` | `createPasswordSetupMail` | `account`   | 系統管理員（`admin.user_management.manage`） | 修改（新錯誤）                                                                       |
| `POST`   | `/api/v1/users`                               | `createUser`              | `account`   | 系統管理員（`admin.user_management.manage`） | 修改（回應的 `user` 換成新的 `ManagedUserData`，新帳號的 `deletedCode` 一律 `null`） |

- **operationId**：`deleteUser` 由 `app/core/openapi.py` 的 `generate_operation_id` 從 `DELETE` 與 `/users/{userId}` 算出（`delete` 加 `singularize("users")`），不手寫；與既有的三十二個不重複。其餘沿用既有名稱
- **路徑**：刪除寫成帳號資源本身的 `DELETE`（A1：刪除 `204`），不寫成狀態資源 `account-status` 的第三個值：刪除不可復原、附加條件與停用不同，`AccountStatusUpdateRequest` 也就不收 `deleted`。帳號列在刪除後仍在、`GET` 讀得到已刪除的形狀，這是就地匿名化（ADR-008 D7）的結果
- **envelope 例外**：`deleteUser` 成功回 `204` 沒有 body，依 A1「刪除 `204` 無 body」；前端不需要回應內容（成功後重查列表，畫面顯示前端字串「帳號已刪除」）。重複刪除也回同一個 `204`（M4），前端不必分辨。錯誤照常回錯誤外層
- **BREAKING**（前端受影響處）：
  - `ManagedUserData.name`、`email` 由 `string` 變成 `string | null`，加 `deletedCode: string | null`；`status` 多 `"deleted"`。受影響：`frontend/src/features/admin/user-management/` 的列表列、編輯表單的預填、停用確認視窗的姓名、`useUserListParams` 的 `status` 值、所有對 `status` 做窮舉 `switch` 的地方（TypeScript strict 會在生成型別後報錯）
  - `AccountChangeData.action` 多 `"deleted"`；`actor.name` 由 `string` 變成 `string | null`，加 `actor.deletedCode: string | null`。受影響：`frontend/src/features/admin/audit-log/` 的操作類型徽章與「操作者：{名稱}」
  - `getUser`、`listAccountChanges` 對已刪除的帳號不再回 `404`，改回 `200`；寫入端點對它不再回 `404`，改回 `409 ACCOUNT_USER_DELETED`
  - 前端型別由 `backend/openapi.json` 生成（A5），後端匯出新的 `openapi.json` 後前端重生型別再改上述各處；兩邊在同一個 PR 合併

### 共用約定

- **認證與 CSRF**：身分只來自 httpOnly cookie；`deleteUser` 與其他四個寫入端點一樣不在 CSRF 放行清單，帶 access cookie 的 `DELETE` 要帶 `X-CSRF-Token`
- **授權**：依序 `401 AUTH_REQUIRED` → `403 PERMISSION_DENIED`（平台成員）→ 端點本身的附加條件。`403` 的錯誤外層 `data` 為 `null`，不含任何帳號資料
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功外層的 `message` 固定 `Success`、`Content-Language: en`；`204` 沒有 body。錯誤外層的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`，`Content-Language` 標實際選用的語言；標頭缺少或空白時預設 `en`。前端直接顯示錯誤 `message`、以 `code` 判斷，不改寫文字
- **新錯誤碼的訊息**：兩個新碼寫進 `backend/app/i18n/{zh-TW,en}/messages.json`，每個碼一個訊息鍵；字面都取自 #942 核可的文案表，不造新句。`error-codes.mdx` §account 的訊息欄與下表同字

  | `code`                         | HTTP  | 訊息鍵                         | zh-TW                | en                                                     | toast 怎麼用                                                                                        |
  | :----------------------------- | :---- | :----------------------------- | :------------------- | :----------------------------------------------------- | :-------------------------------------------------------------------------------------------------- |
  | `ACCOUNT_USER_NOT_DEACTIVATED` | `409` | `account.user_not_deactivated` | 帳號未停用，無法刪除 | This account isn't deactivated, so it can't be deleted | 標題（DL-08）；沒有補充說明                                                                         |
  | `ACCOUNT_USER_DELETED`         | `409` | `account.user_deleted`         | 帳號已刪除           | Account deleted                                        | 頁面不顯示這句：toast 用既有 ER-13 加 ER-14，關閉對話框並重查列表（T3）；這句只為 A8 的訊息目錄存在 |

- **未知欄位**：`deleteUser` 沒有 body，送了 body 也不讀；query 一律只接受下表列出的參數，沒列的被忽略（A2）。其他端點的 body 照舊 `extra="forbid"`
- **識別碼與時間**：帳號 `id` 是 UUID 字串；異動紀錄的 `id` 是資料庫 `bigint`，以字串回傳；時間一律 UTC ISO 8601 加毫秒與 `Z`
- **測試集答案隔離**：八個端點只碰帳號、一次性連結、登入狀態與帳號的異動紀錄，不讀任務、資料集、標記或答案；標記員是平台成員，在授權第 3 步就被擋。稽核登錄 `user.deleted` 沒有任何欄位。各端點的「測試集答案隔離」因此都是「無」

### 共用的回應形狀 `ManagedUserData`（修改）

`listUsers` 的每一列、`getUser` 的 `data`，以及 `createUser`、`updateUser`、`updateAccountStatus` 回應裡的 `user` 都是這個形狀。比既有多一欄 `deletedCode`，`name`、`email` 可為 `null`，`status` 多 `deleted`。

| 欄位                   | 型別                                      | nullable | 說明                                                                                                                                                                                                                  |
| :--------------------- | :---------------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                   | string（UUID）                            | 否       | 帳號識別碼                                                                                                                                                                                                            |
| `name`                 | string                                    | 是       | 姓名，1–100 字；`status` 為 `deleted` 時一律 `null`，其餘一律有值                                                                                                                                                     |
| `email`                | string                                    | 是       | 完整 Email（正規化後的值）；`status` 為 `deleted` 時一律 `null`，其餘一律有值                                                                                                                                         |
| `role`                 | `"user"` \| `"super_admin"`               | 否       | 系統角色；已刪除的帳號照舊回刪除前的角色                                                                                                                                                                              |
| `status`               | `"active"` \| `"inactive"` \| `"deleted"` | 否       | 帳號狀態；`deleted` 是已刪除（就地匿名化）                                                                                                                                                                            |
| `createdAt`            | string（date-time）                       | 否       | 建立時間（UTC）；已刪除的帳號照舊                                                                                                                                                                                     |
| `isSeeder`             | boolean                                   | 否       | 是否為 Seeder 管理員；已刪除的帳號一律 `false`                                                                                                                                                                        |
| `passwordSetupPending` | boolean                                   | 否       | 尚未設定密碼；已刪除的帳號一律 `false`                                                                                                                                                                                |
| `setupMailUnsent`      | boolean                                   | 否       | 信未寄出；已刪除的帳號一律 `false`                                                                                                                                                                                    |
| `deletedCode`          | string                                    | 是       | 已刪除的帳號的短碼：6 個字元，只含 `23456789ABCDEFGHJKMNPQRSTUVWXYZ`；同一個帳號固定、不同帳號不同、不含任何個資。`status` 不是 `deleted` 時一律 `null`。畫面以它組「已刪除的使用者 #{code}」／`Deleted user #{code}` |

不回：`hashed_password`、`google_subject`、`google_email`、`credential_version`、`contact_info`、`avatar_url`、`anonymized_at`、`updated_at`、存放的改寫姓名（「已刪除的使用者」）與改寫 Email（`deleted-<id>@invalid`），以及任何設定密碼連結或權杖。

已刪除的帳號：

```json
{
  "id": "0b7e4d2a-5c19-4f3e-8a60-2d9c1e7f3b44",
  "name": null,
  "email": null,
  "role": "user",
  "status": "deleted",
  "createdAt": "2026-11-04T01:00:00.000Z",
  "isSeeder": false,
  "passwordSetupPending": false,
  "setupMailUnsent": false,
  "deletedCode": "7KQ2MX"
}
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節           | 異動     | 摘要                                                                                                                                                                                                                                                 |
| :--------------------------- | :----------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §account     | 新增兩列 | `ACCOUNT_USER_NOT_DEACTIVATED`、`ACCOUNT_USER_DELETED`（都是 `409`，訊息照核可文案）                                                                                                                                                                 |
| `error-codes.mdx`            | §account     | 修改兩列 | `ACCOUNT_SEEDER_PROTECTED` 加 `deleteUser` 與產生位置 `UserDeletionService`；`ACCOUNT_UPDATE_CONFLICT` 加 `deleteUser`（含短碼同時配發撞到唯一索引 `ix_users_anonymized_code`，由 `UserDeletionService` 接住 `IntegrityError` 轉成 `409`）與產生位置 |
| `error-codes.mdx`            | §通用碼      | 修改六列 | `NOT_FOUND` 只剩帳號不存在、加 `deleteUser`；`VALIDATION_FAILED` 的 `status` 值域與 `deleteUser` 的 `userId`；`AUTH_REQUIRED`、`CSRF_FAILED`、`PERMISSION_DENIED` 加 `deleteUser`；`INTERNAL_ERROR` 改成五個寫入，加刪除的稽核清除失敗與短碼連續撞號 |
| `error-codes.mdx`            | §決策紀錄    | 新增一列 | 2026-12-06 帳號刪除（規劃，待實作後校正）                                                                                                                                                                                                            |
| `endpoint-authorization.mdx` | §端點 開頭段 | 修改     | 三十三個端點；使用者管理八個、五個寫入不在 CSRF 放行清單                                                                                                                                                                                             |
| `endpoint-authorization.mdx` | §端點        | 新增一列 | `deleteUser`：系統管理員、`admin.user_management.manage`、PRD「06 使用者管理」系統管理員 `D`；`204` 沒有 body                                                                                                                                        |
| `endpoint-authorization.mdx` | §端點        | 修改五列 | `listUsers`、`getUser`、`listAccountChanges` 的遮蔽加上已刪除的帳號與操作者只回 `deletedCode`、不再回 `404`；`updateUser`、`updateAccountStatus`、`createPasswordSetupMail` 的附加條件加上帳號未刪除                                                 |
| `endpoint-authorization.mdx` | §決策紀錄    | 新增一列 | 2026-12-06，沒有超出 PRD 權限矩陣                                                                                                                                                                                                                    |

## deleteUser

- **Method / Path**：`DELETE /api/v1/users/{userId}`
- **模組（tag）**：`account`
- **角色**：系統管理員（含 Seeder 管理員），權限鍵 `admin.user_management.manage`；PRD「06 使用者管理」系統管理員 `D`（規格 06-02 把這個權限對到 `C`／`E`／`D`）。平台成員 `403`、未登入 `401`。附加條件：帳號存在、不是 Seeder 管理員、已停用
- **測試集答案隔離**：無

### Request

| 位置   | 欄位           | 型別           | 必填                    | 驗證                     |
| :----- | :------------- | :------------- | :---------------------- | :----------------------- |
| path   | `userId`       | string（UUID） | 是                      | 不是 UUID 時 `422`       |
| header | `X-CSRF-Token` | string         | 帶 access cookie 時必填 | 驗不過 `403 CSRF_FAILED` |

沒有 query 參數與 body。範例：`DELETE /api/v1/users/0b7e4d2a-5c19-4f3e-8a60-2d9c1e7f3b44`

### Response

`204`，沒有 body，不帶 `Location`，不設也不清任何 cookie（目標必須是停用中的帳號，不可能是操作者自己）。

成功時在同一筆交易：帳號就地匿名化（`status` 之後讀成 `deleted`，配發 `deletedCode`）；姓名、Email、聯絡方式、頭像參照、Google 連結與 Google 回報的 Email、本地密碼、待驗證的 Email 變更、未使用的設定密碼連結、登入狀態的來源資訊都清掉；通知開關不動；原本的 Email 釋出；異動紀錄多一筆 `deleted`；稽核紀錄裡這個帳號的姓名與 Email 當下清成「已清除」。頭像實體檔由下一次每日工作刪除（T5）。

帳號**已經**是已刪除時（重複刪除，或兩位系統管理員同時刪除的後到者）：什麼都不改、不多記第二筆 `deleted`，同樣回 `204`（M4、S69、S81）。規格 06-01-S81 與 S69 的「帳號已刪除」是**頁面**對這個成功回應顯示的 toast（前端字串，與第一次刪除成功同一句），不是 API 的錯誤；API 對重複刪除沒有錯誤碼，前端不必分辨是第一次還是重複。

### 欄位遮蔽

| 欄位         | 誰看不到 | 遮蔽後的值                                 |
| :----------- | :------- | :----------------------------------------- |
| 全部帳號資料 | 所有角色 | 成功沒有 body；錯誤外層的 `data` 為 `null` |

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`：沒有可通行的登入狀態                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 403  | `PERMISSION_DENIED`：當下的系統角色是平台成員；`CSRF_FAILED`：帶 access cookie 而 CSRF 驗不過                                                                                                                                                                                                                                                                                                                                                               |
| 404  | `NOT_FOUND`：帳號不存在；訊息與路由找不到相同                                                                                                                                                                                                                                                                                                                                                                                                               |
| 409  | `ACCOUNT_SEEDER_PROTECTED`：目標是 Seeder 管理員（先於下一條判斷）；`ACCOUNT_USER_NOT_DEACTIVATED`：帳號啟用中，含確認前被另一位重新啟用（S66、S68），帳號不變、沒有異動紀錄；`ACCOUNT_UPDATE_CONFLICT`：寫入衝突（SQLite 等寫鎖超過 busy timeout、PostgreSQL 死結或序列化失敗），或兩個交易同時配發到同一個短碼而撞到唯一索引 `ix_users_anonymized_code`（服務層接住這個 `IntegrityError` 轉成 `409`，不是 `500`）；什麼都不寫，帳號維持停用，再送一次即可 |
| 422  | `VALIDATION_FAILED`：`userId` 不是 UUID                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 500  | `INTERNAL_ERROR`：異動紀錄寫不進去、稽核個資清除被拒絕、短碼連續 5 次撞號或其他伺服器故障；整筆 rollback，帳號維持停用、什麼都沒清（06-01 §卡控機制「異動紀錄沒有留下」）                                                                                                                                                                                                                                                                                   |

錯誤範例（`Accept-Language: zh-TW`）：

```json
{
  "success": false,
  "code": "ACCOUNT_USER_NOT_DEACTIVATED",
  "message": "帳號未停用，無法刪除",
  "data": null,
  "errors": null,
  "timestamp": "2026-12-06T03:15:30.123Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

回應標頭 `Content-Language: zh-TW`；`Accept-Language: en` 時 `message` 為 `This account isn't deactivated, so it can't be deleted`、`Content-Language: en`。

## listUsers

- **Method / Path**：`GET /api/v1/users`
- **模組（tag）**：`account`
- **角色**：系統管理員（含 Seeder 管理員），權限鍵 `admin.user_management.view`；PRD「06 使用者管理」系統管理員 `R`。平台成員 `403`、未登入 `401`
- **測試集答案隔離**：無

### Request

只有 `status` 與 `q` 的語意改了，其餘照既有。

| 位置  | 欄位     | 型別                                      | 必填 | 驗證                                                                                                                                                                                                  |
| :---- | :------- | :---------------------------------------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| query | `q`      | string                                    | 否   | 去前後空白後 0–254 字元；空字串視同沒給。比對**未刪除**帳號的姓名或 Email 的部分字串，不分大小寫；`%`、`_`、`\` 當一般字元。已刪除的帳號永遠比對不到，`q` 與 `status=deleted` 同時給時結果為空（S84） |
| query | `role`   | `"user"` \| `"super_admin"`               | 否   | 其他值 `422`；不給是「全部角色」；對已刪除的帳號同樣適用                                                                                                                                              |
| query | `status` | `"active"` \| `"inactive"` \| `"deleted"` | 否   | 其他值 `422`。不給是「全部狀態」，**只含啟用與停用**（S73、Q15）；`deleted` 只列已刪除的帳號（S82）                                                                                                   |
| query | `limit`  | integer                                   | 否   | 預設 20，1–100                                                                                                                                                                                        |
| query | `offset` | integer                                   | 否   | 預設 0，不小於 0                                                                                                                                                                                      |

範例：`GET /api/v1/users?status=deleted&limit=20&offset=0`

### Response

`200`，`data` 是 A3 的七欄分頁，`items` 為 `ManagedUserData[]`（見 §共用的回應形狀）。

- **排序**：`createdAt` 由新到舊，同一時間依 `id` 由大到小；已刪除的帳號照它原本的建立時間排
- **空頁**：沒有符合的帳號（含沒有任何已刪除的帳號，S83）、或 `offset` 不小於 `total` 時 `items` 為空陣列、`hasMore` 為 `false`，回 `200`
- **上限**：`limit` 最大 100

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "items": [
      {
        "id": "0b7e4d2a-5c19-4f3e-8a60-2d9c1e7f3b44",
        "name": null,
        "email": null,
        "role": "user",
        "status": "deleted",
        "createdAt": "2026-11-04T01:00:00.000Z",
        "isSeeder": false,
        "passwordSetupPending": false,
        "setupMailUnsent": false,
        "deletedCode": "7KQ2MX"
      }
    ],
    "total": 1,
    "limit": 20,
    "offset": 0,
    "hasMore": false,
    "totalPages": 1,
    "nextOffset": null
  },
  "timestamp": "2026-12-06T03:15:30.123Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

### 欄位遮蔽

| 欄位                                                                              | 誰看不到               | 遮蔽後的值                                            |
| :-------------------------------------------------------------------------------- | :--------------------- | :---------------------------------------------------- |
| 全部帳號資料                                                                      | 平台成員、未登入的訪客 | 拿不到回應：`403`／`401` 的錯誤外層，`data` 為 `null` |
| 已刪除帳號的姓名與 Email                                                          | 所有角色               | `name`、`email` 為 `null`，只有 `deletedCode`         |
| 密碼雜湊、Google 識別與 Email、憑證版本、聯絡方式、頭像、匿名化時間、存放的改寫值 | 所有角色               | 不在回應裡                                            |

### 錯誤

| HTTP | 觸發條件                                                                                                                               |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                                                                        |
| 403  | `PERMISSION_DENIED`：平台成員                                                                                                          |
| 422  | `VALIDATION_FAILED`：`q` 超過 254 字元、`role` 不是列舉值、`status` 不是 `active`／`inactive`／`deleted`、`limit` 或 `offset` 超出範圍 |

## getUser

- **Method / Path**：`GET /api/v1/users/{userId}`
- **模組（tag）**：`account`
- **角色**：同 `listUsers`
- **測試集答案隔離**：無

### Request

| 位置 | 欄位     | 型別           | 必填 | 驗證               |
| :--- | :------- | :------------- | :--- | :----------------- |
| path | `userId` | string（UUID） | 是   | 不是 UUID 時 `422` |

### Response

`200`，`data` 是一個 `ManagedUserData`；已刪除的帳號也回 `200`，形狀同 §共用的回應形狀 的已刪除範例（**BREAKING**：原本回 `404`）。

### 欄位遮蔽

同 `listUsers`。

### 錯誤

| HTTP | 觸發條件                                |
| :--- | :-------------------------------------- |
| 401  | `AUTH_REQUIRED`                         |
| 403  | `PERMISSION_DENIED`：平台成員           |
| 404  | `NOT_FOUND`：帳號不存在                 |
| 422  | `VALIDATION_FAILED`：`userId` 不是 UUID |

## listAccountChanges

- **Method / Path**：`GET /api/v1/users/{userId}/account-changes`
- **模組（tag）**：`account`
- **角色**：同 `listUsers`
- **測試集答案隔離**：無

### Request

不變：path `userId`（UUID），query `limit`（預設 20，1–100）、`offset`（預設 0）。已刪除的帳號也能讀（06-01 §異動紀錄「已刪除帳號的異動紀錄仍然可以開啟」）。

### Response

`200`，七欄分頁，`items` 為 `AccountChangeData[]`。只列出有異動的欄位：

| 欄位                        | 型別                                                                                                                    | nullable | 說明                                                                                                                                                                                                                                      |
| :-------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items[].action`            | `"created"` \| `"updated"` \| `"deactivated"` \| `"activated"` \| `"roleChanged"` \| `"setupMailResent"` \| `"deleted"` | 否       | 七種操作類型，加「刪除」。`deleted` 的 `changes` 一律是空陣列（只有時間、操作類型與操作者）                                                                                                                                               |
| `items[].actor`             | object                                                                                                                  | 是       | 操作者；保留 `null` 給日後的系統事件                                                                                                                                                                                                      |
| `items[].actor.id`          | string（UUID）                                                                                                          | 否       | 操作者帳號                                                                                                                                                                                                                                |
| `items[].actor.name`        | string                                                                                                                  | 是       | 操作者**目前的**姓名；操作者已刪除時為 `null`（**BREAKING**：原本是存放的改寫姓名）                                                                                                                                                       |
| `items[].actor.deletedCode` | string                                                                                                                  | 是       | 操作者已刪除時是他的短碼，與他在 `listUsers?status=deleted` 的 `deletedCode` 相同（S76）；未刪除時 `null`。`name` 與 `deletedCode` 恰好一個不是 `null`                                                                                    |
| `items[].changes[]`         | `AccountChangeFieldData[]`                                                                                              | 否       | 不變：`field`、`before`、`after`、`beforeRemoved`、`afterRemoved`；帳號刪除後，這個帳號的 `created`、`updated` 紀錄裡的 `name`、`email` 一律 `null` 且對應的 `…Removed` 為 `true`（S74、06-02-S73），與保留期滿的清除外觀相同、不透露原因 |

其餘欄位（`id`、`occurredAt`、分頁欄）、排序（`occurredAt` 由新到舊、同時間依 `id` 由大到小）、空頁與上限都不變。

刪除後開啟這個帳號的異動紀錄（S74）：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "items": [
      {
        "id": "1077",
        "occurredAt": "2026-12-06T03:15:30.000Z",
        "action": "deleted",
        "actor": {
          "id": "6f1c2b9e-1d0a-4c7e-9a51-0b8d3e2f4a10",
          "name": "Ben Chen",
          "deletedCode": null
        },
        "changes": []
      },
      {
        "id": "1003",
        "occurredAt": "2026-11-04T01:00:00.000Z",
        "action": "created",
        "actor": {
          "id": "a3d5f7e9-2b4c-4d6e-8f01-9c8b7a6d5e4f",
          "name": null,
          "deletedCode": "R4TW9P"
        },
        "changes": [
          {
            "field": "name",
            "before": null,
            "after": null,
            "beforeRemoved": false,
            "afterRemoved": true
          },
          {
            "field": "email",
            "before": null,
            "after": null,
            "beforeRemoved": false,
            "afterRemoved": true
          },
          {
            "field": "role",
            "before": null,
            "after": "user",
            "beforeRemoved": false,
            "afterRemoved": false
          },
          {
            "field": "status",
            "before": null,
            "after": "active",
            "beforeRemoved": false,
            "afterRemoved": false
          }
        ]
      }
    ],
    "total": 2,
    "limit": 20,
    "offset": 0,
    "hasMore": false,
    "totalPages": 1,
    "nextOffset": null
  },
  "timestamp": "2026-12-06T03:16:02.456Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

第二筆的操作者也已被刪除，所以 `actor.name` 為 `null`、只有 `deletedCode`。

### 欄位遮蔽

| 欄位                                                          | 誰看不到               | 遮蔽後的值                                                                                  |
| :------------------------------------------------------------ | :--------------------- | :------------------------------------------------------------------------------------------ |
| 全部紀錄                                                      | 平台成員、未登入的訪客 | 拿不到回應：`403`／`401`                                                                    |
| 已刪除操作者的姓名                                            | 所有角色               | `actor.name` 為 `null`，只有 `actor.deletedCode`                                            |
| 已刪除帳號（以及保留期滿）的姓名與 Email 前後值               | 所有角色               | `before`／`after` 為 `null`，對應的 `beforeRemoved`／`afterRemoved` 為 `true`；不回清除原因 |
| 請求識別碼、操作者當時的系統角色、`details`、密碼、連結、權杖 | 所有角色               | 不在回應裡                                                                                  |

### 錯誤

| HTTP | 觸發條件                                                      |
| :--- | :------------------------------------------------------------ |
| 401  | `AUTH_REQUIRED`                                               |
| 403  | `PERMISSION_DENIED`：平台成員                                 |
| 404  | `NOT_FOUND`：帳號不存在（**BREAKING**：已刪除的帳號不再回它） |
| 422  | `VALIDATION_FAILED`：`userId` 不是 UUID、分頁參數超出範圍     |

## updateUser

- **Method / Path**：`PUT /api/v1/users/{userId}`
- **模組（tag）**：`account`
- **角色**：系統管理員，權限鍵 `admin.user_management.manage`；PRD「06 使用者管理」系統管理員 `E`。附加條件多一條：帳號未刪除
- **測試集答案隔離**：無

### Request

不變（`name`、`email`、`role`，`extra="forbid"`）。

### Response

不變：`200`，`data` 為 `{ user: ManagedUserData, thisDeviceSignedOut: boolean }`；`user` 換成新的形狀（未刪除的帳號 `deletedCode` 為 `null`）。

### 欄位遮蔽

不變：同 `getUser`。

### 錯誤

既有的錯誤不變；新增：

| HTTP | 觸發條件                                                                                  |
| :--- | :---------------------------------------------------------------------------------------- |
| 404  | `NOT_FOUND`：帳號不存在（已刪除的帳號改回下一列）                                         |
| 409  | `ACCOUNT_USER_DELETED`：帳號已刪除（S78）；在比較任何值之前判斷，什麼都不寫、沒有異動紀錄 |

## updateAccountStatus

- **Method / Path**：`PUT /api/v1/users/{userId}/account-status`
- **模組（tag）**：`account`
- **角色**：同 `updateUser`；附加條件多一條：帳號未刪除
- **測試集答案隔離**：無

### Request

| 位置 | 欄位     | 型別                       | 必填 | 驗證                                                                                                            |
| :--- | :------- | :------------------------- | :--- | :-------------------------------------------------------------------------------------------------------------- |
| body | `status` | `"active"` \| `"inactive"` | 是   | 型別改名為 `AccountStatusChange`，值域不變；`"deleted"` 與其他值 `422`（刪除只走 `deleteUser`）。未知欄位 `422` |

### Response

不變：`200`，`data` 為 `{ user: ManagedUserData, thisDeviceSignedOut: boolean }`。

### 欄位遮蔽

不變。

### 錯誤

既有的錯誤不變；新增：

| HTTP | 觸發條件                                                                                                                     |
| :--- | :--------------------------------------------------------------------------------------------------------------------------- |
| 404  | `NOT_FOUND`：帳號不存在                                                                                                      |
| 409  | `ACCOUNT_USER_DELETED`：帳號已刪除，不論 `status` 是 `active`（S72）或 `inactive`（S79）；在「狀態已是目標值就不寫」之前判斷 |

## createPasswordSetupMail

- **Method / Path**：`POST /api/v1/users/{userId}/password-setup-mails`
- **模組（tag）**：`account`
- **角色**：系統管理員，權限鍵 `admin.user_management.manage`；附加條件多一條：帳號未刪除
- **測試集答案隔離**：無

### Request

不變（body 為空物件 `{}`）。

### Response

不變：`201`，`data` 為 `{ setupMail: "sent" | "not_configured" }`。

### 欄位遮蔽

不變。

### 錯誤

既有的錯誤不變；新增：

| HTTP | 觸發條件                                                                                                           |
| :--- | :----------------------------------------------------------------------------------------------------------------- |
| 404  | `NOT_FOUND`：帳號不存在                                                                                            |
| 409  | `ACCOUNT_USER_DELETED`：帳號已刪除（S80）；先於 `ACCOUNT_SETUP_NOT_PENDING` 判斷，不寄信、不產生連結、沒有異動紀錄 |

## createUser

- **Method / Path**：`POST /api/v1/users`
- **模組（tag）**：`account`
- **角色**：不變
- **測試集答案隔離**：無

### Request

不變。原本屬於已刪除帳號的 Email 已釋出，可以再拿來建立（S75）；`ACCOUNT_USER_EMAIL_EXISTS` 只比對現存帳號的 `email`，已刪除帳號存放的是改寫值，對不到。

### Response

不變：`201`，`data` 為 `{ user: ManagedUserData, setupMail }`；`user` 換成新的形狀，`deletedCode` 一律 `null`。

### 欄位遮蔽

不變。

### 錯誤

不變。
