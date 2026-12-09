## 驗收：role-audit-device-timezone

結論：通過

驗收對象：分支 `feat/role-audit-device-timezone`，HEAD `c43e303d`（驗收前）。本次只改前端 `role-audit-log-entry-list.tsx`（時間改呼叫 `formatLocalDateTime(entry.occurredAt)`，不傳時區）與測試，沒有 API、後端、資料表變更。依 clarification D1、D2：裝置時區在前端測試以東京裝置驗證，不新增 e2e 的時間值斷言，只留東京一則。

### Scenario 結果

| Scenario                 | 對應的規格書驗收標準 | 證據                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 結果 |
| :----------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 操作紀錄列出三樣         | 06-02-S61            | `role-audit-log-sheet.test.tsx`：`[06-02-S61] lists the newest 20...` 驗 20＋5 分批、由新到舊、每筆時間 `YYYY-MM-DD HH:mm`、`操作者：`、`reviewer · dataset.export  OFF → ON`、最早一筆 `已刪除的使用者 #K7Q2ZP`；`[06-02-S61] shows the time in the device's time zone (Tokyo)` 驗東京裝置、`2026-12-08T02:30:00Z` 顯示 `2026-12-08 11:30`（舊預期為台北 `10:30`）。自跑 `TZ=UTC` 與 `TZ=Asia/Tokyo` 兩種，各 14 passed。另以真實後端在瀏覽器驗證（見畫面對照）：東京裝置比台北裝置晚一小時，格式正確、沒有時區文字 | 通過 |
| 操作紀錄空狀態           | 06-02-S62            | 單元測試 `[06-02-S62]`（同檔，含在上列 14 passed）；e2e `role-settings-acceptance.spec.ts`「四種狀態之三：S62 抽屜沒有紀錄時只顯示尚無操作紀錄」通過                                                                                                                                                                                                                                                                                                                                                                 | 通過 |
| 抽屜不影響編輯狀態       | 06-02-S63            | 單元測試 `[06-02-S63]`（同檔）；e2e 讀取失敗與抽屜的案例（`role-settings-acceptance.spec.ts` 四種狀態之二、版面 390 抽屜）通過                                                                                                                                                                                                                                                                                                                                                                                       | 通過 |
| 操作紀錄不受個資清除影響 | 06-02-S74            | 單元測試 `[06-02-S74]`；此則因時間改依裝置，測試內固定裝置為 `Asia/Taipei` 以得到穩定的預期值（`role-audit-log-sheet.test.tsx:177-182`），通過                                                                                                                                                                                                                                                                                                                                                                       | 通過 |

額外行為：沒有發現 spec 未描述的行為。

### 規格頁驗收標準覆蓋

本單直接涵蓋的規格頁為 `docs/specs/06-admin/02-role-settings.mdx`，範圍是 #995 變更的 §操作紀錄抽屜 第 9 條與 `06-02-S61`（Q38）。同頁其餘驗收標準屬 #729 已交付，本次沒有改動。沒有從其他規格頁接手的 Scenario，沒有移交給其他 issue 的驗收；`scenario-ledger.json` 沒有指向 #996 的項目，不需更新。

| 原規格頁       | 驗收標準（ID 與 Scenario 名稱）                                              | 去處   | 本次驗到哪裡、證據與移交來源                                                  |
| :------------- | :--------------------------------------------------------------------------- | :----- | :---------------------------------------------------------------------------- |
| 06-02 角色設定 | 06-02-S61 操作紀錄列出三樣（Then 的時間：瀏覽者裝置時區 `YYYY-MM-DD HH:mm`） | 已驗證 | 單元測試（UTC 與 Tokyo 兩種 TZ）加瀏覽器真實後端（Taipei／Tokyo × 1470／390） |
| 06-02 角色設定 | 06-02-S62 操作紀錄空狀態                                                     | 已驗證 | 單元測試加 e2e                                                                |
| 06-02 角色設定 | 06-02-S63 抽屜不影響編輯狀態                                                 | 已驗證 | 單元測試加 e2e（回歸）                                                        |
| 06-02 角色設定 | 06-02-S74 操作紀錄不受個資清除影響                                           | 已驗證 | 單元測試（回歸，測試固定裝置時區）                                            |
| 06-02 角色設定 | Q38 時間依裝置時區、不標偏移                                                 | 已驗證 | 畫面上無 UTC、GMT、台北時間字樣（量測 `hasTZword: false`）                    |

