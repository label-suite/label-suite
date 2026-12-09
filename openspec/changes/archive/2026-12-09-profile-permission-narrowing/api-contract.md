# API Contract

前綴 `/api/v1`。成功回應包一層 envelope，下面各端點的 Response 寫的是 envelope 裡 `data` 那一層。回應語言與 `Content-Language` 依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功回應的外層 `message` 固定為 `Success`、`Content-Language` 為 `en`；錯誤回應依 `Accept-Language` 協商，`data` 為 `null`。

## 端點總覽

| Method | Path                                        | operationId                           | 模組（tag） | 角色                                                                                                  | 異動                                     |
| :----- | :------------------------------------------ | :------------------------------------ | :---------- | :---------------------------------------------------------------------------------------------------- | :--------------------------------------- |
| GET    | `/api/v1/current-profile`                   | `getCurrentProfile`                   | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view`                                      | 修改：回應加 `canEdit`（非破壞性）       |
| PUT    | `/api/v1/notification-preferences`          | `updateNotificationPreferences`       | `account`   | 同上，授權格由 `account.profile.edit` 改為 `account.profile.view`                                     | 修改：授權行為改變，請求與回應不變       |
| PATCH  | `/api/v1/current-profile`                   | `updateCurrentProfile`                | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `account.profile.edit` 兩格都要開 | 修改：授權改為兩格都要開，請求與回應不變 |
| PUT    | `/api/v1/current-profile-avatar`            | `updateCurrentProfileAvatar`          | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `account.profile.edit` 兩格都要開 | 修改：授權改為兩格都要開，請求與回應不變 |
| PUT    | `/api/v1/current-password`                  | `updateCurrentPassword`               | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `account.profile.edit` 兩格都要開 | 修改：授權改為兩格都要開，請求與回應不變 |
| POST   | `/api/v1/email-changes`                     | `createEmailChange`                   | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `account.profile.edit` 兩格都要開 | 修改：授權改為兩格都要開，請求與回應不變 |
| POST   | `/api/v1/email-change-resends`              | `createEmailChangeResend`             | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `account.profile.edit` 兩格都要開 | 修改：授權改為兩格都要開，請求與回應不變 |
| POST   | `/api/v1/google-link-authorizations`        | `createGoogleLinkAuthorization`       | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `account.profile.edit` 兩格都要開 | 修改：授權改為兩格都要開，請求與回應不變 |
| POST   | `/api/v1/google-links`                      | `createGoogleLink`                    | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `account.profile.edit` 兩格都要開 | 修改：授權改為兩格都要開，請求與回應不變 |
| POST   | `/api/v1/google-link-change-authorizations` | `createGoogleLinkChangeAuthorization` | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `account.profile.edit` 兩格都要開 | 修改：授權改為兩格都要開，請求與回應不變 |
| POST   | `/api/v1/google-link-changes`               | `createGoogleLinkChange`              | `account`   | 平台成員、系統管理員（含 Seeder 管理員），`account.profile.view` 與 `account.profile.edit` 兩格都要開 | 修改：授權改為兩格都要開，請求與回應不變 |
| POST   | `/api/v1/email-change-verifications`        | `createEmailChangeVerification`       | `account`   | 不需登入（權杖）                                                                                      | 修改：點連結時多一個失敗原因，回應不變   |
| GET    | `/api/v1/dashboard-entry-access`            | `getDashboardEntryAccess`             | `dashboard` | 平台成員、系統管理員（含 Seeder 管理員），`dashboard.view`（固定開啟）                                | 新增                                     |

沒有 BREAKING 的介面結構變更：九個寫入的請求與回應結構不變；但行為上，「檢視個人設定頁」關掉、「編輯個人資料與密碼」開著時，這九個寫入由成功變成 `403 PERMISSION_DENIED`，前端已有 `isAccessLoss` 處理。`canEdit` 是新增欄位，舊的前端忽略它即可；`updateNotificationPreferences` 只是在「編輯格關掉、檢視格開著」時由 `403` 變成成功，受影響的是前端通知設定區段不再因編輯格被鎖。`operationId` 都符合「動詞加資源」且不與既有端點重複（搜過 `backend/openapi.json`，沒有 `getDashboardEntryAccess`）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`、`docs/diagrams/architecture/backend-modules.mdx`
- `docs/diagrams/architecture/error-codes.mdx` 有改：沒有新的錯誤碼，但 `PERMISSION_DENIED` 與 `ACCOUNT_LINK_UNUSABLE` 的觸發端點與原因有變。

