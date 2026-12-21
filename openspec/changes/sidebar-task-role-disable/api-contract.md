# API Contract

本次**沒有新端點，也沒有改任何端點的路徑、請求或回應形狀**。`backend/openapi.json` 與前端生成型別不會變。變的是兩個既有端點的**值與判斷**：審核員的「檢視資料集統計」「檢視資料品質頁」「看資料匯入與版本」三格移出 PRD §權限矩陣 上限（規格 06-02 §固定格不能改 第 6 條、Q43），上限外的任務層格由 23 格變 26 格。另有兩個既有端點（`getTaskRoleSummary`、`getDashboardEntryAccess`）是側欄與儀表板的資料來源，**契約不變**，列在這裡是為了把前端依賴的欄位與語意寫成契約。依據與後端做法見 `system-design.md`。

## 端點總覽

| Method | Path                             | operationId               | 模組（tag） | 角色                                            | 異動                                                                       |
| :----- | :------------------------------- | :------------------------ | :---------- | :---------------------------------------------- | :------------------------------------------------------------------------- |
| GET    | `/api/v1/role-matrix`            | `getRoleMatrix`           | `admin`     | 系統管理員（含 Seeder 管理員）                  | 語意：審核員三格回 `fixed: true`、`allowed: false`；存成開時整份拒絕       |
| PUT    | `/api/v1/role-matrix`            | `updateRoleMatrix`        | `admin`     | 系統管理員（含 Seeder 管理員）                  | 語意：把審核員三格送成開回 `400 ADMIN_ROLE_MATRIX_INVALID`（`fixed_cell`） |
| GET    | `/api/v1/task-role-summary`      | `getTaskRoleSummary`      | `task`      | 任何登入者（只回自己的）                        | 不變；側欄停用判斷與儀表板版面的資料來源，語意寫成契約                     |
| GET    | `/api/v1/dashboard-entry-access` | `getDashboardEntryAccess` | `dashboard` | 平台成員、系統管理員（`dashboard.view` 固定開） | 不變；卡 A 是否顯示的資料來源                                              |

四個 operationId 已與 `backend/openapi.json` 核對，都由既有的 `generate_unique_id_function` 產生，本次不新增。`listRoleMatrixChanges` 不變，不在表內（見 §listRoleMatrixChanges）。

**BREAKING**：否。形狀不變；收窄的是「哪些值合法」，而唯一送出矩陣的呼叫端（角色設定頁）依 `fixed` 停用固定格，畫面上送不出這三格的開。前端受影響的只有測試夾具與 MSW mock 的矩陣（26 格固定關閉，不是 23 格；ui-design §角色設定），不是產品程式。

### 共用約定（沿用）

