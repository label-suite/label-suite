# API Contract

本次在 `admin` 模組新增角色設定的三個端點，是前後端唯一的交接依據；後端分層與流程見同目錄的 `system-design.md`。operationId 由 `app/core/openapi.py` 的 `generate_operation_id`（動詞加路徑最後一段資源）算出，下表的值就是它的結果，不手寫覆寫。

## 端點總覽

| Method | Path                          | operationId             | 模組（tag） | 角色                                                  | 異動 |
| :----- | :---------------------------- | :---------------------- | :---------- | :---------------------------------------------------- | :--- |
| `GET`  | `/api/v1/role-matrix`         | `getRoleMatrix`         | `admin`     | 系統管理員（`admin.role_settings.view` 與 `.manage`） | 新增 |
| `PUT`  | `/api/v1/role-matrix`         | `updateRoleMatrix`      | `admin`     | 系統管理員（`admin.role_settings.view` 與 `.manage`） | 新增 |
| `GET`  | `/api/v1/role-matrix-changes` | `listRoleMatrixChanges` | `admin`     | 系統管理員（`admin.role_settings.view` 與 `.manage`） | 新增 |

三個端點都同時要求 `admin.role_settings.view` 與 `admin.role_settings.manage` 兩格：這兩格對系統管理員固定開、對平台成員固定關，放行的角色與 PRD「06 角色設定」系統管理員 `R/E`、平台成員 `—` 相同，沒有放寬；兩格一起要求是為了讓任一格在資料庫被改壞時，三個端點都在已儲存可信度檢查之前一致回 `403`（Q10）。

沒有既有端點改變，**沒有 BREAKING 變更**。三個 operationId 與既有的三十五個都不重複。

### 共用約定

