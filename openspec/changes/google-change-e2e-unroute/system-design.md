# System Design

本次無後端、資料模型或 API 變更：只改 `e2e/account/google-change.spec.ts`。沒有 Router、Service、Repository、Model 或 schema 的新增與修改，因此不畫 Class Diagram。

## 分層與類別

不適用（無後端分層異動）。被修改的只有測試碼：`linkedProfile(page, hasPassword)` 註冊的 `**/api/v1/current-profile` 攔截器，GET 時呼叫 `route.fetch()` 取真後端回應再 `route.fulfill` 改寫 Google 欄位。

### e2e 修法設計

- **位置**：在 `google-change.spec.ts` 加一個檔案層級的 `test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: "wait" }); })`。不改 `linkedProfile` 的簽章，也不抽到 `e2e/shared/`（待決 2 已決：就地修）。
  - 選 `afterEach` 而非每個測試末尾：5 個使用 `linkedProfile` 的測試（S154、S156、S138、1470 與 390 px 兩個版面測試）都會收到；測試中途斷言失敗拋例外時也會執行，末尾呼叫則不會；日後在本檔新增測試也自動涵蓋。
  - 對沒用 `linkedProfile` 的 S147 呼叫 `unrouteAll` 無副作用（只有 `COMPLETE` 的攔截器，其回呼不呼叫 `route.fetch()`），不需排除。
- **為何 `behavior: "wait"`**：`wait` 會等進行中的攔截器回呼跑完才解除，回呼裡的 `route.fetch()` 與 `route.fulfill` 完整結束，測試結束時不再有進行中的請求，從根本消除 `route.fetch: Test ended`。`ignoreErrors` 只是讓回呼的錯誤不再往外丟，回呼仍被中斷，等於吞掉訊號，可能掩蓋回呼內真正的錯誤（例如 `response.json()` 解析失敗），違反 T5「結果不隨時間變化」的精神。`wait` 也是 `user-management.spec.ts`、`verify-email.spec.ts` 既有慣例，`e2e/` 內沒有 `ignoreErrors` 用法。
- **取捨**：`wait` 在回呼卡住時會拖慢測試；`linkedProfile` 的回呼只打本機後端一次，風險可接受；回呼若卡住，會表現為 afterEach hook 逾時，而不是由測試逾時保護。
- **同型修正（`profile-avatar.spec.ts`）**：約第 292 行的攔截器同樣呼叫 `route.fetch()`，本 change 一併修：該檔加同樣的檔案層級 `test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: "wait" }); })`（取代待決 4 原「只回報」的決定）。
- **靜態檢查**：在 `e2e/static/e2e-static-checks.mjs` 新增 `findUncleanedFetchInterceptors`（含測試），對每個在 route 回呼內呼叫 `route.fetch(` 的 spec，要求有 `afterEach` 內 `unrouteAll({ behavior: "wait" })`，防止日後同型缺陷。
- **不含**：Playwright 版本與 `retries` 設定不動；不以加等待時間（`waitForTimeout`）解決（T8）。

## 關鍵情境

不適用：沒有後端流程。被測行為（01-04-S147、S154、S156、S138）本次不變。

### 穩定性驗證

此錯誤是競態，單次通過不能證明修好。

- 本機對 `account/google-change.spec.ts` 跑 `--repeat-each=20 --retries=0`（關閉重試，避免掩蓋第一次失敗），必須 0 失敗、輸出無 `Test ended`。
- 修改前以同一指令先重現（能的話）作對照，記入 `acceptance.md`。
- 之後看 CI 的 `e2e` job（`retries: 1`）是否通過。

## 常駐文件異動

本次無常駐文件異動

## 資料模型異動

本次無資料模型異動

## 給使用者的介面說明

本次無共用元件異動

## 權限檢查點

不適用：無權限、角色或欄位遮蔽變動，也不涉及測試集答案；改動僅限 `e2e/`。
