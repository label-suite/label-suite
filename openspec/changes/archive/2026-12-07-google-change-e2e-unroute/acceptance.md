## 驗收：google-change-e2e-unroute

結論：通過

本次為純 e2e 測試碼變更（無 API、無畫面、無資料庫、無 `docs/specs/` 變更）。驗收日期 2026-12-07，分支 `fix/google-change-e2e-unroute`，HEAD `1dd01305`。

### Scenario 結果

| Scenario                                        | 對應的規格書驗收標準                                        | 證據                                                                                                                                                                                                                                                                                                                                           | 結果 |
| :---------------------------------------------- | :---------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 每個呼叫 route.fetch() 的 spec 都有檔案層級收尾 | 不適用（e2e-testing 能力，來源 testing-agent-rules T5、T8） | `grep -rl "route.fetch(" e2e --include='*.ts'` 只有 `account/google-change.spec.ts`、`account/profile-avatar.spec.ts`；兩檔第 22 行都是檔案層級 `test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: "wait" }); })`；`grep ignoreErrors e2e` 無結果；`pnpm --filter e2e test:static` 49 個測試 0 失敗，含對真實檔案樹的檢查 | 通過 |
| 收尾在鉤子內，斷言失敗時仍會執行                | 同上                                                        | 呼叫位於 `test.afterEach`（上述行號），測試本體無 `unrouteAll`；靜態檢查把收尾寫在測試本體結尾的樣本判為違規（`e2e-static-checks.test.mjs` 對應案例）；見下方「閘門確實會擋」的改壞實驗                                                                                                                                                        | 通過 |
| 測試結束時沒有進行中的攔截回呼                  | 同上                                                        | 驗收者獨立重跑 `--repeat-each=10 --retries=0`：171 passed、exit 0、`Test ended` 出現 0 次（171 = 17 個測試 x 10 + 1 個 setup）。實作者以 20 次本機驗證，見下                                                                                                                                                                                   | 通過 |

偏差說明：spec 寫 `--repeat-each=20`，驗收者獨立重跑用 10 次（依交辦指示）；實作者另有 20 次與前後對照紀錄。競態在本機本來就不會重現（見下），兩者鑑別力相同。

### 規格頁驗收標準覆蓋

不適用：本次只改 `e2e/` 測試碼與靜態檢查，沒有影響任何 `docs/specs/` 規格頁，也沒有從其他規格頁接手 Scenario（`clarification.md`「移出本次的驗收標準」為「無」）。交接：無。`scenario-ledger.json` 無需更新。

### Decision Table

不適用：無角色、授權、資料狀態或輸入矩陣；只有以下靜態檢查情境。

| 情境                       | 預期   | 驗證方式                             | 結果 |
| :------------------------- | :----- | :----------------------------------- | :--- |
| 有檔案層級鉤子且為 `wait`  | 無違規 | `e2e-static-checks.test.mjs`（自動） | 通過 |
| 無鉤子                     | 違規   | 同上；加上驗收者改壞實驗             | 通過 |
| 收尾只在測試本體結尾       | 違規   | 同上                                 | 通過 |
| 未用 `behavior: "wait"`    | 違規   | 同上；加上驗收者改壞實驗             | 通過 |
| 使用 `ignoreErrors`        | 違規   | 同上                                 | 通過 |
| 不含 `route.fetch(` 的檔案 | 無違規 | 同上                                 | 通過 |
| 真實 `e2e/` 檔案樹         | 無違規 | 同上（自動）                         | 通過 |

### 畫面對照

本次無 UI 變更。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                    | 結果           |
| :----------------- | :-------------------------------------------------------------------------- | :------------- |
| 5 任務設定驅動     | 不適用：只改測試鉤子，不涉任務類型與核心程式                                | 通過（不適用） |
| 6 測試集答案不外露 | 不適用：無 API、端點或畫面變更，沒有標記員可達的新路徑；變更只涉 e2e 測試碼 | 通過（不適用） |

### DoD

| 項目                                                    | 指令與結果                                                                                       | 結果   |
| :------------------------------------------------------ | :----------------------------------------------------------------------------------------------- | :----- |
| Scenario 全部驗證                                       | 見上表                                                                                           | 通過   |
| e2e 靜態檢查                                            | `pnpm --filter e2e test:static`：tests 49、pass 49、fail 0                                       | 通過   |
| e2e 型別檢查                                            | `pnpm --filter e2e exec tsc --noEmit -p .` exit 0                                                | 通過   |
| 兩個 spec 穩定性                                        | 見下方指令，171 passed、`Test ended` 0 次                                                        | 通過   |
| 後端 pytest、前端測試                                   | 不適用：未動 `backend/`、`frontend/`                                                             | 不適用 |
| Alembic upgrade/downgrade/upgrade（SQLite、PostgreSQL） | 不適用：無 migration 或資料模型變更（Playwright 執行時在全新 SQLite 檔上跑 `upgrade head` 成功） | 不適用 |
| openapi.json 無差異                                     | 不適用：無 API 變更                                                                              | 不適用 |
| `docs/`、`scripts/` 檢查                                | 不適用：未動 `docs/`、`scripts/`                                                                 | 不適用 |
| 工作樹乾淨                                              | 驗收前 `git status --short` 無輸出                                                               | 通過   |

