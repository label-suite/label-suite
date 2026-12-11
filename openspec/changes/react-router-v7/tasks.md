# Tasks

共用約定（每個 task 都適用）：

- 相依只用 `pnpm add`／`pnpm remove`，不用 `npm install`；不改 `frontend/package.json` 的 version（Hard Rule 3、4）。
- 既有測試的斷言一律不改，只換匯入來源；若某個測試必須改斷言或加等待才能通過，視為行為改變，停下回報，不遷就測試（clarification Q2）。
- 不寫 `any`、不加 `eslint-disable`、不放寬 lint 規則。
- 起服務與跑 e2e 只用空閒的埠，不佔用維護者本機已在用的埠（例如 docs serve 的 4330），不寫死埠號進程式或測試（testing-agent-rules T8）；e2e 單獨在空閒埠上跑，不與其他本機服務同時啟動。
- 本變更沒有後端、API、資料模型異動（api-contract.md），`docs/diagrams/architecture/` 常駐文件預期不改；若實作時發現需要改，停下回報。

## 1. 相依升級與匯入遷移 [@frontend-developer]

- [ ] 1.1 以 `pnpm --filter frontend add react-router@^7.18.7` 與 `pnpm --filter frontend remove react-router-dom` 更新 `frontend/package.json` 與 `pnpm-lock.yaml`（version 欄不動）；驗證：`pnpm install --frozen-lockfile` 成功、鎖檔只有 `react-router@7`、`frontend/package.json` 的 version 與 `main` 相同。
- [ ] 1.2 依 system-design「匯入對照」改 `frontend/src` 內全部 69 個檔案的匯入（含測試與 `render-*.test-helper.tsx`、`render-gallery.test-helper.tsx`）：`RouterProvider` 從 `react-router/dom`（`frontend/src/app/app.tsx` 與其他用到處），其餘從 `react-router`；`handle` 型別沿用現有收窄（Q9）。驗證：`rg "react-router-dom" frontend/ e2e/ package.json pnpm-lock.yaml` 為 0；`pnpm --filter frontend typecheck` 的匯入錯誤歸零。
- [ ] 1.3 依 D-3 把非測試 13 檔 21 處與 2 個測試輔助的 `navigate(...)` 改為 `void navigate(...)`（`frontend/src/app/app-shell-layout.tsx`、`frontend/src/app/workspace-tabs/tab-effects.ts`、`frontend/src/app/workspace-tabs/use-workspace-tabs.ts`、`frontend/src/features/account-profile/google-link/use-google-link-notice.ts`、`frontend/src/features/app-shell/blocked-notice.tsx`、`frontend/src/features/auth/email-verification/use-verify-email-change-controller.ts`、`frontend/src/features/auth/email-verification/use-verify-email-controller.ts`、`frontend/src/features/auth/google-callback-handler.tsx`、`frontend/src/features/auth/login/login-view.tsx`、`frontend/src/features/auth/password-recovery/use-reset-password-controller.ts`、`frontend/src/features/task-management/task-list/task-list-view.tsx`、`frontend/src/pages/account-profile/use-profile-tab-marks.ts`、`frontend/src/pages/task-management-task-list/use-task-list-tab-marks.ts`，另加兩個測試輔助，以 `rg "navigate\(" frontend/src` 找出）；`setSearchParams` 若同樣被 lint 擋下一併處理。驗證：`pnpm --filter frontend lint` 與 `pnpm --filter frontend typecheck` 全過，沒有 `await` 取代、沒有新增 `eslint-disable`。
- [ ] 1.4 跑前端既有測試與建置；驗證：`pnpm --filter frontend test` 全過且沒有任何斷言被修改（`git diff` 只含匯入與 `void`）；重點檔 `frontend/src/app/router.test.tsx`、`app-shell-layout.tabs.test.tsx`、`dev-tab-fixtures.test.tsx`、列表參數 hook 測試、`frontend/src/components/blocked-screen.test.tsx`、`frontend/src/pages/dev-gallery/blocked-flow.test.tsx`；`pnpm --filter frontend build` 成功，輸出不含 `/dev/` 字串與夾具文字（`frontend-routing` 的剪除開發頁 Scenario）。
- [ ] 1.5 確認前端型別漂移無差異；驗證：重新產生前端 API 型別後 `git status` 無 `frontend/src/api/generated` 變動。

## 2. 防止回到 `react-router-dom` [@frontend-developer]

- [ ] 2.1 先在 `frontend/build/eslint-config.test.ts` 加探針（匯入 `react-router-dom` 報錯、匯入 `react-router` 與 `react-router/dom` 不報錯；若該檔列舉限制集合一併更新），確認紅的原因是規則尚未存在；再在 `frontend/eslint.config.js` 以既有 `restrictedImports(...)` 機制新增禁止 `react-router-dom` 的限制（訊息指向 `react-router`），並加進每個用 `restrictedImports` 的檔案群組（flat config 不合併，須各群組都含）。驗證：`pnpm --filter frontend test`（含 `frontend/build/eslint-config.test.ts`）與 `pnpm --filter frontend lint` 全過。

## 3. 稽核豁免移除 [@frontend-developer]

- [ ] 3.1 移除 `pnpm-workspace.yaml` 的 `auditConfig.ignoreGhsas` 區塊與其上方註解，不新增任何豁免；`.github/workflows/ci.yml` 的指令不動。驗證：`pnpm audit --prod --audit-level high` 退出碼 0；若因其他公告失敗，不加豁免，停下回報（Q8）。

## 4. 文件與設定版本字樣同步（可平行）[@technical-writer]

