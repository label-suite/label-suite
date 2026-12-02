# Tasks

## 1. 個人設定通知偏好局部重試

- [x] 1.1 依 `design.md` D1–D3，先在 `frontend/src/app/profile-page.test.tsx` 補強既有整合測試。以 MSW 控制通知 GET 回應，確認先回 `503`、輸入聯絡方式、重試後暫扣回應時，原程式因表單卸載而使測試失敗。再修正 `frontend/src/features/account-profile/use-profile-data.ts` 的首次等待判斷，沿用通知區塊及其 `aria-busy`。驗證重試中只有通知區塊呈現六列骨架且草稿仍可編輯，回 `200` 恢復六列十二個開關及「儲存設定」，再次回 `503` 恢復錯誤與可操作的「重試」，兩種結果都保留草稿。另將首次通知 GET 單獨保留在等待，確認 S03 的整頁骨架維持到首次回應。以 `pnpm --filter frontend exec vitest run src/app/profile-page.test.tsx` 記錄紅燈的重現原因與修正後的綠燈，並通過既有前端 lint、型別、完整測試、建置及 API 產物無差異檢查。[@frontend-developer]

## Workflow follow-up

- 程式審查通過後，在驗收階段跑既有個人設定 E2E，並用 Playwright 暫扣通知 GET，依 `ui-design.md` 的 1470 px 與 390 px 預期對照核可圖。確認 503、局部骨架、200 及再次 503 的狀態，用量測及執行結果記入 `acceptance.md`，附可復現的人工作業步驟。
- 驗收通過後，依 OpenSpec 流程同步 `notification-preferences` 主規格並歸檔。
