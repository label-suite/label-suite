## 驗收：organize-frontend-feature-layout

結論：通過。基準為 `3ae704d1bc1d7b89a436f1cff51d126429e13dec`，驗收提交為 `37188b426a8a83b1915ec9d81b987b2b73e194fe`。完整 Vitest、Playwright、正式建置及移位前後的逐檔比對通過。合併檢查使用 [PR #893 的 GitHub CI](https://github.com/label-suite/label-suite/pull/893/checks)。

### Scenario 結果

| 技術驗收情境             | 證據                                                                                                                                                       | 結果 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 測試案例保留             | 基準及驗收版本各有 123 支測試檔與 1,786 個執行期展開案例。將搬移後的路徑還原再比較完整名稱的多重集合，逐筆相同                                             | 通過 |
| Scenario 追溯保留        | 前端 188 筆標記依 key、測試層與還原後的路徑比對，逐筆相同，格式錯誤 0。全專案 `--check-input` 退出 0                                                       | 通過 |
| 公開入口及路由行為保留   | 五個根入口的值與型別公開名稱逐項相同。77 個 TypeScript 實作和測試只需還原 113 個模組字串並統一格式即可與基準逐檔相同。正式建置與 #886 建置產物逐位元組相同 | 通過 |
| 通知重試保留 #886 的驗收 | 原整頁整合測試與搬移後的通知測試共 39/39。首次等待維持五張整頁骨架，重試中只有通知卡片顯示六列佔位，重試回 200 或 503 時均保留其他表單草稿                 | 通過 |
| 受影響的全端驗證         | 完整 Playwright 246/246，包含 account 117、app-shell 98、dashboard 19、system-health 11 與 setup 1。原個人設定旅程全數通過                                 | 通過 |

### 規格頁驗收標準覆蓋

此次為技術搬移，無新增或修改的產品驗收標準。既有個人設定 01-04-S03 首次載入、S50 六列事件、S53 入口限制及 #886 局部重試，由現有整頁與通知區塊整合測試重新執行。S59 的送出失敗與草稿保留由原有測試涵蓋。

### Decision Table

| 條件                                                    | 預期                                                                     | 驗收證據                                                                                                                                 |
| ------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 查看 account-profile、auth、app-shell、dashboard 的目錄 | 流程各自帶測試、helper 和資源，跨流程檔案留在原層                        | 70 個檔案依映射存在於九個流程子目錄。保留整頁資料 hook、整頁測試及跨流程的側欄路由宣告，`workspace-tabs/` 與 `system-health/` 逐檔相同   |
| 頁面沿用功能根入口                                      | 執行期匯出與公開型別同基準，相依方向符合 F1                              | 五組值／型別數分別為 account-profile 7／7、auth 22／2、app-shell 56／45、dashboard 6／6、system-health 1／0，型別與 lint 均通過          |
| 登入流程載入 Google 標誌                                | 搬移後仍由同一個呼叫端取用，資源未變                                     | 與基準 740 bytes 完全相同，正式建置仍產生相同位元組，登入 Playwright 旅程均通過                                                          |
| 使用者開個人設定且首輪通知未回應                        | 等通知首次回應，當前頁面只出現五張整頁骨架                               | `src/app/profile-page.test.tsx` 的首次獨立等待測試通過                                                                                   |
| 通知首次回 503，編輯聯絡方式後重試                      | 暫扣重試回應期間僅通知卡片進入忙碌；仍可編輯聯絡方式；兩種回應均保留草稿 | 兩條受控回應整合測試均通過。200 恢復六列十二開關，503 恢復通知區塊內的重試                                                               |
| 讀取路由架構文件或互動圖                                | 現行路徑能定位對應程式及測試                                             | 架構文件已涵蓋九個新落點，登入和註冊的四個互動圖路徑對到已提交檔案。逐檔舊路徑掃描只命中 Scenario 檢查器的合成輸入，歷史歸檔保留當時位置 |

### 畫面對照

本次無 UI 變更。前端 production `dist/` 與已驗收的 #886 建置目錄逐位元組相同。

### API、文件和必驗規則

- `pnpm --filter frontend api:generate` 後，產生目錄無追蹤或未追蹤差異。以 Git 比較後端、頁面、API 產物、E2E、業務規格及原型的提交內容，均與基準相同。
- 以 Git rename 與逐檔映射確認實際移動的測試及靜態資源。設計系統「程式實作」原有入口仍可定位，`AuthCard`、`AuthLayout`、`StatePanel` 仍在原位。
- Hard Rule 5、6 依變更範圍驗證。這次沒有新增任務類型、畫面、查詢或資料欄位，產品建置整體相同，現有登入、守門及帳號資料測試維持執行。

### DoD

工具為 Node 26.13.1、pnpm 10.18.3、Vitest 5.1.2、Playwright 1.65.1、Vite 8.3.8。以下測試與驗收提交的程式及文件內容相同。

| 指令或證據                                                                                                                                                                | 實際執行結果                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `pnpm --filter frontend exec vitest list --no-static-parse --maxWorkers=2 --json <輸出>`                                                                                  | 基準、候選各 123 個檔案，1,786 個完整 case 名稱與還原路徑逐一吻合，退出 0 |
| `node scripts/check-scenario-coverage.mjs --check-input` 及 `scanTestTags`                                                                                                | 188 筆前端標記，搬移後逐項相同，兩個版本均為 0 格式錯誤，退出 0           |
| `pnpm --filter frontend lint`、`typecheck`、`build`                                                                                                                       | 都退出 0。正式建置解析 2,540 個模組，與 #886 建置輸出比對無差異           |
| `pnpm --filter frontend test --maxWorkers=2`                                                                                                                              | 123 支測試檔、1,786 個案例全數通過，無略過，退出 0                        |
| `pnpm --filter frontend exec vitest run --maxWorkers=2 src/app/profile-page.test.tsx src/features/account-profile/notification-preferences/notification-section.test.tsx` | 驗收在同一提交獨立重跑，2 支檔案、39 個案例通過，無略過，退出 0           |
| `pnpm --filter frontend api:generate` 後以 `git diff` 與 `git status` 檢查                                                                                                | API 產生檔無差異，退出 0                                                  |
| `pnpm --filter e2e test --workers=3 --retries=0`                                                                                                                          | 246/246，含全部受影響與既有開發頁旅程，無略過或重跑，退出 0               |
| `pnpm --filter e2e test:static`                                                                                                                                           | 10 組、29 案例全部通過，退出 0                                            |
| `node scripts/check-specs.mjs docs --base 3ae704d1`、`node scripts/check-citations.mjs --strict docs`、`pnpm exec notecraftapp build docs --rebuild`                      | 全數退出 0。嚴格引用檢查 0 錯誤與 0 WARN，文件站建置 85 頁                |
| `pnpm test:scripts`                                                                                                                                                       | 驗收在同一提交獨立執行，50 組、837 案例全數通過，無略過，退出 0           |

### 人工驗收步驟（留作紀錄）

1. 用兩個獨立 checkout 開啟基準及驗收提交，各執行 `pnpm install --frozen-lockfile`。從驗收 checkout 用 `git diff --name-status -M 3ae704d1 37188b42 -- frontend/src/features` 找出 70 個舊、新路徑對。逐項確認舊路徑已退場，對應的新檔及流程測試在同一目錄。
2. 在兩個 checkout 各執行 `pnpm --filter frontend exec vitest list --no-static-parse --maxWorkers=2 --json <暫存輸出>`。將 `file` 轉成相對 repository 的路徑，再把新路徑按映射還原。比較 `(file, name)` 的排序多重集合，兩側應為 123 檔、1,786 案例。另在兩個 checkout 執行下式，依映射比較前端標記的 `key`、`location`、`file`，格式錯誤應為 0。
   ```sh
   node --input-type=module -e 'import { scanTestTags } from "./scripts/check-scenario-coverage.mjs"; console.log(JSON.stringify(scanTestTags(process.cwd())))'
   ```
3. 逐一開啟五個 feature 根 `index.ts`。依出現於模組外的名稱比對值與型別匯出，含 `as` 的公開別名，確認只有少數來源路徑調整。以同一工具與環境在兩個 checkout 跑 `pnpm --filter frontend build`，以 `diff -rq <基準 checkout>/frontend/dist frontend/dist` 比較。建置目錄應全部相同。可用 `cmp` 單獨確認原 `auth/google-g.svg` 與搬移後的 `auth/login/google-g.svg`。
4. 依 DoD 執行 `pnpm --filter frontend test --maxWorkers=2` 與兩支個人設定測試。個人設定測試會暫扣通知 GET，亦會暫扣重試回應。首輪應顯示五張整頁骨架。重試時應只顯示通知卡片的六列骨架，兩種回應後其他欄位仍保留先前草稿。
5. 使用本機測試設定跑 `(cd backend && uv sync --locked)`、`pnpm --filter e2e exec playwright install chromium`，再跑 `pnpm --filter e2e test --workers=3 --retries=0`。由既有 Playwright 設定啟動 SQLite、後端、前端及 mail stub，可明確設定 `E2E_BASE_URL=http://localhost:55173` 與 `E2E_API_URL=http://localhost:58000`。測試用專案既有 Seeder 和合成帳號登入，涵蓋登入、個人設定、信件驗證、側欄、工作頁籤、儀表板與開發頁。執行完由 Playwright 關閉測試服務。
6. 以 `pnpm --filter frontend api:generate` 及 Git 差異／狀態確認 API 產物。用 Git 舊路徑清單掃描 `docs/`、`design/`、`.notecraft/`、`.claude/` 及程式；現行文件應指向已提交的新檔。執行 DoD 所列文件檢查，並核對互動圖的登入、註冊各兩個連結。

### 缺陷

無。

### 觀察

- 原 `profile-page.test.tsx` 已存在把首次讀取錯誤標為 01-04-S59 的案例。逐筆比對保持原標記，這項既有問題另記於 [#892](https://github.com/label-suite/label-suite/issues/892)。S59 的表單送出失敗仍有現有正確標記的測試。
- 正式建置的 bundle 大小提示與嚴格文件引用檢查的 19 筆 Logic Flow NOTE 均為既有結果。

### 待處理

無。本次沒有驗收項目移交。