### Decision Table

本次不涉及授權、遮蔽或寫入；變因只有「裝置時區」與「視窗寬度」，端點與角色沒有變動（仍只有系統管理員可讀 `GET /api/v1/role-matrix-changes`）。

| 系統角色             | 動作           | 資料狀態                            | 裝置時區                | 預期                               | 驗證方式與結果                                 |
| :------------------- | :------------- | :---------------------------------- | :---------------------- | :--------------------------------- | :--------------------------------------------- |
| 系統管理員           | 開操作紀錄抽屜 | `2026-12-08T02:30:00Z`              | Asia/Tokyo              | `2026-12-08 11:30`                 | 單元測試，通過                                 |
| 系統管理員           | 同上           | 真實存檔 `2026-12-09T14:24:28.792Z` | Asia/Taipei             | `2026-12-09 22:24`                 | 瀏覽器（1470、390），通過                      |
| 系統管理員           | 同上           | 同一筆                              | Asia/Tokyo              | `2026-12-09 23:24`（晚台北一小時） | 瀏覽器（1470、390），通過                      |
| 系統管理員           | 同上           | 超過 13 個月的紀錄                  | Asia/Taipei（測試固定） | 時間、操作者、格子照舊             | 單元測試 S74，通過                             |
| 系統管理員           | 同上           | 無紀錄／讀取 500                    | 任意                    | 空狀態／錯誤訊息                   | e2e 與單元測試，通過                           |
| 非系統管理員與未登入 | 開頁           | 任意                                | 任意                    | 導回儀表板／登入，不讀紀錄         | 既有 e2e S21、S22 與受限角色案例，通過（回歸） |

### 畫面對照

來源：原型視圖 `admin/role-settings#modal-audit-log`（`pnpm prototype`，改用 `PROTOTYPE_PORT=4925`，不佔用 4331）。實作：e2e 的 Vite 開發伺服器（5924）加真實後端（8924），以腳本產生一筆真實存檔後開抽屜。量測腳本是一次性的暫時 spec（用 `boundingBox()` 與 `getComputedStyle`），依 D1 不提交、已刪除；截圖放工作階段 scratchpad：`impl-Taipei-1470.png`、`impl-Tokyo-1470.png`、`impl-Taipei-390.png`、`impl-Tokyo-390.png`、`proto-1470.png`、`proto-390.png`。

| 區塊                 | 來源                                  | 視窗寬度 | 畫面狀態           | 預期                                             | 實際                                                                                    | 證據（量測值）                                                                                                              | 結果 |
| :------------------- | :------------------------------------ | :------- | :----------------- | :----------------------------------------------- | :-------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :--- |
| 紀錄時間：位置       | `admin/role-settings#modal-audit-log` | 1470     | 抽屜開啟、一筆紀錄 | 左上，與右側徽章同列                             | 同列、在徽章左側                                                                        | 實作 time `x=1032 y=141 w=116 h=18`、badge `x=1358`；原型 time `x=1032 y=144 w=115 h=22`、badge `x=1362`。左緣 x 相同，同列 | 相符 |
| 紀錄時間：格式       | 同上                                  | 1470     | Taipei 裝置        | `YYYY-MM-DD HH:mm`、無時區字樣                   | `2026-12-09 22:24`，符合 `^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$`                              | `hasTZword: false`                                                                                                          | 相符 |
| 紀錄時間：時區       | ui-design 預期 3                      | 1470     | Tokyo 裝置，同一筆 | 比台北晚一小時                                   | `2026-12-09 23:24`（台北 `22:24`），與依 `dateTime` 屬性（UTC）以 Intl 換算的預期值相同 | `text` 等於 `expected`                                                                                                      | 相符 |
| 紀錄時間：字型       | 同上                                  | 1470     | 同上               | 等寬 12px                                        | `"JetBrains Mono", ui-monospace` 12px，不換行                                           | 原型相同                                                                                                                    | 相符 |
| 面板位置             | 同上                                  | 1470     | 同上               | 從右側滑出                                       | sheet `x=990 w=480 h=900`                                                               | 與原型 drawer 相同                                                                                                          | 相符 |
| 紀錄時間：位置       | 同上                                  | 390      | 抽屜開啟           | 從底部出現，時間在左上、與徽章同列、不重疊不截斷 | 同列、在徽章左側（time 右緣 157 < badge 278）                                           | 實作 time `x=41 y=378`、badge `x=278`；原型 time `x=41 y=381`、badge `x=282`                                                | 相符 |
| 紀錄時間：格式與時區 | 同上                                  | 390      | Taipei 與 Tokyo    | 同 1470                                          | `22:24` 與 `23:24`，無時區字樣                                                          | `hasTZword: false`                                                                                                          | 相符 |
| 面板位置             | 同上                                  | 390      | 同上               | 從底部出現                                       | sheet `x=0 y=236 w=390 h=608`（底緣 844）                                               | 與原型 drawer 相同                                                                                                          | 相符 |