- **認證與 CSRF**：身分只來自 httpOnly cookie（S1、S2）。`updateRoleMatrix` 不在 CSRF 放行清單，帶 access cookie 時要帶 `X-CSRF-Token`
- **授權順序**：`401 AUTH_REQUIRED`（沒有可通行的登入狀態）→ `403 PERMISSION_DENIED`（授權第 3 步，`admin.role_settings.view` 與 `.manage` 各判一次、任一不通過就拒絕：當下的系統角色是平台成員，含編輯中途被降級的系統管理員；兩格任一的系統管理員格被改壞；或矩陣版本列不在，照授權順序回無權限並記一行 WARNING，見 Q9。授權通過之後版本列才消失也回這個碼，見各端點）→ body 與 query 驗證（`422 VALIDATION_FAILED`）→ 端點本身的檢查（`400 ADMIN_ROLE_MATRIX_INVALID`、`409`）。授權依賴先於 body 驗證，沒有權限的請求不會收到逐欄位錯誤。`401`、`403` 的外層 `data` 都是 `null`，不含任何矩陣資料（06-02 §怎麼進來 第 8 條、S24）。本次的操作沒有授權第 4 步的資源條件，所以沒有 `404` 的業務情況；`404` 只剩路由找不到
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功外層的 `message` 固定 `Success`、`Content-Language: en`；錯誤外層的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`，`Content-Language` 標實際選用的語言。`400 ADMIN_ROLE_MATRIX_INVALID` 也照這條（C3），只是畫面不直接顯示它的 `message`，通知由前端依 `errors` 組。前端以 `code` 判斷，不改寫錯誤 `message`；兩個 `409` 的句子只來自後端 `message`，見下方「新錯誤碼的訊息」
- **追蹤碼**：每個回應（成功與錯誤）的外層都有 `traceId`，等於回應標頭 `X-Correlation-ID`；ui-design 的讀不到、一般儲存失敗與抽屜錯誤橫幅附的追蹤碼就是它
- **識別碼與時間**：權限鍵與角色是原始字串（例 `dataset.export`、`reviewer`），畫面上的名稱由前端語系檔依它們查（06-02 Q15：`功能權限` 欄不顯示鍵名，抽屜原樣顯示）。矩陣 `version` 是整數（小於 2³¹，不必以字串回傳）；操作紀錄的 `id` 是 `bigint`，以**字串**回傳。時間一律 UTC ISO 8601 加毫秒與 `Z`
- **顯示順序**：回應裡的 `roles`、`keys`、`cells`、操作紀錄的 `cells`，以及 `ADMIN_ROLE_MATRIX_INVALID` 的 `errors`，都依同一個顯示順序排好：鍵依六個段落（`account`、`dashboard`、`task_management`、`annotation`、`dataset`、`admin`）再依白名單登錄順序；同一個鍵的格依角色欄 `user`、`super_admin`、`project_leader`、`reviewer`、`annotator`；白名單外的鍵排在最後、依送上的順序。前端照回應的順序畫，不自己排；S75 的「第一格」就是 `errors[0]`
- **測試集答案隔離**：三個端點只碰角色權限矩陣、`role_permission.updated` 這一類稽核紀錄與操作者的姓名或刪除短碼，不讀任務、資料集、標記或標準答案；矩陣沒有、也不能有讀取標準答案的格（PRD §不是角色的讀取對象）；標記員是平台成員，在授權第 3 步就被擋。各端點的「測試集答案隔離」因此都是「無」
- **新錯誤碼的訊息**：寫進 `backend/app/i18n/{zh-TW,en}/messages.json`，每個碼一個訊息鍵。`ADMIN_ROLE_MATRIX_CONFLICT` 與 `ADMIN_ROLE_MATRIX_STORED_INVALID` 用規格已定的句子，**這兩句只來自後端 `message`**（A8）：前端原樣顯示，不得在前端語系檔再寫一份、不得改寫或依 `code` 自己換句子；`ADMIN_ROLE_MATRIX_INVALID` 的通知要點名角色與權限的中文名稱，那是前端語系檔的字，所以 toast 由前端依 `errors` 組，後端 `message` 是不帶格子的通用句，照 A8 依 `Accept-Language` 本地化（C3）

  | `code`                             | 訊息鍵                             | zh-TW                                | en                                                            | 畫面怎麼用                                                                                                                          |
  | :--------------------------------- | :--------------------------------- | :----------------------------------- | :------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------- |
  | `ADMIN_ROLE_MATRIX_INVALID`        | `admin.role_matrix_invalid`        | 部分權限設定不合法。                 | Some permission settings are invalid.                         | 不直接顯示；toast 由前端依 `errors` 組成 06-02 §儲存成功與失敗的回饋 第 8 條的句子                                                  |
  | `ADMIN_ROLE_MATRIX_CONFLICT`       | `admin.role_matrix_conflict`       | 版本衝突，請重新載入最新設定         | Version conflict. Reload latest settings                      | toast 原樣顯示 `message`，前端語系檔不收這句；橫幅的標題、說明與 `重新載入` 是另外的句子，屬前端字串（06-02 §儲存用樂觀鎖 第 3 條） |
  | `ADMIN_ROLE_MATRIX_STORED_INVALID` | `admin.role_matrix_stored_invalid` | 已儲存的權限設定有問題，整份無法顯示 | The saved permission settings are invalid and cannot be shown | toast 與橫幅標題（同一句）都原樣顯示 `message`，前端語系檔不收這句；橫幅說明與 `重試` 是前端字串                                    |

- **未知欄位**：body 一律 `extra="forbid"`，多一個欄位（含 snake_case 寫法）就 `422 VALIDATION_FAILED`；query 只接受下面列出的參數，沒列的被忽略（A2）
- **不屬 envelope 例外**：三個端點都回 JSON 並包 envelope，沒有 `204`、檔案或串流

### 共用的回應形狀 `RoleMatrixData`

`getRoleMatrix` 的 `data`，也是 `updateRoleMatrix` 的 `data.matrix`。

| 欄位                    | 型別                                                                                | nullable | 說明                                                                                                                                                            |
| :---------------------- | :---------------------------------------------------------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`               | integer                                                                             | 否       | 目前矩陣版本，至少 1；儲存時原樣送回                                                                                                                            |
| `roles`                 | array of object（5 個）                                                             | 否       | 矩陣欄，依角色欄順序                                                                                                                                            |
| `roles[].key`           | string：`user`、`super_admin`、`project_leader`、`reviewer`、`annotator`            | 否       | 角色原始值；畫面名稱由前端查（`super_admin` 在英文介面是 `System Admin`）                                                                                       |
| `roles[].layer`         | string：`system`、`task`                                                            | 否       | 角色層級                                                                                                                                                        |
| `keys`                  | array of object（24 個）                                                            | 否       | 權限鍵，依顯示順序                                                                                                                                              |
| `keys[].key`            | string                                                                              | 否       | 權限鍵原始值                                                                                                                                                    |
| `keys[].layer`          | string：`system`、`task`                                                            | 否       | 鍵的層級；與 `roles[].layer` 不同的格就是錯層：任務層鍵 × 系統角色欄在寬度 768 以上顯示 `需任務角色` 徽章、767 以下不出現，平台層鍵 × 任務角色欄顯示「—」（Q4） |
| `keys[].section`        | string：`account`、`dashboard`、`task_management`、`annotation`、`dataset`、`admin` | 否       | 所屬段落                                                                                                                                                        |
| `keys[].enabled`        | boolean                                                                             | 否       | 已啟用為 `true`；五個「已登錄、待啟用」的鍵為 `false`。畫面不標示、可編輯（Q3）；值照存，功能啟用後直接生效                                                     |
| `cells`                 | array of object（62 個）                                                            | 否       | 適用格，依顯示順序；**錯層的格不在這裡**                                                                                                                        |
| `cells[].roleKey`       | string（同 `roles[].key`）                                                          | 否       | 角色                                                                                                                                                            |
| `cells[].permissionKey` | string                                                                              | 否       | 權限鍵                                                                                                                                                          |
| `cells[].allowed`       | boolean                                                                             | 否       | 開或關                                                                                                                                                          |
| `cells[].fixed`         | boolean                                                                             | 否       | 固定格為 `true`。已儲存的矩陣可信時，固定格的 `allowed` 就是它固定成的值，所以不另回「固定成什麼」；鎖頭提示依 `allowed` 選「固定開啟」或「固定關閉」           |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節          | 異動     | 摘要                                                                                                                                                                                                  |
| :--------------------------- | :---------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §通用碼     | 修改     | `VALIDATION_FAILED`、`AUTH_REQUIRED`、`CSRF_FAILED`、`PERMISSION_DENIED`、`INTERNAL_ERROR` 的端點欄加上三個新端點與觸發情況                                                                           |
| `error-codes.mdx`            | §模組專屬碼 | 新增一節 | `### admin`：`ADMIN_ROLE_MATRIX_INVALID`（`400`，依 A7 屬應用規則錯誤，逐格帶 `errors`，外層 `message` 依 A8 本地化）、`ADMIN_ROLE_MATRIX_CONFLICT`、`ADMIN_ROLE_MATRIX_STORED_INVALID`（都是 `409`） |
| `error-codes.mdx`            | §已知限制   | 新增兩列 | 矩陣版本列不在時（含授權之後才消失）回 `403` 而不是衝突（Q9）；兩格 `admin.role_settings.*` 的系統管理員格被改壞時回 `403`、看不到不合法橫幅（Q10），兩者都記 WARNING                                 |
| `error-codes.mdx`            | §決策紀錄   | 新增一列 | 2026-12-08，上述異動                                                                                                                                                                                  |
| `endpoint-authorization.mdx` | §端點       | 修改     | 端點數三十五改三十八並說明系統管理模組；加三列：只放行系統管理員，三個端點都同時要求 `admin.role_settings.view` 與 `.manage`，對到 PRD「06 角色設定」系統管理員 `R/E`、平台成員 `—`；遮蔽與不回的欄位 |
| `endpoint-authorization.mdx` | §決策紀錄   | 新增一列 | 2026-12-08，上述異動；沒有超出 PRD 權限矩陣                                                                                                                                                           |

