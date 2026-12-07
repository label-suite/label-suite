# Proposal

## Why

`e2e/account/google-change.spec.ts` 的 `linkedProfile` 攔截器在 GET `**/api/v1/current-profile` 時呼叫 `route.fetch()`，但註冊後從未解除。測試結束、頁面關閉時若回呼仍在執行，Playwright 報 `route.fetch: Test ended`，造成 CI `e2e` job 偶發失敗（PR #971 run 47774106544，issue #972）。這是競態，`retries: 1` 只會掩蓋，不能修好，且違反 T5（測試結果不隨執行時間變化）。`e2e-testing` capability 目前沒有任何一條要求管「攔截器在測試結束前要收乾淨」。

## What Changes

- 在 `e2e/account/google-change.spec.ts` 與 `e2e/account/profile-avatar.spec.ts`（約第 292 行同型攔截器）各加檔案層級的 `test.afterEach`，執行 `await page.unrouteAll({ behavior: "wait" })`，讓進行中的攔截器回呼跑完才結束測試；不用 `ignoreErrors`（會吞掉回呼內的真錯誤），不加 `waitForTimeout`（T8）。兩檔就地修，不抽到 `e2e/shared/`，不改 `linkedProfile` 簽章。
- `e2e-testing` 新增一條要求：呼叫 `route.fetch()` 的攔截器須在測試結束前於測試鉤子內收乾淨，適用目前所有 e2e spec。
- 在 `e2e/static/e2e-static-checks.mjs` 新增靜態檢查，並於 `e2e-static-checks.test.mjs` 加測試，機械判定上述要求。
- 以 `--repeat-each=20 --retries=0` 在本機對兩個 spec 驗證 0 失敗、輸出無 `Test ended`，再看 CI `e2e` job。
- 無 **BREAKING**；無產品行為、畫面、API、資料模型、權限變動；不動 Playwright 版本與 `retries`。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `e2e-testing`：新增一條 Requirement，要求呼叫 `route.fetch()` 的路由攔截器在測試結束前於測試鉤子內解除並等進行中的回呼完成。

## Impact

- 程式：`e2e/account/google-change.spec.ts`（影響 5 個使用 `linkedProfile` 的測試）、`e2e/account/profile-avatar.spec.ts`（檔內所有測試）、`e2e/static/e2e-static-checks.mjs` 與其測試檔。
- 規格：`openspec/specs/e2e-testing/spec.md`（delta）。
- 後端、前端、API、資料表、常駐文件（`docs/diagrams/architecture/`）皆無異動；與 `pytest-xdist` change 無重疊。
- Ready gate 畫面比對不適用（僅 `e2e/`）。

## 需求來源

- GitHub issue #972（問題描述、修法方向）。
- `docs/specs/01-account/04-profile.mdx` 驗收標準 01-04-S147、S154、S156、S138：受影響旅程所驗證的行為，本次不改。
- `docs/development/rules/testing-agent-rules.mdx` T5、T8；`openspec/specs/e2e-testing/spec.md` 既有 Requirement「路由攔截器依情境階段回應，不依請求順序」與「等待只用條件式」。
- `docs/specs/` 沒有描述 e2e 穩定性的條目，delta 將追溯到上述規則條號。
- 待決問題：system-analysis 待決 1–6 皆已決；其中待決 4 經 design-reviewer 審閱後改為一併修 `profile-avatar.spec.ts`（system-analysis 與 system-design 仍寫「只回報」，留待 sa／sd 同步）。
