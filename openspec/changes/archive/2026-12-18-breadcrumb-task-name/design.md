## Context

任務詳情共用標頭的麵包屑第二節由任務編號改為任務名稱（規格 03-03 §共用任務標頭 第 3、5、9 條、Q81）。純前端顯示變更：沒有 API、資料模型、權限變更（`api-contract.md`：本次無 API 變更；`system-design.md`：無後端異動）。畫面依 `ui-design.md` 與原型 `task-detail.html`。

## Goals / Non-Goals

**Goals**

- 麵包屑第二節顯示與 h1 同名的任務名稱，長名稱單行截斷、`title` 與 DOM 文字為完整名稱、375 寬不橫向溢出。
- 載入中、找不到、無權限面板麵包屑只有「任務管理」；切換語言名稱不變。
- 測試與 `openspec/specs/task-detail/spec.md` 對齊 S12、S334、S349、S350。

**Non-Goals**

- 不改後端、API、`openapi.json`、i18n key、共用原語 `breadcrumb`、元件展示頁樣本（clarification Q3）。
- 不改找不到與無權限面板的說明文字、工作頁籤標題、網址（Q81）。
- 不改原型的程式與其他段落（clarification Q4，只改註解）。

## Decisions

1. **麵包屑與 h1 共用同一個 `name`，不新增資料來源。**
   `TaskDetailView` 改傳 `name`，`TaskDetailHeaderState` 的 `ready` 狀態不再為麵包屑使用 `id`；`id` 是否從該型別移除，由實作時看有無其他使用決定，不影響畫面。出處：`ui-design.md` §元件樹、§資料來源。替代方案：另設 breadcrumb 專用欄位，沒有必要，且會讓 h1 與麵包屑可能不同步。

2. **沿用 `BreadcrumbPage`，不改共用原語。**
   它已是 `aria-current="page"`、`title` 等於 `children`、單行截斷，所在 `BreadcrumbItem` 可縮窄，375 寬不溢出由既有 class 提供。出處：`ui-design.md` §元件樹；clarification Q3。替代方案：改原語或加 Tooltip，原型沒有且不在範圍。

3. **名稱照資料原樣顯示，不 trim、不正規化、不為空名稱設分支。**
   nowrap 加截斷處理空白與長字串，h1 可換行（Q1）。名稱非空由 03-02 與設定編輯的驗證保證，空名稱不退回顯示編號（Q7）。完整名稱取得：hover 用 `title`，所有裝置用同名 h1（Q8）。

4. **測試層級。**
   - S12：單元（`task-detail-header.test.tsx` 麵包屑那一條）加 e2e。
   - S334：e2e 為主（jsdom 不量版面）：用既有 e2e 建任務方式建 375 寬放不下的長名稱，斷言單行、`title` 等於完整名稱、`scrollWidth` 不大於視窗寬（Q2）；單元補文字與 `title`。
   - S349：既有單元與 e2e 貼標籤，載入中、找不到、無權限面板三種情況各有測試。
   - S350：單元（切換 i18n 語言後名稱不變）加 e2e（用介面既有的語言切換），e2e 為 owner（Q5）。
   - 同一 ID 出現在單元與 e2e 兩處，`scenario-ledger.json` 補 `owner: "e2e"`；S12 已有 `partial` 項（回合數交 #768），維持其 `status`，另依檢查器對 owner 的規則確認是否需要 owner（見風險）。

5. **原型只改兩處註解。**
   `design/prototype/pages/task-management/task-detail.html` 約第 73 行與約第 1936 行的 Q56 註解改引用 Q81，不動程式與其他段落（Q4）。#1111、#1112 之後再改同一檔。

6. **常駐文件。**
   `frontend-routes.mdx` 已於 906c3153 校正（P1）；其餘常駐文件本次無異動（`system-design.md`、`api-contract.md`）。

## Risks / Trade-offs

- **長名稱 e2e 種子**：長名稱經既有建任務路徑建立，若建立端的長度驗證上限小於 375 寬放不下的長度，需改用能放不下的最大合法長度；實作時以實際驗證上限為準，不放寬驗證。
- **ledger 與檢查器**：S12 已有 `partial` 項，同時加 `owner` 是否被檢查器接受以 `node scripts/check-scenario-coverage.mjs --page 03-03` 的輸出為準；有問題則依 findings 調整 ledger，不改規格。
- **併行原型改動**：#1111、#1112 會改同一原型檔；本次只動兩行註解，衝突面小。
- **Scenario 名稱落差**：「窄螢幕仍取得到完整編號」保留舊名稱，因為 MODIFIED 不能刪掉主規格已有的 Scenario；下一個修改「共用任務標頭」的 change 可順手改名。
- **觸控裝置**無 hover：靠同名 h1 取得完整名稱（Q8）。

## Migration Plan

- 沒有 migration、資料或 API 變更；不需資料回填。
- 回滾：還原這次的 commit 即可（前端標頭、測試、註解、ledger、openspec delta 一起還原）；沒有部署順序依賴。

## Open Questions

無。