- 前綴 `/api/v1`；成功回應包一層 envelope，下面的 Response 寫 `data` 裡的欄位。四個端點都不是 envelope 的例外（沒有 `204`、檔案或串流）
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。成功外層的 `message` 固定 `Success`、`Content-Language: en`；錯誤外層的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`，`Content-Language` 標實際選用的語言。`errors[].message` 是依 `code` 而定的固定英文句子，畫面不直接顯示
- 錯誤碼沒有新增，訊息鍵與句子都不變

### 審核員的三格（本次新增的固定關閉格）

這份表是給前後端對照用的需求摘錄，來源是規格 06-02 §固定格不能改 第 6 條與 Q43；後端程式不另寫清單，由 `PermissionSpec.ceiling` 推出。

| 段落      | `permissionKey`          | `roleKey`  | 待啟用 |
| :-------- | :----------------------- | :--------- | :----- |
| `dataset` | `dataset.stats.view`     | `reviewer` | 否     |
| `dataset` | `dataset.quality.view`   | `reviewer` | 否     |
| `dataset` | `dataset.ingestion.view` | `reviewer` | 否     |

加上既有的 23 格，上限外的任務層格共 26 格：已啟用的鍵 18 格、待啟用的鍵 8 格。專案負責人在這三個鍵的格仍在上限內（初始為開、可以收窄），不在表內。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節        | 異動                   | 摘要                                                                                                                                      |
| :--------------------------- | :-------- | :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §admin    | 改寫一列的觸發條件     | `ADMIN_ROLE_MATRIX_INVALID`：上限外的任務層格 23 → 26，含審核員資料集三格送成開即為 `fixed_cell`                                          |
| `error-codes.mdx`            | §決策紀錄 | 新增 2026-12-21 一列   | 規劃，待實作後依程式校正；沒有新的碼、訊息鍵或端點                                                                                        |
| `endpoint-authorization.mdx` | §端點     | 改寫兩列的遮蔽／檢查欄 | `getRoleMatrix`、`updateRoleMatrix`：上限外的任務層格 23 → 26；放行角色、PRD 格與遮蔽欄位都不變                                           |
| `endpoint-authorization.mdx` | §決策紀錄 | 新增 2026-12-21 一列   | 同上；沒有超出 PRD 權限矩陣（審核員在「05 資料集分析」「05 資料匯入與版本」為 `—`）；`getTaskRoleSummary`、`getDashboardEntryAccess` 不變 |

## getRoleMatrix

- **Method / Path**：`GET /api/v1/role-matrix`
- **模組（tag）**：`admin`
- **角色**：系統管理員（含 Seeder 管理員），以資料庫當下的系統角色判定，再看 `admin.role_settings.view` 與 `.manage` 兩格（系統管理員固定開、平台成員固定關）。對到 PRD「06 角色設定」系統管理員 `R/E`、平台成員 `—`。**不變**

### Request

| 位置 | 欄位 | 型別 | 必填 | 驗證                                      |
| :--- | :--- | :--- | :--- | :---------------------------------------- |
| —    | —    | —    | —    | 沒有參數；不變。未宣告的 query 參數被忽略 |

### Response

`200`，`data` 為 `RoleMatrixData`，形狀不變（`version`、`roles`、`keys`、`cells`）。本次只有 `cells[]` 兩個欄位的值有變：

| 欄位              | 型別    | nullable | 說明                                                                                                                                                                                 |
| :---------------- | :------ | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cells[].fixed`   | boolean | 否       | 固定格為 `true`。**本次起，[§審核員的三格](#審核員的三格本次新增的固定關閉格)也是 `true`**；其他 23 格與平台層的 12 格照舊。上限內的任務層格為 `false`（含專案負責人在同三個鍵的格） |
| `cells[].allowed` | boolean | 否       | 回應能出來就代表已儲存的矩陣可信，所以上限外的 26 格一律是 `false`；鎖頭提示依它選 `固定關閉，不能修改`／`Always off, can't be changed`                                              |

S85 的節錄（審核員三格與專案負責人同鍵的格；其他格省略）：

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
        "roleKey": "project_leader",
        "permissionKey": "dataset.stats.view",
        "allowed": true,
        "fixed": false
      },
      {
        "roleKey": "reviewer",
        "permissionKey": "dataset.stats.view",
        "allowed": false,
        "fixed": true
      },
      {
        "roleKey": "reviewer",
        "permissionKey": "dataset.quality.view",
        "allowed": false,
        "fixed": true
      },
      {
        "roleKey": "reviewer",
        "permissionKey": "dataset.ingestion.view",
        "allowed": false,
        "fixed": true
      }
    ]
  },
  "timestamp": "2026-12-21T01:00:05.000Z",
  "traceId": "0b7e…"
}
```

（`Content-Language: en`。`roles`、`keys` 省略內容。）

**預設矩陣（S33、S34）**：沒被改過的矩陣，審核員三格的初始值是關（升版時由資料修正 revision 保證）；其餘格的初始值不變。

### 欄位遮蔽

| 欄位     | 誰看不到         | 遮蔽後的值                                          |
| :------- | :--------------- | :-------------------------------------------------- |
| 整份回應 | 平台成員、未登入 | 拿不到：`403` 或 `401`，外層 `data` 為 `null`。不變 |

系統管理員看得到三格的值（永遠是關），沒有部分遮蔽。

### 測試集答案隔離

無。只讀矩陣，不碰任務資料或標準答案。標記員與審核員都是平台成員，在授權第 3 步就是 `403`。

### 錯誤

| HTTP  | `code`                             | 觸發條件                                                                                                                                                                                         |
| :---- | :--------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `401` | `AUTH_REQUIRED`                    | 未登入，或登入狀態已失效、帳號已停用。不變                                                                                                                                                       |
| `403` | `PERMISSION_DENIED`                | 平台成員；矩陣版本列不在；`admin.role_settings.*` 的系統管理員格被改壞。不變                                                                                                                     |
| `409` | `ADMIN_ROLE_MATRIX_STORED_INVALID` | 已儲存的矩陣不可信。**本次起含審核員三格任一格存成開**（S80 的同一條規則），與其他損壞同一個回應：不回任何一格、不寫任何東西。升版時的資料修正已把存成開的三格改成關，之後只會由直接改資料庫造成 |
| `500` | `INTERNAL_ERROR`                   | 其他非預期錯誤。不變                                                                                                                                                                             |

`409` 的回應形狀與訊息沿用既有（`message` 依 `Accept-Language`：`已儲存的權限設定有問題，整份無法顯示`／`The saved permission settings are invalid and cannot be shown`，`data` 為 `null`）。

## updateRoleMatrix

- **Method / Path**：`PUT /api/v1/role-matrix`
- **模組（tag）**：`admin`
- **角色**：同 `getRoleMatrix`，含編輯中途被降級的人的下一次儲存一律 `403`。**不變**

### Request

形狀不變（`version`、`cells[]` 的 `roleKey`、`permissionKey`、`allowed`；未知欄位 `extra="forbid"` 回 `422 VALIDATION_FAILED`；帶 access cookie 時必帶 `X-CSRF-Token`）。本次只有應用規則的判斷範圍變了：

| 位置 | 欄位              | 型別    | 必填 | 驗證                                                                                                                                                                                                           |
| :--- | :---------------- | :------ | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| body | `cells[].allowed` | boolean | 是   | 只收布林（schema 不變）。**本次起，[審核員的三格](#審核員的三格本次新增的固定關閉格)只能送 `false`**，送 `true` 回 `400 ADMIN_ROLE_MATRIX_INVALID`、`code` 為 `fixed_cell`；專案負責人在同三個鍵的格兩種值都收 |

判斷順序不變：五個拒絕條件（`400`）→ 鎖版本列（`403`／`409 ADMIN_ROLE_MATRIX_CONFLICT`）→ 鎖住後重讀的矩陣是否可信（`409 ADMIN_ROLE_MATRIX_STORED_INVALID`）→ 有沒有差異。所以三格送成開時，**不論版本對不對、存檔可不可信，都先回 `400`**，什麼都沒寫、版本不變、不寫稽核。

### Response

`200`，`data` 為 `RoleMatrixUpdateData`（`changed`、`matrix`），形狀不變；`matrix` 與 `getRoleMatrix` 的 `data` 相同，審核員三格是 `allowed: false, fixed: true`。

### 欄位遮蔽

| 欄位     | 誰看不到         | 遮蔽後的值                                                          |
| :------- | :--------------- | :------------------------------------------------------------------ |
| 整份回應 | 平台成員、未登入 | 拿不到：`403` 或 `401`，外層 `data` 為 `null`；矩陣也沒有被改。不變 |

### 測試集答案隔離

無。只寫矩陣與一筆不含答案的稽核紀錄。

### 錯誤

| HTTP  | `code`                             | 觸發條件                                                                                                                     |
| :---- | :--------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `400` | `ADMIN_ROLE_MATRIX_INVALID`        | 五個拒絕條件任一成立。**本次起「違反固定格」含審核員三格任一格送成開**（06-02-S85 的硬送出）。在碰資料庫之前判斷，什麼都沒寫 |
| `401` | `AUTH_REQUIRED`                    | 不變                                                                                                                         |
| `403` | `CSRF_FAILED`                      | 不變                                                                                                                         |
| `403` | `PERMISSION_DENIED`                | 不變                                                                                                                         |
| `409` | `ADMIN_ROLE_MATRIX_CONFLICT`       | 不變                                                                                                                         |
| `409` | `ADMIN_ROLE_MATRIX_STORED_INVALID` | 鎖住後重讀，已儲存的矩陣不可信，**含審核員三格存成開**。rollback，什麼都沒寫                                                 |
| `422` | `VALIDATION_FAILED`                | 不變                                                                                                                         |
| `500` | `INTERNAL_ERROR`                   | 不變。這三格沒有資料庫 CHECK，不會有「CHECK 擋下寫入」的 `500`                                                               |

`errors[]` 規則不變：每個不合法的格一筆（`location` 為 `body`、`field` 為 `cells.<roleKey>.<permissionKey>`、`code`、固定英文 `message`），依矩陣顯示順序排序，畫面點名的第一格是 `errors[0]`。

只送錯審核員的「檢視資料集統計」時的回應（請求帶 `Accept-Language: zh-TW`，`Content-Language: zh-TW`）：

```json
{
  "success": false,
  "code": "ADMIN_ROLE_MATRIX_INVALID",
  "message": "部分權限設定不合法。",
  "data": null,
  "errors": [
    {
      "location": "body",
      "field": "cells.reviewer.dataset.stats.view",
      "code": "fixed_cell",
      "message": "This cell is fixed and cannot be changed."
    }
  ],
  "timestamp": "2026-12-21T01:00:05.000Z",
  "traceId": "0b7e…"
}
```

（HTTP `400`。英文介面的外層 `message` 是 `Some permission settings are invalid.`；`errors[].message` 兩種語言都是同一句英文，畫面不直接顯示。）

## getTaskRoleSummary

- **Method / Path**：`GET /api/v1/task-role-summary`
- **模組（tag）**：`task`
- **角色**：任何登入者，只回自己的；與 `getCurrentSession` 相同，不檢查權限格、不讀矩陣。**不變**
- **前端用途**：側欄「標記作業」「資料集分析」的停用判斷與第三個導覽項名稱、儀表板卡 B／卡 C 的版面（ui-design §資料來源，經 `useTaskRoleSource` 取用，兩處共用一份快取）

### Request

無參數。

### Response

`200`，`data` 為 `TaskRoleSummaryData`：

| 欄位        | 型別            | nullable | 說明                                                                                                                                                                                |
| :---------- | :-------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `heldRoles` | array of string | 否       | 登入者在任何任務**生效中**的任務角色，不重複，依 `project_leader`、`reviewer`、`annotator` 的順序；邀請中、已停用、已移除、已封存任務的角色都不算，已完成任務的角色算；沒有時空陣列 |

前端依它判斷（契約只保證下列對應，畫面規則在 ui-design）：

| `heldRoles`                                       | 側欄「標記作業」                                                | 側欄「資料集分析」 | 儀表板                |
| :------------------------------------------------ | :-------------------------------------------------------------- | :----------------- | :-------------------- |
| `[]`                                              | 停用                                                            | 停用               | 卡 A 加說明卡 B、卡 C |
| 不含 `project_leader`，含 `reviewer`／`annotator` | 可點                                                            | 停用               | 不顯示該版面          |
| 含 `project_leader`                               | 可點（只當負責人時讀作「例外處置」，由前端依 `heldRoles` 判斷） | 可點               | 不顯示該版面          |

Cache：`Cache-Control: no-store`（沿用）；回應不隨語言變，不帶 `Vary: Accept-Language`。範例（`Content-Language: en`）：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": { "heldRoles": ["reviewer", "annotator"] },
  "timestamp": "2026-12-21T01:00:05.000Z",
  "traceId": "0b7e…"
}
```

