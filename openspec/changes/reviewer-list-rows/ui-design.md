# UI Design

`AL/` 是 `frontend/src/features/annotation/annotation-list/`。畫面以 `design/prototype/pages/annotation/annotation-list.html`（#1484 更新後）為準。

## 頁面與路由

| 路由                                        | 頁面                         | 對應的規格                   | 需要的角色 |
| :------------------------------------------ | :--------------------------- | :--------------------------- | :--------- |
| `/annotation/annotation-list?role=reviewer` | `AnnotationListPage`（既有） | 規格 04-01 §審核員視圖的清單 | 審核員     |

網址的參數不變：`status` 在審核員這一側認得 `pending`、`disputed`、`finalized` 三個，其他值從網址拿掉；`q`、`limit`、`page` 同標記員。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

| 節                 | 異動 | 摘要                                 |
| :----------------- | :--- | :----------------------------------- |
| §路由 的標記清單列 | 修改 | 審核員有篩選列、九欄與分頁；標為規劃 |
| §決策紀錄          | 新增 | 一列                                 |

## 元件樹

```text
AnnotationListView                        既有，修改 AL/annotation-list-view.tsx
├─ TaskInfoCard                           不改（數字由 #1479 加）
├─ 說明（沒有待處理／先送出自己的標記）    既有的兩個元件；清單有列時放在資訊卡與篩選列之間
├─ AnnotationToolbar    list-toolbar.md：沿用 AL/annotation-toolbar.tsx，多收給讀螢幕的兩個名稱
├─ ListStatus                             既有；兩種列共用
└─ AnnotationListCard   card.md：沿用；審核員改走同一張表格，拿掉 ReviewerBlock
   ├─ AnnotationTable   data-table.md：沿用 AL/annotation-table.tsx 的外殼，欄位、寬度由外面給
   │  ├─ ReviewTableSkeleton  skeleton.md：新建，放 AL/review/review-table-skeleton.tsx
   │  └─ ReviewRow            新建，放 AL/review/review-row.tsx
   │     ├─ ReviewStatePill   status-pill.md：新建，放 AL/review/review-state-pill.tsx，包 components/ui/status-pill.tsx
   │     ├─ SummaryCell       沿用 AL/summary-cell.tsx，minWidthClassName 給 160px
   │     ├─ ResultTags        設計系統無：新建，放 AL/review/result-tags.tsx
   │     ├─ Distribution      設計系統無：新建，放 AL/review/distribution.tsx；字由 AL/review/distribution-text.ts 組
   │     ├─ LastActivity      沿用 features/annotation/last-activity.tsx，下面接 LeadTime
   │     ├─ LeadTime          設計系統無：新建，放 AL/review/lead-time.tsx
   │     └─ ReviewAction      button.md：新建，放 AL/review/review-action.tsx，包 components/ui/button.tsx（default、xs）
   ├─ AnnotationListEmpty / AnnotationLoadError  沿用
   └─ ListPagination    pagination.md：沿用 components/list-pagination.tsx（#1370）
```

| 其他檔案                                                                                                            | 做什麼                                                                           |
| :------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------- |
| `AL/review/review-columns.ts`                                                                                       | 新建。九欄的順序、寬度與表格最小寬度                                             |
| `AL/review/use-review-list.ts`                                                                                      | 新建。讀 `listReviewUnits`，折成 `ListArea`                                      |
| `AL/review/use-deferred-results.ts`                                                                                 | 新建。`answersDeferred` 的樣本一次補讀一筆；一般的任務不送請求                   |
| `AL/review/review-state-word.ts`                                                                                    | 新建。狀態的字與附註；原名讀 `annotationWorkspace` 的 `review.state`，不另寫     |
| `AL/annotation-list-area.ts`、`use-annotation-list.ts`、`use-annotation-list-params.ts`、`annotation-list-cache.ts` | 修改。列的型別、狀態與讀取依角色；快取的規則涵蓋兩個新的讀取                     |
| `frontend/src/lib/annotation-address.ts`                                                                            | 修改（共用層）。審核員的三個狀態                                                 |
| 標記員姓名                                                                                                          | 沿用 `annotation-workspace/review/unit-name.ts` 的 `annotatorName`，兩頁一定相同 |

