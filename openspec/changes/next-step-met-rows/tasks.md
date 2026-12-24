# Tasks

依據：行為看 `specs/task-overview/spec.md`，做法看 [design.md](./design.md)（下稱 D），畫面看 [ui-design.md](./ui-design.md)。一位前端開發者。

路徑縮寫：`OV/` 是 `frontend/src/features/task-management/task-detail/overview/`。

- 先寫失敗的測試，再實作。`OV/next-step-conditions.test.ts` 的 `[03-03-S60]` 不改。
- 不碰後端、`design/`、`docs/specs/`。
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`

## 1. 已滿足的完成條件只寫條件

- [ ] 1.1 `OV/condition-list.tsx`、`OV/condition-rows.ts` 的目前值改成可省略，沒有時不畫那個元素（D1）；`OV/completion-conditions.ts`、`OV/next-step-conditions.ts` 的 `iaaRows` 不再給 `values.done`；`OV/lifecycle-errors.ts` 只取有值的未滿足列（D2）；`frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json` 刪掉 `overview.conditions.values.done`（D3）。先寫：`OV/next-step-card.test.tsx` 加 `[03-03-S507] 試標中已滿足的條件不寫已完成` 與 `[03-03-S508] 正式標記中已滿足的條件不寫已完成`，各驗中英文、滿足的列找不到 `condition-value`，S508 另驗「標記完成」可以按；`OV/condition-list.test.tsx` 加沒有目前值的一列（沒有空的元素，文字結尾沒有空格）；`OV/completion-conditions.test.ts` 原本寫「已完成」的列改成沒有值。`scenario-ledger.json` 拿掉 S507、S508。驗證：以上、`OV/next-step-conditions.test.ts`、`OV/lifecycle-errors.test.ts` 通過，後兩個不改；`grep -rn "values.done" frontend/src` 沒有輸出；`pnpm check:scenarios` 沒有關於 S507、S508 的項目；前端檢查通過 [@frontend-developer]
- [ ] 1.2 既有的 E2E 改字：`e2e/task-management/task-lifecycle.spec.ts`（試標中兩處、英文一處）與 `e2e/task-management/task-detail.spec.ts`（正式標記一處）的已滿足列拿掉「已完成」與 `Done`，其他斷言不動。驗證：`cd e2e && pnpm exec playwright test task-management/task-lifecycle.spec.ts task-management/task-detail.spec.ts` 與 `pnpm --filter e2e test:static` 通過 [@frontend-developer]
- [ ] 1.3 樣式比對，等 PR #1464 合併並併入 `origin/main` 之後：在自己的前後端準備 `[驗收] 試標中只剩審核` 與 `[驗收] 正式標記中只剩審核`（沿用 `e2e/shared/trial-rounds.ts` 的指令，腳本不提交），設 `COMPARE_EMAIL` 與 `COMPARE_PASSWORD`，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/next-step-met-rows/style-map.json --frontend <網址>`；ui §版面與控制項對照 的預期在淺色與深色、中文與英文各看一次。驗證：結束碼 0，回報輸出；`pnpm exec openspec validate next-step-met-rows --strict` 通過 [@frontend-developer]

## Workflow follow-up

- 完成後做一次程式審查與一次 Codex 審查，再驗收；完整的測試以 pull request 的 CI 確認。
