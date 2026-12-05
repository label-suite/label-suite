# API Contract

本 change（Issue #934）**沒有新端點**。唯一的異動是既有 `listAccountChanges` 的回應：每一個前後值多兩個布林欄 `beforeRemoved`、`afterRemoved`，讓前端分得出「已清除」與「本來就沒有值」（`system-design.md` D1、D9）。稽核個資的每日清除是背景工作，沒有端點，也不開給任何角色觸發。

## 端點總覽

| Method | Path                                     | operationId          | 模組（tag） | 角色                                       | 異動                                                                                  |
| :----- | :--------------------------------------- | :------------------- | :---------- | :----------------------------------------- | :------------------------------------------------------------------------------------ |
| `GET`  | `/api/v1/users/{userId}/account-changes` | `listAccountChanges` | `account`   | 系統管理員（`admin.user_management.view`） | 修改：`changes[]` 每一項加 `beforeRemoved`、`afterRemoved`（只加欄位，不是 BREAKING） |

- **operationId**：不變，仍由 `generate_unique_id_function`（`app/core/openapi.py` 的 `generate_operation_id`）從 method 與最後一個非參數路徑段算出；沒有新名字，不與既有端點重複
- **路徑、method、query、錯誤碼、授權都不變**；只動 response schema `AccountChangeFieldData`
- **沒有 BREAKING**：既有欄位 `field`、`before`、`after` 的型別、nullable 與語意都不變（`before`／`after` 為 `null` 仍可以表示「本來沒有值」）；新增的兩欄是必有欄位，舊的前端忽略它們也能編譯。但舊的前端會把已清除的值顯示成「本來沒有值」，所以前端必須在同一個 change 改用旗標判斷（見下方 §前端受影響處）
- **契約產物**：`backend/openapi.json`、文件站副本 `docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/` 以 `pnpm run api:sync` 重產，三者與本文件在同一個 commit（api-agent-rules A4、A5）；CI 的 `api-contract` job 會比對
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功外層 `message` 固定 `Success`、`Content-Language: en`；錯誤外層的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`，`Content-Language` 標實際語言。「已清除」／`Removed` 是**前端的介面字串**（ui-design 的 `audit.removed`），後端只回旗標、不回任何文字
- **測試集答案隔離**：無。這個端點只讀帳號的異動紀錄，不讀任務、資料集、標記或答案；標記員是平台成員，在授權第 3 步就被擋

### 前端受影響處

| 檔案                                                                                  | 要改什麼                                                                                                                                                                                |
| :------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/api/generated/label-suite.schemas.ts`（Orval 產物，不手改）             | `AccountChangeFieldData` 多 `beforeRemoved: boolean`、`afterRemoved: boolean`                                                                                                           |
| `frontend/src/api/generated/label-suite.faker.ts`、`label-suite.msw.ts`（Orval 產物） | 隨產物更新                                                                                                                                                                              |
| `frontend/src/features/admin/audit-log/audit-log-entry-list.tsx`                      | `changeLine` 先看旗標：`beforeRemoved`／`afterRemoved` 為真的那一邊顯示「已清除」（ui-design 的呈現規則）；只有旗標為假且 `before === null` 才走「本來沒有舊值」的 `audit.value` 單值行 |
| `frontend/src/test/user-fixtures.ts`、`audit-log-sheet.test.tsx`                      | 夾具補兩個旗標；加「已清除」的測試                                                                                                                                                      |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                            | 異動 | 摘要                                                                                                                                                                                                       |
| :--------------------------- | :---------------------------- | :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `endpoint-authorization.mdx` | §端點 `listAccountChanges` 列 | 修改 | 遮蔽欄：`changes` 加 `beforeRemoved`、`afterRemoved`；姓名與 Email 在保留期內是原值，寫下已滿 13 個月被清除後對任何角色都是 `null` 加旗標、不回清除原因。角色、矩陣格與其餘欄位不變，沒有超出 PRD 權限矩陣 |
| `endpoint-authorization.mdx` | §決策紀錄                     | 新增 | 2026-12-05 一列                                                                                                                                                                                            |

