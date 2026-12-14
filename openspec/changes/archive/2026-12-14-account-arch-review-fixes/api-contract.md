# API Contract

本次無 API 變更。

不論 clarification 對 system-design 八個待決問題選哪一個候選，改動都只在 `backend/app/core/db.py`、`backend/app/core/worker_db.py`、帳號列鎖、帳號 service 的建構子型別、測試支援、CI 與規則文件；router 的路徑、方法、參數、`response_model`、狀態碼與錯誤宣告都不動，依賴工廠仍以 `Annotated[SessionService, Depends(get_session_service)]` 注入。service 建構子的參數型別不出現在 OpenAPI，所以 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json` 不會改變。sd 已在本 worktree（`25b43b5f` 之上）執行 `cd backend && uv run python -m app.scripts.export_openapi`，兩個檔都沒有差異；實作完成後仍依 tasks 的最後一個 task 重新匯出確認。

本次無常駐文件異動：`docs/diagrams/architecture/error-codes.mdx` 與 `endpoint-authorization.mdx` 都不改。`account_lock_untrusted_session` 是 `RuntimeError` 的訊息、不是 API 錯誤碼，訊息與觸發條件都不變。
