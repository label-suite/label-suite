# Proposal

## Why

任務詳情共用標頭的麵包屑目前寫「任務管理 / 任務編號」，編號是 36 字元的長字串，使用者看不出自己在哪個任務。維護者於 2026-12-17 裁定（規格 03-03 §已確認決議 Q81，取代 Q2、Q56）：麵包屑第二節改為任務名稱，不再顯示編號；完整編號仍在網址。規格 03-03 已在本分支更新（971624b9），`openspec/specs/task-detail/spec.md` 與前端、e2e 測試還停在舊行為，需要對齊。Issue：#1116。

## What Changes

- 前端：任務詳情共用標頭（`frontend/src/features/task-management/task-detail/task-detail-header.tsx`、`task-detail-view.tsx`）的麵包屑第二節由任務編號改為任務名稱，與 h1 同名；沿用既有 `BreadcrumbPage`（單行截斷、`title` 帶完整名稱），不改共用原語。
- 載入中、找不到、無權限面板三種情況麵包屑維持只有「任務管理」；找不到與無權限面板說明文字仍寫任務編號（Q81 明訂不變）。
- 切換語言時任務名稱不變（名稱來自任務資料，不新增 i18n key）。
- 測試：
  - 改寫 S12（麵包屑「任務管理 / 任務名稱」、主標題同名）與 S334（原斷言編號，改名並改為長名稱 375 寬單行截斷、取得到完整名稱、無橫向溢出）的單元與 e2e 斷言（`task-detail-header.test.tsx`、`e2e/task-management/task-detail.spec.ts`）。
  - 為 S349（載入中、找不到、無權限面板只有「任務管理」）與 S350（切換語言名稱不變）標註或補測試（既有測試多數已涵蓋 S349，S350 目前無對應測試）。
- 原型：`design/prototype/pages/task-management/task-detail.html` 的註解仍寫 Q56 編號完整顯示，措辭須對齊 Q81。本 change 不得修改 `design/prototype/`，處理方式見待決問題。
- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx` 的 `/task-management/task-detail` 列，共用標頭描述由「任務管理 / 任務編號」改為「任務管理 / 任務名稱」（見 ui-design 待決 8）。
- 無 **BREAKING** 變更：沒有 API、資料模型、權限變更。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `task-detail`：
  - Requirement「共用任務標頭」改寫：麵包屑第二節為任務名稱、長名稱截斷且取得到完整名稱、三種無任務情況只有「任務管理」、切換語言名稱不變；來源改引 03-03 §共用任務標頭 第 3、5、9 條、Q81、S12、S334、S349、S350。
  - Requirement「找不到任務時標頭不顯示任務名稱」的 Scenario 措辭由「沒有任務編號」改為「沒有第二節」，是否併入 delta 為待決問題 6。
  - 其餘引用麵包屑的 Requirement（失權時留在本頁、載入中骨架）語意仍一致，不改。

## Impact

- 受影響程式：`frontend/src/features/task-management/task-detail/`（header 與 view 及其測試）、`e2e/task-management/task-detail.spec.ts`、`e2e/task-management/task-detail-access.spec.ts`（S349 無權限面板確認）、`openspec/specs/task-detail/spec.md`（delta）、`docs/diagrams/architecture/frontend-routes.mdx`。
- API：無變更。`getTask` 回應已含 `name` 且對專案負責人與審核員都不遮蔽；`backend/openapi.json` 與前端 client 零差異；無測試集答案外露風險。
- 後端、資料表、migration：無。
- 不在範圍：標註工作區麵包屑（#777）、共用原語 `breadcrumb` 與元件展示頁樣本的命名（待決問題 3）、找不到與無權限面板說明文字、工作頁籤標題、網址。
- 後續：#1111、#1112 之後會再改同一個原型檔。

## 引用的需求來源

- `docs/specs/03-task-management/03-task-detail.mdx`：§規格 › 共用任務標頭 第 3、5、9 條與第 3 條補充說明、§已確認決議 Q81、§驗收標準 03-03-S12、S334、S349、S350、§變更紀錄 #1116。
- `design/prototype/pages/task-management/task-detail.html`：頁首麵包屑樣式與 `renderBreadcrumbCurrent`。
- `docs/specs/00-prd.mdx`：角色與權限上限（本次不變）。
- `openspec/specs/task-detail/spec.md`：現行契約。
- 同 change 的 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`。

## 待決問題（留給 clarification，本 proposal 不決定）

| #   | 問題                                                                                                            | 來源             |
| :-- | :-------------------------------------------------------------------------------------------------------------- | :--------------- |
| 1   | 名稱含前後空白、極長無空格字串、換行時是否在麵包屑正規化（ui 建議只靠 CSS、不 trim）                            | sa 1、ui 1       |
| 2   | S334 e2e 長名稱種子來源：種子 API 直接建立，或用既有工具改名；是否動到 `e2e/shared/`                            | sa 2、ui 6       |
| 3   | `breadcrumb.test.tsx`、元件展示頁 `breadcrumbSampleIdentifier`、`breadcrumb.md` 以編號為樣本，維持或改中性命名  | sa 3、ui 4       |
| 4   | 原型 `task-detail.html` 殘留 Q56 註解由誰、何時處理（本 change 不得改原型，可能併入 #1111、#1112 的原型同步單） | sa 4、ui 3       |
| 5   | S350 驗證層級：單元是否足夠，或需 e2e 實際切換語言                                                              | sa 5、ui 6       |
| 6   | 「找不到任務時標頭不顯示任務名稱」Scenario 措辭是否併入 MODIFIED（建議併入）                                    | sa 6、ui 7       |
| 7   | 名稱為空字串時麵包屑第二節的處理，以及是否需要為此加測試                                                        | sa 7、ui 2、sd 7 |
| 8   | 觸控裝置無 hover，完整名稱靠 `title` 加 DOM 文字與 h1 取得，是否滿足規格第 5 條「取得到完整名稱」               | ui 5             |
| 9   | `frontend-routes.mdx` 路由列的校正由誰執行（建議寫進 `[@frontend-developer]` 的 task，需主 session 確認）       | ui 8             |