`error-codes.mdx` 本次無異動：沒有新錯誤碼，`listAccountChanges` 會回的錯誤碼不變。`summary_view` 遇到資料損毀丟的 `AuditSummaryError` 走既有的 `500 INTERNAL_ERROR`，該碼在 `error-codes.mdx` 已寫成「每個 `/api/v1` 請求」都可能回。

## listAccountChanges

- **Method / Path**：`GET /api/v1/users/{userId}/account-changes`
- **模組（tag）**：`account`
- **角色**：系統管理員（含 Seeder 管理員），`admin.user_management.view`；PRD §權限矩陣「06 使用者管理」系統管理員 `R`（規格 06-01 §異動紀錄「查看紀錄同樣需要進入使用者管理頁權限」）。平台成員一律 `403`。不變
- **測試集答案隔離**：無（見上方 §端點總覽）

### Request

不變。

| 位置  | 欄位     | 型別           | 必填 | 驗證               |
| :---- | :------- | :------------- | :--- | :----------------- |
| path  | `userId` | string（UUID） | 是   | 不是 UUID 時 `422` |
| query | `limit`  | integer        | 否   | 預設 20，1–100     |
| query | `offset` | integer        | 否   | 預設 0，不小於 0   |

- **未知參數**：query 只接受上表兩個，沒列的被忽略（A2）；沒有 body
- **認證**：身分只來自 httpOnly cookie；`GET` 不需要 CSRF 標頭

### Response

`200`，`data` 是七欄分頁，`items` 為 `AccountChangeData[]`。下表只列**這次有異動的 `changes[]`**，其餘欄位（`items[].id`、`occurredAt`、`action`、`actor`、分頁的六欄）不變，形狀以 `backend/openapi.json` 為準。

| 欄位                              | 型別                                            | nullable | 說明                                                                                                                 |
| :-------------------------------- | :---------------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------- |
| `items[].changes[].field`         | `"name"` \| `"email"` \| `"role"` \| `"status"` | 否       | 不變                                                                                                                 |
| `items[].changes[].before`        | string                                          | 是       | 改前的值。`null` 有兩種意思：`beforeRemoved` 為 `false` 時是「本來沒有值」（例如新增帳號），為 `true` 時是「已清除」 |
| `items[].changes[].after`         | string                                          | 是       | 改後的值；`null` 的兩種意思同上，看 `afterRemoved`                                                                   |
| `items[].changes[].beforeRemoved` | boolean                                         | 否       | **新增**。改前的值是個資、寫下已滿 13 個月已被清除時為 `true`，這時 `before` 一定是 `null`；其他情況一律 `false`     |
| `items[].changes[].afterRemoved`  | boolean                                         | 否       | **新增**。同上，對應 `after`                                                                                         |

- **哪些值會被清除**：只有登錄標為個資的欄位，目前是 `name` 與 `email`，而且只出現在 `created`、`updated` 兩種紀錄。`role`、`status` 的旗標永遠是 `false`；`deactivated`、`activated`、`roleChanged`、`setupMailResent` 的紀錄不受清除影響（06-01-S63）
- **逐值標示**：旗標是每一個值各一個；本來就是 `null` 的值（例如 `created` 的 `before`）不會被標成已清除。同一個欄位的改前與改後是否清除，由寫入當下哪幾格有值決定，前端不得依時間、帳號狀態或動作類型自行推算
- **時間、操作類型與操作者不受影響**：`occurredAt`、`action` 來自紀錄本身；`actor.name` 是操作者帳號**目前的**姓名（連表取得），不是紀錄裡的個資（06-01-S62）
- **排序、空頁、上限**：不變。`occurredAt` 由新到舊，同時間依 `id` 由大到小；沒有紀錄時 `items` 為空陣列、回 `200`；含有已清除值的紀錄照常列出，不算空頁；`limit` 最大 100
- **清除是即時反映的**：每日工作 commit 之後，下一次讀取就是已清除的形狀；後端不快取