**契約不保證**：「下一次操作起才更新」（07-01 Q30、S101）是前端何時重讀的策略，不是回應的性質；端點每次呼叫都回當下的值（`no-store`、不快取）。

### 欄位遮蔽

無（只有自己的角色名稱）。不帶任務識別碼、任務名稱或成員資料。

### 測試集答案隔離

無。只回角色名稱，不含任務、答案或測試集辨識資訊；標記員拿到的與其他人拿到的同一種形狀，只含自己的角色。

### 錯誤

| HTTP  | `code`           | 觸發條件                                                                                      |
| :---- | :--------------- | :-------------------------------------------------------------------------------------------- |
| `401` | `AUTH_REQUIRED`  | 未登入，或登入狀態已失效、帳號已停用。外層 `data` 為 `null`                                   |
| `500` | `INTERNAL_ERROR` | 讀成員身分失敗。前端的來源回「失敗」狀態，側欄畫成一般可點項（ui-design §狀態，不拿猜測擋人） |

沒有 `403`、`404`、`422`（沒有權限格、沒有資源、沒有參數）。

## getDashboardEntryAccess

- **Method / Path**：`GET /api/v1/dashboard-entry-access`
- **模組（tag）**：`dashboard`
- **角色**：平台成員、系統管理員（含 Seeder 管理員），先看 `dashboard.view`（兩個系統角色固定開）。**不變**
- **前端用途**：卡 A 的按鈕是否顯示與可點；只有沒有任務角色的平台成員才送（ui-design §資料來源）。卡 B、卡 C 不再有按鈕，所以 `canCreateTask` 不再影響它們

