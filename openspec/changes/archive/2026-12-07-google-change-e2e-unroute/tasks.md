# Tasks

## 1. e2e 攔截器收尾

- [x] 1.1 修改前先對照：worktree 先 `pnpm install`；確認主 repo 沒有佔用 mail-stub 埠 4319（若有，記錄複用它不影響這兩個 spec）；設定空閒的 `E2E_BASE_URL` 與 `E2E_API_URL`（不用主 repo 佔用的 5173／8000，不碰 5432／6379），對兩個 spec 跑 `pnpm --filter e2e exec playwright test account/google-change.spec.ts account/profile-avatar.spec.ts --repeat-each=20 --retries=0`。能重現 `Test ended` 就記錄呼叫堆疊；不能重現就記錄執行次數與 0 失敗。輸出的統計尾段與 `Test ended` 的 grep 結果留給 `acceptance.md` [@frontend-developer]
- [x] 1.2 先寫靜態檢查（TDD，先紅）：在 `e2e/static/e2e-static-checks.mjs` 加 `findUncleanedFetchInterceptors`，在 `e2e/static/e2e-static-checks.test.mjs` 加對應測試（樣本涵蓋有鉤子、無鉤子、收尾寫在測試本體結尾、未用 `wait`、`ignoreErrors`、不含 `route.fetch(` 的檔案）與對真實檔案樹的檢查；對應 spec delta 前兩個 Scenario [@frontend-developer]
- [x] 1.3 在 `e2e/account/google-change.spec.ts` 加檔案層級 `test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: "wait" }); })`，不改 `linkedProfile` 簽章、不動 `e2e/shared/` [@frontend-developer]
- [x] 1.4 在 `e2e/account/profile-avatar.spec.ts`（約第 292 行同型攔截器）加同樣的檔案層級 `test.afterEach`，涵蓋檔內所有測試 [@frontend-developer]
- [x] 1.5 驗證：用與 1.1 相同的 `E2E_BASE_URL`、`E2E_API_URL` 重跑 `pnpm --filter e2e exec playwright test account/google-change.spec.ts account/profile-avatar.spec.ts --repeat-each=20 --retries=0`，0 失敗且輸出無 `Test ended`；執行 `pnpm --filter e2e exec tsc --noEmit -p .` 與 `pnpm --filter e2e test:static` 都通過（含 1.2 的真實檔案樹檢查轉綠）。輸出的統計尾段與 `Test ended` 的 grep 結果留給 `acceptance.md` [@frontend-developer]

- 1.2 補記：靜態檢查改以 TypeScript 編譯器 API 解析語法樹（會跟隨一層相對 import 的 helper、依 page／context 分別比對收尾、忽略註解與字串），取代原本的文字比對。
- 1.2 補記二：靜態檢查改為追蹤精確的接收者（`page`、`otherPage`、`page.context()`，區域 `const` 別名會解開），helper 的參數對應到呼叫端的引數，並把以回呼傳入 `test`、`test.beforeEach`、`test.beforeAll`、`test.describe` 的註冊函式視為註冊點。已知限制（不偵測）：第二層 import、非函式的 handler 變數、`routeFromHAR`、經過一層以上間接傳遞的 owner。