| 文件                         | 節                                                                                       | 異動             | 摘要                                                                                                                                                                                                                                                                                                                                                                                          |
| :--------------------------- | :--------------------------------------------------------------------------------------- | :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | `PERMISSION_DENIED`、`ACCOUNT_LINK_UNUSABLE` 兩列                                        | 改               | 通知設定改看檢視格；九個寫入兩格都要開；換 Email 連結加上「權杖所屬帳號的編輯格被關掉」這個原因；決策紀錄加一列                                                                                                                                                                                                                                                                               |
| `endpoint-authorization.mdx` | §端點                                                                                    | 改十二列、加一列 | 個人設定的九個寫入（見下方「兩格都要開」）授權格改成檢視與編輯兩格都要開；`getCurrentProfile` 加 `canEdit` 的遮蔽說明；`updateNotificationPreferences` 的格改 `account.profile.view`（對到 PRD 01 帳號 `R`、07 共用介面 `R/E`）；`createEmailChangeVerification` 加點連結時看權杖所屬帳號的編輯格；新增 `getDashboardEntryAccess`（`dashboard.view`，對到 PRD 02 儀表板 `R`）；端點數改三十九 |
| `endpoint-authorization.mdx` | §決策紀錄                                                                                | 加一列           | 2026-12-09，規劃，待實作後依程式校正                                                                                                                                                                                                                                                                                                                                                          |
| `backend-modules.mdx`        | §模組一覽、§預定模組與資料表歸屬、§dashboard（新）、§account、§`core/` 各模組、§決策紀錄 | 改與新增         | `dashboard` 模組一節與 Class 圖；`Authorizer.allows_system_role`、`get_authorizer`；account 的 `canEdit`、通知偏好改看檢視格、換 Email 連結看編輯格；§account 的九個寫入多掛檢視格（`account.profile.view` 與 `account.profile.edit` 兩格都要開）；§dashboard 加 `repository.py` 與主要 Sequence                                                                                              |

以上每一列都沒有超出 PRD §權限矩陣；改動的是「同一格的檢查用在哪個端點」，沒有放寬任何角色。

## 個人設定的九個寫入：兩格都要開

`updateCurrentProfile`、`updateCurrentProfileAvatar`、`updateCurrentPassword`、`createEmailChange`、`createEmailChangeResend`、`createGoogleLinkAuthorization`、`createGoogleLink`、`createGoogleLinkChangeAuthorization`、`createGoogleLinkChange`（模組 tag 都是 `account`）。請求與回應都不變，只改授權：除了原本的 `account.profile.edit`，還要 `account.profile.view` 開著，否則停在頁面上的寫入會在「檢視個人設定頁」被關掉時仍然成功，與規格 01-04 第 3、5 條、Q64 不符。來源：規格 01-04 §權限設定收窄這一頁時第 3、5 條。

| 項目           | 說明                                                                                                                    |
| :------------- | :---------------------------------------------------------------------------------------------------------------------- |
| 角色           | 平台成員、系統管理員（含 Seeder 管理員）；`account.profile.view` 與 `account.profile.edit` 兩格都要開，沒有放寬任何角色 |
| 欄位遮蔽       | 無變動                                                                                                                  |
| 測試集答案隔離 | 無；不讀任務、資料集或標記                                                                                              |

### 錯誤（新增）

| HTTP | 觸發條件                                                                                                                                                                                                                                                   |
| :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 403  | `PERMISSION_DENIED`：「檢視個人設定頁」關掉，或「編輯個人資料與密碼」關掉，不說是哪一格；Service 沒被呼叫，什麼都沒改。其餘錯誤碼不變。對 `createEmailChange`、`createEmailChangeResend`，授權（含檢視格）先於 `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE` 判定 |

## getCurrentProfile

- **Method / Path**：`GET /api/v1/current-profile`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員），授權用 `account.profile.view`；以資料庫當下的角色判定，再看矩陣。任務成員身分不檢查。