### Request

無參數。

### Response

`200`，`data` 為 `DashboardEntryAccessData`：

| 欄位              | 型別    | nullable | 說明                                                                 |
| :---------------- | :------ | :------- | :------------------------------------------------------------------- |
| `canCreateTask`   | boolean | 否       | 呼叫者的系統角色在 `task.create` 那一格是否為開；格缺漏時 `false`    |
| `canViewTaskList` | boolean | 否       | 呼叫者的系統角色在 `task.list.view` 那一格是否為開；格缺漏時 `false` |

卡 A 的按鈕走到任務列表，依 `canViewTaskList`；本次不改欄位、不刪 `canCreateTask`（刪欄位是 BREAKING，且不在本次範圍；見 system-design T4）。`Cache-Control: private, no-store`。

### 欄位遮蔽

無依角色的遮蔽；只有呼叫者自己的兩個布林，不帶其他格、其他角色、矩陣版本、任務角色或任務資料。

### 測試集答案隔離

無。不讀任務、資料集或答案。

### 錯誤

| HTTP  | `code`              | 觸發條件                                                              |
| :---- | :------------------ | :-------------------------------------------------------------------- |
| `401` | `AUTH_REQUIRED`     | 未登入，或登入狀態已失效、帳號已停用                                  |
| `403` | `PERMISSION_DENIED` | `dashboard.view` 的格缺漏或矩陣版本列缺漏（只可能由直接改資料庫造成） |
| `500` | `INTERNAL_ERROR`    | 讀矩陣失敗                                                            |

