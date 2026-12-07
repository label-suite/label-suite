# Design

## Context

`linkedProfile(page, hasPassword)` 對 `**/api/v1/current-profile` 註冊攔截器，GET 時 `await route.fetch()` 再 `route.fulfill` 改寫 Google 欄位，註冊後從未解除。測試結束時回呼仍在執行即報 `route.fetch: Test ended`。`e2e/` 內已有 `page.unrouteAll({ behavior: "wait" })` 慣例（`e2e/admin/user-management.spec.ts`、`e2e/account/verify-email.spec.ts`），沒有 `ignoreErrors`。無後端、API、資料模型、畫面異動（見 system-design、api-contract、ui-design）。

## Goals / Non-Goals

**Goals:**

- `google-change.spec.ts`（5 個使用 `linkedProfile` 的測試）與 `profile-avatar.spec.ts` 的測試結束時沒有進行中的攔截回呼。
- 以靜態檢查機械判定，讓日後新增的 spec 同樣受約束。
- 斷言失敗時同樣收尾。

**Non-Goals:**

- 不改 `e2e/shared/`、`linkedProfile` 簽章、Playwright 版本、`retries`。
- 不動 `docs/specs/`、PRD、`design/prototype/`。

## Decisions

以下對應 system-design §e2e 修法設計與 clarification T1–T6。

1. **檔案層級 `test.afterEach`**：`await page.unrouteAll({ behavior: "wait" })`。替代方案是每個測試末尾呼叫，但斷言失敗拋例外時不會執行，且日後新增測試要記得補。S147 不用 `linkedProfile`，呼叫無副作用，不排除。`profile-avatar.spec.ts`（約第 292 行同型攔截器）加同樣的鉤子，涵蓋檔內所有測試，讓新要求對目前所有 e2e spec 成立。
2. **`behavior: "wait"` 而非 `ignoreErrors`**：`ignoreErrors` 讓回呼被中斷並吞掉錯誤，可能掩蓋真問題（T5）；`wait` 是既有慣例。
3. **就地修、不抽共用工具**（T2）：只動兩個 spec，不必跑全套 e2e 才能驗證。
4. **不用 `waitForTimeout`**（T8）。
5. **靜態檢查**：在 `e2e/static/e2e-static-checks.mjs` 加 `findUncleanedFetchInterceptors`：凡含 `route.fetch(` 的 spec 檔，須有檔案層級（行首）`test.afterEach` 且其內含 `unrouteAll({ behavior: "wait" })`，且檔內無 `ignoreErrors`。收尾放在鉤子而非測試本體，由「鉤子內」這個條件機械判定。檢查小（約 30 行）、與既有檢查同型，故採用而非只靠 grep。
6. **驗證**（T5）：修改前以同一指令對兩個 spec 跑一次對照；能重現就記錄呼叫堆疊，不能重現就記錄執行次數與 0 失敗。修改後本機 `--repeat-each=20 --retries=0`，輸出的統計尾段與 `Test ended` 的 grep 結果寫入 `acceptance.md`，再看 CI `e2e` job。前後兩次使用相同的 `E2E_BASE_URL`、`E2E_API_URL` 空閒埠。mail-stub 埠在設定檔固定為 4319 且 `reuseExistingServer` 在本機為真；跑之前確認主 repo 沒有佔用 4319，若有，記錄複用它不影響這兩個 spec（兩檔只用 stub 之外的攔截與後端）。

## Risks / Trade-offs

- `wait` 在回呼卡住時，會表現為 `afterEach` 鉤子逾時，而不是測試本體失敗；回呼只打本機後端一次，鉤子受逾時保護。
- 競態只在偶發時出現，20 次通過是統計證據而非證明；靜態檢查保證收尾的結構存在，兩者合起來才算驗證。
- 無 migration；回滾即還原兩個 spec 的 `afterEach` 與靜態檢查。
