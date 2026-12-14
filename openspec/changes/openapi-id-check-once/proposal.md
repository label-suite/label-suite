# Proposal

## Why

issue #936 項目 4 的剖析把整合測試中 `create_app` 的 9.5 秒（73 個帳號測試）有 5.0 秒歸在 `assert_unique_operation_ids`，維護者於 2026-12-12 在 issue #1039 第 4 項裁定做方案 C：operationId 唯一性檢查每個行程只做一次，並保留「重複 operationId 讓啟動失敗」的保證。

規劃階段在 `main`（含 #1059）上重新量過，發現歸因可能不成立，所以這個 change 把「先量測、再決定是否實作」當成第一道關卡：

- 同一個 app 上第二次呼叫 `assert_unique_operation_ids` 只要約 0.1 毫秒；新建 app 的第一次約 45 毫秒，這 45 毫秒是 FastAPI 為每個 `include_router` 建立有效路由情境（`effective_route_contexts`，每個 app 一份）的成本，並不是檢查本身的邏輯。
- 把檢查換成空函式後，`create_app` 加一次請求的平均時間從 0.105 秒變成 0.106 秒（各 15 次）：情境改到第一次請求時才建，成本只是搬家。

若實測結果相同，方案 C 對有發請求的整合測試沒有淨省時間。關卡的判準與未通過時的處置見 design.md。

## What Changes

- 先在本機以 `tests/integration/account` 同一組指令量測改動前時間，並以「暫時停用檢查」的免提交實驗量出方案 C 的省時上限（task 1.0、1.1）。
- 關卡通過才實作：唯一性檢查的結論依「路由集合」的指紋快取，同一行程內路由集合相同就不重做分組比對；任何路由集合變化都會讓快取失效並重新檢查；失敗結果永不快取。
- 正式啟動與匯出對重複 operationId 的行為不變（失敗、列出識別名與兩條路由）；`create_app` 之後才加入的路由仍會在第一次產生 API 文件時被重新檢查。
- 沒有環境變數、`Settings` 欄位或任何「跳過檢查」的旗標。
- 關卡未通過：不改 `app/`，只留下量測紀錄與結論回報維護者，由維護者決定是否改做 issue #936 的其他方案。
- **無 BREAKING**：不改 API、`openapi.json`、資料表、設定項、依賴。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `api-schema-export`：「操作識別名撞名時拒絕啟動與匯出」一條。它已是 operationId 唯一性與啟動失敗保證的唯一位置，本 change 補上兩項可測試的保證：路由集合改變後必須重新檢查（不得因快取而放行）、撞名失敗不得被快取成通過。不另建 capability。

## Impact

- 程式（僅關卡通過時）：`backend/app/core/openapi.py`（檢查函式與快取）；`backend/app/main.py` 的 `create_app` 呼叫點不一定要改。
- 測試：`backend/tests/unit/test_openapi.py` 擴充（既有的三個撞名測試保留，不得放寬）。
- 文件：`docs/diagrams/architecture/backend-modules.mdx` 的 `openapi.py` 一列、§app factory 步驟 7、§OpenAPI 匯出與 operationId 檢查的「重複檢查」一列與決策紀錄；關卡未通過時不改這些文件。
- 不影響：API、`openapi.json`、前端、資料庫、CI workflow、依賴。

## 引用來源

- issue #1039 第 4 項、issue #936 項目 4 與方案 C 列（維護者 2026-12-12 裁定）；方案 B 的前例見已封存的 `test-argon2-params` 與主規格 `password-hashing`。
- 主規格 `api-schema-export` 的「操作識別名撞名時拒絕啟動與匯出」（來源 api-agent-rules A1、clarification N1）。
- `docs/development/rules/testing-agent-rules.mdx` T4、T6（測試不得替換本專案模組）。
- 無 `docs/specs/` 業務規格可追溯（技術 change，依 spec-migration D4）。
- 待決問題：見 design.md「Open Questions」。