`ResultTags` 留在這個 feature：標記結果分頁（#1258）的標籤是 chip，內距與顏色的意思都不同。

## 資料來源

| 區塊                       | operationId         | 快取鍵／失效時機                                                                                               |
| :------------------------- | :------------------ | :------------------------------------------------------------------------------------------------------------- |
| 任務資訊卡、輸出類型的名稱 | `getAnnotationTask` | 不變                                                                                                           |
| 篩選列以下的整張清單       | `listReviewUnits`   | 生成的鍵加語言；規則同 `listAnnotationItems`：頁籤關閉前保留、每次掛上重讀、同一個任務與階段換條件時舊的列留著 |
| 放不下的標記結果與統計     | `getReviewItem`     | 生成的鍵加語言；和清單一起重讀、一起丟掉                                                                       |

審核員不再呼叫 `listAnnotationItems`。

## 畫面狀態

| 狀態                              | 呈現                                                                                             |
| :-------------------------------- | :----------------------------------------------------------------------------------------------- |
| loading                           | 九欄的表頭與五列骨架，加一則「載入中」；換條件時舊的列留著、標示更新中                           |
| error                             | 「標記清單載入失敗」與「重試」；只有清單失敗時寫在表格下方。補讀失敗也是這一個，不寫成「（無）」 |
| empty                             | `unitCount` 是 0：「目前尚無資料。」；否則「找不到符合條件的資料。」與「清除篩選」               |
| 無權限（403）                     | 既有的「無法開啟標記清單」                                                                       |
| 欄位被遮蔽（`review` 是 `null`）  | 標記結果與標記分布統計寫「送出後顯示」、不著色；按鈕停用，下方寫原因；沒有累計耗時那一行         |
| `answersDeferred`                 | 那兩格是骨架，補到就換上；其他欄照常，按鈕可用                                                   |
| `getReviewItem` 回 `409` 或 `404` | 剛剛有人改變了它：重讀清單一次                                                                   |

## 九欄

| 欄           | 內容                                                                 |         寬 |
| :----------- | :------------------------------------------------------------------- | ---------: |
| ID           | 每一列都寫全文；同一筆的第二列起 `font-normal text-muted-foreground` |      104px |
| 標記員       | 「王小明」「王小明 #K7QX3M」「已刪除的使用者 #K7QX3M」；長的換行     |      104px |
| 審核狀態     | 待審 `muted`；爭議中 · 未定稿 `warning`；已定稿 · 已鎖定 `success`   |      104px |
| 完成時間     | `YYYY-MM-DD HH:mm`                                                   |      138px |
| 文本摘要     | 三行，其餘空間都給它                                                 | 至少 160px |
| 標記結果     | 每一種輸出類型一個標籤，放不下換行                                   |      112px |
| 標記分布統計 | 等寬字，每一種輸出類型一段                                           |      160px |
| 處理狀況     | 最後動作、時間、累計耗時三行                                         |      146px |
| 操作         | 一顆按鈕；停用時下方是原因                                           |      120px |

合計 1148px，1440 時不必捲（內容區 1150px）；更窄時在表格框內左右捲，整頁不動。格子左右內距 8px，上下 14px。每一頁的第一列與每一筆樣本的第一列有上邊框（第一列由表頭的線代替）。

## 標記分布統計的寫法

| `presentation`                 | 寫法                                                           |
| :----------------------------- | :------------------------------------------------------------- |
| `labels`、`spans`、`relations` | `正面×2 · 負面×1`；`hasMore` 時最後接 ` · …`                   |
| `scores`                       | 每個維度一行，照規格第 72 條；平均與標準差兩位、上下限三位小數 |
| `text`                         | 規格第 72 條的那一句                                           |
| 都空的                         | （無）                                                         |

任務有好幾種輸出類型時，每一段前面寫「〈類型〉：」；只有一種時不寫。次數不加千分位。

## 操作與焦點

