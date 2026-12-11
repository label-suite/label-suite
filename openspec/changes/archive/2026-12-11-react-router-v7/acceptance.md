# Acceptance

## 驗收：react-router-v7

結論：通過

本 change 只把前端路由套件由 React Router v6 升到 v7，行為不得改變（Q2、Q5：`skip_specs: true`，沒有 spec delta）。判定依據是既有主規格 Scenario 的測試不改斷言且全數通過，加 R1–R13 的瀏覽器比對。後端、API、資料模型、`docs/specs/`、原型與 token 都沒動（`git diff origin/main...HEAD --name-only` 只有 frontend、docs、openspec、.claude、.github、.notecraft 與 pnpm 檔）。

### Scenario 結果

沒有新增或修改的 Scenario。下列四個既有 capability 的 Scenario 證明行為未變：

| capability（主規格） | 證明行為未變的測試                                                                                                                                          | 結果 |
| :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| `frontend-routing`   | `frontend/src/app/router.test.tsx`、`dev-tab-fixtures.test.tsx`、列表參數 hook 測試；e2e `system-health/dev-*`；建置輸出不含 `/dev/`                        | 通過 |
| `auth-guard`         | `router.test.tsx`、`blocked-screen.test.tsx`；e2e `account/session-guard` 17、`account/login-page` 35、`admin/role-settings` 11、`admin/user-management` 18 | 通過 |
| `workspace-tabs`     | `app-shell-layout.tabs.test.tsx` 35；e2e `app-shell/workspace-tabs` 58、`task-management/task-list-tabs` 31                                                 | 通過 |
| `app-shell-sidebar`  | `blocked-flow.test.tsx`、e2e `app-shell/sidebar` 39                                                                                                         | 通過 |

e2e 結果取自 5.1 的紀錄（462 passed，0 failed，0 flaky，單獨在空閒埠 5291／8291 執行）；驗收者沒有重跑完整 e2e，因為沒有可疑之處，且下方獨立重驗與其一致。

### 規格頁驗收標準覆蓋

不適用：本 change 是技術升級，不影響任何 `docs/specs/` 規格頁，也沒有從其他規格頁接手的 Scenario，`clarification.md` 沒有「移出本次的驗收標準」。

### Decision Table

沒有端點或授權變更，授權矩陣不適用。路由行為的情境組合如下，全部已有自動化測試覆蓋（見 R1–R13 表）：

| 登入狀態／角色 | 動作                               | 預期                                  | 驗證                                   |
| :------------- | :--------------------------------- | :------------------------------------ | :------------------------------------- |
| 未登入         | 開受保護頁、未知路徑               | 導到 `/account/login`，上一頁不回原頁 | router.test、session-guard、瀏覽器比對 |
| 已登入         | 開 `/account/login`、`/`、未知路徑 | 導到 `/dashboard/dashboard`           | router.test、瀏覽器比對                |
| 平台成員       | 開系統管理員頁                     | 導到 `/dashboard/dashboard`           | router.test、admin e2e、瀏覽器比對     |
| 系統管理員     | 開系統管理員頁                     | 進入該頁                              | admin e2e                              |
| 判定登入狀態中 | 開受保護頁                         | 只畫底色，不出現外殼或內容            | router.test、瀏覽器比對                |
| 重新整理       | 有多個工作頁籤                     | 頁籤與作用中頁籤還原                  | tabs 測試、e2e                         |

### 畫面對照

本次無 UI 變更（Ready gate：不改畫面、原型或 token）。分支與 `main` 的瀏覽器逐幀比對見下方 R1–R13 表，結果相同。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                            | 結果             |
| :----------------- | :------------------------------------------------------------------------------------------------------------------ | :--------------- |
| 5 任務設定驅動     | diff 只動路由匯入、依賴與文件，沒有任務類型或 `input_type`／`outputs[]` 相關程式；沒有可換的組合                    | 通過（不受影響） |
| 6 測試集答案不外露 | 沒有後端、端點、回應或新畫面的變更（api-contract.md 無變更；diff 不含 backend）；標記員可達的網路回應與頁面內容不變 | 通過（不受影響） |

### DoD