## getRoleMatrix

- **Method / Path**：`GET /api/v1/role-matrix`
- **模組（tag）**：`admin`
- **角色**：系統管理員（含 Seeder 管理員），以資料庫當下的系統角色判定，再看矩陣的 `admin.role_settings.view` 與 `admin.role_settings.manage` 兩格，兩格都要通過（都是系統管理員固定開、平台成員固定關）。對到 PRD「06 角色設定」系統管理員 `R/E`；平台成員 `—`，一律 `403`
- **用途**：開頁、`重試`、版本衝突後的 `重新載入`、儲存後重整（S01、S02、S11、S23、S52、S65 的重讀）

### Request

| 位置 | 欄位 | 型別 | 必填 | 驗證                     |
| :--- | :--- | :--- | :--- | :----------------------- |
| —    | —    | —    | —    | 沒有 path、query 或 body |

### Response

`200`，`data` 是 [`RoleMatrixData`](#共用的回應形狀-rolematrixdata)。範例（節錄）：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "version": 3,
    "roles": [
      { "key": "user", "layer": "system" },
      { "key": "super_admin", "layer": "system" },
      { "key": "project_leader", "layer": "task" },
      { "key": "reviewer", "layer": "task" },
      { "key": "annotator", "layer": "task" }
    ],
    "keys": [
      { "key": "account.profile.view", "layer": "system", "section": "account", "enabled": true },
      {
        "key": "task.lifecycle.manage",
        "layer": "task",
        "section": "task_management",
        "enabled": false
      }
    ],
    "cells": [
      {
        "roleKey": "user",
        "permissionKey": "account.profile.view",
        "allowed": true,
        "fixed": false
      },
      {
        "roleKey": "super_admin",
        "permissionKey": "dashboard.view",
        "allowed": true,
        "fixed": true
      }
    ]
  },
  "timestamp": "2026-12-08T01:00:00.000Z",
  "traceId": "6f1c2a9e-3b4d-4e5f-8a7b-1c2d3e4f5a6b"
}
```

外層的 `code` 與其餘欄位照 `api-envelope` spec；本契約只定 `data`。

### 欄位遮蔽

| 欄位     | 誰看不到         | 遮蔽後的值                                                    |
| :------- | :--------------- | :------------------------------------------------------------ |
| 整份矩陣 | 平台成員、未登入 | 拿不到：`403` 或 `401`，外層 `data` 為 `null`（不是部分遮蔽） |

系統管理員之間沒有依角色的遮蔽。

### 測試集答案隔離

無。只讀矩陣，不碰任務資料或標準答案。

### 錯誤

| HTTP  | `code`                             | 觸發條件                                                                                                                                                                                                                                                                                           |
| :---- | :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `401` | `AUTH_REQUIRED`                    | 未登入，或登入狀態已失效、帳號已停用                                                                                                                                                                                                                                                               |
| `403` | `PERMISSION_DENIED`                | 當下的系統角色是平台成員；矩陣版本列不在（Q9：照授權順序回無權限，並記一行 WARNING），含授權通過之後 `get_matrix` 才讀到版本列不在（service 記 WARNING 後回同一個碼）；`admin.role_settings.view` 或 `.manage` 的系統管理員格本身在資料庫被改壞（Q10：已知限制，看不到不合法橫幅，記一行 WARNING） |
| `409` | `ADMIN_ROLE_MATRIX_STORED_INVALID` | 已儲存的矩陣不可信（T6）：有白名單外的鍵、固定格的值不對、啟用中的鍵缺適用列、錯層的列、認不得的角色，任一種都整份拒絕（T5）。不回任何一格、不寫任何東西、不還原預設值，也沒有修復端點（Q20）；畫面顯示「已儲存的設定有問題」橫幅、`編輯` 停用（S06–S10）                                          |
| `500` | `INTERNAL_ERROR`                   | 其他非預期錯誤，含資料庫連不上；畫面顯示「無法載入角色權限設定」橫幅並附 `traceId`（S65）                                                                                                                                                                                                          |

`409 ADMIN_ROLE_MATRIX_STORED_INVALID` 與網路錯誤、`5xx` 是兩種不同的畫面狀態（06-02 §卡控機制「讀回不合法時顯示的錯誤和載入失敗用同一句話 → 違規」），前端只以 `code` 區分。

## updateRoleMatrix

- **Method / Path**：`PUT /api/v1/role-matrix`
- **模組（tag）**：`admin`
- **角色**：系統管理員（含 Seeder 管理員），以資料庫當下的系統角色判定，再看矩陣的 `admin.role_settings.view` 與 `admin.role_settings.manage` 兩格，兩格都要通過（都是系統管理員固定開、平台成員固定關）。對到 PRD「06 角色設定」系統管理員 `R/E`；平台成員 `—`，一律 `403`，含編輯中途被降級的人的下一次儲存（S25）
- **語意**：整份取代，但只有與已儲存值不同的格會被寫；每次都帶版本，包含沒有任何變更的那一次（S47）

### Request

| 位置   | 欄位                    | 型別                                                                     | 必填 | 驗證                                                                                                                                                                    |
| :----- | :---------------------- | :----------------------------------------------------------------------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| header | `X-CSRF-Token`          | string                                                                   | 是   | 帶 access cookie 時必帶，否則 `403 CSRF_FAILED`                                                                                                                         |
| body   | `version`               | integer                                                                  | 是   | 1 到 2147483647；不收字串、小數或布林。送讀到的 `RoleMatrixData.version`，衝突之後要先重讀才能拿到新版本                                                                |
| body   | `cells`                 | array of object                                                          | 是   | 1 到 200 個。前端送全部 62 個適用格（不送錯層的格）；五個待啟用鍵的格可以不送，沒送就沿用已儲存的值                                                                     |
| body   | `cells[].roleKey`       | string：`user`、`super_admin`、`project_leader`、`reviewer`、`annotator` | 是   | 其他值 `422 VALIDATION_FAILED`；不帶 `roleType`，層級由角色推得                                                                                                         |
| body   | `cells[].permissionKey` | string                                                                   | 是   | 1 到 64 字元，符合 `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$`，否則 `422 VALIDATION_FAILED`。**不是**列舉：形狀合格但不在白名單的鍵由 `400 ADMIN_ROLE_MATRIX_INVALID` 點名 |
| body   | `cells[].allowed`       | boolean                                                                  | 是   | 只收布林                                                                                                                                                                |
| body   | 其他欄位                | —                                                                        | —    | 拒絕（`extra="forbid"`），`422 VALIDATION_FAILED`                                                                                                                       |

範例：

```json
{
  "version": 3,
  "cells": [
    { "roleKey": "user", "permissionKey": "account.profile.view", "allowed": true },
    { "roleKey": "reviewer", "permissionKey": "dataset.export", "allowed": true }
  ]
}
```

伺服器端在通過 schema 之後依序判斷：五個拒絕條件（`400 ADMIN_ROLE_MATRIX_INVALID`）→ 鎖版本列比對版本（0 列時重讀版本：版本列不在回 `403 PERMISSION_DENIED`，否則 `409 ADMIN_ROLE_MATRIX_CONFLICT`）→ 已儲存的矩陣是否可信（`409 ADMIN_ROLE_MATRIX_STORED_INVALID`）→ 有沒有差異。

### Response

`200`，`data` 為 `RoleMatrixUpdateData`：

| 欄位      | 型別                                               | nullable | 說明                                                                                                                                                                                                                                                          |
| :-------- | :------------------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `changed` | boolean                                            | 否       | 與已儲存的列逐格比，有任何一格不同為 `true`：已寫入、版本加一、寫一筆稽核，畫面顯示 `角色權限設定已儲存`。`false`：什麼都沒寫、版本不變、不寫稽核，畫面不顯示通知直接回閱覽模式（S48、Q20）。改了又改回原值不算變更，伺服器以已儲存的列比對，回 `false`（Q2） |
| `matrix`  | [`RoleMatrixData`](#共用的回應形狀-rolematrixdata) | 否       | 儲存後的整份矩陣；`changed` 為 `true` 時 `matrix.version` 是送上的版本加一，為 `false` 時等於送上的版本                                                                                                                                                       |

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": { "changed": true, "matrix": { "version": 4, "roles": [], "keys": [], "cells": [] } },
  "timestamp": "2026-12-08T01:00:05.000Z",
  "traceId": "0b7e…"
}
```

