# Tasks

## 1. 依現行流程同步移動前端程式、測試及文件引用

- [x] 1.1 依 `system-design.md` 逐檔映射與 `design.md` D1–D3，在同一個可建置單位搬移 70 個檔案。先保留原收集與匯出，完成下列組合、引用和對等驗證。[@frontend-developer]

  - 依下面落點與 `system-design.md` 的完整檔案清單，同時搬移程式、專用 helper 和對應測試。下列路徑均相對於 `frontend/src/features/`。

    | 功能               | 實作與測試的位置                                                                                                                                                                                                                                                                                                                                                                        |
    | :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `account-profile/` | `account-profile/email-change/email-change-view.tsx` 與 `account-profile/email-change/email-change-view.test.tsx`，`account-profile/google-link/google-link-section.tsx` 與 `account-profile/google-link/google-link-section.test.tsx`，`account-profile/notification-preferences/notification-section.tsx` 與 `account-profile/notification-preferences/notification-section.test.tsx` |
    | `auth/`            | `auth/login/login-view.tsx` 與 `auth/login/login-view.test.tsx`，`auth/registration/register-view.tsx` 與 `auth/registration/register-view.test.tsx`，`auth/password-recovery/reset-password-view.tsx` 與 `auth/password-recovery/reset-password-view.test.tsx`，`auth/email-verification/verify-email-view.tsx` 與 `auth/email-verification/verify-email-view.test.tsx`                |
    | `app-shell/`       | `app-shell/sidebar/sidebar-nav-model.ts` 與 `app-shell/sidebar/sidebar-nav-model.test.ts`，`app-shell/sidebar/use-sidebar-collapsed.ts` 與 `app-shell/sidebar/use-sidebar-collapsed.test.ts`。共用 `app-shell/route-declaration.ts`、對應測試及既有 `app-shell/workspace-tabs/` 保持原位                                                                                                |
    | `dashboard/`       | `dashboard/action-entry/action-entry-section.tsx`、`dashboard/action-entry/action-entry-card.tsx` 與 `dashboard/action-entry/action-entry-section.test.tsx`。共用 `dashboard/focus-ring.ts` 保持原位                                                                                                                                                                                    |
    | `system-health/`   | `system-health/health-status-panel.tsx`、`system-health/health-status-panel.test.tsx`、`system-health/to-health-view-state.ts` 與 `system-health/to-health-view-state.test.ts` 保持同放，核對根入口的語系註冊                                                                                                                                                                           |

  - 校正相對匯入、重匯出、測試 mock 的模組指定與資產引用，確認 `frontend/src/features/auth/login/google-g.svg` 和原檔內容一致。比對五個功能根 `index.ts` 的公開值與型別名稱，並用現有 lint 核對 F1 匯入方向和根入口。
  - 更新 `docs/diagrams/architecture/frontend-routes.mdx` 的實際路徑及決策紀錄。同步 `.notecraft/components/frontend-route-to-api.tsx` 的四筆引用，指向上表的 `login-view.test.tsx`、`register-view.test.tsx`，以及 `frontend/src/features/auth/login/use-login-controller.ts`、`frontend/src/features/auth/registration/use-register-controller.ts`。逐檔掃描設計系統及適用中的其他引用，記錄現行路徑核對結果。
  - 搬移前後各跑 `pnpm --filter frontend exec vitest list --no-static-parse --maxWorkers=2 --json <暫存輸出>`。依映射還原相對路徑，比對 `(file, name)` 排序多重集合及檔案數。執行 `node scripts/check-scenario-coverage.mjs --check-input`，以 `scanTestTags` 比對還原路徑後的 Scenario key、測試層、來源檔多重集合及格式檢查。結果對照 123 個測試檔、1,786 個展開案例、188 筆前端標記與 0 筆格式錯誤。
  - 驗證 `frontend/src/features/account-profile/use-profile-data.ts` 及 `frontend/src/app/profile-page.test.tsx` 既有的 #886 首次等待與兩種通知重試結果，一併執行搬移後的 `frontend/src/features/account-profile/notification-preferences/notification-section.test.tsx`。既有路由、工作頁籤、登入狀態與開發健康頁的測試照常執行。
  - 通過 `pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`、`pnpm check:specs`、`pnpm exec notecraftapp build docs --rebuild`。執行 `pnpm --filter frontend api:generate` 後，用 Git 差異及狀態核對 `frontend/src/api/generated/` 與基準相同。

## Workflow follow-up

- 程式審查通過後，以現行設定執行 `pnpm --dir e2e exec playwright test account/ app-shell/ dashboard/`，核對登入與守門、個人設定、信件驗證、側欄及頁籤、儀表板的既有旅程。將指令、環境、案例數、退出碼以及任何重跑結果寫進 `acceptance.md`，一併保存收集、Scenario、公開入口、引用和 #886 回歸證據。以既有技術及行為驗收項記錄結果，`docs/specs/` 新增產品驗收項為不適用。
- 驗收通過後用 OpenSpec 歸檔，並在 PR Test Plan 保留測試與 CI 證據。