兩邊的時間文字與徽章高度、徽章左緣有數 px 的差，這是共用元件既有的細微差異，本次沒動到，不屬於本次範圍；原型的示意時間是靜態文字（`2026-05-19 14:32`），只比格式與位置。沒有「已核可例外」。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                               | 結果           |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| 5 任務設定驅動     | 不適用：變更只是時間格式化，與任務類型與 `input_type`、`outputs[]` 無關（角色權限矩陣頁面）                                                                                                            | 通過（不適用） |
| 6 測試集答案不外露 | 本次沒有改任何端點與 payload。既有 e2e「受限角色：平台成員（含標記員）拿不到矩陣、看不到寫入控制項，瀏覽器收到的回應沒有答案」重跑通過；操作紀錄回應只含時間、操作者與權限格變更，沒有答案或測試集資訊 | 通過           |

### DoD

| 項目                                                                                            | 指令與結果                                                                                                                                                                           | 結果           |
| :---------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| 每個 Scenario 通過                                                                              | 見上表                                                                                                                                                                               | 通過           |
| 畫面對照每列相符                                                                                | 見上表                                                                                                                                                                               | 通過           |
| 覆蓋表每條有去處                                                                                | 見上表                                                                                                                                                                               | 通過           |
| 前端單元測試（TZ=UTC）                                                                          | `TZ=UTC pnpm --filter frontend exec vitest run src/features/admin/role-settings/role-audit-log-sheet.test.tsx`：Test Files 1 passed，Tests 14 passed；`TZ=Asia/Tokyo` 同為 14 passed | 通過           |
| 前端全部測試                                                                                    | `pnpm --filter frontend test`：155 files、2635 tests passed                                                                                                                          | 通過           |
| 前端 lint                                                                                       | `pnpm --filter frontend lint`（`--max-warnings 0`）無輸出錯誤                                                                                                                        | 通過           |
| 前端型別檢查                                                                                    | `pnpm --filter frontend typecheck`（`tsc -b`）無錯誤                                                                                                                                 | 通過           |
| 前端 build                                                                                      | `pnpm --filter frontend build`：built，僅有 chunk size 警告，非錯誤                                                                                                                  | 通過           |
| e2e 回歸                                                                                        | `cd e2e && E2E_BASE_URL=http://localhost:5924 E2E_API_URL=http://localhost:8924 pnpm exec playwright test admin/role-settings admin/role-settings-acceptance`：24 passed             | 通過           |
| `pnpm check:specs`                                                                              | `check-specs: docs OK`                                                                                                                                                               | 通過           |
| 後端 pytest、SQLite 與 PostgreSQL、Alembic upgrade／downgrade／upgrade、`openapi.json` 重新匯出 | 不適用：本次沒有動 `backend/`、資料表或 API，契約無差異（api-contract.md 寫明無 API 變更）                                                                                           | 通過（不適用） |
| `pnpm test:scripts`、文件站建置                                                                 | 不適用：本次沒有動 `scripts/` 與 `docs/`（只有 `openspec/` 與 `frontend/`）                                                                                                          | 通過（不適用） |
| 受影響文件同步                                                                                  | 檔頭與 docstring 已改為「device's time zone」；主規格 06-02 的 S61 與 Q38 已由 #995 更新；`role-settings` 的 delta 同步由 `ops` 歸檔時處理                                           | 通過           |