（範例的三個陣列省略內容。）

稽核：`changed` 為 `true` 時，同一筆交易寫一筆 `role_permission.updated`，版本前後值與格子差異由伺服器依鎖住後重讀的已儲存列算出，不收前端的差異（S57、S58）。失敗或沒有變更都不寫（S60）。

### 欄位遮蔽

| 欄位     | 誰看不到         | 遮蔽後的值                                                    |
| :------- | :--------------- | :------------------------------------------------------------ |
| 整份回應 | 平台成員、未登入 | 拿不到：`403` 或 `401`，外層 `data` 為 `null`；矩陣也沒有被改 |

### 測試集答案隔離

無。只寫矩陣與一筆不含答案的稽核紀錄（欄位 `version`、`cells`）。

### 錯誤

| HTTP  | `code`                             | 觸發條件                                                                                                                                                                                                                                                                                                                                                                                                           |
| :---- | :--------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400` | `ADMIN_ROLE_MATRIX_INVALID`        | 五個拒絕條件任一成立（S35、S36、S37、S75，以及 S26、S27 的「硬送出被拒絕」）；在碰資料庫之前判斷，什麼都沒寫。依 A7 屬應用規則錯誤，所以是 `400` 而不是 `422`（Q13）；`errors[]` 見下表，外層 `message` 依 A8 本地化（C3）                                                                                                                                                                                         |
| `401` | `AUTH_REQUIRED`                    | 未登入，或登入狀態已失效、帳號已停用                                                                                                                                                                                                                                                                                                                                                                               |
| `403` | `CSRF_FAILED`                      | 帶 access cookie 但 CSRF 驗不過                                                                                                                                                                                                                                                                                                                                                                                    |
| `403` | `PERMISSION_DENIED`                | 當下的系統角色是平台成員（含編輯中途被降級的系統管理員，S25；降級與儲存同時發生的時間差是已知限制 T8）；矩陣版本列不在（S50，Q9：照授權順序一律回無權限，並記一行 WARNING），含授權通過之後版本列才消失（鎖版本列得 0 列、重讀 `get_version()` 為 `None`，service rollback、記 WARNING 後回同一個碼，不回衝突）；`admin.role_settings.view` 或 `.manage` 的系統管理員格本身被改壞（Q10：已知限制，記一行 WARNING） |
| `409` | `ADMIN_ROLE_MATRIX_CONFLICT`       | 送上的 `version` 不是目前的版本（鎖版本列得 0 列且重讀時版本列仍在，S49、S51）；另一筆儲存持有鎖而寫入衝突（SQLite 常立即回 busy，已知限制 T9）。什麼都沒寫；畫面顯示衝突橫幅與 `重新載入`，不得沿用舊版本重送                                                                                                                                                                                                     |
| `409` | `ADMIN_ROLE_MATRIX_STORED_INVALID` | 鎖住後重讀，已儲存的矩陣不可信（同 `getRoleMatrix`，任一種不合法都整份拒絕，T5、T6）。什麼都沒寫                                                                                                                                                                                                                                                                                                                   |
| `422` | `VALIDATION_FAILED`                | body 形狀不對：見上方 Request 的驗證；`errors[]` 是 Pydantic 的逐欄位錯誤，`field` 為 camelCase 路徑（例 `cells.3.allowed`）                                                                                                                                                                                                                                                                                       |
| `500` | `INTERNAL_ERROR`                   | 其他非預期錯誤，含資料庫連不上、稽核寫不進去、固定格 CHECK 擋下寫入；矩陣、版本與稽核一起 rollback。畫面顯示一般儲存失敗的通知並附 `traceId`，保留修改、留在編輯模式（S53、S54、S56）                                                                                                                                                                                                                              |

`ADMIN_ROLE_MATRIX_INVALID` 的 `errors[]`（每個不合法的格一筆，依顯示順序；`api-envelope` 的錯誤外層因此擴充成「`400` 的應用規則錯誤也能逐格帶 `errors`」，Q13）：

| 欄位       | 值                                                                                                                                                                                         |
| :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `location` | `body`                                                                                                                                                                                     |
| `field`    | `cells.<roleKey>.<permissionKey>`。角色不含 `.`，所以以前兩個 `.` 切開：第二段是角色、其後整段是權限鍵（例 `cells.annotator.task.detail.view`）                                            |
| `code`     | `unknown_key`（不在白名單）、`cross_layer`（錯層）、`duplicate`（同一組角色與鍵出現第二次以上；只回一筆）、`missing`（已啟用的鍵缺了這個適用角色的格）、`fixed_cell`（固定格送了非固定值） |
| `message`  | 固定的英文句子，依 `code` 而定；不回顯送上的值，畫面不直接顯示它                                                                                                                           |

S75 的回應（節錄）：

```json
{
  "success": false,
  "code": "ADMIN_ROLE_MATRIX_INVALID",
  "message": "部分權限設定不合法。",
  "data": null,
  "errors": [
    {
      "location": "body",
      "field": "cells.annotator.task.detail.view",
      "code": "missing",
      "message": "This cell is missing."
    },
    {
      "location": "body",
      "field": "cells.reviewer.task.detail.edit",
      "code": "missing",
      "message": "This cell is missing."
    },
    {
      "location": "body",
      "field": "cells.annotator.task.detail.edit",
      "code": "missing",
      "message": "This cell is missing."
    }
  ],
  "timestamp": "2026-12-08T01:00:05.000Z",
  "traceId": "0b7e…"
}
```

（HTTP `400`。請求帶 `Accept-Language: zh-TW`，所以外層 `message` 是 zh-TW、`Content-Language: zh-TW`，C3。）畫面據此組出 `無法儲存：「標記員 × 檢視任務詳情」等 3 格的設定不合法，你的修改仍保留。`，並在三格加錯誤色外框與 `這一格的設定不合法`。`unknown_key` 的格在矩陣上沒有位置，通知裡以權限鍵原始值代替權限名稱（畫面細節屬 ui-design）。

## listRoleMatrixChanges

- **Method / Path**：`GET /api/v1/role-matrix-changes`
- **模組（tag）**：`admin`
- **角色**：系統管理員（含 Seeder 管理員），矩陣的 `admin.role_settings.view` 與 `admin.role_settings.manage` 兩格都要通過。對到 PRD「06 角色設定」系統管理員 `R/E`（06-02 §查誰改了什麼 的前置條件是「使用者進得來這一頁」）；平台成員一律 `403`
- **用途**：操作紀錄抽屜；開抽屜時讀，儲存成功且 `changed` 為 `true` 後使其失效

### Request

| 位置  | 欄位     | 型別    | 必填 | 驗證                                            |
| :---- | :------- | :------ | :--- | :---------------------------------------------- |
| query | `limit`  | integer | 否   | 預設 20，1 到 100；超出 `422 VALIDATION_FAILED` |
| query | `offset` | integer | 否   | 預設 0，至少 0；超出 `422 VALIDATION_FAILED`    |

分頁照 A3，排序 `occurredAt` 由新到舊、同一時刻依 `id` 由大到小（穩定）；`offset` 不小於總數時回空的 `items`。依 Q7：`limit` 預設 20、上限 100，由新到舊，時間以 UTC 回傳；畫面一次載 20 筆、捲到底再以下一個 `offset` 載入，並由前端轉成台北時間（UTC+8）`YYYY-MM-DD HH:mm` 顯示。

### Response

`200`，`data` 為 `PaginatedResponse[RoleMatrixChangeData]`：`items`、`total`、`limit`、`offset`（共用分頁形狀）。`items[]`：

| 欄位                    | 型別                        | nullable | 說明                                                                                                             |
| :---------------------- | :-------------------------- | :------- | :--------------------------------------------------------------------------------------------------------------- |
| `id`                    | string                      | 否       | 稽核紀錄的識別碼（`bigint` 以字串回傳）                                                                          |
| `occurredAt`            | string（date-time，UTC）    | 否       | 儲存的時間                                                                                                       |
| `action`                | string：`permissionUpdated` | 否       | 動作種類，畫面顯示 `權限更新`；目前只有這一種                                                                    |
| `actor`                 | object                      | 是       | 操作者；查不到帳號時為 `null`（正常情況不會發生：這一類只由人觸發，帳號刪除是就地匿名化）                        |
| `actor.name`            | string                      | 是       | 操作者**目前**的姓名，取自帳號本身，不取自稽核紀錄，所以不受 13 個月的個資清除影響（S74）；帳號已刪除時為 `null` |
| `actor.deletedCode`     | string                      | 是       | 帳號已刪除時的短碼，否則 `null`。後端照 06-01 同一條規則只回短碼，畫面顯示「已刪除的使用者 #短碼」（Q6）         |
| `versionBefore`         | integer                     | 否       | 儲存前的版本                                                                                                     |
| `versionAfter`          | integer                     | 否       | 儲存後的版本                                                                                                     |
| `cells`                 | array of object             | 否       | 有差異的格，依顯示順序，至少一個                                                                                 |
| `cells[].roleKey`       | string                      | 否       | 角色原始值，抽屜原樣顯示                                                                                         |
| `cells[].permissionKey` | string                      | 否       | 權限鍵原始值，抽屜原樣顯示（06-02 §操作紀錄抽屜 第 4 條）                                                        |
| `cells[].before`        | boolean                     | 否       | 改之前；畫面顯示 `OFF`／`ON`                                                                                     |
| `cells[].after`         | boolean                     | 否       | 改之後                                                                                                           |

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "items": [
      {
        "id": "1024",
        "occurredAt": "2026-12-08T01:00:05.000Z",
        "action": "permissionUpdated",
        "actor": { "name": "王小明", "deletedCode": null },
        "versionBefore": 3,
        "versionAfter": 4,
        "cells": [
          {
            "roleKey": "reviewer",
            "permissionKey": "dataset.export",
            "before": false,
            "after": true
          }
        ]
      }
    ],
    "total": 1,
    "limit": 20,
    "offset": 0
  },
  "timestamp": "2026-12-08T01:01:00.000Z",
  "traceId": "9a1d…"
}
```

