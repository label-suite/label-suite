# API Contract

本次無 API 變更。

理由：`scenario-coverage` 只改規格頁 §驗收標準 表的格式、`scripts/` 底下的檢查腳本與它們的回歸測試、CI 設定、根目錄的 `scenario-ledger.json`，以及三層測試的標題、`describe` 與 docstring（不改斷言），見 `system-design.md` §元件清單。沒有新增、修改或移除任何 `/api/v1` 端點、operationId、request 或 response 欄位、envelope、錯誤碼、角色權限或欄位遮蔽；`backend/openapi.json` 與前端的產生型別都不變，不需要重新產生。因此沒有端點總覽，`error-codes.mdx` 與 `endpoint-authorization.mdx` 也沒有異動（本次無常駐文件異動）。

檢查器查詢接手 issue 狀態用的是 GitHub 的 REST API（經 `gh api`），那是 CI 工具對外部服務的讀取，不是本專案提供的 API，不屬於這份契約；權限設計見 `system-design.md` §接手 issue 的狀態。

測試集答案隔離：不適用，沒有任何標記員可到達的端點或回應被改動。
