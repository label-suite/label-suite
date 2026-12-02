# UI Design

<!-- 沒有 UI 變更時，整份只寫：本次無 UI 變更。
     畫面長相以 design/prototype/pages/ 為準，規格只寫規則；這一份寫的是前端要照著做的結構，不是重新設計畫面。 -->

## 頁面與路由

| 路由 | 頁面 | 對應的規格 | 需要的角色 |
| :--- | :--- | :--- | :--- |

## 常駐文件異動

<!-- 動到前端骨架（單一 HTTP 邊界、生成的 hooks 與 MSW mock、元件展示頁）時，改它的「前端骨架」節。
     沒有異動時，刪掉路徑與表格，只寫一行「本次無常駐文件異動」。 -->

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

| 節 | 異動 | 摘要 |
| :--- | :--- | :--- |

## 元件樹

<!-- 每個元件引用 design/system/components/<元件>.md，寫明「沿用 <路徑>」（照該規格的「程式實作」）或「新建，放 <路徑>」。
     共用元件（定義見 docs/development/rules/frontend-agent-rules.mdx F5）只能放 frontend/src/components/，不寫「由 design.md 決定」。
     設計系統沒有對應規格的元件，寫「設計系統無」與新建的位置。 -->

```text
PageName
├─ Toolbar        list-toolbar.md：新建，放 frontend/src/components/ui/list-toolbar.tsx
└─ SubmitButton   button.md：沿用 frontend/src/components/ui/button.tsx
```

## 資料來源

| 區塊 | operationId | 快取鍵／失效時機 |
| :--- | :--- | :--- |

## 畫面狀態

| 狀態 | 呈現 |
| :--- | :--- |
| loading |  |
| error |  |
| empty |  |
| 無權限（403） |  |
| 欄位被遮蔽 |  |

## 版面與控制項對照

<!-- 給 frontend-developer 自檢與 acceptance-verifier 在瀏覽器比對用。只寫受本次影響的區塊，每塊每個適用斷點寫 2 到 5 條，挑看得出對錯的：
     對齊（靠左／靠右／置中）、排列（同列／換行／堆疊）、相對位置、寬度上限、顯示或隱藏、停用或唯讀、焦點。不重抄整頁，也不寫像素級的長相。
     斷點依 design/system/brand.md：桌面 min-width 768px、手機 max-width 767px；頁面自己的斷點照 brand.md 寫。驗收用的視窗寬度寫實際數字（例 1470、390）。
     原型視圖寫 design/system/handoff/manifest.json 的視圖 ID（例 account/profile、account/profile#sim-no-mail），沒有 ID 時寫 HTML 路徑與重現方式；
     來源是 Ready gate 核可的 artifact 時，寫 artifact 連結與核可的 issue 留言。
     與原型不同、但已核可的地方寫在「已核可例外」，附依據（design-gaps.md 的條目、clarification 的決議、核可的 artifact）；沒有就寫「無」。
     沒有 UI 變更時，依 openspec/config.yaml 的 rules.ui-design，整份檔案只寫單行「本次無 UI 變更」，不寫這一節。 -->

| 區塊 | 視窗寬度 | 原型視圖 | 畫面狀態 | 可驗證的預期 | 已核可例外 |
| :--- | :--- | :--- | :--- | :--- | :--- |
|  | 桌面 1470 |  | 已載入 |  |  |
|  | 手機 390 |  | 已載入 |  |  |

## 元件與 design token

<!-- 圖示統一 Lucide。 -->