註：`grep -rn "Asia/Taipei" frontend/src/features/admin/role-settings` 仍有一筆結果，是測試 `role-audit-log-sheet.test.tsx:181`（S74 為取得穩定預期值而固定裝置時區），不是實作程式；實作檔已無台北常數。

### 人工驗收步驟（留作紀錄）

1. **啟動**：
   - 在 worktree 根目錄（或 `main` 合併後的根目錄）執行 `pnpm install`（需要時），然後 `cd e2e`。
   - 最簡單的做法是讓 Playwright 自己啟動服務：`E2E_BASE_URL=http://localhost:5924 E2E_API_URL=http://localhost:8924 pnpm exec playwright test admin/role-settings admin/role-settings-acceptance`。它在 Lite（SQLite，不設 `DATABASE_URL`）下自動 migrate、啟動後端（`http://localhost:8924`）與前端（`http://localhost:5924`）及 mail stub（`127.0.0.1:4319`）。
   - 手動啟動時：後端 `cd backend && uv run alembic upgrade head && uv run uvicorn app.main:create_app --factory --port 8000`，前端 `pnpm --filter frontend dev --port 5173`；用 `uv run python -m app.scripts.create_seeder` 建立系統管理員（見 `e2e/account/seeder.setup.ts`）。
2. **身分**：系統角色為系統管理員的帳號（手動時用 create_seeder 建的帳號，Email 與密碼自行指定；e2e 以 `e2e/shared/accounts.ts` 的 `createAccount({ role: "super_admin" })` 隨機產生，不寫死）。
3. **畫面**：登入後前往 `/admin/role-settings`；按「編輯」改任一格、按「儲存」（產生一筆紀錄，可再改回去）；按「操作紀錄」圖示鈕開抽屜。
4. **預期**：每筆左上顯示 `YYYY-MM-DD HH:mm`，例如 `2026-12-09 22:24`，沒有「UTC」「台北時間」「+08:00」字樣；右側是 `權限更新` 徽章；下一行是 `操作者：` 加名稱，再下一行是 `角色 · 權限鍵  OFF → ON`。
5. **換時區比對**：以 Chrome 開發者工具 Sensors 的 Location／Timezone 覆寫，或 Playwright `browser.newContext({ timezoneId: "Asia/Tokyo" })`，重新整理頁面再開抽屜。同一筆應比 `Asia/Taipei` 晚一小時（例：`22:24` 變 `23:24`）。把視窗調到 390 寬，抽屜改從底部出現，時間仍在左上、與徽章同列。
6. **失敗路徑**：用標記員或審核員（平台成員）開 `/admin/role-settings`，預期被導回儀表板，不讀到紀錄；未登入開網址則導向登入。把 `GET /api/v1/role-matrix-changes` 在 DevTools 設成 500，開抽屜，預期看到 `平台暫時沒有回應，請稍後再試。`、追蹤碼與 `重試`。
7. **收尾**：Playwright 的資料在 `e2e/test-results/`（已被忽略，每次執行會重建；若遇到 `must start with no account`，是殘留的 SQLite，刪掉 `e2e/test-results/backend/label_suite.db*` 即可）。手動啟動的後端與前端用 Ctrl+C 關閉。

### 缺陷

無。

### 觀察

- 驗收時發現：若在 spec 檔的頂層呼叫 `createAccount`，會在 `setup` 專案之前建立帳號，造成 `account/seeder.setup.ts` 的「must start with no account」失敗。這是既有 e2e 設計（帳號需在測試內延後建立），與本次無關，我的暫時 spec 已改為延後建立。
- 紀錄卡片徽章的尺寸與原型有數 px 差（實作 71×28、原型 67×23），屬於共用 `Badge` 元件的既有差異，本次沒動，不擋。

### 待處理

無。