一個帳號的「編輯」紀錄已被清除、「新增」紀錄還在保留期內、另有一筆「停用」紀錄：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "items": [
      {
        "id": "2310",
        "occurredAt": "2028-02-10T06:00:00.000Z",
        "action": "deactivated",
        "actor": { "id": "6f1c2b9e-1d0a-4c7e-9a51-0b8d3e2f4a10", "name": "Ben Chen" },
        "changes": [
          {
            "field": "status",
            "before": "active",
            "after": "inactive",
            "beforeRemoved": false,
            "afterRemoved": false
          }
        ]
      },
      {
        "id": "2105",
        "occurredAt": "2027-04-01T03:20:00.000Z",
        "action": "created",
        "actor": { "id": "6f1c2b9e-1d0a-4c7e-9a51-0b8d3e2f4a10", "name": "Ben Chen" },
        "changes": [
          {
            "field": "name",
            "before": null,
            "after": "Ann Lin",
            "beforeRemoved": false,
            "afterRemoved": false
          },
          {
            "field": "email",
            "before": null,
            "after": "ann.lin@example.com",
            "beforeRemoved": false,
            "afterRemoved": false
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
      },
      {
        "id": "1042",
        "occurredAt": "2026-11-04T01:00:00.000Z",
        "action": "updated",
        "actor": { "id": "6f1c2b9e-1d0a-4c7e-9a51-0b8d3e2f4a10", "name": "Ben Chen" },
        "changes": [
          {
            "field": "name",
            "before": null,
            "after": null,
            "beforeRemoved": true,
            "afterRemoved": true
          },
          {
            "field": "email",
            "before": null,
            "after": null,
            "beforeRemoved": true,
            "afterRemoved": true
          }
        ]
      }
    ],
    "total": 3,
    "limit": 20,
    "offset": 0,
    "hasMore": false,
    "totalPages": 1,
    "nextOffset": null
  },
  "timestamp": "2028-02-10T06:05:00.000Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

`Content-Language: en`（成功回應，A8）。範例假設讀取時間為 2028-02-10：`1042` 寫於 2026-11-04，已滿 13 個月被清除；`2105` 寫於 2027-04-01，還在保留期內。

### 欄位遮蔽

| 欄位                                                      | 誰看不到                       | 遮蔽後的值                                                                                                                            |
| :-------------------------------------------------------- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| 全部紀錄                                                  | 平台成員、未登入的訪客         | 拿不到回應：`403`／`401`（不變）                                                                                                      |
| 請求識別碼、操作者當時的系統角色、`details`（含寄信結果） | 所有角色                       | 不在回應裡（不變）                                                                                                                    |
| 密碼、設定密碼連結、權杖與任何登入用資料                  | 所有角色                       | 稽核摘要本來就沒有這些欄位，回應也不會有（不變）                                                                                      |
| 寫下已滿 13 個月的紀錄裡的 `name`、`email` 前後值         | **所有角色**（包含系統管理員） | `before`／`after` 為 `null`，對應的 `beforeRemoved`／`afterRemoved` 為 `true`。這不是依角色的遮蔽：值已從資料庫清掉，任何人都讀不回來 |
| 清除原因（保留期滿或帳號刪除）                            | 所有角色                       | 不在回應裡；兩種原因的回應完全相同（06-01 Q13：分開等於透露某帳號已被刪除）                                                           |
| 儲存層的 `payload_summary`、`pii_values`、`pii` 標記      | 所有角色                       | 不在回應裡；回應只由 `AccountChangeData` 明列的欄位組成                                                                               |

保留期內的 `name`、`email` 前後值照原值回給系統管理員（06-01 S54 要看得到改前改後的 Email），不變。

### 錯誤

不變。

| HTTP | 觸發條件                                                                                                                              |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------ |
| 401  | `AUTH_REQUIRED`：沒有可通行的登入狀態                                                                                                 |
| 403  | `PERMISSION_DENIED`：呼叫者當下的系統角色是平台成員（含剛被降級的系統管理員）；`data` 為 `null`                                       |
| 404  | `NOT_FOUND`：帳號不存在或已匿名化                                                                                                     |
| 406  | `NOT_ACCEPTABLE`：`Accept-Language` 協商失敗（全站共用，A8）                                                                          |
| 422  | `VALIDATION_FAILED`：`userId` 不是 UUID、分頁參數超出範圍，逐欄位錯誤在外層 `errors[]`                                                |
| 500  | `INTERNAL_ERROR`：未預期的伺服器故障，含紀錄的個資標記與另存的值對不起來（資料損毀，`AuditSummaryError`）；訊息不帶任何內部識別碼或值 |
