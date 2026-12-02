# Design

## Context

開發與正式 Compose 都從儲存庫根目錄建置 `frontend/Dockerfile`。建置階段先複製三份工作區 manifest 和鎖檔，再執行 `pnpm install --frozen-lockfile --filter frontend...`。pnpm 即使只安裝前端，也會依工作區設定讀取已註冊的補丁。根 `.dockerignore` 的允許清單目前未包含 `patches/`，建置階段也未複製這個目錄。

`pnpm-workspace.yaml` 的衝突來自兩邊在相同位置新增獨立的頂層設定。PR 註冊 `patchedDependencies`，而 `main` 加入依賴稽核設定。

## Goals / Non-Goals

- 讓前端映像在凍結安裝時能從原相對路徑讀取補丁。
- 維持兩套 Compose 的共用 Dockerfile、既有服務設定與靜態執行映像。
- 此續作的畫面驗收依原變更的共用放大檢視要求。元件、專案依賴版本與業務規格沿用原交付。

## Decisions

1. 從最新 `main` 正常合併至 PR 分支，保留 `pnpm-workspace.yaml` 的 `patchedDependencies` 與 `auditConfig`。保留原補丁內容、鎖檔記錄的補丁路徑與雜湊、原有 OpenSpec 規格與歸檔，以及 `main` 的 CI 稽核設定與 PR 的文件站快取鍵。
2. 在根 `.dockerignore` 將 `patches/` 納入建置輸入，保留既有的預設排除與敏感檔案排除規則。在 `frontend/Dockerfile` 的 builder 將該目錄複製到 `/src/patches/`，位置在凍結安裝之前。整個工作區的補丁目錄與 manifest 同屬凍結安裝輸入，換版時可由鎖檔決定補丁名稱。直接放寬根建置目錄或分流成兩套 Compose 補丁設定會擴大維護範圍。
3. 直接以獨立標籤建置完整前端映像，驗證多階段建置成功。核對兩個 Compose 檔解析後的 frontend 都使用同一根目錄與 Dockerfile，並以 PR 的 Compose CI 確認開發和正式層的實際驗證。以凍結安裝和 Git 比對鎖檔及工作區設定，確認這些驗證未改寫鎖定資料。
4. 從本工作樹建立獨立 NoteCraft 預覽，依原變更驗證補丁的建置識別。以 390 px 與 1440 px 實際開啟技術架構的「後端分層」、「任務設定」圖，以及 ER 外掛圖框，核對關閉、Escape、匯出按鈕位置與點擊就緒狀態。

## Risks / Trade-offs

- 複製補丁會使補丁更新時重新執行安裝層，這是凍結安裝需要重新取用的輸入。
- 本機 Docker 建置使用專屬標籤，既有 Compose 映像標籤可繼續使用。文件站使用本工作樹的獨立預覽與可用埠。
- 若日後移除工作區最後一份補丁，移除工作區註冊時也需同步檢查 Docker 的目錄輸入。
