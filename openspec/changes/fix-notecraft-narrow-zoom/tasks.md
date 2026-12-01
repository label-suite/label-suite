## 1. 共用放大檢視修補

- [ ] 1.1 以既有「後端分層」和「任務設定」圖框重現 390 px 的關閉按鈕越界。修補 `notecraftapp@1.16.1` 的放大標題列及執行身分，提交 pnpm patch、工作區設定、鎖檔與對應的 `docs-site` 快取鍵。用 `pnpm install --frozen-lockfile` 及 `pnpm exec notecraftapp build docs --rebuild` 核對標準入口與修正版指紋。在 `pnpm docs:serve` 載入兩個圖框，以 Chrome 在 390 px 與 1440 px 核對按鈕位於視窗內，實際點擊關閉及以 Escape 關閉，確認圖解回到筆記。 [@frontend-developer]
