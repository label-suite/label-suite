# Tasks

驗證指令依 `openspec/config.yaml` 的 `operations.apply.guidance`。共用層檔案（依 AGENTS.md Dispatch）：`frontend/src/components/ui/toast.tsx`、`frontend/src/features/app-shell/toast-store.ts`、`frontend/src/components/app-shell/types.ts`，都在群組 3。

## 1. 後端：稽核紀錄與資料列取同一個時間

- [x] 1.1 先寫會失敗的時間一致性測試，再改程式（TDD）。測試 `backend/tests/integration/admin/test_role_matrix_save.py`：以 `RoleSettingsService(role_db, clock=lambda: T)` 建構（`T` 取 2020 年的固定時間），儲存一次有變更的矩陣，斷言 `audit_events.occurred_at`、被改格的 `updated_at`、版本列的 `updated_at` 三者等於 `T`；另寫無差異儲存不寫事件且版本不加、會計次的時鐘整次只被取用一次。時間比較沿用該檔既有的 `populate_existing` 與 aware／naive 處理。先跑確認 `occurred_at` 那一條失敗，再改 `backend/app/modules/admin/service/role_settings.py`：建構子以 `registry: AuditRegistry = AUDIT_REGISTRY` 取代 `recorder`，每次儲存現建 `AuditRecorder(registry=…, clock=lambda: now)`。既有測試（含 `backend/tests/integration/admin/test_role_matrix_save_failures.py`）不改且全過 [@backend-developer]
- [x] 1.2 驗證：`cd backend && uv run ruff check . && uv run ruff format --check .`、`cd backend && uv run mypy --strict app`、`cd backend && uv run pytest -m 'not redis'`（SQLite）、`cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -m 'not redis'`（PostgreSQL，0 skipped）；回報 pytest 摘要與 skipped 數量 [@backend-developer]
- [x] 1.3 重新產生 `backend/openapi.json` 與前端型別並確認與 `api-contract.md` 一致（預期無差異）：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`；在 repo 根目錄 `pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated` [@backend-developer]
- [x] 1.4 `docs/diagrams/architecture/backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 依實作校正；預期無異動，確認並在提交說明寫明 [@backend-developer]

## 2. 前端：抽出稽核抽屜的共用狀態元件

先做本組再做群組 3：兩組都在同一個 worktree 跑全前端的驗證，且都可能校正 `frontend-routes.mdx`，所以依序進行。

