# API Contract

本次無 API 變更。

使用者列表端點 `listUsers`（模組 `account`）的路徑、`q`、`role`、`status`、`limit`、`offset` 參數、回應欄位、錯誤碼與授權都不變；`frontend/src/api/generated/` 與匯出的 `openapi.json` 不需重新產生。缺陷只在前端何時、帶著哪些值呼叫這支既有端點。

## 端點總覽

| Method | Path | operationId | 模組（tag） | 角色 | 異動 |
| :----- | :--- | :---------- | :---------- | :--- | :--- |
| —      | —    | —           | —           | —    | 無   |

## 常駐文件異動

本次無常駐文件異動（`error-codes.mdx` 與 `endpoint-authorization.mdx` 都不動）。
