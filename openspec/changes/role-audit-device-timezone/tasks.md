# Tasks

## 1. 前端：操作紀錄時間改依裝置時區

- [x] 1.1 依 design D2，先改測試：在 `frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx` 把「shows Taipei time even when the device is in Tokyo (Q29)」改成東京裝置顯示東京當地時間（`occurredAt` 為 `2026-12-08T02:30:00Z`，預期 `2026-12-08 11:30`），標註 `[06-02-S61]`、名稱不再提台北與 Q29，模擬方式比照 `frontend/src/features/admin/audit-log/audit-log-sheet.test.tsx` 的 `[06-01-S57]`；同一則測試更新檔頭註解（第 4 行）中 Q29 的時間敘述，改為依 Q38。spec delta 的東京裝置那一條 AND，由另一則單筆紀錄的測試驗證，那則測試同樣標 `[06-02-S61]`，比照 `[06-01-S57]`；不加台北裝置案例、不加 e2e。跑 `pnpm --filter frontend test -- role-audit-log-sheet`，確認新預期在改實作前失敗。[@frontend-developer]
- [x] 1.2 依 design D1，改 `frontend/src/features/admin/role-settings/role-audit-log-entry-list.tsx`：移除台北時區常數與其註解（含檔頭註解中的「Taipei time」字樣），時間改用 `formatLocalDateTime(entry.occurredAt)`（`frontend/src/lib/date.ts`），不新增格式化函式。跑 `pnpm --filter frontend test -- role-audit-log-sheet` 通過。[@frontend-developer]
- [x] 1.3 前端整體檢查：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build` 全數通過；本單沒有 API 變更，不需契約漂移檢查；`grep -rn "Asia/Taipei" frontend/src/features/admin/role-settings` 在實作檔 `role-audit-log-entry-list.tsx` 沒有結果，測試檔 `role-audit-log-sheet.test.tsx` 裡唯一的一筆，是 S74 測試刻意固定的裝置時區（讓預期值不受執行機器時區影響）；`pnpm check:specs` 通過。[@frontend-developer]

## Workflow follow-up

以下是驗收與歸檔的參考資訊，不屬於實作 task。

- 全部 task 完成且工作區乾淨後，交由 Codex（`codex exec`，經 `codex:codex-rescue`）審查，結果留在 PR 上；Critical／High 由實作角色另開 commit 修正。
- 由 `acceptance-verifier` 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收：對照 spec delta 的每個 Scenario，`acceptance.md` 附「規格頁驗收標準覆蓋」表（06-02-S61）；本單不改畫面，「畫面對照」寫不適用並附原因；人工驗收步驟以系統管理員開啟 `/admin/role-settings` 的操作紀錄抽屜，在不同裝置時區比對時間。
- 驗收通過後由 `ops` 執行 `/opsx:archive`，把 `role-settings` 的 delta 同步進主規格，歸檔改動進同一張 PR，在合併之前完成；並依 `AGENTS.md` §Spec delivery progress 更新 `docs/specs/06-admin/index.mdx` 受影響的 06-02 列。
- 合併後 #730 才能開工（Dispatch 不並行共用層）。
