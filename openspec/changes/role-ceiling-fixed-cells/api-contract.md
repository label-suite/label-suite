# API Contract

本次**沒有新端點，也沒有改任何端點的路徑、請求或回應形狀**。`backend/openapi.json` 與前端生成型別不會變。變的是兩個既有端點的**值與判斷**：PRD §權限矩陣 上限外的 23 個任務層格（規格 06-02 §固定格不能改 第 6 條）成為固定關，`fixed` 的值、儲存的拒絕條件與讀回的可信判斷都涵蓋這 23 格。依據與後端做法見 `system-design.md`。

## 端點總覽

| Method | Path                          | operationId             | 模組（tag） | 角色                           | 異動                                                                                               |
| :----- | :---------------------------- | :---------------------- | :---------- | :----------------------------- | :------------------------------------------------------------------------------------------------- |
| GET    | `/api/v1/role-matrix`         | `getRoleMatrix`         | `admin`     | 系統管理員（含 Seeder 管理員） | 語意：23 格回 `fixed: true`；存成開時整份拒絕（`409 ADMIN_ROLE_MATRIX_STORED_INVALID`）            |
| PUT    | `/api/v1/role-matrix`         | `updateRoleMatrix`      | `admin`     | 系統管理員（含 Seeder 管理員） | 語意：送成開回 `400 ADMIN_ROLE_MATRIX_INVALID`（`fixed_cell`）；回應的 `matrix` 同 `getRoleMatrix` |
| GET    | `/api/v1/role-matrix-changes` | `listRoleMatrixChanges` | `admin`     | 系統管理員（含 Seeder 管理員） | 不變；升版的資料修正不寫稽核，所以不會在這裡多出一筆                                               |

三個 operationId 已與 `backend/openapi.json` 核對（`getRoleMatrix`、`updateRoleMatrix`、`listRoleMatrixChanges`），與 ui-design 引用的相同，都由既有的 `generate_unique_id_function` 產生，本次不新增。

**BREAKING**：否。形狀不變；收窄的是「哪些值合法」，而唯一的呼叫端（角色設定頁）依 `fixed` 停用固定格，畫面上送不出這 23 格的開。前端受影響的只有測試夾具與 e2e 的取格，不是產品程式：`frontend/src/test/role-matrix-fixtures.ts` 及用到它的測試、`e2e/admin/role-settings.spec.ts`、`role-settings-acceptance.spec.ts`、`admin-refetch-acceptance.spec.ts` 拿「審核員 × `dataset.export`」當改一格的例子，要換成上限內的格（system-design §對既有測試的影響、ui-design §夾具與測試的影響）。

### 共用約定（沿用）

