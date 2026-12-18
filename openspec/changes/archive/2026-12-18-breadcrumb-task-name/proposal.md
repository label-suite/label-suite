# Proposal

## Why

任務詳情共用標頭的麵包屑目前寫「任務管理 / 任務編號」，編號是 36 字元的長字串，使用者看不出自己在哪個任務。維護者於 2026-12-17 裁定（規格 03-03 §已確認決議 Q81，取代 Q2、Q56）：麵包屑第二節改為任務名稱，不再顯示編號；完整編號仍在網址。規格 03-03 已在本分支更新（971624b9），`openspec/specs/task-detail/spec.md` 與前端、e2e 測試還停在舊行為，需要對齊。Issue：#1116。

## What Changes

- 前端：任務詳情共用標頭（`frontend/src/features/task-management/task-detail/task-detail-header.tsx`、`task-detail-view.tsx`）的麵包屑第二節由任務編號改為任務名稱，與 h1 同名；沿用既有 `BreadcrumbPage`（單行截斷、`title` 帶完整名稱），不改共用原語。
- 載入中、找不到、無權限面板三種情況麵包屑維持只有「任務管理」；找不到與無權限面板說明文字仍寫任務編號（Q81 明訂不變）。
- 切換語言時任務名稱不變（名稱來自任務資料，不新增 i18n key）。
- 測試：
  - 改寫 S12（麵包屑「任務管理 / 任務名稱」、主標題同名）與 S334（原斷言編號，改名並改為長名稱 375 寬單行截斷、取得到完整名稱、無橫向溢出）的單元與 e2e 斷言（`task-detail-header.test.tsx`、`e2e/task-management/task-detail.spec.ts`）。
  - S349（載入中、找不到、無權限面板只有「任務管理」）：在既有測試上貼 `[03-03-S349]` 標籤。
  - S350（切換語言名稱不變）：補單元測試與一條 e2e 旅程（用介面既有的語言切換），e2e 為 owner，`scenario-ledger.json` 補 owner。
- 原型：`design/prototype/pages/task-management/task-detail.html` 約第 73 行（CSS 區註解）與約第 1936 行（`bcCurrent` 旁註解）仍寫 Q56 編號完整顯示，改為引用 Q81；只改註解行，程式與其他段落不動（clarification Q4，維護者 2026-12-18 確認範圍含原型）。
- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx` 的共用標頭描述已在 906c3153 校正為「任務管理 / 任務名稱」（clarification P1），本 change 不再改。
- 無 **BREAKING** 變更：沒有 API、資料模型、權限變更。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `task-detail`：
  - Requirement「共用任務標頭」改寫：麵包屑第二節為任務名稱、長名稱截斷且取得到完整名稱、三種無任務情況只有「任務管理」、切換語言名稱不變；來源改引 03-03 §共用任務標頭 第 3、5、9 條、Q81、S12、S334、S349、S350。
  - Requirement「找不到任務時標頭不顯示任務名稱」的 Scenario 措辭由「沒有任務編號」改為「沒有第二節」，併入 delta（clarification Q6）。
  - 其餘引用麵包屑的 Requirement（失權時留在本頁、載入中骨架）語意仍一致，不改。

## Impact

- 受影響程式：`frontend/src/features/task-management/task-detail/`（header 與 view 及其測試）、`e2e/task-management/task-detail.spec.ts`、`e2e/task-management/task-detail-access.spec.ts`（S349 無權限面板確認）、`openspec/specs/task-detail/spec.md`（delta）、`design/prototype/pages/task-management/task-detail.html`（僅註解行）、`scenario-ledger.json`。
- API：無變更。`getTask` 回應已含 `name` 且對專案負責人與審核員都不遮蔽；`backend/openapi.json` 與前端 client 零差異；無測試集答案外露風險。
- 後端、資料表、migration：無。
- 不在範圍：標註工作區麵包屑（#777）、共用原語 `breadcrumb` 與元件展示頁樣本的命名（Q3，不改）、找不到與無權限面板說明文字、工作頁籤標題、網址。
- 後續：#1111、#1112 之後會再改同一個原型檔。

## 引用的需求來源

- `docs/specs/03-task-management/03-task-detail.mdx`：§規格 › 共用任務標頭 第 3、5、9 條與第 3 條補充說明、§已確認決議 Q81、§驗收標準 03-03-S12、S334、S349、S350、§變更紀錄 #1116。
- `design/prototype/pages/task-management/task-detail.html`：頁首麵包屑樣式與 `renderBreadcrumbCurrent`。
- `docs/specs/00-prd.mdx`：角色與權限上限（本次不變）。
- `openspec/specs/task-detail/spec.md`：現行契約。
- 同 change 的 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`。

## 決議（clarification.md，Q1–Q8、P1 皆已決議，無待決）

| #   | 結論                                                                                                     |
| :-- | :------------------------------------------------------------------------------------------------------- |
| Q1  | 名稱不 trim、不正規化；麵包屑 nowrap 加截斷，h1 可換行                                                   |
| Q2  | S334 e2e 用既有 e2e 建任務方式建長名稱任務；斷言單行、`title` 等於完整名稱、`scrollWidth` 不大於視窗寬度 |
| Q3  | 共用麵包屑測試、展示頁樣本、`breadcrumb.md` 不改                                                         |
| Q4  | 本 change 修正原型兩處 Q56 註解，只改註解                                                                |
| Q5  | S350 單元加 e2e，e2e 為 owner                                                                            |
| Q6  | 「找不到任務時標頭不顯示任務名稱」併入 MODIFIED，措辭改為「沒有第二節」                                  |
| Q7  | 空名稱不另處理，也不退回編號                                                                             |
| Q8  | 觸控裝置靠同名 h1 取得完整名稱，算滿足                                                                   |
| P1  | `frontend-routes.mdx` 已於 906c3153 校正                                                                 |
