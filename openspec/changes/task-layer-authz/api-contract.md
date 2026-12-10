# API Contract

本次無 API 變更。

## 為什麼沒有 API 變更

- **沒有端點**：本次新增的都是後端程式內的介面，不是 HTTP 端點：
  - `task` 模組的三張表；
  - 讀任務成員身分的 `TaskRoleReader`；
  - `app/core/authz.py` 的 `Authorizer.task_cells` 與 `TaskCells`。

  介面、例外與呼叫方式寫在 `system-design.md` §給使用者的介面說明。

- **`openapi.json` 不變**：
  - `task` 模組的 `router.py` 只有模組說明，`create_app` 不掛它，`OPENAPI_TAGS` 也不加 `task`。
  - `backend/openapi.json`、文件站副本與前端產生的型別都不變。
  - 第一個 `task` 端點與 `task` tag 由 #730（03-01 任務列表）加；它每一列的 `canViewDetail` 用本次的 `TaskCells`。
- **既有端點的行為不變**：
  - 目前沒有任何正式端點掛任務層的鍵。任務範圍的授權原本一律 `500`，現在依成員身分回 `404` 或 `403`；這只發生在測試掛載的授權探測路由，那些路由不在 `openapi.json`。
  - 沒有新的錯誤碼。`NOT_FOUND`、`PERMISSION_DENIED` 的觸發條件與訊息不變，也沒有新的訊息鍵；回應語言照 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。
- **沒有欄位遮蔽，答案隔離不受影響**：
  - 本次沒有任何回應。
  - 三張表不存標準答案或測試集辨識資訊。
  - 任務層格的回報只回布林給呼叫端的 service；生效角色、矩陣版本與格都不進回應，見 `system-design.md` §權限檢查點。
- **不是 BREAKING**：沒有端點、欄位或錯誤碼改變，前端沒有受影響的地方。

## 常駐文件異動

- `error-codes.mdx` 不改。
- `endpoint-authorization.mdx` 的 §端點 不變。有改的是三處，摘要在 `system-design.md` §常駐文件異動：
  - §不在本表的路徑：授權探測路由改讀資料庫裡的成員資格；
  - §已知限制；
  - §決策紀錄。
