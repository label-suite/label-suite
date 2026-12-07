# System Analysis

## 需求依據

| 來源                                             | 章節／編號                                                                | 摘要（一句）                                                                                                                                                 |
| :----------------------------------------------- | :------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub issue #972                                | 問題描述、修法方向                                                        | `e2e/account/google-change.spec.ts:56` 的 `route.fetch()` 在測試結束後仍在執行，報 `route.fetch: Test ended`，CI e2e job 偶發失敗（PR #971 run 47774106544） |
| `docs/specs/01-account/04-profile.mdx`           | 驗收標準 01-04-S147、S154、S156、S138                                     | 受影響的四個旅程所驗證的行為；本次不改這些行為，也不改驗收標準                                                                                               |
| `docs/development/rules/testing-agent-rules.mdx` | T5（測試結果不隨執行時間變化）、T8（等待只用條件式）                      | 不穩定測試的規則來源；e2e 等待紀律                                                                                                                           |
| `openspec/specs/e2e-testing/spec.md`             | Requirement「路由攔截器依情境階段回應，不依請求順序」、「等待只用條件式」 | 既有最接近的 capability，管攔截器的決定方式與等待方式，沒有一條管「測試結束時攔截器要收乾淨」                                                                |
| `docs/specs/00-prd.mdx`                          | 不適用                                                                    | 本次沒有角色、權限、範圍或模組劃分的變動                                                                                                                     |

規格書（`docs/specs/`）沒有任何一條描述 e2e 的穩定性，這是純測試碼的缺陷。

## 範圍

- 這次包含：
  - 讓 `e2e/account/google-change.spec.ts` 的 `linkedProfile` 攔截器在測試結束時不再有進行中的 `route.fetch()`
  - 同型的 `e2e/account/profile-avatar.spec.ts` 一併以檔案層級 `test.afterEach` 收攔截器，不另開 issue
  - 在 `e2e/static/e2e-static-checks.mjs` 新增靜態檢查，強制呼叫 `route.fetch()` 的 spec 收尾
  - 判斷同一型態（攔截器內呼叫 `route.fetch()`）在其他 e2e spec 是否有同樣風險
  - 以重複執行驗證穩定性（issue 建議 `--repeat-each`）
- 這次不包含：
  - 任何產品行為、畫面、API、驗收標準的變動
  - 改 Playwright 版本或 `e2e/playwright.config.ts` 的重試設定（目前 CI `retries: 1`，不以加重試掩蓋）
  - 調整 `docs/specs/`、PRD、`design/prototype/`

## 現況盤點（事實，非設計）

- Playwright 版本：`@playwright/test ^1.65.1`（`e2e/package.json`），鎖定 1.65.1（`pnpm-lock.yaml`）。`fullyParallel: true`；CI `retries: 1`。
- 出錯處：`e2e/account/google-change.spec.ts` 的 `linkedProfile(page, hasPassword)`（約第 50–76 行）對 `**/api/v1/current-profile` 註冊攔截器；GET 時 `await route.fetch()` 取真後端回應，再 `route.fulfill` 改寫 Google 欄位。攔截器註冊後沒有任何解除。
- 使用 `linkedProfile` 的測試（共 5 個）：
  - S154「選了目前連結的 Google 帳號」（約第 119 行）
  - S156「更換時在 Google 那一側取消」（約第 141 行）
  - S138「沒有本地密碼時不能更換 Google 帳號」（約第 157 行）
  - 寬度 1470 與 390 px 兩個版面測試（迴圈，約第 175 行起）
  - S147（更換成功）不用 `linkedProfile`，只攔 `COMPLETE`，不在影響範圍
- 風險成因（推論，待實作驗證）：這些測試的最後斷言多為不依賴最後一次 profile 讀取的同步斷言或元素可見性，頁面可能仍有進行中的 profile GET（例如導向後的重新取得、`page.reload()`）；測試結束、頁面被關閉時，回呼裡的 `route.fetch()` 才被中止。
- `e2e/` 內 `route.fetch(` 只有兩處：
  - `e2e/account/google-change.spec.ts`（本次的錯誤處）
  - `e2e/account/profile-avatar.spec.ts` 約第 292 行：攔截器內 `route.fetch()`，但以 barrier 等到回應、測試主體等 `refused.promise` 才繼續，且寫入在測試主體內被等待，風險較低；是否納入列為待決問題
- 既有的收尾寫法：`e2e/admin/user-management.spec.ts`（第 722、743 行）與 `e2e/account/verify-email.spec.ts`（第 316 行）在測試中途用 `page.unrouteAll({ behavior: "wait" })`；`e2e/` 內沒有任何 `ignoreErrors` 用法，也沒有共用 fixture 或 `afterEach` 收攔截器（`e2e/shared/fixtures/` 只有 `index.ts` 與 `roles.ts`）。
- 其餘 `page.route` 的攔截器（`route.fulfill`、`route.abort`、`route.continue`、`route.fallback`）不呼叫 `route.fetch()`，不會有「測試結束後仍在等後端」的同型錯誤。

## 業務流程

不適用：本次是測試碼的穩定性修正，沒有使用者可見的業務流程變動。被測行為的流程依規格 01-04 §業務流程（更換 Google 帳號相關流程）與規格 01-01 的 Google 回呼流程，本次不改，也不另畫。

## 跨模組依賴

