## 驗收：primary-button-cta

結論：通過（E-1 hover 差異列為「待維護者確認」，不擋本次）

驗收的 head 是 4eca8022，日期 2026-12-12。本 change 沒有後端、API、資料庫、常駐文件異動，後端與雙資料庫相關檢查（pytest、Alembic、openapi.json）不適用。

### Scenario 結果

| Scenario                                       | 對應的規格書驗收標準                                     | 證據                                                                                                                                                                      | 結果 |
| :--------------------------------------------- | :------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| task-list「新增任務是主要行動」                | 規格 03-01／06-01 未規定顏色，沒有對應列（delta 已說明） | `task-list-toolbar.test.tsx` 綠；瀏覽器量測 `data-variant="cta"`、`data-size="md"`                                                                                        | 通過 |
| task-list「列上編輯不是主要行動」              | 同上                                                     | `task-row.test.tsx` 綠；量測列「編輯」`default`/`xs`，淺色 `79,70,229`、深色 `165,180,252`                                                                                | 通過 |
| user-management「新增使用者使用 cta 變體」     | 同上                                                     | `user-primary-buttons.test.tsx` 綠；量測 `cta`                                                                                                                            | 通過 |
| user-management「新增表單的儲存使用 cta 變體」 | 同上                                                     | 單元測試綠；量測儲存 `cta`、取消 `ghost`（透明底，淺色字 `30,27,75`、深色字 `226,232,240`）                                                                               | 通過 |
| user-management「編輯表單的儲存使用 cta 變體」 | 同上                                                     | 單元測試綠；量測編輯表單儲存 `cta`，深色 `52,211,153`／`30,27,75`                                                                                                         | 通過 |
| user-management「送出中的儲存不可重複送出」    | 同上                                                     | 單元測試綠；瀏覽器把 POST `/api/v1/users` 延遲 4 秒，期間 `aria-busy="true"`、`aria-disabled="true"`，再用 click 事件與 Enter 重送，POST 計數仍是 1（1470 與 390 各一次） | 通過 |

### 規格頁驗收標準覆蓋

不適用。本 change 只改按鈕變體與 `design/system/components/button.md`；`docs/specs/` 03-01、06-01 的驗收標準沒有規定按鈕顏色，delta 兩份 spec 的來源註記已說明不改其 Scenario，沒有接手其他規格頁的 Scenario，沒有 `moved`／`partial` 項目。

### Decision Table

本 change 沒有權限或資料狀態的邏輯變動（顯示條件、位置、導向不變），只有變體的樣式輸入。

| 控制項             | 狀態           | 預期                                     | 驗證方式                       | 結果 |
| :----------------- | :------------- | :--------------------------------------- | :----------------------------- | :--- |
| 新增任務（連結）   | 有建立任務權限 | `cta`                                    | 單元測試加瀏覽器量測，已自動化 | 通過 |
| 新增任務           | 無權限         | 不顯示（沿用 03-01-S74）                 | 既有 e2e `task-list.spec.ts`   | 通過 |
| 列「編輯」         | 列表有列       | `default`/`xs`                           | 單元測試加量測                 | 通過 |
| 新增使用者         | 系統管理員     | `cta`                                    | 單元測試加量測                 | 通過 |
| 儲存（新增、編輯） | 閒置           | `cta`                                    | 單元測試加量測                 | 通過 |
| 儲存               | 送出中         | `aria-busy`、`aria-disabled`、不重複送出 | 單元測試加延遲請求量測         | 通過 |
| 取消               | 任何           | `ghost`，不是 `cta`                      | 單元測試加量測                 | 通過 |

### 畫面對照

來源：ui-design 的對照表；原型頁 `task-management/task-list.html`（`#newTaskBtn`）、`admin/user-management.html`（`#addUserBtn`、`#addSaveBtn`，以 `openAddModal()` 開表單）。原型以 `PROTOTYPE_PORT=4742 node scripts/serve-prototype.mjs` 提供，前端由 e2e 設定在 5741／8741 啟動。主題以 `<html data-theme>` 切換，量 `getComputedStyle`。量測用的暫時 spec 已刪除，未提交；量測原始輸出在工作階段 scratchpad 的 `1040-acc.json`。

| 區塊                   | 來源                               | 視窗寬度    | 畫面狀態   | 預期                                | 實際（前端；原型）                                                                                                                | 證據         | 結果                       |
| :--------------------- | :--------------------------------- | :---------- | :--------- | :---------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :----------- | :------------------------- |
| 新增任務               | `task-list.html:229`               | 1470 與 390 | 淺色       | 底 `#047857`、字白                  | 前端 `4,120,87`／`255,255,255`；原型相同                                                                                          | 量測腳本輸出 | 相符（靜態）               |
| 新增任務               | 同上                               | 1470 與 390 | 深色       | 底 `#34D399`、字 `#1E1B4B`          | 前端 `52,211,153`／`30,27,75`；原型相同                                                                                           | 同上         | 相符（靜態）               |
| 新增使用者             | `user-management.html:312`         | 1470 與 390 | 淺色、深色 | 同上                                | 前端與原型四組數值都與上列相同                                                                                                    | 同上         | 相符（靜態）               |
| 表單儲存（新增、編輯） | `user-management.html:514`、`:565` | 1470 與 390 | 淺色、深色 | 同上                                | 新增表單前端與原型相同；編輯表單儲存前端是 `cta`，深色 `52,211,153`                                                               | 同上         | 相符（靜態）               |
| 取消                   | 原型次要樣式                       | 1470 與 390 | 淺色、深色 | 不得為主要行動                      | `ghost`，透明底                                                                                                                   | 同上         | 相符                       |
| 列「編輯」             | ui-design                          | 1470 與 390 | 淺色、深色 | 維持靛藍 `default`/`xs`             | `79,70,229`／`165,180,252`，未變                                                                                                  | 同上         | 相符                       |
| 三顆按鈕 hover         | `button.css:17`                    | 1470 與 390 | hover      | 原型：底色不變、透明度 .9、上移 1px | 前端 `cta` hover 底色：淺色 `6,95,70`、深色 `16,185,129`，不上移（我量新增表單儲存；三顆的 hover 由實作者的量測表補足，數值一致） | 同上         | 待維護者確認 E-1，不計差異 |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                 | 結果           |
| :----------------- | :--------------------------------------------------------------------------------------- | :------------- |
| 5 任務設定驅動     | 本次只改按鈕變體樣式，沒有任務類型邏輯；`git diff main` 的原始碼只有三行 `variant="cta"` | 通過（不涉及） |
| 6 測試集答案不外露 | 沒有動任何 payload、端點或標記員可達的畫面；三顆按鈕在管理與建立任務流程                 | 通過（不涉及） |