- 前綴 `/api/v1`；成功回應包一層 envelope，下面的 Response 寫 `data` 裡的欄位。本次三個端點都不是 envelope 的例外
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。成功外層的 `message` 固定 `Success`、`Content-Language: en`；錯誤外層的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`，`Content-Language` 標實際選用的語言。`errors[].message` 是依 `code` 而定的固定英文句子，畫面不直接顯示
- 錯誤碼沒有新增，訊息鍵與句子都不變

### 23 格

上限外的任務層格，依顯示順序（段落 → 登錄順序 → 角色欄）。這份表是給前後端對照用的需求摘錄，來源是規格 06-02 §固定格不能改 第 6 條；後端程式不另寫清單，由 `PermissionSpec.ceiling` 推出（system-design §一致性檢查）。

| 段落              | `permissionKey`                 | `roleKey`                    | 待啟用 |
| :---------------- | :------------------------------ | :--------------------------- | :----- |
| `task_management` | `task.detail.view`              | `annotator`                  | 否     |
| `task_management` | `task.detail.edit`              | `reviewer`、`annotator`      | 否     |
| `task_management` | `task.members.manage`           | `reviewer`、`annotator`      | 否     |
| `task_management` | `task.lifecycle.manage`         | `reviewer`、`annotator`      | 是     |
| `task_management` | `task.delete`                   | `reviewer`、`annotator`      | 是     |
| `annotation`      | `annotation.annotate`           | `project_leader`、`reviewer` | 否     |
| `annotation`      | `annotation.review`             | `annotator`                  | 否     |
| `annotation`      | `annotation.exception.resolve`  | `reviewer`、`annotator`      | 是     |
| `annotation`      | `annotation.dispute.adjudicate` | `reviewer`、`annotator`      | 是     |
| `dataset`         | `dataset.stats.view`            | `annotator`                  | 否     |
| `dataset`         | `dataset.quality.view`          | `annotator`                  | 否     |
| `dataset`         | `dataset.export`                | `reviewer`、`annotator`      | 否     |
| `dataset`         | `dataset.ingestion.view`        | `annotator`                  | 否     |
| `dataset`         | `dataset.ingestion.create`      | `reviewer`、`annotator`      | 否     |

合計 23 格：已啟用的鍵 15 格、待啟用的鍵 8 格。`project_leader × annotation.review`（「以審核員身分審核」）在上限內，**不在表內**：`fixed` 為假，可以打開也存得下（Q41；S82、S83）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節        | 異動                   | 摘要                                                                                                                                                         |
| :--------------------------- | :-------- | :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §admin    | 改寫兩列的觸發條件     | `ADMIN_ROLE_MATRIX_INVALID`：固定格含平台層 12 格與上限外的 23 個任務層格，後者送成開即為 `fixed_cell`；`ADMIN_ROLE_MATRIX_STORED_INVALID`：含這些格被存成開 |
| `error-codes.mdx`            | §決策紀錄 | 新增 2026-12-11 一列   | 規劃，待實作後依程式校正；沒有新的碼、訊息鍵或端點                                                                                                           |
| `endpoint-authorization.mdx` | §端點     | 改寫兩列的遮蔽／檢查欄 | `getRoleMatrix`：23 格回 `fixed` 為真、存成開時整份不回；`updateRoleMatrix`：上限外的 23 個任務層格不能被打開。放行角色、PRD 格與遮蔽都不變                  |
| `endpoint-authorization.mdx` | §決策紀錄 | 新增 2026-12-11 一列   | 同上；沒有超出 PRD 權限矩陣                                                                                                                                  |

## getRoleMatrix

- **Method / Path**：`GET /api/v1/role-matrix`
- **模組（tag）**：`admin`
- **角色**：系統管理員（含 Seeder 管理員），以資料庫當下的系統角色判定，再看 `admin.role_settings.view` 與 `.manage` 兩格（都是系統管理員固定開、平台成員固定關）。對到 PRD「06 角色設定」系統管理員 `R/E`、平台成員 `—`。**不變**

### Request

| 位置 | 欄位 | 型別 | 必填 | 驗證                                      |
| :--- | :--- | :--- | :--- | :---------------------------------------- |
| —    | —    | —    | —    | 沒有參數；不變。未宣告的 query 參數被忽略 |

### Response

`200`，`data` 為 `RoleMatrixData`，形狀不變（`version`、`roles`、`keys`、`cells`）。本次只有 `cells[]` 兩個欄位的值有變：

| 欄位              | 型別    | nullable | 說明                                                                                                                                                |
| :---------------- | :------ | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cells[].fixed`   | boolean | 否       | 固定格為 `true`。**本次起，[§23 格](#23-格)也是 `true`**；平台層的 12 格照舊。上限內的任務層格（含 `project_leader × annotation.review`）為 `false` |
| `cells[].allowed` | boolean | 否       | 回應能出來就代表已儲存的矩陣可信，所以 23 格一律是 `false`；鎖頭提示依它選 `固定關閉，不能修改`／`Always off, can't be changed`                     |

其他欄位沒有變：62 格都在（含五個待啟用鍵的 14 格），`keys[].enabled` 照舊區分待啟用的鍵，格上沒有另外的待啟用標示（S40）。

S78 的節錄（三種格各一，順序是顯示順序；其他格省略）：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "version": 3,
    "roles": [],
    "keys": [],
    "cells": [
      {
        "roleKey": "annotator",
        "permissionKey": "task.detail.view",
        "allowed": false,
        "fixed": true
      },
      { "roleKey": "reviewer", "permissionKey": "task.delete", "allowed": false, "fixed": true },
      {
        "roleKey": "project_leader",
        "permissionKey": "annotation.review",
        "allowed": false,
        "fixed": false
      },
      {
        "roleKey": "reviewer",
        "permissionKey": "annotation.exception.resolve",
        "allowed": false,
        "fixed": true
      }
    ]
  },
  "timestamp": "2026-12-11T01:00:05.000Z",
  "traceId": "0b7e…"
}
```

（`Content-Language: en`。`roles`、`keys` 省略內容。）

### 欄位遮蔽

| 欄位     | 誰看不到         | 遮蔽後的值                                          |
| :------- | :--------------- | :-------------------------------------------------- |
| 整份回應 | 平台成員、未登入 | 拿不到：`403` 或 `401`，外層 `data` 為 `null`。不變 |

系統管理員看得到 23 格的值（永遠是關），沒有部分遮蔽。

### 測試集答案隔離

無。只讀矩陣，不碰任務資料或標準答案；矩陣沒有讀答案的格。標記員是平台成員，在授權第 3 步就是 `403`。

### 錯誤

| HTTP  | `code`                             | 觸發條件                                                                                                                                                                                                                                                                         |
| :---- | :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `401` | `AUTH_REQUIRED`                    | 未登入，或登入狀態已失效、帳號已停用。不變                                                                                                                                                                                                                                       |
| `403` | `PERMISSION_DENIED`                | 平台成員；矩陣版本列不在；`admin.role_settings.*` 的系統管理員格被改壞。不變。23 格存成開**不會**落到這裡：授權只讀這兩個平台層的鍵                                                                                                                                              |
| `409` | `ADMIN_ROLE_MATRIX_STORED_INVALID` | 已儲存的矩陣不可信。**本次起含 [§23 格](#23-格)任一格存成開**（S80），與其他種類的損壞同一個回應：不回任何一格、不寫任何東西、不還原預設值；記一行 `roleMatrix=stored_invalid` WARNING，只記各種問題的筆數。升版時的資料修正已把當時存成開的格改成關，之後只會由直接改資料庫造成 |
| `500` | `INTERNAL_ERROR`                   | 其他非預期錯誤。不變                                                                                                                                                                                                                                                             |

S80 的回應（請求帶 `Accept-Language: zh-TW`，所以 `Content-Language: zh-TW`）：

```json
{
  "success": false,
  "code": "ADMIN_ROLE_MATRIX_STORED_INVALID",
  "message": "已儲存的權限設定有問題，整份無法顯示",
  "data": null,
  "timestamp": "2026-12-11T01:00:05.000Z",
  "traceId": "0b7e…"
}
```

（HTTP `409`。英文介面的 `message` 是 `The saved permission settings are invalid and cannot be shown`。前端原樣顯示這句當橫幅標題，以 `code` 與一般載入失敗區分。）

## updateRoleMatrix

- **Method / Path**：`PUT /api/v1/role-matrix`
- **模組（tag）**：`admin`
- **角色**：同 `getRoleMatrix`，含編輯中途被降級的人的下一次儲存一律 `403`。**不變**

### Request

形狀不變（`version`、`cells[]` 的 `roleKey`、`permissionKey`、`allowed`；未知欄位 `extra="forbid"` 回 `422 VALIDATION_FAILED`；帶 access cookie 時必帶 `X-CSRF-Token`）。本次只有應用規則的判斷範圍變了：

| 位置 | 欄位              | 型別    | 必填 | 驗證                                                                                                                                                                                                                                                           |
| :--- | :---------------- | :------ | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| body | `cells[].allowed` | boolean | 是   | 只收布林（schema 不變）。**本次起，[§23 格](#23-格)只能送 `false`**，送 `true` 回 `400 ADMIN_ROLE_MATRIX_INVALID`、`code` 為 `fixed_cell`。待啟用鍵的格照舊可以不送，沒送就沿用已儲存的值；送了就照固定格判斷。`project_leader × annotation.review` 兩種值都收 |

S83 的請求（節錄；實際送全部 62 格）：

```json
{
  "version": 3,
  "cells": [{ "roleKey": "project_leader", "permissionKey": "annotation.review", "allowed": true }]
}
```

伺服器端的判斷順序不變：五個拒絕條件（`400`）→ 鎖版本列（`403`／`409 ADMIN_ROLE_MATRIX_CONFLICT`）→ 鎖住後重讀的矩陣是否可信（`409 ADMIN_ROLE_MATRIX_STORED_INVALID`）→ 有沒有差異。所以 23 格送成開時，**不論版本對不對、存檔可不可信，都先回 `400`**，什麼都沒寫。

### Response

`200`，`data` 為 `RoleMatrixUpdateData`（`changed`、`matrix`），形狀不變；`matrix` 與 `getRoleMatrix` 的 `data` 相同，23 格是 `allowed: false, fixed: true`。S83：`changed` 為 `true`，`matrix.version` 是送上的版本加一，`project_leader × annotation.review` 是 `allowed: true, fixed: false`，同一筆交易寫一筆 `role_permission.updated`，`cells` 一筆 `{"role": "project_leader", "key": "annotation.review", "before": false, "after": true}`。

### 欄位遮蔽

| 欄位     | 誰看不到         | 遮蔽後的值                                                          |
| :------- | :--------------- | :------------------------------------------------------------------ |
| 整份回應 | 平台成員、未登入 | 拿不到：`403` 或 `401`，外層 `data` 為 `null`；矩陣也沒有被改。不變 |

### 測試集答案隔離

無。只寫矩陣與一筆不含答案的稽核紀錄。

### 錯誤

| HTTP  | `code`                             | 觸發條件                                                                                                                                                                      |
| :---- | :--------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400` | `ADMIN_ROLE_MATRIX_INVALID`        | 五個拒絕條件任一成立。**本次起「違反固定格」含 [§23 格](#23-格)任一格送成開**（S79；S78 的硬送出；S40 的「固定格以外」）。在碰資料庫之前判斷，什麼都沒寫。`errors[]` 規則見下 |
| `401` | `AUTH_REQUIRED`                    | 不變                                                                                                                                                                          |
| `403` | `CSRF_FAILED`                      | 不變                                                                                                                                                                          |
| `403` | `PERMISSION_DENIED`                | 不變                                                                                                                                                                          |
| `409` | `ADMIN_ROLE_MATRIX_CONFLICT`       | 不變                                                                                                                                                                          |
| `409` | `ADMIN_ROLE_MATRIX_STORED_INVALID` | 鎖住後重讀，已儲存的矩陣不可信，**含 23 格任一格存成開**（06-02 §儲存成功與失敗的回饋 第 11 條）。rollback，什麼都沒寫；畫面丟掉修改、切到與載入時相同的橫幅                  |
| `422` | `VALIDATION_FAILED`                | 不變                                                                                                                                                                          |
| `500` | `INTERNAL_ERROR`                   | 不變。23 格沒有資料庫 CHECK，不會有「CHECK 擋下寫入」的 `500`；平台層固定格的 CHECK 照舊                                                                                      |

**`errors[]` 與「點名第一格」**：每個不合法的格一筆（`location` 為 `body`、`field` 為 `cells.<roleKey>.<permissionKey>`、`code`、固定的英文 `message`），一格只回一個原因，判斷順序 `unknown_key` → `cross_layer` → `duplicate` → `fixed_cell`；`missing` 是沒送的格。整份依矩陣**顯示順序**排序：先依段落（`account`、`dashboard`、`task_management`、`annotation`、`dataset`、`admin`），同段依登錄順序（[§23 格](#23-格)的列順序），同一列依角色欄（`user`、`super_admin`、`project_leader`、`reviewer`、`annotator`）；白名單外的鍵排最後、保留送上的順序。**畫面點名的第一格就是 `errors[0]`**，不論它的 `code` 是什麼。

- S79：只送錯一格，`errors[0]` 是 `cells.reviewer.task.detail.edit`，畫面組出 `無法儲存：「審核員 × 編輯任務設定」的設定不合法，你的修改仍保留。`
- S75：三格都送成開時，三筆都是 `fixed_cell`，`errors[0]` 是 `cells.annotator.task.detail.view`（`task.detail.view` 在 `task.detail.edit` 之前），其後是 `cells.reviewer.task.detail.edit`、`cells.annotator.task.detail.edit`；畫面點名「標記員 × 檢視任務詳情」等 3 格，與 S75 的 Then 相同。若三格是漏送，`code` 是 `missing`，順序一樣

S79 的回應（請求帶 `Accept-Language: zh-TW`，所以外層 `message` 是 zh-TW、`Content-Language: zh-TW`）：

```json
{
  "success": false,
  "code": "ADMIN_ROLE_MATRIX_INVALID",
  "message": "部分權限設定不合法。",
  "data": null,
  "errors": [
    {
      "location": "body",
      "field": "cells.reviewer.task.detail.edit",
      "code": "fixed_cell",
      "message": "This cell is fixed and cannot be changed."
    }
  ],
  "timestamp": "2026-12-11T01:00:05.000Z",
  "traceId": "0b7e…"
}
```

（HTTP `400`。英文介面的外層 `message` 是 `Some permission settings are invalid.`；`errors[].message` 兩種語言都是同一句英文，畫面不直接顯示。）

## listRoleMatrixChanges

不變，列在這裡只為說明一件事：升版時把 23 格中存成開的改成關的資料修正**不寫稽核**（system-design §資料修正），所以操作紀錄不會多一筆，也沒有新的 `action`。修正之後系統管理員第一次儲存的那一筆，`versionBefore` 可能比上一筆的 `versionAfter` 多一（資料修正讓版本加一），這是預期的，前端不據此推論漏了紀錄。

## 待決問題

本契約沒有新的待決問題。依賴 system-analysis 待決 1（資料修正，暫定：要、不寫稽核、有改到才加版本）與 2（S40 納入本次）的定案；clarification 若改變它們，`getRoleMatrix` 的 `409` 說明與 `listRoleMatrixChanges` 的版本說明要跟著改。
