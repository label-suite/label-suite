# API Contract

本次無 API 變更。

依據：角色操作紀錄使用既有的 `GET /api/v1/admin/role-matrix-changes`（`listRoleMatrixChanges`，模組 `admin`，`backend/app/modules/admin/router.py:81-96`）。回應的 `occurredAt` 是 ISO 8601 UTC 字串，含毫秒與 `Z`（`backend/app/core/schemas.py:40-54`、`backend/app/modules/admin/schemas.py:135`），已匯出的 `backend/openapi.json` 標為 required 的 `date-time` 字串。前端把它交給 `lib/date.ts` 的 `formatLocalDateTime` 並省略時區參數，就會依裝置時區顯示，因此 path、request、response、錯誤碼、角色與欄位遮蔽都不變，也不是 BREAKING。

## 常駐文件異動

本次無常駐文件異動
