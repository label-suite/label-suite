# API Contract

本次無 API 變更。

## 理由

- 本單只改前端兩件事：一、帳號列表、異動紀錄與操作紀錄在瀏覽器視窗重新取得焦點或網路恢復連線時不重讀，改的是前端**什麼時候**呼叫既有端點；二、角色設定的操作紀錄抽屜被錯誤提示蓋住時，Esc 直接關抽屜，完全不經過 API。兩件事都不改任何請求或回應（見 `system-design.md`）。
- 下表三個既有端點的路徑、`operationId`、模組（tag）、參數、回應欄位、錯誤碼、授權與遮蔽**全部不變**，列出來只供 `ui-design.md` 對應每塊資料的 `operationId`。待決 4 若採方案 A，登入頁設定（`getAuthOptions`）、健康檢查（`getHealth`）、已儲存的頭像（`getCurrentProfileAvatar`）與登入狀態（`getCurrentSession`）也只改前端的重讀時機，端點同樣不變。
- 角色、錯誤碼與遮蔽欄位照常駐文件既有的內容：`docs/diagrams/architecture/endpoint-authorization.mdx` 裡這三個端點各自的那一列，以及 `error-codes.mdx` 裡列到它們的錯誤碼，本單一個字都不改。三個端點都只放行系統管理員（含 Seeder 管理員），平台成員一律 `403 PERMISSION_DENIED`，沒有超出 PRD §權限矩陣。
- 回應語言與 `Content-Language` 依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)，不變；沒有新的回應範例。
- 不是 BREAKING：`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 不需重新匯出，`frontend/src/api/generated/` 不需重新產生；兩邊的契約漂移檢查照常應該沒有差異。
- 測試集答案隔離：無。三個端點只放行系統管理員，標記員到不了；回應不讀任務、資料集或答案。

本單用到的既有端點（不變）：

| Method | Path                                     | operationId             | 模組（tag） | 角色                           | 本單在前端改了什麼                          |
| :----- | :--------------------------------------- | :---------------------- | :---------- | :----------------------------- | :------------------------------------------ |
| GET    | `/api/v1/users`                          | `listUsers`             | `account`   | 系統管理員（含 Seeder 管理員） | 視窗回焦、恢復連線時不重讀                  |
| GET    | `/api/v1/users/{userId}/account-changes` | `listAccountChanges`    | `account`   | 同上                           | 同上                                        |
| GET    | `/api/v1/role-matrix-changes`            | `listRoleMatrixChanges` | `admin`     | 同上                           | 同上；抽屜的 Esc 是前端行為，與這個端點無關 |

## 端點總覽

| Method | Path | operationId | 模組（tag） | 角色 | 異動 |
| :----- | :--- | :---------- | :---------- | :--- | :--- |
| —      | —    | —           | —           | —    | 無   |

## 常駐文件異動

本次無常駐文件異動（`error-codes.mdx` 與 `endpoint-authorization.mdx` 都不動）。
