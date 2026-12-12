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
     有變體的控制項（主要按鈕、危險按鈕等）另寫元件變體與底色：原型 class、照 design/system/components/<元件>.md 對照得到的前端變體、底色的語意 token，
     例「『新增任務』原型 .btn-primary → cta 變體，底色 --color-cta」；須與原型一致，也要與元件樹寫的變體相同。元件規格還沒有對照時不停下，直接比對原型 CSS 用的語意 token 與前端變體用的 token。
     斷點依 design/system/brand.md：桌面 min-width 768px、手機 max-width 767px；頁面自己的斷點照 brand.md 寫。驗收用的視窗寬度寫實際數字（例 1470、390）。
     原型視圖寫 design/system/handoff/manifest.json 的視圖 ID（例 account/profile、account/profile#sim-no-mail），沒有 ID 時寫 HTML 路徑與重現方式；
     來源是 Ready gate 核可的 artifact 時，寫 artifact 連結與核可的 issue 留言。
     已有有效依據或經主 session 裁定的差異，寫進下面兩張例外表之一，「例外」欄寫那一筆的編號；沒有就寫「無」。
     依據無效、循環引用或還沒有人裁定的差異不進這兩張表，列為待決問題。
     沒有 UI 變更時，依 openspec/config.yaml 的 rules.ui-design，整份檔案只寫單行「本次無 UI 變更」，不寫這一節。 -->

| 區塊 | 視窗寬度 | 原型視圖 | 畫面狀態 | 可驗證的預期 | 例外 |
| :--- | :--- | :--- | :--- | :--- | :--- |
|  | 桌面 1470 |  | 已載入 |  |  |
|  | 手機 390 |  | 已載入 |  |  |

### 已核可例外

<!-- 依據只認四種：docs/specs/ 的規格條文（規格編號加條號或 Q 編號）、design/system/design-gaps.md 的條目、
     clarification.md 中維護者的決議、維護者核可的 artifact 或留言（附連結）。
     ui-design 自己的選擇（本份的元件樹、token 對應）、沿用既有元件比較方便、別的 change 的 ui-design 都不算依據；
     依據繞回本份就是循環引用，那筆差異改列待決問題。沒有就寫「無」。 -->

| 編號 | 區塊 | 與原型的差異 | 依據 |
| :--- | :--- | :--- | :--- |

### 待維護者確認

<!-- 主 session 依維護者的概括授權代為裁定的例外，不得寫進上一張表。理由要說明為何偏離原型，「維持 ui-design 的選擇」不是理由。
     不擋合併：主 session 在 PR 本文與 issue 留言列出，維護者事後確認。沒有就寫「無」。 -->

| 編號 | 區塊 | 與原型的差異 | 偏離原型的理由 | 裁定者與日期 |
| :--- | :--- | :--- | :--- | :--- |

## 元件與 design token

<!-- 圖示統一 Lucide。 -->