| 項目                  | 指令與結果                                                                                                                                                                                                                    | 結果       |
| :-------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| 前端測試              | `pnpm --filter frontend test`：170 files、2853 tests 全過                                                                                                                                                                     | 通過       |
| lint／型別            | `pnpm --filter frontend lint`（max-warnings 0）、`pnpm --filter frontend typecheck` 皆無錯誤                                                                                                                                  | 通過       |
| build                 | `pnpm --filter frontend build` 成功；輸出中 `registerDevTabFixtureText`、`/dev/`、`dev/tabs`、`dev/gallery`、`dev/health` 命中 0                                                                                              | 通過       |
| e2e                   | 見 5.1：462 passed（驗收者未重跑）                                                                                                                                                                                            | 通過       |
| 依賴稽核              | `pnpm audit --prod --audit-level high`：No known vulnerabilities found，退出碼 0，且已無任何豁免                                                                                                                              | 通過       |
| 舊套件清除            | `rg -l react-router-dom frontend/ e2e/ package.json pnpm-lock.yaml .github docs openspec/config.yaml .claude` 只命中 `frontend/eslint.config.js`（限制）與 `frontend/build/eslint-config.test.ts`（探針），皆為允許的防護例外 | 通過       |
| openspec／規格檢查    | `pnpm exec openspec validate react-router-v7 --strict` 通過；`pnpm check:specs` docs OK                                                                                                                                       | 通過       |
| Alembic、openapi.json | 沒有後端或資料庫變更，SQLite 與 PostgreSQL 皆不適用                                                                                                                                                                           | 不適用     |
| 文件站建置            | 只改版本字樣與決策紀錄列，`check:specs` 通過；未另跑文件站建置，以 CI 為準                                                                                                                                                    | 通過（CI） |

### 人工驗收步驟（留作紀錄）

1. **啟動**：不設 `DATABASE_URL`（走 SQLite）。後端：`cd backend && uv run alembic upgrade head`，再依骨架 change 的方式在空閒埠啟動（本次用 `http://localhost:8291`）。前端：`cd frontend && VITE_API_BASE_URL=http://localhost:8291 pnpm dev --port 5291`，網址 `http://localhost:5291`。不要佔用 4330。
2. **身分**：用專案 seed 的測試帳號（Email 加密碼，取自 seed 腳本與 `e2e/shared/fixtures/`）：一個系統管理員、一個平台成員。
3. **畫面**：未登入開 `/dashboard/dashboard` 與 `/no-such-page/x`；登入後開 `/account/login`、`/`、`/admin/user-management`；側欄切到任務列表再按上一頁、下一頁；開多個工作頁籤後重新整理；在任務列表改篩選與分頁再重新整理；開 `/dev/gallery`（僅開發模式）。
4. **預期**：未登入都停在 `/account/login`，上一頁不回受保護頁；已登入開登入頁與 `/` 都到 `/dashboard/dashboard`；平台成員開管理員頁回到 `/dashboard/dashboard`；判定中只有底色；重新整理後頁籤與作用中頁籤不變；篩選與分頁寫在網址上並可還原；分頁標題是「Label Suite — 頁名」；換頁沒有空白幀，焦點與捲動不跳。
5. **失敗路徑**：平台成員直接輸入系統管理員網址（預期導回儀表板）；以 `pnpm --filter frontend build` 的產物預覽時，`/dev/gallery` 應落到未知路徑的導向。
6. **收尾**：停掉前端與後端程序；SQLite 檔不提交。

### 缺陷

無。

### 觀察

1. 從側欄換到任務列表後按上一頁，分支與 `main` 行為相同，不是這次升級帶來的；這是否為工作頁籤的設計不在本 change 範圍。
2. `main` 的側欄逐幀紀錄多一幀中間狀態（焦點到連結但路徑尚未變），分支沒有；兩邊都沒有空白幀、焦點遺失或捲動跳動。

### 待處理

無。

---

以下為 frontend-developer 的整合驗證紀錄（tasks 5.1、5.2）。

## 整合驗證（tasks 5.1）

| 項目         | 指令                                                                                                      | 結果                                                                                                          |
| :----------- | :-------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| e2e 靜態檢查 | `pnpm --filter e2e test:static`                                                                           | 49 tests，49 pass，0 fail                                                                                     |
| 完整 e2e     | `E2E_BASE_URL=http://localhost:5291 E2E_API_URL=http://localhost:8291 pnpm --filter e2e test`（單獨執行） | 462 passed，0 failed，0 flaky：setup 1、chromium 441、matrix-exclusive 16、matrix-ceiling 3、matrix-corrupt 1 |

重點旅程全數通過（以 list reporter 的通過列數計）：`account/session-guard` 17、`app-shell/workspace-tabs` 58、`app-shell/sidebar` 39、`admin/role-settings.spec` 11、`admin/user-management.spec` 18、`task-management/task-list-tabs` 31、`system-health/dev-gallery` 8、`system-health/dev-health` 1、`system-health/dev-pages` 4。e2e 斷言沒有修改。

## ui-design R1–R13 覆蓋（tasks 5.2）

瀏覽器比對用一支不提交的暫時 Playwright spec（錄影開啟），同一支 spec 分別對本分支與 `main`（bb58f855，React Router v6）的前端執行，後端相同。逐幀紀錄以 `requestAnimationFrame` 每幀取路徑、主標題、外殼導覽、焦點元素、`scrollY` 與 `document.title`，連續相同的幀合併。兩邊的觀察結果除註明處外完全相同。

