# UI Design

本次無 UI 變更。

理由：本 change 只在 worker 行程內新增同步資料庫 session 入口（`app/core/` 與 `app/worker.py` 的範圍），沒有新增或修改任何頁面、路由、畫面、元件或 API 端點，前端與 `design/prototype/` 都不受影響。