- 點整列等於點按鈕；點連結、按鈕或正在選取文字時不換頁。鍵盤只停在按鈕
- 按鈕給讀螢幕的名稱帶編號與標記員：「編輯 absa-001 王小明」
- 網址由 `workspaceHref` 組，`annotator_id` 換成那一列的標記員；「仲裁」與「編輯」同一個網址
- 停用的按鈕以 `aria-disabled` 停用、仍可聚焦，`aria-describedby` 指到原因；點整列把焦點帶到那顆按鈕

## 字面

規格與原型寫定的照用（`annotationList` 語言檔）。新增的只給讀螢幕：

| 位置             | 中文                                                              | English                                                                               |
| :--------------- | :---------------------------------------------------------------- | :------------------------------------------------------------------------------------ |
| 狀態篩選的名稱   | 依審核狀態篩選                                                    | Filter by review status                                                               |
| 搜尋框的名稱     | 搜尋 ID、標記員、審核狀態、完成時間與資料內容                     | Search by ID, annotator, review status, completion time or content                    |
| 標籤的顏色       | 偏差超過 1.5 個標準差／偏差超過 1 個標準差／偏差在 1 個標準差以內 | More than 1.5 SD from the mean／More than 1 SD from the mean／Within 1 SD of the mean |
| 累計耗時         | 累計耗時                                                          | Total time                                                                            |
| 統計還有沒列出的 | 還有其他標籤                                                      | More labels not shown                                                                 |
| 按鈕             | 編輯 {id} {name}／仲裁 {id} {name}                                | Edit {id} {name}／Arbitrate {id} {name}                                               |

表頭、篩選的第一個選項、統計的句子、「已刪除的使用者」都取原型或既有的字。

## 規格與原型都沒有的

移到 Ready 之前要給維護者看的只有這幾項：

| #   | 項目                     | 現在的做法                                                                            |
| :-- | :----------------------- | :------------------------------------------------------------------------------------ |
| N1  | 序列標註的標記結果       | 和實體辨識同一種寫法 `文字(類型)`；原型是 `文字/標籤`。平台只看呈現方式，兩種是同一種 |
| N2  | 統計的標籤很多時         | 每一種輸出類型最多列 50 個，後面接「…」；一個名稱最多 40 個字元                       |
| N3  | 答案很大的那幾筆         | 那兩格先是骨架，稍後補上，沒有新的字                                                  |
| N4  | 欄寬固定                 | 原型隨內容變；有短碼時原型的表格超出 8px，切掉「編輯」。這裡姓名換行，1440 一定放得下 |
| N5  | 停用的原因寬 104px       | 原型 140px，會把操作欄撐寬                                                            |
| N6  | #1479 之前按「快速審核」 | 仍然說「沒有待你處理的審核」，下面卻有待審的列                                        |

## 版面與控制項對照

