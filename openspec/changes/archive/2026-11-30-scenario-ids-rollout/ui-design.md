# UI Design

本次無 UI 變更。

理由：本 change 只改規格頁 §驗收標準 表格的 ID 欄、測試標題與 docstring 的 `[NN-NN-Snn]` 前綴、涵蓋 ledger，以及只報告、不擋 CI 的對照檢查器，沒有新增或修改任何產品畫面、路由、文案、元件或 design token，也沒有動到 `frontend-routes.mdx` 與前端骨架。Playwright 與其他測試的標題會多一個 `[NN-NN-Snn]` 前綴，但那是測試程式的格式，使用者看不到，也不改任何斷言；`system-analysis.md` 同樣確認本 change 沒有產品行為與畫面。因此沒有 prototype 對照、元件樹、資料來源、四種畫面狀態或 a11y 項目需要規劃，也沒有 operationId 要對齊。標記員能到達的畫面不受影響，不涉及測試集答案外露。
