# Design

## Context

`linkedProfile(page, hasPassword)` 對 `**/api/v1/current-profile` 註冊攔截器，GET 時 `await route.fetch()` 再 `route.fulfill` 改寫 Google 欄位，註冊後從未解除。測試結束時回呼仍在執行即報 `route.fetch: Test ended`。`e2e/` 內已有 `page.unrouteAll({ behavior: "wait" })` 慣例（`e2e/admin/user-management.spec.ts`、`e2e/account/verify-email.spec.ts`），沒有 `ignoreErrors`。無後端、API、資料模型、畫面異動（見 system-design、api-contract、ui-design）。

## Goals / Non-Goals

**Goals:**

- 5 個使用 `linkedProfile` 的測試結束時沒有進行中的攔截回呼。
- 斷言失敗時同樣收尾。

**Non-Goals:**

- 不改 `e2e/shared/`、`linkedProfile` 簽章、Playwright 版本、`retries`。
- 不修 `e2e/account/profile-avatar.spec.ts`（約第 292 行同型寫法，只在 PR 回報）。
- 不動 `docs/specs/`、PRD、`design/prototype/`。

## Decisions

以下對應 system-design §e2e 修法設計與 clarification T1–T6。

1. **檔案層級 `test.afterEach`**：`await page.unrouteAll({ behavior: "wait" })`。替代方案是每個測試末尾呼叫，但斷言失敗拋例外時不會執行，且日後新增測試要記得補。S147 不用 `linkedProfile`，呼叫無副作用，不排除。
2. **`behavior: "wait"` 而非 `ignoreErrors`**：`ignoreErrors` 讓回呼被中斷並吞掉錯誤，可能掩蓋真問題（T5）；`wait` 是既有慣例。
3. **就地修、不抽共用工具**（T2）：影響面僅一個檔案，不必跑全套 e2e 才能驗證。
4. **不用 `waitForTimeout`**（T8）。
5. **驗證**（T5）：修改前以同一指令跑一次對照，能重現就記錄；修改後本機 `--repeat-each=20 --retries=0`，再看 CI `e2e` job。

## Risks / Trade-offs

- `wait` 在回呼卡住時會拖慢測試；回呼只打本機後端一次，且受測試逾時保護。
- 競態只在偶發時出現，20 次通過是統計證據而非證明；以 CI 補強。
- 無 migration；回滾即還原該檔案的 `afterEach`。