只把 v6 改成 v7，不動其他內容；有決策紀錄的文件各加一列（日期欄由新到舊，正文不寫 issue 編號、不寫演變，理由最多一句），依 `openspec/config.yaml` 的常駐文件寫法約束。

- [ ] 4.1 改 `docs/development/architecture.mdx`：§技術選型前端列改 React Router v7；§部署與維運「CI 安全掃描」列改為前端不留任何豁免；決策紀錄加一列，並把 2026-12-02 那列所指的「暫時豁免」維持原樣（它是歷史紀錄）。驗證：`rg "React Router v6|ignoreGhsas|GHSA-x8j4" docs/development/architecture.mdx` 只剩決策紀錄的歷史列。
- [ ] 4.2 改 `docs/development/adr/005-frontend-architecture.mdx`（Context 內與 D1 的版本字樣，決策紀錄加一列）與 `docs/development/rules/frontend-agent-rules.mdx`（前提的「版本與框架」列，決策紀錄加一列）。驗證：兩檔 `rg "React Router v6"` 只剩歷史決策紀錄列。
- [ ] 4.3 改 `openspec/config.yaml` `rules.ui-design` 的「路由 React Router v6」為 v7。驗證：`rg "React Router v6" openspec/config.yaml` 為 0。
- [ ] 4.4 改 `.claude/agents/frontend-developer.md` 與 `.claude/agents/ui-ux.md` 的「路由 React Router v6」為 v7（只改版本字樣）。驗證：`rg "React Router v6" .claude/agents` 為 0。
- [ ] 4.5 檢查 `frontend/nginx.conf`、`.notecraft/components/architecture-container-view.tsx`、`.github/workflows/ci.yml` 註解：它們只寫 React Router 而不帶版本字樣，內容仍正確則不改。驗證：`rg "React Router v6|react-router-dom" frontend/nginx.conf .notecraft .github` 為 0；`pnpm check:specs`（`node scripts/check-specs.mjs`）與 `pnpm exec prettier --check` 對所改檔案通過。

## 5. 整合驗證 [@frontend-developer]

- [ ] 5.1 跑完整 e2e：`pnpm --filter e2e test:static` 與 `pnpm --filter e2e test`，在空閒埠上單獨執行；驗證：全部旅程通過，重點 `e2e/account/session-guard.spec.ts`、`e2e/app-shell/workspace-tabs.spec.ts`、`e2e/app-shell/sidebar.spec.ts`、`e2e/admin/role-settings.spec.ts`、`e2e/admin/user-management.spec.ts`、`e2e/task-management/task-list-tabs.spec.ts`、`e2e/system-health/dev-gallery.spec.ts`、`e2e/system-health/dev-health.spec.ts`、`e2e/system-health/dev-pages.spec.ts`；沒有任何 e2e 斷言被修改。
- [ ] 5.2 把 ui-design R1 至 R13 逐條對到既有測試或瀏覽器比對，結果記進 `acceptance.md` 的覆蓋表（Q6、Q7）；找不到覆蓋的才補回歸測試（不改既有斷言）。對照如下，驗證：每條都有通過的測試或比對紀錄：
  - R1 路由表與萬用路徑導向：`frontend/src/app/router.test.tsx`；瀏覽器開未知路徑。
  - R2 判定中只畫底色：`router.test.tsx`；網路節流開 `/dashboard/dashboard`。
  - R3 未登入守門與上一頁：`router.test.tsx`、`e2e/account/session-guard.spec.ts`。
  - R4 已登入開公開頁與不經守門的頁面：`router.test.tsx`、`e2e/account/login-page.spec.ts`、`verify-email.spec.ts`、`google-callback.spec.ts`。
  - R5 `/` 與系統管理員守門：`router.test.tsx`、`e2e/admin/role-settings.spec.ts`、`user-management.spec.ts`。
  - R6 上一頁與歷史（replace 不新增歷史）：`router.test.tsx`、`e2e/account/session-guard.spec.ts`；瀏覽器登入後依序換頁再上一頁。
  - R7 查詢參數即檢視狀態：列表參數 hook 測試、`e2e/task-management/task-list.spec.ts`、`e2e/admin/user-management.spec.ts`。
  - R8 工作頁籤還原：`frontend/src/app/app-shell-layout.tabs.test.tsx`、`e2e/app-shell/workspace-tabs.spec.ts`、`e2e/task-management/task-list-tabs.spec.ts`。
  - R9 帶 state 的導向：`frontend/src/components/blocked-screen.test.tsx`、`frontend/src/pages/dev-gallery/blocked-flow.test.tsx`、`e2e/app-shell/sidebar.spec.ts`。
  - R10 分頁標題：瀏覽器逐頁比對（既有頁面測試若有斷言 `document.title` 則一併列入）。
  - R11 焦點與捲動：瀏覽器以鍵盤操作側欄換頁與頁籤切換，確認無空白一幀、焦點遺失或捲動跳動；`e2e/app-shell/workspace-tabs.spec.ts`。
  - R12 開發頁只在開發模式：`frontend/src/app/dev-tab-fixtures.test.tsx`、`e2e/system-health/dev-*.spec.ts`、1.4 的建置輸出檢查。
  - R13 展示頁返回連結與 `renderGallery()`：`frontend/src/pages/dev-gallery/blocked-flow.test.tsx`、`e2e/system-health/dev-gallery.spec.ts`。
- [ ] 5.3 最後彙整驗證：`rg "react-router-dom" frontend/ e2e/ package.json pnpm-lock.yaml` 為 0；`pnpm --filter frontend lint`、`typecheck`、`test`、`build` 全過；`pnpm audit --prod --audit-level high` 通過；`pnpm exec openspec validate react-router-v7 --strict` 通過。