| 編號                                   | 既有測試（本分支全數通過）                                                                                                                                                | 瀏覽器比對（分支 = main）                                                                                                                                                                                                 |
| :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1 路由表與萬用路徑                    | `frontend/src/app/router.test.tsx` 78 passed                                                                                                                              | 未登入開 `/no-such-page/x` → `/account/login`；已登入 → `/dashboard/dashboard`                                                                                                                                            |
| R2 判定中只畫底色                      | `router.test.tsx`                                                                                                                                                         | 攔住 `GET /api/v1/current-session` 時：主導覽 0、`h1` 0、帳號資訊 0；放行後外殼出現                                                                                                                                       |
| R3 未登入守門與上一頁                  | `router.test.tsx`；e2e `account/session-guard` 17 passed                                                                                                                  | 未登入開 `/dashboard/dashboard` → `/account/login`（無 query）；上一頁不回原頁（仍在 `/account/login`）                                                                                                                   |
| R4 已登入開公開頁、不經守門的頁面      | `router.test.tsx`；e2e `account/login-page` 35、`verify-email.spec` 5、`google-callback` 5 passed                                                                         | 已登入開 `/account/login` → `/dashboard/dashboard`                                                                                                                                                                        |
| R5 `/` 與系統管理員守門                | `router.test.tsx`；e2e `admin/role-settings.spec` 11、`admin/user-management.spec` 18 passed                                                                              | 平台成員開 `/admin/user-management`、`/admin/role-settings`、`/` 都 → `/dashboard/dashboard`                                                                                                                              |
| R6 上一頁與歷史                        | `router.test.tsx`；e2e `account/session-guard`                                                                                                                            | 側欄換頁到任務列表後按上一頁、下一頁：分支與 main 都停在 `/task-management/task-list`，`history.length` 都是 8（見觀察 1）                                                                                                |
| R7 查詢參數即檢視狀態                  | `use-task-list-params.test.tsx` 28、`use-user-list-params.test.tsx` 21 passed；e2e `task-management/task-list.spec` 15、`admin/user-management.spec` 18 passed            | —                                                                                                                                                                                                                         |
| R8 工作頁籤還原                        | `app-shell-layout.tabs.test.tsx` 35 passed；e2e `app-shell/workspace-tabs` 58、`task-management/task-list-tabs` 31 passed                                                 | 重新整理後頁籤與作用中頁籤相同：`儀表板:true, 任務列表, 角色設定, 使用者管理`                                                                                                                                             |
| R9 帶 state 的導向                     | `blocked-screen.test.tsx` 10、`blocked-flow.test.tsx` 4 passed；e2e `app-shell/sidebar` 39 passed                                                                         | —                                                                                                                                                                                                                         |
| R10 分頁標題                           | `router.test.tsx`（17 處 `document.title`）、`task-list-page.test.tsx`（4）6 passed、`profile-page.test.tsx`（4）36 passed、`dev-tab-fixtures.test.tsx`（1）11 passed     | 儀表板「Label Suite — 儀表板」、任務列表「Label Suite — 任務列表」；逐幀標題只從舊頁換到新頁，沒有閃回                                                                                                                    |
| R11 焦點與捲動                         | e2e `app-shell/workspace-tabs` 58 passed                                                                                                                                  | 鍵盤聚焦側欄「任務管理」按 Enter：每一幀都有主標題與外殼，沒有空白幀；換頁後焦點仍在連結 `A:任務管理`，`scrollY` 0。鍵盤在頁籤「儀表板」按 Enter：焦點在 `BUTTON#workspace-tab[tab]`，`scrollY` 0，沒有空白幀（見觀察 2） |
| R12 開發頁只在開發模式                 | `dev-tab-fixtures.test.tsx` 11 passed；e2e `system-health/dev-*` 13 passed；建置輸出 `/dev/`、`dev/tabs`、`dev/gallery`、`dev/health`、`registerDevTabFixtureText` 命中 0 | 夾具專屬字串不在建置輸出；17 條一般字串兩邊建置都有（與 main 相同）                                                                                                                                                       |
| R13 展示頁返回連結與 `renderGallery()` | `blocked-flow.test.tsx` 4 passed；e2e `system-health/dev-gallery` 8 passed                                                                                                | —                                                                                                                                                                                                                         |

觀察：

1. 從側欄換到任務列表後按上一頁，分支與 `main` 都停在任務列表，兩邊行為相同，不是這次升級帶來的。這是不是工作頁籤刻意的設計，不在本 change 範圍，這裡只記錄。
2. `main` 的側欄逐幀紀錄多一幀「焦點已到連結、路徑仍是儀表板」；分支的聚焦與 Enter 落在同一幀，所以沒有這個中間幀。兩邊都沒有空白幀、焦點遺失或捲動跳動。

可重跑：把暫時 spec 放到 `e2e/app-shell/` 下，執行 `E2E_BASE_URL=http://localhost:5291 E2E_API_URL=http://localhost:8291 pnpm --filter e2e exec playwright test --project=chromium app-shell/<spec>`；對 `main` 比對時先在 5291 啟動 `main` 的 Vite（`VITE_API_BASE_URL=http://localhost:8291`），Playwright 會沿用它。錄影與截圖不提交。
