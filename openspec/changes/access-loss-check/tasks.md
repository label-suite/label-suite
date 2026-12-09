# Tasks

## 1. 共用判斷與呼叫點（前端）

- [x] 1.1 先寫 `isAccessLoss` 的單元測試於 `frontend/src/api/api-error.test.ts`，涵蓋 401、403 `PERMISSION_DENIED`（皆為 true），403 `CSRF_FAILED`、404 `NOT_FOUND`、非 http 類型（含 network、timeout、`invalidResponse` 帶 401 或 403 狀態碼）、`http` 無狀態碼、錯誤碼為 `null` 或空字串的 403（皆為 false），以及 `null`、`undefined`、非 `ApiError` 的值（皆為 false）；執行 `pnpm --filter frontend test -- api-error` 確認新測試因函式不存在而失敗 [@frontend-developer]
- [x] 1.2 在 `frontend/src/api/api-error.ts` 實作並匯出 `isAccessLoss`，以既有的 `isAuthError` 與 `classifyRejection` 組合，不新增檔案或 hook；`pnpm --filter frontend test -- api-error` 通過 [@frontend-developer]
- [x] 1.3 將 `frontend/src/features/admin/role-settings/use-role-matrix.ts` 的自有匯出刪除並改引用 `@/api/api-error`，`use-matrix-save.ts`、`role-audit-log-sheet.tsx` 同樣改引用 `@/api/api-error`；`grep -rn "isAccessLoss" frontend/src` 只出現在 `api/api-error.ts`、其測試與引用處，且沒有任何檔案從 `use-role-matrix` 引用它；移除 `use-role-matrix.ts` 中因此不再使用的 import（預期是 `classifyRejection`、`isAuthError`，保留 `isApiError`、`traceIdOf`，以 lint 結果為準）；這三個檔案沒有自己的測試檔，覆蓋它們的既有測試 `frontend/src/features/admin/role-settings/role-settings-read.test.tsx`、`role-settings-edit.test.tsx`、`role-settings-save.test.tsx`、`role-audit-log-sheet.test.tsx` 通過 [@frontend-developer]
- [x] 1.4 將 `frontend/src/features/admin/user-management/use-user-list.ts` 與 `frontend/src/features/admin/audit-log/audit-log-sheet.tsx` 的行內判斷換成 `isAccessLoss(error)`，移除不再使用的 `classifyRejection`、`isAuthError` import（`traceIdOf` 仍保留）；`use-user-list.ts` 沒有自己的測試檔，覆蓋它的既有測試 `frontend/src/features/admin/user-management/user-list.test.tsx` 與 `frontend/src/features/admin/audit-log/audit-log-sheet.test.tsx` 通過 [@frontend-developer]
- [x] 1.5 將 `frontend/src/features/admin/user-management/user-error-notice.ts` 的自寫狀態碼與錯誤碼比對換成 `isAccessLoss(value)`，前置的非 `ApiError`、`aborted` 分支與後續 `unexpected` 分支不動；其既有測試 `frontend/src/features/admin/user-management/user-error-notice.test.ts` 通過，且 401、403 `PERMISSION_DENIED`、403 `CSRF_FAILED`、404、5xx、網路中斷與逾時的結果與重構前一致 [@frontend-developer]
- [x] 1.6 本組不動 `frontend/src/features/account-profile/`、畫面、文案與 API；本單沒有 API 變更，不需要契約漂移檢查（`api:generate`）；執行 `pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build` 全數通過，並確認 `frontend/src/features/admin` 下沒有殘留自寫的失去權限判斷 [@frontend-developer]

## 2. 文件與工具評估（可平行）

本組與第 1 組沒有檔案重疊，可平行。依 issue #997 本文逐項評估，要補的就改、不用改的不動；每一項的結論（改或不改、理由一句）整理成清單交給 PR 說明。只補「失去權限的判斷用 `frontend/src/api/api-error.ts` 的 `isAccessLoss`」這類新增指引；規則文件中「檢查方式：待建置」的條目不得寫成已強制。

- [x] 2.1 評估 `.claude/agents/frontend-developer.md`：是否寫明判斷是否失去權限一律用共用函式 `isAccessLoss`；有必要則修改，驗證為 `git diff` 只含該指引，且 `pnpm check:specs` 通過；結論為不改時記下一句理由 [@technical-writer]
- [x] 2.2 評估 `.claude/agents/code-reviewer.md`：是否把「自己寫 401／403 判斷」列為審查項；有必要則修改，驗證同 2.1 [@technical-writer]
- [x] 2.3 評估 `.claude/skills/` 底下產生或審查前端程式的 skill（目前 `clarify`、`design-handoff` 提到 401／403，確認是否與前端產生程式有關）；有必要則修改，不相關則記錄理由 [@technical-writer]
- [x] 2.4 評估 `docs/development/rules/frontend-agent-rules.mdx`（F1、F5）與 `docs/development/rules/security-agent-rules.mdx`：是否記下單一入口；有必要則修改，不改任何「檢查方式」欄的狀態；結論為不改時記下一句理由；動到 `docs/` 時 `node scripts/check-citations.mjs --strict` 與 `pnpm check:specs` 通過（不在 worktree 跑 `notecraftapp build`，NoteCraft 的建置以 CI 的 `docs-site` job 為準） [@technical-writer]
- [x] 2.5 整理四項評估的結論清單（哪些改、哪些不改、理由各一句），供 PR 說明使用；驗證為清單涵蓋 2.1 至 2.4 全部檔案且與實際 `git diff` 一致 [@technical-writer]

## Workflow follow-up

以下是驗收與合併的參考資訊，不屬於實作 task。本單沒有改動任何規格頁的驗收標準，不列模組索引的實作進度更新。

- 全部 task 完成且工作區乾淨後，交由 code-reviewer 審查，再交由 acceptance-verifier 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收。
- 驗收要點：使用者管理、稽核抽屜、角色設定與其操作紀錄抽屜，在 401 與 403 `PERMISSION_DENIED` 時的畫面、守門導頁與通知都和重構前一致；403 `CSRF_FAILED` 仍不算失去權限；404、5xx、網路中斷與逾時的錯誤呈現不變；個人設定頁不在本單。
- 與 #998 合併：先合併的一方照常合併；後合併的一方先 `git merge origin/main` 解衝突、重跑第 1 組的檢查後再合併。
- 驗收通過後由 ops 執行歸檔，歸檔改動進同一張 PR；PR 說明寫出第 2 組的評估結論。