- 被測對象：01 帳號 / 01-04 個人設定的更換 Google 帳號（既有 capability `google-account-link`）。本次只動測試，不動其行為。
- 既有 capability：`e2e-testing`（`openspec/specs/e2e-testing/spec.md`）是 e2e 慣例所在；沒有 capability 專管「e2e 穩定性」或「攔截器收尾」。`test-boundary-checks`、`ci-quality-gates` 與 CI 的 `e2e` job 只是執行環境，不需變動。
- 共用資源：`e2e/shared/api-stubs.ts`（`fulfillError`）、`e2e/shared/fixtures/index.ts`；若解法要共用（例如共用 fixture 自動收攔截器），會牽動其他 spec，需評估範圍。
- 進行中的其他 change：`openspec/changes/pytest-xdist`（後端測試平行化，schema `spec-driven`），與 e2e 無重疊。
- 前置功能：均已存在（#953 已合併）。

## 需求矛盾

無。需求文件之間沒有矛盾；缺的只是 `e2e-testing` 沒有「攔截器收尾」的要求（見待決問題 1）。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                                        | 影響                                                                                                                               | 狀態                                                                                                                                                                                                                                                                |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | 是否要在 `e2e-testing` capability 新增一條要求（例如「呼叫 `route.fetch()` 的攔截器在測試結束前必須收乾淨」），還是僅修這一支 spec、不動 `openspec/specs/`？（來源：`openspec/specs/e2e-testing/spec.md` 現有 Requirement 無此條；issue #972 只描述缺陷）                                                                   | 決定 `specs/**/spec.md` 是否有 delta、是否需要審查或機械檢查；若不加，則 change 屬純測試修正，spec 與 tasks 較精簡                 | 已決：在 `e2e-testing` 新增一條要求（呼叫 `route.fetch()` 的攔截器須在測試結束前收乾淨），本 change 有 spec delta                                                                                                                                                   |
| 2   | 修法層級：只在 `google-change.spec.ts` 的 `linkedProfile` 處理，還是抽成 `e2e/shared/` 的共用輔助／fixture 供各 spec 使用？（來源：issue #972 §修法方向；`e2e/shared/fixtures/` 目前沒有收攔截器的機制）                                                                                                                    | 共用方案會動到 `e2e/shared/` 與其他 spec 的引用，影響範圍與驗證面（需全套 e2e）；單點方案只動一個檔                                | 已決：只在 `google-change.spec.ts` 的 `linkedProfile` 與使用它的測試就地修，不做共用輔助                                                                                                                                                                            |
| 3   | 修法手段：issue 提兩條路，`await page.unrouteAll({ behavior: "ignoreErrors" })`（結束前忽略進行中的回呼）或「斷言前等攔截的請求落地」（等待條件）。兩者差別在是否把「頁面真的收到改寫後的 profile」納入斷言（來源：issue #972 §修法方向；`e2e-testing` §等待只用條件式；既有慣例用 `behavior: "wait"` 而非 `ignoreErrors`） | 影響 sd 的設計與驗收：`ignoreErrors` 可能掩蓋回呼中真正的錯誤；等待落地更貼近 T8 但需各測試補等待點；`wait` 在回呼卡住時會拖慢測試 | 已決：測試結束前 `await page.unrouteAll({ behavior: "wait" })`，不用 `ignoreErrors`                                                                                                                                                                                 |
| 4   | `e2e/account/profile-avatar.spec.ts` 約第 292 行同樣在攔截器內 `route.fetch()`，是否一併收尾？（來源：grep `route.fetch(` 的結果；風險評估為低，因測試主體有等待）                                                                                                                                                          | 納入則 change 多動一個 spec；不納入則留一處同型但低風險的寫法，AGENTS.md 規定範圍外的問題只報告、另開 issue                        | 已決（2026-12-07 改判）：`profile-avatar.spec.ts` 也在本 change 修，與 google-change 相同以檔案層級 `test.afterEach` 呼叫 `unrouteAll({ behavior: "wait" })`，讓新要求適用所有現有 spec，不另開 issue；並新增 `e2e/static/e2e-static-checks.mjs` 的靜態檢查強制收尾 |
| 5   | 驗證標準：用 `--repeat-each` 重複多少次、在哪裡跑（本機對 `account/google-change.spec.ts`，或 CI）才算穩定？此錯誤是競態，單次通過不能證明已修好。（來源：issue #972 §修法方向；`e2e/playwright.config.ts` CI `retries: 1` 會掩蓋第一次失敗）                                                                               | 決定 `tasks.md` 的驗證任務與 `acceptance.md` 的證據；建議驗證時關閉 retries（`--retries=0`）以免掩蓋                               | 已決：本機對 `google-change.spec.ts` 跑 `--repeat-each=20 --retries=0`，再看 CI                                                                                                                                                                                     |
| 6   | 本次是否算「改變 `design/prototype/` 或任何介面」？依 issue 內容判斷否（只動 `e2e/`），Ready gate 的畫面比對不適用；請 clarification 確認無異議。（來源：AGENTS.md §Project Board and Dispatch Ready gate）                                                                                                                 | 若有人認為需比對，會影響卡片是否已可 Ready；預期不影響                                                                             | 已決：Ready gate 畫面比對不適用（僅 e2e）                                                                                                                                                                                                                           |

## 參考檔案

- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/e2e/account/google-change.spec.ts`
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/e2e/account/profile-avatar.spec.ts`
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/e2e/admin/user-management.spec.ts`
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/e2e/account/verify-email.spec.ts`
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/e2e/playwright.config.ts`
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/e2e/package.json`
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/e2e/shared/api-stubs.ts`
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/openspec/specs/e2e-testing/spec.md`
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/docs/specs/01-account/04-profile.mdx`
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-972-google-change-e2e-unroute/docs/development/rules/testing-agent-rules.mdx`
