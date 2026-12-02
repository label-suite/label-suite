## 驗收結果

本機驗收通過。瀏覽器以候選合併提交 `9c86a049` 的工作樹獨立建置。OpenSpec Apply 3/3，嚴格驗證、規格檢查與差異檢查通過。

### 凍結安裝與前端映像

| 項目             | 證據                                                                                                                                                                                                                                           |
| :--------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 合併及工作區設定 | `b0af9c2a` 為候選合併的祖先。`auditConfig` 和 `patchedDependencies` 同時存在。`pnpm install --frozen-lockfile` 通過，補丁、鎖檔與工作區設定的 Git 差異為空。                                                                                   |
| 前端映像         | 用獨立標籤建置完整多階段映像，日誌依序顯示 `COPY patches ./patches`、`pnpm install --frozen-lockfile --filter frontend...`、Vite 建置及 Nginx 階段匯出。映像 ID 為 `sha256:e1178b26e613614e99d5821ad9e3b52140aae2a7fe4d7dd8e63e9acd4e62aa75`。 |
| Compose 設定     | Lite 與正式設定均解析出同一個前端建置來源，context 為工作樹根目錄，Dockerfile 為 `frontend/Dockerfile`。                                                                                                                                       |

### 瀏覽器

`pnpm exec notecraftapp build docs --rebuild` 建置 85 頁。隔離快取的 `meta.json` 指向候選工作樹，實際建置指紋為 `notecraftapp@1.16.1+label-suite.870`。

| Chromium 視窗 | 圖框                           | 關閉按鈕水平範圍 | 匯出 PNG 按鈕水平範圍 | 點擊關閉及 Escape                                                    |
| :------------ | :----------------------------- | :--------------- | :-------------------- | :------------------------------------------------------------------- |
| 390 × 970     | 後端分層、任務設定、內嵌 ER 圖 | 342–378 px       | 221.125–334 px        | 三個圖框各以滑鼠實際點擊關閉，再重新開啟並按 Escape，均回到原筆記。  |
| 1440 × 970    | 後端分層、任務設定、內嵌 ER 圖 | 1384–1420 px     | 1263.125–1376 px      | 三個圖框均通過兩種關閉方式，桌面標題列保留檔名、拖曳及滾輪縮放提示。 |

兩種寬度的匯出 PNG 按鈕均通過 Playwright 點擊就緒檢查，六組操作皆無頁面 JavaScript 例外。獨立 ER 與 OpenAPI 頁均回傳 HTTP 200。

### 人工驗收步驟

1. 在工作樹根目錄執行 `pnpm install --frozen-lockfile`，再執行 `docker build --progress=plain -t label-suite-870-frontend-check -f frontend/Dockerfile .`。核對補丁目錄在凍結安裝前複製，且完整前端映像建置成功。
2. 解析兩套 Compose，核對前端建置的 context 與 Dockerfile 一致。以下使用範例環境與一次性正式層設定。

   ```sh
   docker compose --env-file .env.example -f docker-compose.yml config --format json \
     | jq '.services.frontend.build | {context, dockerfile}'
   AUTH_SECRET="$(openssl rand -hex 32)" POSTGRES_PASSWORD="$(openssl rand -hex 16)" \
     docker compose --env-file .env.example -f docker-compose.prod.yml config --format json \
     | jq '.services.frontend.build | {context, dockerfile}'
   ```

3. 執行 `pnpm exec notecraftapp build docs --rebuild`，再執行 `pnpm exec notecraftapp serve docs --host 127.0.0.1 --port 4870 --no-open --no-watch`。用 Chromium 直接開啟[技術架構](http://127.0.0.1:4870/notes/development/architecture)及[候選資料表字典](http://127.0.0.1:4870/notes/diagrams/architecture/data-table-dictionary)。
4. 分別在 390 × 970 與 1440 × 970 開啟「後端分層」、「任務設定」及字典內嵌 ER 圖。確認兩個操作鈕都在視窗內。各點擊一次「關閉」，再開啟並按 Escape，均應回到原筆記。桌面重查來源檔名及操作提示，最後開啟[獨立 ER 圖](http://127.0.0.1:4870/view/diagrams/architecture/database-schema.er)及 [OpenAPI](http://127.0.0.1:4870/view/diagrams/architecture/api.openapi)，再以 `Ctrl+C` 關閉 4870 預覽。

### 合併門檻

開發與正式層的 Compose 容器啟動和整合驗證由 [PR #873](https://github.com/label-suite/label-suite/pull/873) 的 CI 執行。驗收紀錄寫入時，候選版本仍待該流程及其餘適用檢查通過。
