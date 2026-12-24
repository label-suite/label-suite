# Tasks

依據：行為看 `specs/auth-guard/spec.md`，做法看 [design.md](./design.md)（下稱 D）。一位前端開發者，照順序做。

- 只改 `frontend/src/features/auth/route-guards.tsx`、下面列出的測試與 `docs/diagrams/architecture/frontend-routes.mdx`。
- 先紅再綠：在還沒修補的程式上跑過並記下失敗的樣子。不加固定等待，測試標題不帶驗收編號。
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`

## 1. 守門

- [ ] 1.1 新增 `frontend/src/app/route-guards.history.test.tsx`，用真的 `createAppRouter()` 與 `App`，在路由剛換成 `/dashboard/dashboard` 的那一刻觸發上一頁。第二筆紀錄由路由前往產生，不用整頁載入，並斷言兩筆的 `location.key` 不同（D1）。先寫「連按兩次上一頁也會進儀表板」（紀錄的筆數不變、停在儀表板之後位置不再改變，另以 `StrictMode` 跑一次；不數取代了幾次）與「連按兩次上一頁不再取用邀請連結」；第一則在修補前**必須失敗**，不失敗就停下來回報。再在 `PublicOnlyRoute` 的 `<Navigate>` 加 `key={location.key}`（D1、D2）。驗證：該檔、`frontend/src/app/login-page.task-invitation.test.tsx`、`frontend/src/app/task-invitation-gate.test.tsx`、`frontend/src/app/app-shell-layout.history.test.tsx`、`frontend/src/app/app-shell-layout.history-owner.test.tsx` 通過，後四個不改 [@frontend-developer]
- [ ] 1.2 同一個測試檔各加一則：看過兩個需要登入的頁面之後登入狀態結束，連按兩次上一頁（`RequireAuthRoute`）；看過兩個系統管理頁之後被降級，連按兩次上一頁（`RequireSystemAdminRoute`）。**紅了**：加同樣的 `key`，並停下來請 `planner` 把那一則寫進 `auth-guard` 的 delta。**綠的**：程式不動，測試留著，在 PR 寫出是哪一個、怎麼試的（D3）。驗證：該檔與前端檢查通過 [@frontend-developer]

## 2. 真的瀏覽器

- [ ] 2.1 新增 `e2e/account/public-route-back.spec.ts`：登入頁、註冊頁、登入，再按上一頁；以頁面內的程式在歷史紀錄換成儀表板的那一刻觸發第二次上一頁；這個攔截只用一次，第一次換掉之後就移除，免得之後的取代又觸發上一頁。看得到儀表板、網址是 `/dashboard/dashboard`。修補前要失敗。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx` §登入狀態與守門 的那一列與決策紀錄。驗證：`cd e2e && pnpm exec playwright test account/public-route-back.spec.ts --repeat-each=10` 全部通過；`account/task-invitation-expiry.spec.ts`（不改）、`account/session-guard.spec.ts`、`app-shell/tab-history-back.spec.ts` 通過；`pnpm --filter e2e test:static`、`pnpm check:specs`、`pnpm exec openspec validate public-route-redirect --strict` 通過 [@frontend-developer]

## Workflow follow-up

- 完成後做一次程式審查與一次 Codex 審查，再驗收；完整的測試以 pull request 的 CI 確認。