## listRoleMatrixChanges

不變，列在這裡只為說明一件事：升版時把審核員三格中存成開的改成關的資料修正**不寫稽核**（system-design §資料模型異動；clarification Q6），所以操作紀錄不會多一筆，也沒有新的 `action`。修正之後系統管理員第一次儲存的那一筆，`versionBefore` 可能比上一筆的 `versionAfter` 多一，這是預期的，前端不據此推論漏了紀錄。

## Scenario 對照

| Scenario                                                   | 端點                                                                                          | 契約怎麼成立                                                                                                              |
| :--------------------------------------------------------- | :-------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| 06-02-S33、S34 預設矩陣                                    | `getRoleMatrix`                                                                               | 審核員三格初始值為關，其餘格不變                                                                                          |
| 06-02-S78、S79 上限外的格固定關閉、送成開被拒絕            | `getRoleMatrix`、`updateRoleMatrix`                                                           | 三格 `fixed: true`；送成開 `400 fixed_cell`                                                                               |
| 06-02-S80 存檔裡上限外的格被打開整份拒絕載入               | `getRoleMatrix`                                                                               | `409 ADMIN_ROLE_MATRIX_STORED_INVALID`                                                                                    |
| 06-02-S85 審核員的資料集三格固定關閉                       | `getRoleMatrix`、`updateRoleMatrix`                                                           | 同上                                                                                                                      |
| 07-01-S95、S96、S97 至 S102 側欄停用判斷、第三個導覽項名稱 | `getTaskRoleSummary`                                                                          | `heldRoles` 的三種情形（見上表）                                                                                          |
| 07-01-S05、S06、S13、S14、S19；04-01-S13                   | `getTaskRoleSummary`（側欄），`getTask` 的 `viewer.roles`（目前任務的角色，沿用 03-03，不改） | 側欄與目前任務的角色各用各的來源；04-01 標記清單頁不存在時只能驗到側欄那一半（已決：clarification Q1，頁面半段移交 #773） |
| 02-01-S02、S18、S19、S20、S93、S94、S95 儀表板說明卡與副標 | `getTaskRoleSummary`、`getDashboardEntryAccess`                                               | `heldRoles` 為空才出卡 B、卡 C；卡 A 依 `canViewTaskList`                                                                 |
| 07-01-S99、S100（05-01 的切換提示）                        | 無                                                                                            | 05-01 頁與端點尚不存在，不在本契約                                                                                        |

與 ui-design §資料來源逐項核對：側欄的停用判斷、儀表板版面（`getTaskRoleSummary`）、卡 A（`getDashboardEntryAccess`）、角色設定矩陣（`getRoleMatrix`、`updateRoleMatrix`）都在本契約內；「目前任務是不是標記員」沿用 `getTask` 的 `viewer.roles`（03-03 已定，本次不改）；被擋下的說明走 router state，不經 API。ui-design 沒有依賴任何本契約沒有的欄位。

## 待決問題

本契約沒有待決問題。承接的待決都已在 `clarification.md` 結案：

- SA 待決 4（「任一任務」算哪些）：Q4，沿用 `getTaskRoleSummary` 現況，已完成算、邀請中／停用／移除／封存不算，契約不必改
- SA 待決 5（重讀時機）：Q5，每次站內換頁重新取得；契約只保證每次呼叫回當下的值，重讀策略屬前端
- SA 待決 6（遷移是否寫稽核、是否升版）：Q6，不寫稽核、有改到才升版；`listRoleMatrixChanges` 與 `getRoleMatrix` 的版本說明依此
