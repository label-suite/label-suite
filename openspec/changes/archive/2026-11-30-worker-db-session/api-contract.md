# API Contract

本次無 API 變更。

本 change 只在 `backend/app/core/` 新增 worker 端的同步資料庫連線（見 `system-design.md`），沒有新增、修改或移除任何 HTTP 端點；request／response schema、錯誤碼、operationId、OpenAPI tag、角色與欄位遮蔽都不變。`backend/openapi.json` 不應有任何差異，CI 的 `api-contract` 漂移檢查照舊通過，前端沒有受影響處，也沒有 **BREAKING** 變更。

## 端點總覽

| Method | Path | operationId | 模組（tag） | 角色 | 異動 |
| :----- | :--- | :---------- | :---------- | :--- | :--- |
| —      | —    | —           | —           | —    | 無   |

## 常駐文件異動

本次無常駐文件異動：`docs/diagrams/architecture/error-codes.mdx` 與 `docs/diagrams/architecture/endpoint-authorization.mdx` 都不改（沒有新錯誤碼、沒有新端點、既有端點的角色與遮蔽欄位不變）。

## 測試集答案隔離

無。本單不新增任何標記員能到達的端點，也不讀寫標準答案或測試集辨識資訊（Hard Rule 6）。
