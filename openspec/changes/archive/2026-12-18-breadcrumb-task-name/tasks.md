# Tasks

沒有後端、API、資料表或 migration 的異動（`api-contract.md`），所以沒有 `[@backend-developer]`、`[@dba]` task，也沒有「重新產生 openapi.json」的 task；契約零差異在 4.2 驗證。`frontend-routes.mdx` 已於 906c3153 校正（clarification P1），不在本清單。

## 1. 標頭改用任務名稱與單元測試

- [x] 1.1 先改寫 `frontend/src/features/task-management/task-detail/task-detail-header.test.tsx`，再改 `task-detail-header.tsx` 與 `task-detail-view.tsx`（`ready` 狀態麵包屑第二節用 `name`，`task-detail-view.tsx` 改傳 `name`，沿用 `frontend/src/components/ui/breadcrumb.tsx` 的 `BreadcrumbPage`，不改共用原語；`id` 若標頭已不使用則自 `TaskDetailHeaderState` 移除；`task-detail-header.tsx` 約第 23、55–57 行仍寫「任務編號」的文件註解一併改為任務名稱）。測試涵蓋：`[03-03-S12]` 麵包屑「任務管理 / 任務名稱」在 `nav` 內、第二節與 h1 同名、`aria-current="page"`、不是連結；`[03-03-S334]` 單元補長名稱的文字與 `title` 等於完整名稱（截斷與 `scrollWidth` 只在 e2e 驗）；`[03-03-S349]` 貼在既有「shows two skeleton bars…」與「任務不存在時標頭不顯示名稱」兩條。驗證：`pnpm --dir frontend exec vitest run src/features/task-management/task-detail/task-detail-header.test.tsx` 通過 [@frontend-developer]
- [x] 1.2 在 `task-detail-header.test.tsx` 補 `[03-03-S350]` 單元測試：先以繁體中文渲染標頭、記下麵包屑第二節與 h1 文字，切換 i18n 語言為英文後重繪，兩者文字不變，只有「任務管理」與 `nav` 的 `aria-label` 隨語言變（不新增 i18n key）。驗證：同一個 vitest 指令通過，且不新增 `frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json` 的 key [@frontend-developer]

## 2. e2e 測試與 ledger

- [x] 2.1 改 `e2e/task-management/task-detail.spec.ts`：`[03-03-S12]` 的麵包屑斷言由 `任務管理/${task.id}` 改為 `任務管理/${task.name}`，並斷言第二節與 h1 同名；`[03-03-S334]` 改名為「窄螢幕的長名稱單行截斷」，改用既有 e2e 建任務方式（`e2e/shared/` 的 helper 或建立 API）建名稱長到 375 寬放不下的任務（不放寬名稱驗證），斷言第二節單行（高度與單行相同）、`title` 等於完整名稱、`scrollWidth` 不大於視窗寬（沿用 `expectNoSideScroll`）。驗證：e2e 命令見 4.1，兩條通過 [@frontend-developer]
- [x] 2.2 在既有測試的標籤後面追加 `[03-03-S349]`（不取代原有標籤）並確認三種情況的麵包屑斷言存在：`e2e/task-management/task-detail.spec.ts` 約第 610–628 行的載入中測試（斷言 `breadcrumb` 只有「任務管理」）、`e2e/task-management/task-detail-access.spec.ts` 的 `[03-03-S14]`（找不到）與 `[03-03-S07]`（無權限面板，經 `expectDenied`、`expectFallbackHeader` 斷言麵包屑只有「任務管理」）。驗證：三條測試通過，`node scripts/check-scenario-coverage.mjs --page 03-03` 顯示 S349 已有測試 [@frontend-developer]
- [x] 2.3 在 `e2e/task-management/task-detail.spec.ts` 新增 `[03-03-S350]` 旅程：專案負責人進入任務，記下麵包屑第二節與 h1 文字，點標頭的語言切換（`page.getByRole("banner").getByTestId("lang-toggle")`，同 `e2e/task-management/task-list-layout.spec.ts`），斷言麵包屑第二節與 h1 文字不變，「任務管理」隨語言變。驗證：e2e 通過 [@frontend-developer]
- [x] 2.4 `scenario-ledger.json` 補 owner：S12、S334、S349、S350 同時被單元與 e2e 標到的 ID 各補 `owner: "e2e"` 與 note（說明兩層都驗證 Then，e2e 為使用者看到的畫面）；`03-03-S12` 已有的 `partial` 項加上 `"owner": "e2e"`，保留 `status: partial` 與 `issue: 768`，`note` 改寫成一句話同時說明 e2e 為 owner 與回合數交 #768。驗證：`node scripts/check-scenario-coverage.mjs --page 03-03` 對 S12、S334、S349、S350 沒有 `NO_OWNER`、`OWNER_UNTAGGED`、`OWNER_NOT_NEEDED`、`UNMATCHED`，且 #768 仍為 open [@frontend-developer]

## 3. 原型註解

- [x] 3.1 只改 `design/prototype/pages/task-management/task-detail.html` 兩處註解：約第 73 行 CSS 區註解與約第 1936 行 `bcCurrent` 旁註解的「Q56（#763 第 22 條）編號完整顯示」改為引用 Q81 的任務名稱說法；不動任何程式或其他段落。驗證：`git diff -- design/prototype/pages/task-management/task-detail.html` 只有註解行，且 `pnpm check:specs` 通過 [@frontend-developer]

## 4. 驗證

- [x] 4.1 跑全套驗證並記錄輸出：`pnpm --dir frontend exec vitest run src/features/task-management/task-detail src/app/task-detail-page.settings.test.tsx`、`pnpm --dir frontend lint`、`pnpm --dir frontend typecheck`；e2e 設 `E2E_BASE_URL` 與 `E2E_API_URL` 指到空閒的埠後跑 `e2e/task-management/task-detail.spec.ts` 與 `task-detail-access.spec.ts`；e2e 靜態檢查（T1 位置、T8 固定等待與寫死埠號）通過；`node scripts/check-scenario-coverage.mjs --page 03-03`。驗證：以上全部通過或只報告既有、與本 change 無關的 findings [@frontend-developer]
- [x] 4.2 `pnpm check:specs` 通過；`git diff` 確認 `backend/openapi.json` 與前端產生的 client／型別零差異、沒有動到 `backend/`。驗證：指令輸出與 diff 為空 [@frontend-developer]