- [ ] 2.1 新增 `frontend/src/features/admin/audit-log/audit-log-read-failed.tsx`（`AuditLogReadFailed`，props `error`、`onRetry`）與 `frontend/src/features/admin/audit-log/audit-log-loading.tsx`（`AuditLogLoading`，props `count`），測試同目錄 `audit-log-read-failed.test.tsx`、`audit-log-loading.test.tsx`。先寫測試並確認它失敗，再實作元件（TDD）。測試斷言「平台暫時沒有回應」、追蹤碼行、「重試」呼叫 `onRetry`；`aria-busy="true"`、`role="status"` 的 `sr-only`「載入中」與骨架數量等於 `count`。位置與 props 依 `ui-design.md` 元件樹；不收 className 與文案 props [@frontend-developer]
- [ ] 2.2 `frontend/src/features/admin/audit-log/audit-log-sheet.tsx` 與 `frontend/src/features/admin/role-settings/role-audit-log-sheet.tsx` 改用上面兩個元件，刪掉各自重複的橫幅與骨架；外框、Esc 的 `onKeyDown`、查詢、分頁、錯誤顯示判斷與重試動作維持不動。既有 `audit-log-sheet.test.tsx`、`role-audit-log-sheet.test.tsx` 不改且全過 [@frontend-developer]
- [ ] 2.3 驗證：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`；既有測試全過即證明畫面與行為不變；契約漂移檢查：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated` [@frontend-developer]
- [ ] 2.4 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`：`UserManagementPage` 與 `RoleSettingsPage` 兩列的元件欄補 `AuditLogReadFailed`、`AuditLogLoading`，並照該檔「決策紀錄」寫法加一列 [@frontend-developer]

## 3. 前端：收斂通知型別（接在群組 2 之後）

- [ ] 3.1 在 `frontend/src/components/ui/toast.tsx` 新增並匯出 `ToastNotice`（`variant: ToastVariant`、`message`、`description?`、`traceId?: string | null`、`placement?: ToastPlacement`，JSDoc 保留 D4、D7 那版），不動 `Toast` 元件 props；測試 `frontend/src/components/ui/toast.test.tsx` 補一則以 `ToastNotice` 型別建立通知物件的案例（四種 `variant` 與 `traceId: null` 都能通過）。先寫測試並確認它失敗（型別尚未匯出），再加型別（TDD）；型別斷言由 `pnpm --filter frontend typecheck` 檢查（`frontend/tsconfig.json` 的 `include` 含 `src`，涵蓋測試檔）。既有案例全過 [@frontend-developer]
- [ ] 3.2 三處改為延伸 `ToastNotice`：`frontend/src/features/admin/notice.ts`（`AdminNotice = ToastNotice`）、`frontend/src/features/app-shell/toast-store.ts`（`ToastRequest = ToastNotice`，`ToastEntry` 不動）、`frontend/src/components/app-shell/types.ts`（`ShellNotice = ToastNotice & { key: number }`，`variant` 取自 `ToastVariant`）。三個既有名稱保留，使用端匯入與簽章不變。既有測試 `frontend/src/features/app-shell/toast-store.test.ts`、`frontend/src/components/app-shell/app-shell.test.tsx` 與 `frontend/src/features/admin/` 下的測試不改且全過 [@frontend-developer]
- [ ] 3.3 驗證：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`；契約漂移檢查同 2.3 [@frontend-developer]
- [ ] 3.4 `docs/diagrams/architecture/frontend-routes.mdx` 依實作校正；預期無異動（路由表與骨架不變），確認並在提交說明寫明 [@frontend-developer]

## 4. 文件：同步規則與 agent 檔（clarification D5）

- [ ] 4.1 `docs/development/rules/backend-agent-rules.mdx` B13 正例補上「同一次操作只取一次 `now`，同時用於資料列與稽核寫入」 [@technical-writer]
- [ ] 4.2 `.claude/agents/backend-developer.md`（第 92、120 行的 B13 項）與 `.claude/agents/code-reviewer.md`（第 46 行的 B13 項）各補一句同樣的內容 [@technical-writer]
- [ ] 4.3 `docs/development/rules/frontend-agent-rules.mdx` F5 補上「通知的中性型別只定義一次（`frontend/src/components/ui/toast.tsx` 的 `ToastNotice`），各處延伸它」 [@technical-writer]
- [ ] 4.4 驗證：`pnpm check:specs` 通過；`notecraftapp build` 不在本機跑，以 PR 的 CI `docs-site` job 為準；其餘不改的檔案與理由（`frontend-developer.md`、`dba.md`、`ui-ux.md`、`acceptance-verifier.md`、`.claude/skills/`、稽核抽屜共用元件不入規則）留給 PR 說明 [@technical-writer]

## Workflow follow-up

以下是審查、驗收與歸檔的參考資訊，不屬於實作 task。

- 全部 task 完成且工作區乾淨後，交由 Codex（`codex exec`，經 `codex:codex-rescue`）審查，結果留在 PR 上；Critical／High 由實作角色另開 commit 修正。
- 由 `acceptance-verifier` 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收：對照 `role-settings` delta 的每個 Scenario；本單沒有畫面變更，「畫面對照」改驗兩個抽屜的載入中與讀取失敗與 `main`（`177a1bb6`）一致，依 `ui-design.md` §版面與控制項對照。
- 驗收通過後由 `ops` 執行 `/opsx:archive`，把 `role-settings` 的 delta 同步進主規格，歸檔改動進同一張 PR，在合併之前完成。
- PR 說明要寫 clarification D5 的評估結論（哪些要改、哪些不用改、理由各一句），並列出 D1、D2 另開的 #1012，以及 D7 回報的 Esc 既有差異。
- 合併後 #730 才能開工（Dispatch 不並行共用層）。
