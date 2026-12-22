# Clarification

> **狀態更正（2026-12-22）**：D1、D2 依維護者 2026-12-09 的授權成立，都已實作，只影響測試。沒有逐題確認。

## 檢查範圍

- **模式**：關卡模式。
- **檢查的產物**：`system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md`，分支 `feat/role-audit-device-timezone` 的 `854be470`。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。
- **主 session 另外核對的地方**：
  - 規格 06-02 §操作紀錄抽屜 第 9 條、`06-02-S61`、Q38。
  - `frontend/src/lib/date.ts` 的 `formatLocalDateTime(value, timeZone?)`。
  - 承載 `06-02-S61` 的前端測試 `frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx`。
  - 06-01 的先例 `frontend/src/features/admin/audit-log/` 測試裡的 `[06-01-S57]`。
- **結果**：沒有要維護者決定的項目。`system-analysis.md` 的兩條待決都屬測試分層，由主 session 裁定（D1、D2）。依據是維護者 2026-12-09 晚上的授權：「介面裁定也可以交給你自己處理，起床後會自己確認」，不改 `docs/specs/` 需求的項目照建議做並留紀錄。

## 檢查結論

| 面向             | 結論                                                                                                                         | 問題數 |
| :--------------- | :--------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過：proposal 涵蓋 06-02 §操作紀錄抽屜 第 9 條、`06-02-S61`、Q38；06-02 §待釐清 沒有未決項。specs、design、tasks：後續產物  | 0      |
| API Contract     | 通過：本次無 API 變更。`listRoleMatrixChanges` 的 `occurredAt` 已是 UTC 的 ISO 8601（`Timestamp`），前端換時區需要的資料齊全 | 0      |
| 邏輯一致性       | 通過：與 06-01 Q2、`date-time-display`「前端不得寫死顯示時區」一致；用語與 06-01 相同                                        | 0      |
| 可行性           | 通過：`formatLocalDateTime` 的時區參數可省略，省略即依裝置時區；不新增依賴，不碰 `architecture.mdx` §待決                    | 0      |
| 邊界情況         | 通過：四種畫面狀態沿用現況。跨日由 `formatLocalDateTime` 依裝置時區換算，例如 UTC 23:30 在東京裝置顯示隔天                   | 0      |
| 跨功能影響       | 通過：只動 `features/admin/role-settings`，不碰共用層、後端、資料表                                                          | 0      |
| 可測試性         | 通過：依 D1、D2，在前端測試以東京裝置驗證；Scenario 名稱沿用「操作紀錄列出三樣」                                             | 0      |
| 規格範圍         | 通過：不改 PRD、prototype、tokens；通知信的固定台北時間（規格 01-04）不在範圍。tasks：後續產物                               | 0      |
| 任務設定驅動     | 通過：與任務類型無關                                                                                                         | 0      |
| 測試集答案不外露 | 通過：端點只給系統管理員，回應只有權限矩陣的變更紀錄，沒有答案或測試集資訊                                                   | 0      |

## 決議（Q）

無。

## 主 session 的裁定（D）

兩項都於 2026-12-09 由主 session 依維護者當晚的授權裁定，待維護者確認。

### D1. `06-02-S61` 的「依裝置時區」由哪一層驗證？

- **來源**：`system-analysis.md` 待決問題第 1 條
- **決議**：在前端測試 `role-audit-log-sheet.test.tsx` 以固定的東京裝置時區驗證，不新增 e2e 的時間值斷言。這則測試沿用既有的 `[06-02-S61]` 標註。
- **理由**：
  - API 不變，換時區純粹是前端格式化，前端測試是最低一層、又驗得到的位置。
  - 06-01 的同一條規則（`[06-01-S57]`）也是這樣驗的，兩頁一致。
- **已回修**：無；交給 specs、design、tasks 照此撰寫。
- **日期**：2026-12-09

### D2. 要不要另留一則「台北裝置」的對照案例？

- **來源**：`system-analysis.md` 待決問題第 2 條
- **決議**：只留東京裝置一則。把現行「裝置在東京仍顯示台北時間」的預期，改成顯示東京當地時間。
- **理由**：
  - 東京比台北快 1 小時，東京案例能把「依裝置時區」和舊的「固定台北時間」分開。
  - 台北裝置在新舊兩種做法下都會通過，加了也證明不了任何事。
  - 06-01 也只有東京一則。
- **已回修**：無；交給 tasks 照此撰寫。
- **日期**：2026-12-09

## 交給後續產出

- specs：`role-settings` 的「操作紀錄抽屜」要求與 Scenario「操作紀錄列出三樣」改成依瀏覽者裝置的時區 `YYYY-MM-DD HH:mm`，不標偏移。追溯含 06-02 Q38。
- design：寫明沿用 `formatLocalDateTime` 的單一入口（F10），不新增格式化函式。
- tasks：
  - 拿掉 `role-audit-log-entry-list.tsx` 的台北時區常數與註解。
  - 依 D1、D2 改測試。
  - 跑 `frontend` 的 lint、型別、測試。
  - 依 `openspec/config.yaml` 的 `operations.apply.guidance` 跑該跑的檢查。

## 已修正（P）

無。