| 區塊           | 視窗寬度       | 原型視圖                                                  | 畫面狀態             | 可驗證的預期                                                               | 原型數值                                                                                                                                       | 例外   |
| :------------- | :------------- | :-------------------------------------------------------- | :------------------- | :------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 篩選列         | 1440、768、375 | `annotation/annotation-list#role-reviewer`                | 沒有條件、選了待審   | 和標記員同一列、同一種樣式；第一個選項是「全部審核狀態」                   | 見 #1338 的對照                                                                                                                                | 無     |
| 表格           | 1440           | 同上                                                      | 已載入               | 九欄順序正確，不必左右捲；看得到整顆按鈕                                   | 各欄 100、56–173、96、140、160、100、160–270、166、63px                                                                                        | W2     |
| 表格           | 1024、768、375 | 同上                                                      | 已載入               | 表格在框內左右捲，整頁不動；摘要至少 160px；375 時每列內容靠上             | 表格 1040px                                                                                                                                    | 無     |
| 分組           | 1440、375      | `task_id=T014&role=reviewer`                              | 一筆三列             | 只有每一組的第一列有上邊框；第二、三列的 ID 變淡、字相同                   | 上邊框 1px `--color-border`；重複的 ID 400、`--color-ink-muted`                                                                                | 無     |
| 標記員         | 1440           | 加 `&sim_people=1`                                        | 同名、已刪除         | 短碼在姓名後面；換行，不撐寬                                               | 13px、600、`--color-ink`                                                                                                                       | 無     |
| 標記結果       | 1440           | 同 `#role-reviewer`；`task_id=T010&run_type=official_run` | 一種、好幾種         | 標籤靠左排、換行，長的在標籤裡換行，不撐寬                                 | 13px 等寬、400、內距 3px 12px、`--radius-md`、最小寬 80px；底 `--color-primary-soft-bg`、字 `--color-primary-strong`、框 `--color-info-border` | E1     |
| 標記結果的顏色 | 1440           | `task_id=T005&role=reviewer&sim_tag_colors=1`             | 紅、藍、綠、無法判定 | 紅、藍、綠各一；「無法判定 (Bypass)」是沒有著色的樣子                      | `--color-error`、`--color-info`、`--color-success` 三組                                                                                        | E1     |
| 標記分布統計   | 1440           | 同上                                                      | 兩種輸出類型         | 每一種一段、每個維度一行，靠左                                             | 12px 等寬、行高 1.6、`--color-text-soft`                                                                                                       | E1、E2 |
| 處理狀況       | 1440           | `#role-reviewer`                                          | 三行、兩行           | 動作、時間、耗時由上而下靠左；沒有耗時的列只有兩行，沒有空行               | 12px 等寬                                                                                                                                      | E1、E2 |
| 自己還沒送出   | 1440、375      | `task_id=T001&role=reviewer&sim_own_pending=sent-001`     | 停用                 | 兩格是「送出後顯示」；按鈕停用，原因在按鈕下方；點整列網址不變，焦點在按鈕 | 12px、`--color-ink-muted`；按鈕透明度 0.45                                                                                                     | W1、W3 |
| 說明           | 1440           | `#param-notice-no-actionable-review` 加有列的任務         | 有列                 | 說明在資訊卡與篩選列之間，清單照常                                         | 原型 `.empty-state-panel`                                                                                                                      | 無     |

### selector 對照

- 對照檔：`style-map.json`；前端的網址、步驟與 selector 由 frontend-developer 依實作校正

### 已核可例外

| 編號 | 區塊                                                                                                 | 與原型的差異                                                                     | 依據                                              |
| :--- | :--------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------- | :------------------------------------------------ |
| E1   | 標記結果標籤、標記分布統計、累計耗時、超過 1.5 個標準差的標籤、超過 1 個標準差的標籤、在範圍內的標籤 | 字體用 `--font-mono`；原型直接寫 `monospace`                                     | frontend-agent-rules F6 取值通則：值只從 token 來 |
| E2   | 標記分布統計、累計耗時                                                                               | 深色主題字色用 `--color-ink-muted`；原型是已棄用的 `--color-text-soft`，淺色同值 | F6 取值通則：已棄用的色票                         |

### 待維護者確認

規劃提出的三筆，還沒有人裁定：主 session 認領時依維護者 2026-12-22 的授權裁定，並補上裁定者與日期，維護者可覆核。

| 編號 | 區塊       | 與原型的差異                                    | 偏離原型的理由                                   | 裁定者與日期                |
| :--- | :--------- | :---------------------------------------------- | :----------------------------------------------- | :-------------------------- |
| W1   | 停用的按鈕 | 共用按鈕停用的灰底灰字；原型是主色加透明度 0.45 | 全站停用的按鈕都是這一種，同一個狀態不要兩種樣子 | 規劃提出 2026-12-28，待裁定 |
| W2   | 表格的欄寬 | 固定，見 N4                                     | 內容載入時不跳動；原型有短碼時會切掉按鈕         | 規劃提出 2026-12-28，待裁定 |
| W3   | 停用的原因 | 寬 104px；原型 140px                            | 操作欄固定 120px，不擠掉摘要                     | 規劃提出 2026-12-28，待裁定 |

## 元件與 design token

圖示沒有新增。顏色、圓角與字級都用既有的語意 token：`--text-meta`、`--text-label`、`--radius-md`、`--font-mono`、`--color-error`、`--color-info`、`--color-success` 與各自的 `-bg`、`-border`。
