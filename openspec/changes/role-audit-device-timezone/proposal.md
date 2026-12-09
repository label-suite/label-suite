# Proposal

## Why

規格 06-02 已改成「角色操作紀錄的時間依瀏覽者裝置的時區顯示」（Q38，#995 已合併），但已交付的畫面仍寫死 `Asia/Taipei`，主規格 `role-settings` 也還寫台北時間，與 `docs/specs/` 不一致。讓角色操作紀錄與使用者管理的異動紀錄（06-01，已依裝置時區）同一時區，是 #994 架構審查第 3 條與維護者 2026-12-09 的裁定。

## What Changes

- 角色設定頁操作紀錄抽屜每筆紀錄的時間，改成依瀏覽者裝置時區顯示，格式維持 `YYYY-MM-DD HH:mm`，不標時區偏移（`frontend/src/features/admin/role-settings/role-audit-log-entry-list.tsx` 移除寫死的台北時區，改走 `frontend/src/lib/date.ts` 的單一入口，F10）。
- 前端測試：把現行「裝置在東京仍顯示台北時間」的預期（依據舊決議 Q29）改成東京裝置顯示東京當地時間，使 `06-02-S61` 能驗到「時間依裝置時區」。
- 主規格 `role-settings` 的「操作紀錄抽屜」要求與 Scenario「操作紀錄列出三樣」，把「台北時間」改成依裝置時區，來源改為含 06-02 Q38。
- 不改後端、API、資料表、畫面、prototype、設計 token；沒有 **BREAKING** 變更（API 契約見 `api-contract.md`：本次無 API 變更）。
- `date-time-display` 已規定前端不得寫死顯示時區，其要求不需修改，本次只是讓角色設定頁符合它。

### 待 clarification 定案

以下兩項來自 `system-analysis.md` §待決問題，暫採讀法如下，由 clarification 確認後才寫進 specs、design、tasks：

1. `06-02-S61` 的「裝置時區」由哪一層驗證：暫採比照 06-01-S57，只在前端測試以東京裝置驗證，不加 e2e。
2. 測試案例數量：暫採只留一則東京裝置案例，不另保留「台北裝置顯示台北時間」的對照。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `role-settings`：「操作紀錄抽屜」要求與 Scenario「操作紀錄列出三樣」，時間由「台北時間」改為依瀏覽者裝置時區，格式不變、不標偏移；追溯改為含 06-02 Q38。

## Impact

- 需求來源：
  - 規格 06-02 §操作紀錄抽屜 第 9 條、§驗收標準 `06-02-S61`、§已確認決議 Q38（取代 Q29 的時間部分）
  - 規格 06-01 §異動紀錄、Q2、`06-01-S57`（一致性對象）
  - `frontend-agent-rules` F10
  - 既有主規格 `date-time-display`
  - issue #996、#995、#994
- 程式：`frontend/src/features/admin/role-settings/role-audit-log-entry-list.tsx` 及其前端測試；後端、`backend/openapi.json`、migration 都不動。
- 文件：`openspec/specs/role-settings/spec.md`（經 spec delta）；常駐文件（`docs/diagrams/architecture/`）無異動。
- 不涉及：規格 01-04 通知信的固定台北時間（Q38 明確排除）、規格 03-03 報表日期區間的台北時區。
- 排程：本單改前端共用層以外的 feature，但 #730 會動共用層，依 `AGENTS.md` Dispatch 兩者不並行，#730 待本單合併後繼續。
