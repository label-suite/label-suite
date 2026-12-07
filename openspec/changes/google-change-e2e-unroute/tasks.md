# Tasks

## 1. e2e 攔截器收尾

- [ ] 1.1 在 `unrouteAll` 修改前，worktree 先 `pnpm install`，以空閒埠（不用主 repo 佔用的 5173／8000，不碰 5432／6379）對 `e2e/account/google-change.spec.ts` 跑 `pnpm --filter e2e exec playwright test account/google-change.spec.ts --repeat-each=20 --retries=0`，能重現 `Test ended` 就記錄輸出 [@frontend-developer]
- [ ] 1.2 在 `e2e/account/google-change.spec.ts` 加檔案層級 `test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: "wait" }); })`，不改 `linkedProfile` 簽章、不動 `e2e/shared/`；該 spec 本身即為驗證，對應 spec delta 三個 Scenario [@frontend-developer]
- [ ] 1.3 同指令 `--repeat-each=20 --retries=0` 重跑，0 失敗且輸出無 `Test ended`；`pnpm --filter e2e test:static` 與 e2e 型別檢查通過 [@frontend-developer]
- [ ] 1.4 PR 描述回報 `e2e/account/profile-avatar.spec.ts` 約第 292 行同型攔截器未修及其理由（不改該檔） [@frontend-developer]
