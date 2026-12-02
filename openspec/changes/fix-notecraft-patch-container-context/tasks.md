# Tasks

## 1. 合併與前端映像建置

- [x] 1.1 將最新 `main` 合併至 `fix/notecraft-narrow-zoom`，核對合併基準為 HEAD 的祖先、`pnpm-workspace.yaml` 同時保有 `auditConfig` 和 `patchedDependencies`，並確認原補丁、其鎖檔雜湊、原 OpenSpec 規格與歸檔、文件站快取鍵和 main 的稽核設定均保留。 [@frontend-developer]
- [x] 1.2 在 `.dockerignore` 納入 `patches/`，在 `frontend/Dockerfile` 的 builder 凍結安裝前複製補丁目錄。以 `docker build --progress=plain -t label-suite-870-frontend-check -f frontend/Dockerfile .` 驗證完整映像建置，並解析開發與正式 Compose 的 frontend 建置來源。以 `pnpm install --frozen-lockfile` 驗證工作區安裝，核對鎖檔和工作區設定比對無異動。 [@frontend-developer]

## 2. 文件站整合驗收

- [x] 2.1 建置及啟動本工作樹的獨立 NoteCraft 預覽，確認修補版建置識別。用 Chromium 在 390 px 與 1440 px 分別開啟技術架構的「後端分層」、「任務設定」圖框及 ER 外掛圖框，核對關閉與匯出按鈕完整位於視窗內且可點擊，實際點擊關閉及按 Escape 均回到原頁。核對桌面來源檔名和操作提示，執行 OpenSpec 嚴格驗證、規格、格式及差異檢查。 [@frontend-developer]

## Workflow follow-up

- 獨立審查通過後將實際建置與瀏覽器驗收記入 `acceptance.md`，完成 OpenSpec 歸檔。
- 於原 PR #873 驗證開發與正式 Compose CI 和其餘適用檢查，通過後以合併提交結案 #870。
