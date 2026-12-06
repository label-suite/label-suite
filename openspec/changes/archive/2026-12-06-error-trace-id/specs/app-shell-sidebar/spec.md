## MODIFIED Requirements

### Requirement: 側欄不顯示系統內部資訊

側欄與它帶到的畫面 MUST NOT 顯示後端回應的錯誤代碼、堆疊、路徑或原始內容。換頁時重查登入狀態失敗，一律當成未登入、回到登入頁，由登入頁顯示既有的使用者看得懂的說明；那次失敗帶有追蹤碼時，說明下方依 `error-trace-display` 附上追蹤碼那一行，追蹤碼不算系統內部資訊。

來源：規格 07-01 §卡控機制「系統要向使用者顯示錯誤」「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」；Scenario 07-01-S69「錯誤訊息不出現系統內部資訊」、07-01-S74「通用錯誤附上追蹤碼」；§已確認決議 Q25；clarification Q11；error-trace-id proposal 維護者裁定 D1。

#### Scenario: 錯誤訊息不出現系統內部資訊

- **WHEN** 使用者停在 `/dashboard/dashboard`，從側欄換頁時重查 `GET /api/v1/current-session` 回覆 `500` 錯誤外層，`code` 為 `INTERNAL_ERROR`、`traceId` 為 `trace-abc`
- **THEN** 網址變成 `/account/login`，錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，說明下方一行為「追蹤碼：trace-abc」與「複製」按鈕
- **AND** 畫面上任何位置都沒有 `INTERNAL_ERROR` 或 `/api/v1/current-session`