還沒有任何紀錄時 `items` 為空、`total` 為 0，畫面顯示 `尚無操作紀錄`（S62）。

### 欄位遮蔽

| 欄位                                       | 誰看不到                   | 遮蔽後的值                                    |
| :----------------------------------------- | :------------------------- | :-------------------------------------------- |
| 整份回應                                   | 平台成員、未登入           | 拿不到：`403` 或 `401`，外層 `data` 為 `null` |
| `actor.name`                               | 所有人，當操作者帳號已刪除 | `null`，只回 `actor.deletedCode`              |
| 操作者的帳號識別碼、系統角色、`request_id` | 所有人                     | 不在回應裡（明確 allowlist，不回 ORM）        |

### 測試集答案隔離

無。只讀 `role_permission.updated` 這一類稽核紀錄與操作者的姓名或短碼。

### 錯誤

| HTTP  | `code`              | 觸發條件                                                                                                                            |
| :---- | :------------------ | :---------------------------------------------------------------------------------------------------------------------------------- |
| `401` | `AUTH_REQUIRED`     | 未登入，或登入狀態已失效、帳號已停用                                                                                                |
| `403` | `PERMISSION_DENIED` | 當下的系統角色是平台成員；矩陣版本列不在（Q9，記一行 WARNING）；`admin.role_settings.view` 或 `.manage` 的系統管理員格被改壞（Q10） |
| `422` | `VALIDATION_FAILED` | `limit` 或 `offset` 超出範圍或不是整數                                                                                              |
| `500` | `INTERNAL_ERROR`    | 其他非預期錯誤，含資料庫連不上、操作者已匿名化卻沒有短碼；抽屜錯誤橫幅附 `traceId`                                                  |

