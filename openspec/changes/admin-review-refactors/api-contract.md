# API Contract

本次無 API 變更。

依據：

- 重構一只改 `backend/app/modules/admin/service/role_settings.py` 內部取得時間的方式（`audit_events.occurred_at` 改用同一次取得的 `now`），不動 Router、Pydantic schema、路徑、方法、status code、錯誤碼、欄位遮蔽或授權；`PUT /api/v1/role-matrix`（`updateRoleMatrix`，tag `admin`）的 request 與 response 與目前 `main` 上的 `openapi.json` 逐字相同。稽核時間差只有微秒，且 `GET /api/v1/role-matrix-changes`（`listRoleMatrixChanges`）回的 `occurredAt` 欄位型別與格式不變。
- 重構二、三只在前端（`frontend/src/features/admin/`、`frontend/src/components/`、`frontend/src/features/app-shell/`），不呼叫新端點，也不改 `frontend/src/api/generated/` 的產物。
- 待決 1、2（視窗回焦重讀）若納入，修正的是前端 query 的 `refetchOnWindowFocus` 設定，同樣不改任何端點。
- 實作後 `backend/openapi.json` 與 `frontend/src/api/generated/` 應沒有差異；有差異就是改動超出本契約。
- 因此沒有常駐文件異動：`docs/diagrams/architecture/error-codes.mdx` 與 `docs/diagrams/architecture/endpoint-authorization.mdx` 都不需要改。