#### 獨立重跑指令（驗收者）

埠：先確認 4319、5290、5291、8290、8291 無人佔用（`lsof` 無輸出）；mail-stub 使用設定檔固定的 4319（無人佔用，未複用主 repo 的服務）；未碰 5173、8000、5432、6379，未動主 repo 工作目錄。

```
E2E_BASE_URL=http://localhost:5290 E2E_API_URL=http://localhost:8290 \
  pnpm --filter e2e exec playwright test account/google-change.spec.ts account/profile-avatar.spec.ts \
  --repeat-each=10 --retries=0
```

結果尾段：`171 passed (3.7m)`、`exit=0`；`grep -c "Test ended"` 輸出 0。

#### 閘門確實會擋（改壞實驗，未動工作樹）

腳本在驗收者的 scratchpad（`bite972.mjs`）讀取工作樹的兩個 spec 內容，於記憶體中修改字串後呼叫匯出的 `findUncleanedFetchInterceptors`，結果：

| 修改                                                      | 回報                                                                                                                   |
| :-------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 未修改                                                    | `[]`（無違規）                                                                                                         |
| 移除 `google-change.spec.ts` 的 `afterEach`               | 4 筆：第 124、146、162、183 行 `no test.afterEach covering this page.route with page.unrouteAll({ behavior: "wait" })` |
| 移除 `profile-avatar.spec.ts` 的 `afterEach`              | 1 筆：第 291 行，同上訊息                                                                                              |
| 把 `google-change.spec.ts` 的 `{ behavior: "wait" }` 拿掉 | 4 筆：第 127、149、165、186 行，同上訊息                                                                               |

#### 實作者的對照數字（引述自主 session 交接，非驗收者重跑）

- 修改前（baseline）與修改後各跑一次：皆 341 passed，`Test ended` 0 次。`route.fetch: Test ended` 競態在本機沒有重現，因此「修改前會紅」只由靜態檢查（改壞實驗）證明，執行期的修復效果要靠 CI 長期觀察。
- 6 個 config 測試失敗：在乾淨的 `origin/main` 上無法重現（不屬本變更，見觀察）。

#### 靜態檢查的已記載限制（不偵測）

第二層 import、非函式的 handler 變數、`routeFromHAR`、經過一層以上間接傳遞的 owner（見 `tasks.md` 1.2 補記二與函式 JSDoc）；另外同名區域 `const` 可能遮蔽別名。以上屬於已知且已文件化的邊界，不視為缺陷。

### 人工驗收步驟（留作紀錄）

1. **啟動**：不必手動起服務；Playwright 會自動啟動後端、前端與 mail-stub。在 repo 根目錄先 `pnpm install`，再以空閒埠執行：`E2E_BASE_URL=http://localhost:5290 E2E_API_URL=http://localhost:8290 pnpm --filter e2e exec playwright test account/google-change.spec.ts account/profile-avatar.spec.ts --repeat-each=10 --retries=0`。不需設 `DATABASE_URL`（走全新 SQLite 檔）。前端 5290、後端 8290、mail-stub 4319。
2. **用什麼身分登入**：不需手動登入；測試自己建立帳號並登入（Seeder admin 由 setup project 建立）。
3. **要看的輸出**：終端的統計尾段，以及 `grep "Test ended"` 的結果。
4. **每一步預期**：尾段為 `171 passed`、exit 0；輸出完全沒有 `Test ended`。再執行 `pnpm --filter e2e test:static`，預期 `# fail 0`；`pnpm --filter e2e exec tsc --noEmit -p .` 預期無輸出。
5. **刻意要試的失敗路徑**：在 scratch 副本（不要改工作樹）把某個 spec 的檔案層級 `test.afterEach` 刪掉，再對該副本呼叫 `findUncleanedFetchInterceptors`，預期回報 `no test.afterEach covering this page.route ...`。
6. **收尾**：Playwright 結束後自行關閉服務，輸出目錄在 `e2e/test-results/`（不提交）；不必清資料。

### 缺陷

無。

### 觀察

- 競態在本機未重現（實作者 341/341、驗收者 171/171），修復的執行期效果只能在 CI 長期觀察；靜態檢查保證的是「鉤子存在且位置正確」，不是競態本身。
- 實作者回報 6 個 config 測試失敗，在乾淨 `origin/main` 上無法重現，故不歸因於本變更。驗收者本次未重跑完整 e2e 套件。
- 驗收環境 Node 為 v22.23.3，低於 `engines` 要求的 `>=26.0.0`，pnpm 僅顯示警告，所有指令仍通過。

### 待處理

無。沒有未完成的驗收範圍，也沒有移交。