### Request

沿用，不變。

| 位置   | 欄位                    | 型別           | 必填 | 驗證                                               |
| :----- | :---------------------- | :------------- | :--- | :------------------------------------------------- |
| header | `X-Expected-Account-Id` | string（UUID） | 否   | 帳號與已授權的本人不符時回 `403 PERMISSION_DENIED` |

### Response

`200`，`Cache-Control: private, no-store`。只列這次新增的欄位；其餘欄位（`name`、`contactInfo`、`avatarUrl`、`maskedEmail`、`hasPassword`、`googleLinked`、`googleEmail`、`pendingEmailChange`、`emailChangeAvailable`）不變。

| 欄位      | 型別    | nullable | 說明                                                                                                                                                                                                                                                                                                                                 |
| :-------- | :------ | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canEdit` | boolean | 否       | 呼叫者自己的系統角色在「編輯個人資料與密碼」（`account.profile.edit`）那一格是否開著。`false` 時前端畫鎖住的樣子；格或矩陣版本列缺漏時也是 `false`。讀取本身不因這一格關掉而被拒絕。`updateCurrentProfile`、`updateCurrentProfileAvatar` 的回應也帶這個欄位，值固定為 `true`（能走到那裡代表這一格已通過）。前端不得以它取代後端授權 |

範例：

```json
{
  "data": {
    "name": "Amy Chen",
    "contactInfo": "",
    "avatarUrl": null,
    "maskedEmail": "a***@example.com",
    "hasPassword": true,
    "googleLinked": false,
    "googleEmail": null,
    "pendingEmailChange": null,
    "emailChangeAvailable": true,
    "canEdit": false
  },
  "message": "Success"
}
```

### 欄位遮蔽

| 欄位      | 誰看不到                                 | 遮蔽後的值                     |
| :-------- | :--------------------------------------- | :----------------------------- |
| `canEdit` | 沒有人被遮蔽；它只描述呼叫者自己的那一格 | 不帶其他格、其他角色或矩陣版本 |

其餘欄位的遮蔽不變（完整 Email、雜湊、`credential_version` 等一律不回）。

測試集答案隔離：無。這個端點不讀任務、資料集或標記，回應沒有任何答案或測試集辨識資訊。

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                  |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | 未登入，或登入狀態已失效                                                                                                                                                                  |
| 403  | `account.profile.view` 關掉（`PERMISSION_DENIED`，不說是哪一格、不帶 params）；或 `X-Expected-Account-Id` 與本人不符（同一個碼）。前端以重新讀取判斷：這個端點本身 `403` 就是「檢視」被關 |

## updateNotificationPreferences

- **Method / Path**：`PUT /api/v1/notification-preferences`
- **模組（tag）**：`account`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；授權格由 `account.profile.edit` 改為 `account.profile.view`。「編輯個人資料與密碼」關掉、「檢視個人設定頁」開著時照常儲存；「檢視個人設定頁」關掉時 `403`。來源：規格 01-04 §權限設定收窄這一頁時第 5、9 條、Q62；PRD 07 共用介面 `R/E (o)`。

### Request

不變。

| 位置   | 欄位           | 型別                                                | 必填 | 驗證                                                                                       |
| :----- | :------------- | :-------------------------------------------------- | :--- | :----------------------------------------------------------------------------------------- |
| body   | `events`       | array of `{ eventKey, inAppEnabled, emailEnabled }` | 是   | 每個可設定事件恰好一次，值皆為布林；缺漏、重複、多出或非布林為 `422`；未宣告的欄位為 `422` |
| header | `X-CSRF-Token` | string                                              | 是   | 寫入端點照預設過 CSRF 驗證                                                                 |

### Response

`200`，`data` 不變（依事件清單順序的 `events`）。

### 欄位遮蔽

無。回應只有可設定事件的事件鍵與兩個布林。

測試集答案隔離：無。

### 錯誤

| HTTP | 觸發條件                                                                                                                        |
| :--- | :------------------------------------------------------------------------------------------------------------------------------ |
| 401  | 未登入，或登入狀態已失效                                                                                                        |
| 403  | `account.profile.view` 關掉（`PERMISSION_DENIED`）；或 CSRF 驗證失敗（`CSRF_FAILED`，與權限不同碼）。**編輯格關掉不再回 `403`** |
| 422  | `events` 不符上述驗證規則                                                                                                       |

## createEmailChangeVerification

- **Method / Path**：`POST /api/v1/email-change-verifications`
- **模組（tag）**：`account`
- **角色**：不需要登入；持有連結權杖的人（已登入任何帳號或未登入）。新增的條件看的是**這筆待驗證變更所屬帳號**的系統角色，不看點連結的人是誰、登入與否。

### Request

不變。

| 位置 | 欄位    | 型別   | 必填 | 驗證                             |
| :--- | :------ | :----- | :--- | :------------------------------- |
| body | `token` | string | 是   | 連結的權杖；未宣告的欄位為 `422` |

### Response

`204`，沒有 body（既有 envelope 例外：成功沒有內容可回）。只有這一台的登入屬於被換 Email 的帳號時才清登入 cookie。

### 欄位遮蔽

無；沒有 body。

測試集答案隔離：無。

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                                                                                           |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `ACCOUNT_LINK_UNUSABLE`：連結未知、過期、已失效或已用過；帳號不能登入；新 Email 已被使用；**新增：權杖所屬帳號所屬系統角色的「編輯個人資料與密碼」那一格關掉**。所有原因同一個碼、同一句訊息，不說原因。格關掉時整筆交易回滾，待驗證的變更與連結保持原狀，格重新打開後同一條連結（沒過期）照常可用 |
| 409  | 帳號的 Email 或憑證版本在讀取後被改動（既有，連結仍可用）                                                                                                                                                                                                                                          |
| 422  | body 驗證失敗                                                                                                                                                                                                                                                                                      |

## getDashboardEntryAccess

- **Method / Path**：`GET /api/v1/dashboard-entry-access`
- **模組（tag）**：`dashboard`
- **角色**：平台成員、系統管理員（含 Seeder 管理員）；`dashboard.view`，這一格對兩種系統角色固定開啟。任務成員身分不檢查。前端只在系統角色為 `user`、沒有任何任務角色時才呼叫它，但後端不因此拒絕其他呼叫者。

### Request

沒有 path、query、header（除了認證 cookie）與 body 欄位；帳號只取自驗證完成的登入狀態。

| 位置  | 欄位   | 型別 | 必填 | 驗證                          |
| :---- | :----- | :--- | :--- | :---------------------------- |
| query | （無） | —    | —    | 帶了未宣告的 query 參數時忽略 |

### Response

`200`，`Cache-Control: private, no-store`。

| 欄位              | 型別    | nullable | 說明                                                                                                |
| :---------------- | :------ | :------- | :-------------------------------------------------------------------------------------------------- |
| `canCreateTask`   | boolean | 否       | 呼叫者自己的系統角色在「建立新任務」（`task.create`）那一格是否開著；格或矩陣版本列缺漏時為 `false` |
| `canViewTaskList` | boolean | 否       | 同上，「檢視任務列表」（`task.list.view`）                                                          |

兩個都為 `true` 前端才顯示卡 A；規則在前端，因為它是版面規則，不是授權。

範例：

```json
{
  "data": { "canCreateTask": true, "canViewTaskList": false },
  "message": "Success"
}
```

### 欄位遮蔽

| 欄位                               | 誰看不到                             | 遮蔽後的值                                           |
| :--------------------------------- | :----------------------------------- | :--------------------------------------------------- |
| `canCreateTask`、`canViewTaskList` | 沒有人被遮蔽；只描述呼叫者自己的兩格 | 不帶其他格、其他角色、矩陣版本、任務角色或任務識別碼 |

測試集答案隔離：無。這個端點不讀任務、資料集或標記，也不回任何任務資料；標記員能到達它，回應裡沒有答案或測試集辨識資訊。

### 錯誤

| HTTP | 觸發條件                                                                                             |
| :--- | :--------------------------------------------------------------------------------------------------- |
| 401  | 未登入，或登入狀態已失效                                                                             |
| 403  | `dashboard.view` 的格缺漏或矩陣版本列缺漏（`PERMISSION_DENIED`）；正常設定下這一格固定開啟，不會發生 |
