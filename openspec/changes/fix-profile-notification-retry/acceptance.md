## 驗收：fix-profile-notification-retry

結論：通過。驗收產品版本為 `a59eb6e562a7d587e88992508dac8d87e566d44c`。Chromium 以 production build、隔離 SQLite 與真實登入驗證四組視窗及回應。合併檢查使用 [PR #890 的 GitHub CI](https://github.com/label-suite/label-suite/pull/890/checks)。

### Scenario 結果

| Scenario                               | 對應的規格書驗收標準               | 證據                                                                                         | 結果 |
| -------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------- | ---- |
| 通知偏好讀取失敗後重試保留其他表單草稿 | #886 核可範圍，沿用 01-04-S03、S50 | Chromium 以兩種寬度驗證 503 → 暫扣重試 → 200／503，`profile-page.test.tsx` 另以 MSW 控制回應 | 通過 |
| 通知設定不提供另一頁的入口             | 01-04-S53                          | Chromium 在首次 503、重試中與兩種重試結果都查無連結，成功狀態只提供「儲存設定」              | 通過 |

### 規格頁驗收標準覆蓋

範圍為 01-04 的首次等待、通知讀取與重試。S59 的送出失敗由既有測試驗證。

| 規格頁 | 驗收標準                       | 去處   | 驗證證據                                                                                                                                                  |
| ------ | ------------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01-04  | S03 資料載入中顯示骨架         | 已驗證 | 個人資料與部署選項都已回 200，首筆通知 GET 暫扣時仍有五張整頁骨架，沒有空白的聯絡方式欄位                                                                 |
| 01-04  | S50 通知設定顯示六個事件       | 已驗證 | 真實 200 的六筆事件依序顯示，每一列都有事件名稱、觸發說明和兩個可操作開關，狀態與回應布林值一致                                                           |
| 01-04  | S53 通知設定不提供另一頁的入口 | 已驗證 | 四種通知狀態均無區塊內連結，成功後只有原儲存按鈕                                                                                                          |
| 01-04  | S59 送出後平台沒有回應         | 已驗證 | 完整 Vitest 中 `profile-info-section.test.tsx`、`password-section.test.tsx`、`notification-section.test.tsx` 的既有送出失敗案例通過，核對重試說明與原草稿 |

### Decision Table

| 系統角色             | 任務身分 | 動作與條件                                     | 預期與實際結果                                       | 證據                                      |
| -------------------- | -------- | ---------------------------------------------- | ---------------------------------------------------- | ----------------------------------------- |
| 平台成員、系統管理員 | 不檢查   | 首次讀取，兩筆其他資料已回應，通知仍待回應     | 整頁五張骨架                                         | Chromium 自動，兩種寬度                   |
| 平台成員、系統管理員 | 不檢查   | 首次通知 GET 回 503，填聯絡方式後用 Enter 重試 | 其他表單可編輯，通知卡片六張骨架，還能修改聯絡方式   | Chromium 自動，兩種寬度                   |
| 平台成員             | 不檢查   | 重試回真實 200                                 | 六列事件恢復，保留更新後的草稿和聯絡方式欄位焦點     | Chromium 自動，兩種寬度                   |
| 系統管理員           | 不檢查   | 重試再回 503                                   | 原通知錯誤與可用重試按鈕恢復，保留更新後的草稿與焦點 | Chromium 自動，兩種寬度                   |
| 未登入               | 不檢查   | 直接開啟個人設定或讀取通知偏好                 | 既有頁面導向登入，直接 GET 回 401、`data: null`      | 既有 Playwright S02 與 Chromium 真實 HTTP |

### API 驗收

真實登入 `POST /api/v1/sessions` 回 201。兩個登入 cookie 具有 `HttpOnly`，前端的 `document.cookie` 讀不到，兩種瀏覽器儲存區也沒有 access 或 refresh token。每組通知情境發出兩筆帶登入 cookie 的 `GET /api/v1/notification-preferences`，沒有查詢參數，重試不加發其他設定請求。模擬失敗以瀏覽器攔截該通知 GET，成功路徑由後端回 200，回應的 `data` 只包含 `events`，各筆只列出 `eventKey`、`inAppEnabled` 和 `emailEnabled`。完成後再讀取個人資料，確認後端儲存的聯絡方式與首次相同。四組均無 JavaScript 錯誤或非預期失敗請求。

### 畫面對照

與核可的 `issue-886-notification-retry.html` 及原型 `account/profile#state-default` 同時在 Chromium 開啟。像素值以 `boundingBox()` 與 DOM 實測，核可圖桌面並列兩個階段，產品內仍是全寬卡片。

| 區塊     | 視窗    | 狀態                     | 預期                                         | 實測及證據                                                                                                                                                                                          | 結果 |
| -------- | ------- | ------------------------ | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 通知設定 | 1470 px | 503 與再次 503           | 錯誤與重試靠左，按鈕在錯誤下方               | 核可圖與實作各距卡片左側 33 px，垂直相隔 8 px。見 `app-1470-503-initial.png`、`app-1470-503-final.png`                                                                                              | 相符 |
| 通知設定 | 1470 px | 重試中                   | 標題及說明仍在，六列單欄，隱藏錯誤與控制項   | 六列寬度均為內容寬 1116 px，每列高 48 px，`aria-busy="true"`，骨架 `aria-hidden="true"`。核可圖也各為六列、48 px 高，填滿內容寬 434 px。見 `app-1470-200-pending.png`、`reference-1470-pending.png` | 相符 |
| 通知設定 | 1470 px | 200                      | 在同一卡片恢復矩陣與儲存                     | 原型與實作都為六列 12 開關，實作顯示六筆觸發說明。見 `app-1470-200-final.png`、`prototype-1470-success.png`                                                                                         | 相符 |
| 個人資料 | 1470 px | 初次 503、重試中及回應後 | 仍在通知卡片上方，同一輸入欄可編輯並保留草稿 | 區塊寬 1182 px，欄位寬 1116 px，前後相同。更新草稿後焦點保留，頁面、主區與通知區的水平溢出均為 0 px                                                                                                 | 相符 |
| 通知設定 | 390 px  | 503 與再次 503           | 錯誤在標題下方，按鈕接續，均在卡片內         | 兩者距卡片左側 17 px，垂直相隔 8 px，符合核可圖。見 `app-390-503-initial.png`、`app-390-503-final.png`                                                                                              | 相符 |
| 通知設定 | 390 px  | 重試中                   | 單欄六列填滿區塊，暫時隱藏錯誤與控制項       | 卡片 358 px，內容與各骨架寬 324 px，單列高 48 px，與核可圖相同。見 `app-390-200-pending.png`、`reference-390-pending.png`                                                                           | 相符 |
| 通知設定 | 390 px  | 200                      | 在同一卡片恢復六列開關                       | 原型與實作皆為六列 12 開關，實作顯示六筆觸發說明。見 `app-390-200-final.png`、`prototype-390-success.png`                                                                                           | 相符 |
| 個人資料 | 390 px  | 初次 503、重試中及回應後 | 維持單欄，捲到欄位仍能操作，草稿保留         | 區塊 358 px，欄位 324 px，前後相同。重試中捲到欄位編輯，回應後焦點保留，各處水平溢出 0 px                                                                                                           | 相符 |

### Hard Rule 必驗項

| 規則               | 怎麼驗                                                                                                                    | 結果 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- | ---- |
| 5 任務設定驅動     | 通知矩陣六筆事件以真實 GET 回應的順序與值逐列對照。修正範圍只有個人設定的讀取時機                                         | 通過 |
| 6 測試集答案不外露 | 用平台成員實測這次路徑的真實通知 GET，看完六筆事件及布林欄位。個人資料 GET 與帳號測試使用合成資料，未登入的錯誤回應無資料 | 通過 |

### DoD

驗收於 OpenSpec 實作提交 `a59eb6e5`，工具為 Node 26.13.1、pnpm 10.18.3、Vitest 5.1.2、Playwright 1.65.1、Python 3.12、pytest 9.2.0。後端測試及 OpenAPI 的來源與該提交一致。

| 指令或證據                                                                                  | 範圍與結果                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter frontend exec vitest run src/app/profile-page.test.tsx`                      | 原載入判定有兩條重試案例失敗，修正後 26/26 通過，退出 0                                                                                                                                       |
| `pnpm --filter frontend test --maxWorkers=2`                                                | 123 個檔案、1786/1786 案例通過，退出 0                                                                                                                                                        |
| `pnpm --filter frontend lint`、`typecheck`、`build`、`api:generate`                         | 均退出 0，前端產生檔沒有差異。production preview 與後端啟動後完成瀏覽器驗收                                                                                                                   |
| `uv run pytest -m 'not redis' -q`（SQLite）                                                 | 2543 通過，7 個 PostgreSQL 專用預期略過，12 個 Redis 案例另選，退出 0                                                                                                                         |
| `TEST_DATABASE_URL=<隔離 PostgreSQL 16> uv run pytest -m 'not redis' -q`                    | 2550 通過、0 略過，12 個 Redis 案例另選，退出 0                                                                                                                                               |
| `TEST_REDIS_URL=<隔離 Redis 7> uv run pytest -m redis -q`                                   | 12 通過，2550 個非 Redis 案例未選，退出 0                                                                                                                                                     |
| `tests/integration/test_migrations.py::test_migrations_upgrade_downgrade_and_upgrade_again` | SQLite、PostgreSQL 均涵蓋於完整套件，PostgreSQL 另次隔離執行 1 通過，退出 0                                                                                                                   |
| `uv run python -m app.scripts.export_openapi --output <暫存檔>`                             | 與後端及文件站的 OpenAPI 逐位元組相同，SHA-256 為 `2ed2dc8acef9a7a2d4aff4ea34e3a07aaa1f97a5228ec2efb59ac12af57e5810`，退出 0                                                                  |
| `pnpm --filter e2e test:static`                                                             | 29/29 通過，退出 0                                                                                                                                                                            |
| `pnpm --filter e2e test --workers=3 --retries=0`                                            | 245/246 通過，含個人設定 7/7。S132 逾時，該次退出 1。其後同版本以 `pnpm --filter e2e test account/email-change.spec.ts -g 'S132' --workers=1 --retries=0` 獨立重跑，含 setup 2/2 通過，退出 0 |
| Playwright production preview，以下步驟重跑                                                 | 1470 與 390 px 各跑成功和再失敗，共 4/4，另驗未登入真實 GET 401，退出 0                                                                                                                       |

### 人工驗收步驟（留作紀錄）

1. 從 repository 根目錄執行 `pnpm install --frozen-lockfile`、`pnpm --filter e2e exec playwright install chromium`、`(cd backend && uv sync --locked)`。使用新建暫存目錄中的 SQLite，保留下面的 `SQLITE_PATH` 給後端與測試帳號建立指令使用。
   ```sh
   export SQLITE_PATH="$(mktemp -d)/profile-acceptance.sqlite3"
   unset DATABASE_URL
   export CORS_ALLOWED_ORIGINS=http://localhost:55173
   export CELERY_TASK_ALWAYS_EAGER=true
   export REDIS_URL=redis://127.0.0.1:1
   export GOOGLE_CLIENT_ID=local-placeholder GOOGLE_CLIENT_SECRET=local-placeholder
   export GOOGLE_REDIRECT_URI=http://localhost:55173/account/google/callback
   (cd backend && uv run alembic upgrade head)
   (cd backend && uv run uvicorn app.main:create_app --factory --host localhost --port 58000) &
   export VITE_API_BASE_URL=http://localhost:58000
   pnpm --filter frontend build
   pnpm --filter frontend exec vite preview --host localhost --port 55173 --strictPort &
   PROTOTYPE_PORT=44331 pnpm prototype &
   ```
2. 建立獨立合成帳號。以本機測試的 Email 和新產生的強密碼設定 `TEST_PROFILE_EMAIL`、`TEST_PROFILE_PASSWORD`，將密碼由 stdin 傳入。先用角色 `user` 跑成功分支，另外用新 Email 建立角色 `super_admin` 跑再失敗分支。
   ```sh
   printf '%s\n' "$TEST_PROFILE_PASSWORD" |
     (cd backend && PYTHONPATH="$PWD" uv run python ../e2e/shared/account_db.py add \
       --email "$TEST_PROFILE_EMAIL" --name '通知重試驗收' --role "$TEST_PROFILE_ROLE")
   ```
3. 在 `e2e/` 下以 `node --input-type=module < /tmp/profile-retry-acceptance.mjs` 執行下列 Playwright 片段。令 `TEST_PROFILE_WIDTH` 依序為 `1470`、`390`，每個寬度令 `TEST_PROFILE_RETRY_STATUS` 各跑 `200` 和 `503`；每次開新瀏覽器 context 並走登入頁。
   ```js
   import { chromium, expect } from "@playwright/test";

   const origin = "http://localhost:55173";
   const api = "http://localhost:58000";
   const endpoint = "/api/v1/notification-preferences";
   const retrySucceeds = process.env.TEST_PROFILE_RETRY_STATUS === "200";
   const browser = await chromium.launch();
   try {
     const page = await browser.newPage({
       baseURL: origin,
       locale: "zh-TW",
       viewport: { width: Number(process.env.TEST_PROFILE_WIDTH), height: 960 },
     });
     await page.goto("/account/login");
     await page.getByLabel("電子郵件").fill(process.env.TEST_PROFILE_EMAIL);
     await page.getByLabel("密碼", { exact: true }).fill(process.env.TEST_PROFILE_PASSWORD);
     await page.getByRole("button", { name: "登入", exact: true }).click();
     await expect(page).toHaveURL(/\/dashboard\/dashboard$/);
     const first = Promise.withResolvers();
     const retry = Promise.withResolvers();
     let requests = 0;
     await page.route(api + endpoint, async (route) => {
       if (route.request().method() !== "GET") return route.continue();
       requests += 1;
       await (requests === 1 ? first.promise : retry.promise);
       if (requests === 2 && retrySucceeds) return route.continue();
       await route.fulfill({
         status: 503,
         headers: {
           "access-control-allow-origin": origin,
           "access-control-allow-credentials": "true",
         },
         json: {
           success: false,
           code: "DATABASE_UNAVAILABLE",
           message: "Expected test response",
           data: null,
           timestamp: new Date().toISOString(),
           traceId: "4d5e6f7a-8b9c-4d0e-1f2a-3b4c5d6e7f80",
           errors: null,
         },
       });
     });
     const read = (path) => page.waitForResponse(api + path);
     await Promise.all([
       read("/api/v1/current-profile"),
       read("/api/v1/auth-options"),
       page.goto("/account/profile"),
     ]);
     await expect(page.getByTestId("profile-skeleton-card")).toHaveCount(5);
     first.resolve();
     const notifications = page.getByRole("region", { name: "通知設定", exact: true });
     const contact = page.getByRole("textbox", { name: "聯絡方式", exact: true });
     const button = notifications.getByRole("button", { name: "重試", exact: true });
     await expect(notifications.getByRole("alert")).toContainText("平台暫時沒有回應");
     await contact.fill("LINE：demo-contact");
     await button.press("Enter");
     const busy = notifications.locator('[aria-busy="true"]');
     const rows = busy.locator('[data-slot="skeleton"][aria-hidden="true"]');
     await expect(rows).toHaveCount(6);
     await expect(page.getByTestId("profile-skeleton")).toHaveCount(0);
     await expect(notifications.getByRole("button")).toHaveCount(0);
     await expect(notifications.getByRole("switch")).toHaveCount(0);
     console.log(
       await notifications.boundingBox(),
       await busy.boundingBox(),
       await rows.first().boundingBox(),
     );
     await expect(contact).toHaveValue("LINE：demo-contact");
     await contact.fill("LINE：demo-contact（修改中）");
     retry.resolve();
     if (retrySucceeds) {
       await expect(notifications.getByRole("rowheader")).toHaveCount(6);
       await expect(notifications.getByRole("switch")).toHaveCount(12);
     } else {
       await expect(button).toBeEnabled();
     }
     await expect(notifications.getByRole("link")).toHaveCount(0);
     await expect(contact).toHaveValue("LINE：demo-contact（修改中）");
     await expect(contact).toBeFocused();
   } finally {
     await browser.close();
   }
   ```
4. 在 `http://127.0.0.1:44331/pages/account/profile.html` 核對成功畫面的六列事件。失敗與重試中的對照用 [差異圖核可紀錄](https://github.com/label-suite/label-suite/issues/886#issuecomment-7332488647)。依畫面對照表核對左右縮排、按鈕與錯誤的順序、佔位寬度、單欄與草稿。故意讓重試回 503 時，原錯誤與重試應復原，聯絡方式仍可繼續編輯。
5. 關閉瀏覽器及這次啟動的三個本機伺服器。測試帳號只存在這次的暫存資料庫。

### 缺陷

無本次範圍內缺陷。

### 觀察

- 既有原型的首次載入示意有兩張骨架卡片。此次首次載入依 01-04-S03 驗收，實作顯示五張，已在兩個寬度確認。
- 全套 Playwright 的 S132 在本機曾回 `Test timeout of 30000ms exceeded.`，該案例在隔離重跑通過。其餘案例含全部七個個人設定旅程已在原次全套執行通過。
- 受控請求以 production preview 執行。開發伺服器的 React StrictMode 會取消並重發首輪請求，會干擾針對首筆請求的暫扣。

### 待處理

無。