### DoD

- 前端 `lint`（`eslint . --max-warnings 0`）：通過。
- 前端 `typecheck`（`tsc -b`）：通過。
- 前端 `test`：201 個檔案、3211 個測試全過。
- 前端 `build`：成功（只有 chunk 大於 500 kB 的既有警告）。
- e2e `task-management/task-list.spec.ts` 與 `admin/user-management.spec.ts`，`E2E_BASE_URL=http://localhost:5741 E2E_API_URL=http://localhost:8741`：34 passed。結束後 4742、5741、8741 均無監聽。
- `openspec validate primary-button-cta --strict`（用 `pnpm exec openspec`）：Change 'primary-button-cta' is valid。
- `pnpm check:specs`：`check-specs: docs OK`。
- `button.md` 抽查：新節十一列齊全且每列有一致程度；`button.css` 行 4、17、23、30、42、46、58、62、66、84、89、100、109、115、121、133、139、146、152 與 `button.tsx` 38–49、`theme.css:21`、`modal.css:80`、`:94` 都對得上所述內容；`task-list.html:229`、`user-management.html:312、:514、:565` 確實是 `btn-primary` 的按鈕。
- 後端 pytest、Alembic（SQLite、PostgreSQL）、openapi.json 重匯出：不適用，本 change 沒有後端異動，`git diff main` 沒有 `backend/` 路徑。
- `pnpm test:scripts`、文件站建置：未跑；本 change 只動 `design/system/components/button.md`，沒有動 `scripts/`。

### 人工驗收步驟（留作紀錄）

1. **啟動**：
   - 後端與前端用 e2e 設定自動起：在 worktree 根目錄執行 `E2E_BASE_URL=http://localhost:5741 E2E_API_URL=http://localhost:8741 pnpm --filter e2e exec playwright test task-management/task-list.spec.ts admin/user-management.spec.ts --project=setup --project=chromium`。前端 5741、後端 8741，資料庫是 Playwright 輸出目錄裡的 SQLite，不需要設 `DATABASE_URL`。
   - 手動看畫面：先起後端（`cd backend && uv run alembic upgrade head`，再依骨架 change 的方式啟動），再 `pnpm --filter frontend dev --port 5741`（不要用 5173）；原型用 `PROTOTYPE_PORT=4742 node scripts/serve-prototype.mjs`，網址 `http://127.0.0.1:4742/pages/...`。
2. **用什麼身分登入**：以 seed 或初始化指令建立的系統管理員（Email 加密碼，密碼來自建立時的輸入），走真實登入頁。
3. **要點開哪幾個畫面**：`/task-management/task-list`、`/admin/user-management`（點「新增使用者」，再點列上的「編輯」）。
4. **每一步預期看到什麼**：
   - 淺色主題：新增任務、新增使用者、表單儲存都是深綠底（約 `#047857`）白字；深色主題是亮綠底（約 `#34D399`）深字。
   - 列上的「編輯」仍是靛藍色小按鈕；表單的「取消」是無底色的文字按鈕。
   - 對照原型同一頁，三顆按鈕的靜態顏色一致；DevTools 的 `getComputedStyle(el).backgroundColor` 與上表相同。
   - 點「儲存」讓請求停住（DevTools Network 先設節流）：按鈕變灰，帶 `aria-busy="true"` 與 `aria-disabled="true"`，連點只送出一個 POST。
5. **刻意要試的失敗路徑**：用平台成員登入開 `/admin/user-management`，應被導離頁面，不顯示新增使用者；沒有建立任務權限的帳號在任務列表看不到「新增任務」。
6. **收尾**：停掉前端、後端與原型伺服器（5741、8741、4742）；e2e 的 SQLite 在 Playwright 輸出目錄，下次執行會被清掉。

### 缺陷

無。

### 觀察

- 尺寸差異：前端 `Button` md 高 44 px、原型約 45.19 px；390 寬時表單儲存在前端是滿版 308 px，原型約 88.56 px。本次沒有動尺寸，屬範圍外既有差異。
- `blocked-screen.tsx:61` 的「返回」沒有改（issue 夜間決議 1，沒有原型依據）。
- 送出中的儲存呈現為灰色的 `aria-disabled` 樣式，不是 cta 綠色；這是 `Button` 共用元件的行為，本次未改。

### 待維護者確認

- **E-1（cta hover）**：原型 `.btn-primary:hover` 是透明度 .9 加上移 1px、底色不變；前端 `cta` 是 `bg-cta-hover`（淺色 `6,95,70`、深色 `16,185,129`），不上移。對齊原型需改共用的 `Button`，超出 #1040 範圍。請維護者決定：維持現狀、另開 issue 對齊，或接受為核可例外。這一項不影響本次結論。

### 待處理

無。
