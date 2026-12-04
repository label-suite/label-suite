# API Contract

本次無 API 變更。

- 本 change 只在 `backend/app/core/` 加 `audit_events` 的 model、動作登錄與 `AuditRecorder.record`（見 `system-design.md`），沒有新增或修改任何端點、request 欄位、response 欄位、錯誤碼或欄位遮蔽規則；`backend/openapi.json` 不變，前端不需重新產生 client。
- `AuditEntryError` 與稽核寫入在 commit 時的資料庫錯誤都是伺服器故障，經既有的 `UnhandledExceptionMiddleware` 回通用的 `500 INTERNAL_ERROR`，不新增錯誤碼。
- 讀取稽核紀錄的端點分別屬於 #728（06-01 異動紀錄）、#729（06-02 操作紀錄）與 #768（03-03 狀態與隔離變更紀錄），由那些 change 的 api-contract 定義角色、分頁、遮蔽與測試集答案隔離。

## 常駐文件異動

本次無常駐文件異動：`docs/diagrams/architecture/error-codes.mdx` 與 `docs/diagrams/architecture/endpoint-authorization.mdx` 都不改。