## 待決問題

本契約沒有未決的問題。clarification 的決議與已修正項如下，已寫進上面各端點。

### 已修正（P）

| #   | 問題                                                           | 處理                                                                    |
| :-- | :------------------------------------------------------------- | :---------------------------------------------------------------------- |
| P1  | `ui-design.md` 的 operationId 與本契約不一致                   | ui-ux 改為 `getRoleMatrix`、`updateRoleMatrix`、`listRoleMatrixChanges` |
| P2  | `ui-design.md` 要求另外回傳「固定成的值」                      | ui-ux 改為依 `allowed` 選鎖頭提示                                       |
| P3  | `system-design.md` 寫資料庫連不上回 `503 DATABASE_UNAVAILABLE` | sd 改為 `500 INTERNAL_ERROR`，與本契約一致                              |
| P4  | 五個拒絕條件用 `422`，違反 A7                                  | 改為 `400 ADMIN_ROLE_MATRIX_INVALID`（Q13）                             |

### 已決議（影響本契約的項目）

| #   | 影響本契約的哪裡                                        | 決議                                                                                                                                                  |
| :-- | :------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q2  | `updateRoleMatrix` 的 `changed`                         | 改回原值不算變更：伺服器以已儲存的列逐格比，全部相同回 `changed: false`                                                                               |
| Q3  | `keys[].enabled`；待啟用鍵的格能不能送                  | 畫面不標示、可編輯；後端回 `enabled`，待啟用鍵的格送了就照存，沒送不算缺列                                                                            |
| Q6  | `actor.name`、`actor.deletedCode`                       | 帳號已刪除時 `name` 為 `null`、回 `deletedCode`；畫面顯示「已刪除的使用者 #短碼」                                                                     |
| Q7  | `listRoleMatrixChanges` 的分頁、排序、時間              | A3 分頁，`limit` 預設 20、上限 100，由新到舊，UTC 回傳，前端轉台北時間                                                                                |
| Q9  | 版本列不在時三個端點的回應                              | 照授權順序回 `403 PERMISSION_DENIED`，並記一行 WARNING；授權通過之後才消失也回 `403`、不回衝突；S50 改寫為此情況一律拒絕                              |
| Q10 | `admin.role_settings.*` 的系統管理員格被改壞            | 已知限制：三個端點都同時要求兩格，任一格壞掉都由授權先回 `403`，看不到不合法橫幅；記一行 WARNING                                                      |
| Q11 | 不影響契約形狀；`actor` 的值由 `account` 的公開函式提供 | `ActorName` 在 `account` 的 service 層                                                                                                                |
| Q13 | 五個拒絕條件的狀態碼                                    | 依 A7 回 `400 ADMIN_ROLE_MATRIX_INVALID`，帶依顯示順序排列的 `errors[]`                                                                               |
| Q20 | `ADMIN_ROLE_MATRIX_STORED_INVALID` 之後的恢復           | 不提供修復端點，列為已知限制；WARNING 日誌只記筆數，修復走資料庫維運                                                                                  |
| T5  | `ADMIN_ROLE_MATRIX_STORED_INVALID` 的觸發範圍           | 白名單外的鍵、固定格的值不對、啟用中的鍵缺適用列、錯層的列、認不得的角色，任一種都整份拒絕                                                            |
| T6  | 已儲存不可信用的狀態碼                                  | `409 ADMIN_ROLE_MATRIX_STORED_INVALID`                                                                                                                |
| C3  | `ADMIN_ROLE_MATRIX_INVALID` 的外層 `message`            | 照 A8 依 `Accept-Language` 本地化：zh-TW `部分權限設定不合法。`、en `Some permission settings are invalid.`；畫面不直接顯示，通知由前端依 `errors` 組 |

Q12（`ignore_imports` 的粒度）與 Q1、Q4、Q5、Q8 不影響本契約。

### 已知限制

| #        | 限制                                                                                                                                                                                                                      |
| :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Q10      | 兩格 `admin.role_settings.*` 的系統管理員格被直接改壞時，三個端點都回 `403`，系統管理員看不到不合法橫幅；只能從 WARNING 日誌發現                                                                                          |
| Q20      | 已儲存的矩陣不可信時沒有修復端點，只能由部署者在資料庫修正                                                                                                                                                                |
| T8       | 降級在授權之後、儲存 commit 之前 commit 時，這一次儲存仍成功；下一個請求才被擋                                                                                                                                            |
| T9       | SQLite 上兩筆儲存同時進來，後到的那一筆回 busy：讀交易升級成寫鎖時常立即回、不等滿 5 秒；結果都是 `409 ADMIN_ROLE_MATRIX_CONFLICT`                                                                                        |
| 殘餘風險 | 本輪不修：繞過資料庫的固定格 CHECK 把平台成員 × `admin.role_settings.view` 與 `.manage` 都打開時，`listRoleMatrixChanges` 沒有可信度檢查，平台成員讀得到操作紀錄（另兩個端點會回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`） |
