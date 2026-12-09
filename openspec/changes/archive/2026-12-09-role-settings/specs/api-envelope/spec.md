# Spec Delta

## ADDED Requirements

### Requirement: 應用規則錯誤回 400 並可逐項帶錯誤明細

請求的形狀正確、但內容違反端點的應用規則時，系統 SHALL 回覆 `400` 與帶模組前綴的錯誤碼；需要指出是哪幾項出問題時，`errors` SHALL 為非空陣列，每一筆恰含 `location`、`field`、`code`、`message` 四個欄位，依端點約定的順序排列。`message` MUST NOT 回顯呼叫端送出的值；`field` 只用來指出是哪一項。外層 `message` 依 `Accept-Language` 本地化。

來源：api-agent-rules A7（`400` 是語意或應用規則錯誤、`422` 是 schema 驗證失敗）、A8；role-settings clarification Q13；規格 06-02 §儲存成功與失敗的回饋 第 8 條。

#### Scenario: 應用規則錯誤回 400 與逐項錯誤

- **WHEN** 系統管理員以正確的形狀送出 `PUT /api/v1/role-matrix`，其中系統管理員的「進入角色權限設定頁」設為關，請求帶 `Accept-Language: zh-TW`
- **THEN** 系統回覆 `400`，`code` 為 `"ADMIN_ROLE_MATRIX_INVALID"`，`data` 為 `null`，`Content-Language` 為 `zh-TW`
- **AND** `errors` 恰有一筆 `{"location": "body", "field": "cells.super_admin.admin.role_settings.view", "code": "fixed_cell", "message": <非空的英文字串>}`，每一筆恰好只有這四個鍵

#### Scenario: 400 的錯誤明細不回顯送出的值

- **WHEN** 系統管理員送出含一格 `{"roleKey": "reviewer", "permissionKey": "canary_7f3a.view", "allowed": true}` 的矩陣
- **THEN** 系統回覆 `400`，指出這一格的那一筆 `field` 為 `cells.reviewer.canary_7f3a.view`，但每一筆的 `message` 都不含 `canary_7f3a`，`errors` 的每一筆都沒有 `input`、`ctx`、`url`

## MODIFIED Requirements

### Requirement: 錯誤回應使用同一個錯誤外層

系統 SHALL 讓 `/api/v1` 底下所有 `4xx` 與 `5xx` 回應的 body 都是錯誤外層：含成功外層的六個欄位再加 `errors`，`success` 為 `false`、`data` 為 `null`；`422` 與帶逐項明細的 `400` 應用規則錯誤的 `errors` 為非空陣列，其他錯誤的 `errors` 為 `null`。唯一的例外是 CORS 中介層自己產生的預檢回應（帶 `Origin` 與 `Access-Control-Request-Method` 的 `OPTIONS` 請求）：不論來源是否允許，其 body 都不是錯誤外層。這些回應由瀏覽器處理，前端程式讀不到它們的 body（維護者裁定，2026-11-20）。

來源：api-agent-rules A7、ADR-003 D5、#503 裁定 2、維護者裁定（2026-11-20，CORS 預檢例外）；role-settings clarification Q13（`400` 應用規則錯誤可帶 `errors`）。

#### Scenario: 非驗證錯誤的 errors 為 null

- **WHEN** 呼叫端送出 `GET /api/v1/no-such-resource`
- **THEN** body 的頂層欄位恰好是 `success`、`code`、`message`、`data`、`timestamp`、`traceId`、`errors`
- **AND** `success` 為 `false`、`data` 為 `null`、`errors` 為 `null`

#### Scenario: 帶明細的 400 也是同一個錯誤外層

- **WHEN** 系統管理員送出一份缺了審核員「檢視任務詳情」那一格的 `PUT /api/v1/role-matrix`
- **THEN** body 的頂層欄位恰好是 `success`、`code`、`message`、`data`、`timestamp`、`traceId`、`errors`
- **AND** `success` 為 `false`、`data` 為 `null`、`errors` 為非空陣列

#### Scenario: 不允許來源的 CORS 預檢回應不是錯誤外層

- **WHEN** 呼叫端送出 `OPTIONS /api/v1/health`，帶不在允許清單內的 `Origin: http://evil.example` 與 `Access-Control-Request-Method: GET`
- **THEN** 系統回覆 `4xx`，body 不是錯誤外層（無法解析為含 `success`、`code`、`traceId` 的 JSON 物件）
- **AND** 回應不帶 `Access-Control-Allow-Origin` 標頭
