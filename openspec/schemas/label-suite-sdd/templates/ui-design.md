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
     「原型數值」：受影響元素的固定屬性組，填 node scripts/compare-prototype-impl.mjs <change 目錄>/style-map.json --prototype-only 量到的值，有 token 的寫 token 名，不得只寫「一致」；只比版面的列寫「無」。
     設計系統沒有而新建的元件，逐項列原型 class 與數值。有變體的控制項另寫前端變體，例「『新增任務』原型 .btn-primary → cta 變體，底色 --color-cta」。規則見 openspec/config.yaml 的 rules.ui-design。
     斷點依 design/system/brand.md：桌面 min-width 768px、手機 max-width 767px；頁面自己的斷點照 brand.md 寫。驗收用的視窗寬度寫實際數字（例 1470、390）。
     原型視圖寫 design/system/handoff/manifest.json 的視圖 ID（例 account/profile、account/profile#sim-no-mail），沒有 ID 時寫 HTML 路徑與重現方式；
     來源是 Ready gate 核可的 artifact 時，寫 artifact 連結與核可的 issue 留言。
     已有有效依據或經主 session 裁定的差異，寫進下面兩張例外表之一，「例外」欄寫那一筆的編號；沒有就寫「無」。
     依據無效、循環引用或還沒有人裁定的差異不進這兩張表，列為待決問題。
     沒有 UI 變更時，依 openspec/config.yaml 的 rules.ui-design，整份檔案只寫單行「本次無 UI 變更」，不寫這一節。 -->

| 區塊 | 視窗寬度 | 原型視圖 | 畫面狀態 | 可驗證的預期 | 原型數值 | 例外 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
|  | 桌面 1470 |  | 已載入 |  |  |  |
|  | 手機 390 |  | 已載入 |  |  |  |

### selector 對照

<!-- 本體是同目錄的 style-map.json，格式見 scripts/compare-prototype-impl.mjs 檔頭；元素、資料色與例外（編號加每個屬性核可的前端數值）只寫在那裡，這裡不重抄。
     前端還沒有的元素先寫預定的 data-testid 或 role，實作後由 frontend-developer 校正前端的網址、步驟、path 與 selector。
     樣式差異登記在下面兩張例外表時，「區塊」欄寫該元素在 style-map.json 的 name，一字不差，多個以「、」分隔；對不到名稱的例外，腳本不承認。
     對照表沒有受影響的元素（只比版面）時寫「無」。 -->

- 對照檔：`style-map.json`

### 已核可例外

<!-- 依據只認 openspec/config.yaml 的 rules.ui-design 列的五種，寫出條號、編號或連結；其他依據（含本份自己的章節）不算，那筆差異改列待決問題。
     沒有對應 token 的間距、圓角、字級與已棄用的色票，照 docs/development/rules/frontend-agent-rules.mdx F6 的取值通則直接列在這裡，
     依據寫「F6 取值通則」，「與原型的差異」寫出原型與前端的數值。沒有就寫「無」。 -->

| 編號 | 區塊 | 與原型的差異 | 依據 |
| :--- | :--- | :--- | :--- |

### 待維護者確認

<!-- 主 session 依維護者的概括授權代為裁定的例外，不得寫進上一張表。理由要說明為何偏離原型，「維持 ui-design 的選擇」不是理由。
     符合 F6 取值通則的不寫在這裡；規格沒有逐字定的畫面文字照 F6 的畫面文字通則用，也不寫在這裡。不擋合併；歸檔時由 ops 開待確認單交給維護者裁定。沒有就寫「無」。 -->

| 編號 | 區塊 | 與原型的差異 | 偏離原型的理由 | 裁定者與日期 |
| :--- | :--- | :--- | :--- | :--- |

## 元件與 design token

<!-- 圖示統一 Lucide。 -->
