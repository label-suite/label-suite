# UI Design

change `task-progress`（issue #1258）的畫面設計：任務詳情的「標記進度」。負責人裁定與最終例外池由 #1259 先做（同一個分頁）；標記結果是 #1556，審核歷程是 #1531，匯出是 #1260。

依據：

- 規格 03-03 §標記進度、§未指派的標記作業、§網址與畫面狀態同步、§載入中、空的與載入失敗、§不同螢幕寬度的呈現
- [Ready gate 紀錄](https://github.com/label-suite/label-suite/issues/770#issuecomment-7932691663)的裁定第 1 條、G1–G5、G7 與小項「篩選」
- `system-analysis.md` 的決定 1–11 與題目 1–4；主 session 2026-12-23 對本份的五項決定（下面寫成「本份決定」）
- 長相：`design/prototype/pages/task-management/task-detail.html` 與 `task-detail.panels/annotation-progress.html`、`annotation-results.html`；2026-12-24 照 #1432 更新後的原型以 1470 與 390 看過、量過；2026-12-29 照 #1499、#1513 更新後的原型，以 `style-map.json` 重新量過，全部的 selector 仍然找得到
- 資料：`api-contract.md`（欄位、錯誤碼以它為準）與 `system-design.md`；2026-12-24 對齊過
- 篩選按鈕與排序：規格 03-01 §篩選按鈕、§表頭排序（Q37–Q39）與規格 03-03 Q128；元件由 [#1369](https://github.com/label-suite/label-suite/issues/1369) 做，狀態、鍵盤、焦點與字都看 `openspec/changes/archive/2026-12-24-list-controls/ui-design.md`，本份只寫給它什麼

**量測的範圍**：樣式數值都是 `compare-prototype-impl.mjs --prototype-only` 量到的。版面與行為中，標「讀程式」的沒有在瀏覽器量過，驗收時要另外看。

## Prototype 對照

網址是 `/prototype/pages/task-management/task-detail.html`，都加 `task_role=project_leader`；審核員改成 `reviewer`。原型已照 [#1265](https://github.com/label-suite/label-suite/issues/1265) 更新（PR #1284，已合併）：任務是草稿時沒有回合與結果，要看進行中的數字就帶 `status`；示範的數字依每個任務自己的筆數，只用來看長相。視圖 ID 省略前綴 `task-management/task-detail`。

| 畫面                 | 視圖與重現方式                                                                                                                                              | 規格 03-03                      |
| :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------ |
| 標記進度，試標進行中 | `#tab-annotation-progress`，`task_id=T001&status=dry_run_in_progress&tab=annotation-progress&ap_stage=r1`                                                   | §標記進度；S231–S234、S243–S245 |
| 未通過的回合         | 同上，`task_id=T016&tab=annotation-progress&ap_stage=r1`                                                                                                    | S232                            |
| 未指派標記作業       | `task_id=T001&status=dry_run_in_progress&tab=annotation-progress&ap_stage=r1`（已停用）、`task_id=T003&tab=annotation-progress&ap_stage=official`（已移除） | §未指派的標記作業；S224、S225   |
| 排除作業視窗         | 第一列的網址，按「排除」                                                                                                                                    | S226；G2                        |
| 成員標記細項         | `task_id=T003&tab=annotation-progress&ap_stage=official`，按第一位的「查看細項」                                                                            | S246、S249–S251、S330           |
| 還沒開始標記的空狀態 | `task_id=T001&tab=annotation-progress`（不帶 `status` 是草稿）                                                                                              | S252                            |
| 排序                 | `task_id=T001&status=official_run_in_progress&tab=annotation-progress`                                                                                      | S245、S487、S492–S495           |
| 自己還沒送出的那一筆 | `task_id=T014&tab=annotation-progress&ap_stage=r1&sim_own_pending=dry-02-one-divergent`，按「查看細項」                                                     | S397                            |

## 頁面與路由

| 路由                                                             | 頁面             | 對應的規格                                                     | 需要的角色                                 |
| :--------------------------------------------------------------- | :--------------- | :------------------------------------------------------------- | :----------------------------------------- |
| `/task-management/task-detail?task_id=…&tab=annotation-progress` | `TaskDetailPage` | 03-03 §標記進度、§未指派的標記作業；Logic Flow 任務管理模組 P3 | 專案負責人可操作；審核員唯讀；其他人進不來 |

沒有新路由。從分頁列進入，也可以直接用網址。做完重新指派或排除留在原地。空狀態的「回到概覽」切到概覽分頁，會留下瀏覽歷史，焦點落在「概覽」分頁上。

### 網址狀態

| 參數                                                                 | 內容                                                                              | 預設（不寫）                                                                                            | 不認得的值                                         |
| :------------------------------------------------------------------- | :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ | :------------------------------------------------- |
| `ap_stage`                                                           | `r{n}` 或 `official`                                                              | 正式標記中與已完成是 `official`，其他是最新的試標回合。**使用者選過就寫進去，即使剛好等於預設**（S335） | 這一輪沒有那個回合時拿掉                           |
| `ap_sort`                                                            | `completed`、`pending`、`speed`、`last_submitted`，各接 `.asc` 或 `.desc`，共八種 | `completed.desc`                                                                                        | 拿掉（S495）                                       |
| `ap_member`                                                          | 細項看哪一位，成員識別碼                                                          | 沒有打開細項                                                                                            | 名單上沒有、是審核員時，三個 `ap_member*` 一起拿掉 |
| `ap_member_page`、`ap_member_limit`                                  | 細項的頁碼、每頁筆數                                                              | 1、20                                                                                                   | 拿掉；超過總頁數回到第 1 頁                        |
| `ap_slot_page`、`ap_slot_limit`                                      | 未指派清單的頁碼、每頁筆數                                                        | 1、20                                                                                                   | 同上                                               |
| `ap_ruling_page`、`ap_ruling_limit`、`ap_pool_page`、`ap_pool_limit` | #1259 的兩塊自己認領                                                              | 1、20                                                                                                   | 照 #1259，本單不碰                                 |

- 全部用取代的方式寫，不留瀏覽歷史；切換六個分頁才留。人只放識別碼，不放姓名、Email、樣本文字或答案（S72）
- **換分頁**：`ap_` 參數都留著，只有標記進度會整理它們，所以切走再回來是同一個畫面（S250）
- **換任務**：任務連結只帶 `task_id`，所以從預設開始
- 換回合：`ap_slot_page` 與 `ap_member_page` 回到第 1 頁；細項看的人在新的回合也有名字就保留，沒有就關閉
- 換一位成員：`ap_member_page` 回到第 1 頁（S251），每頁筆數保留。按關閉就拿掉三個
- 名單還沒讀到之前不判斷 `ap_member`，也不把它拿掉。成員進度表沒有分頁，改 `ap_sort` 不動別的參數
- 預設值不寫（`ap_stage` 除外）；`ap_stage` 由外殼整理格式，標記進度只判斷那個回合存不存在

**改網址時頁面留著**（[#1395](https://github.com/label-suite/label-suite/issues/1395)：同一個頁籤、同一個任務，只換檢視狀態就不重新掛載）。所以：

- 排序與回合切換的焦點自己留在原本的控制項；**前提是換資料時不能把表頭或手機的排序按鈕換掉**
- 換頁與每頁筆數的焦點沿用共用的分頁列；需要指定焦點時用既有的 `frontend/src/lib/list-focus.ts`，不另寫一份
- **換排序而讀取失敗**時，整個分頁換成「這個分頁載入失敗」，剛按的表頭不見了：焦點移到「重試」。用既有的 `frontend/src/lib/use-sort-focus.ts` 與 `TD/tab-load-error.tsx` 的 `retryRef`，做法同成員管理（`TD/members/member-list-sorting.tsx`、`members-tab.tsx`）；使用者已經把焦點移到別處就不動

### 概覽的「前往標記進度」

[#1414](https://github.com/label-suite/label-suite/issues/1414) 在「下一步」卡片做五種條件的連結，連結只等這個分頁開放。#1259 先對專案負責人打開，那時分頁裡只有兩塊，連結只給爭議中與例外待處置。

- **誰打開**：本單的前端。標記進度接上內容的那一個 commit，對審核員也打開（`TD/visible-tabs.ts`），並讓 `TD/overview/overview-tab.tsx` 改用 `WHOLE_TAB`。#1259 放在分頁最上面的「每位成員的進度之後開放，這裡先處理裁定與例外。」同一個 commit 拿掉；草稿時的字換成「尚無成員進度資料」與「回到概覽」
- **會怎樣**：作業未指派、標註未送出、審核單位未定稿、爭議中、例外待處置，未滿足時五列一起出現「前往標記進度」，只有專案負責人看得到
- **連到哪裡**：`tab=annotation-progress`，焦點在「標記進度」分頁，不捲到某一塊，上一頁回到概覽。沒選過回合時停在目前的階段；網址已經帶著 `ap_stage` 就停在那個回合，和自己點分頁相同

| 哪一列         | 到了之後看哪裡                                             |
| :------------- | :--------------------------------------------------------- |
| 作業未指派     | 未指派標記作業：重新指派或排除                             |
| 標註未送出     | 成員進度表的「待完成數」                                   |
| 審核單位未定稿 | 審核定稿狀態的「已定稿 N / 總數」                          |
| 爭議中         | 審核定稿狀態的「爭議中」「待仲裁」；輪到他裁的在負責人裁定 |
| 例外待處置     | 「最終例外待處置」與最終例外池                             |

S463 的 (1)、(2) 與 S467 的 (5) 是 #1414 移交的畫面驗收，在本單的 31 條之外一起驗。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（現在和 `main` 相同；由寫那段程式的 task 照這張表與實作改）

| 節                                   | 異動     | 摘要                                                                |
| :----------------------------------- | :------- | :------------------------------------------------------------------ |
| §路由，任務詳情列                    | 修改     | 標記進度的內容與 `ap_` 參數；做完之後尚未開放的是標記結果與工時紀錄 |
| §頁面與功能元件，`TaskDetailPage` 列 | 修改     | `progress/`、`answers/` 兩個資料夾                                  |
| §已知限制，任務詳情列                | 修改     | 改成剩下的缺口：標記結果、歷程、匯出、速度、品質旗標                |
| §決策紀錄                            | 新增一列 | —                                                                   |

## 元件樹

`TD` 代表 `frontend/src/features/task-management/task-detail/`，`UI` 代表 `frontend/src/components/ui/`。

```text
TaskDetailView 沿用 TD/task-detail-view.tsx，接上標記進度；「尚未開放」剩標記結果與工時紀錄（TD/visible-tabs.ts）
├─ ProgressTab                 設計系統無；沿用 TD/progress/progress-tab.tsx（#1259），加本單的各塊
│  ├─ ProgressSummaryCard      card.md：沿用 UI/card.tsx；新建，放 TD/progress/progress-summary-card.tsx
│  │  ├─ StageSwitch           設計系統無；新建，放 TD/progress/stage-switch.tsx
│  │  ├─ StageProgress         progress-bar.md：沿用 UI/progress.tsx；新建，放 TD/progress/stage-progress.tsx
│  │  ├─ 六個數字              metric.md：沿用 UI/metric.tsx，加一個可省略的 description 字串
│  │  └─ ReviewBreakdown       metric.md 的外框；新建，放 TD/progress/review-breakdown.tsx
│  ├─ UnassignedCard           card.md：沿用 UI/card.tsx；新建，放 TD/progress/unassigned-card.tsx
│  │  ├─ UnassignedTable       data-table.md：沿用 UI/data-table.tsx；新建，放 TD/progress/unassigned-table.tsx
│  │  │  ├─ 「指派給」          list-toolbar.md：沿用 UI/list-toolbar.tsx 的 NativeSelect
│  │  │  └─ 「重新指派」「排除」 button.md：沿用 UI/button.tsx（default、warning-soft，都是 xs）
│  │  └─ 分頁列                 pagination.md：沿用 frontend/src/components/list-pagination.tsx
│  ├─ MemberProgressCard       card.md：沿用 UI/card.tsx；新建，放 TD/progress/member-progress-card.tsx
│  │  ├─ ListSorting、SortMenu       data-table.md、list-toolbar.md：沿用 frontend/src/components/list-controls/（#1369），工具列用 sort-only 排列
│  │  └─ MemberProgressTable       data-table.md：沿用 UI/data-table.tsx（加 #1369 的 sortable）；新建，放 TD/progress/member-progress-table.tsx
│  │     ├─ 四個可排序的表頭        data-table.md：沿用 frontend/src/components/list-controls/sortable-head.tsx（#1369）
│  │     ├─ 角色徽章            badge.md：沿用 frontend/src/components/task-role-badge.tsx
│  │     ├─ 「已停用」「已移除」 badge.md：沿用 UI/badge.tsx（neutral）
│  │     ├─ 個人進度條          progress-bar.md：沿用 UI/progress.tsx
│  │     ├─ QualityFlag        badge.md：沿用 UI/badge.tsx（neutral）；新建，放 TD/progress/quality-flag.tsx
│  │     └─ 「查看細項」        button.md：沿用 UI/button.tsx（neutral-outline、xs）
│  ├─ MemberDetailCard         card.md：沿用 UI/card.tsx；新建，放 TD/progress/member-detail-card.tsx
│  │  ├─ 關閉                  button.md：沿用 UI/button.tsx（neutral-outline，只放圖示 X）
│  │  ├─ 細項表格              data-table.md：沿用 UI/data-table.tsx
│  │  ├─ AnswerBlocks、ReviewStatusBadge   見下方 answers/
│  │  └─ 分頁列                 pagination.md：沿用 frontend/src/components/list-pagination.tsx
│  ├─ ProgressEmpty            empty-state.md：沿用 TD/progress/progress-empty.tsx（#1259）
│  └─ ExclusionDialog          modal.md：沿用 UI/dialog.tsx；新建，放 TD/progress/exclusion-dialog.tsx
│     ├─ 排除原因              input.md：沿用 TD/overview/dialog-text-field.tsx（#1147 抽出的那一份）
│     └─ 「取消」「排除」       button.md：沿用 UI/button.tsx（outline、destructive）
├─ AnswerBlocks                chip.md 的顯示 chip；新建，放 TD/answers/answer-blocks.tsx
├─ answer-presentation.ts      純函式：依呈現方式排出標記值的文字；新建，放 TD/answers/answer-presentation.ts
├─ ReviewStatusBadge          badge.md：沿用 UI/badge.tsx；新建，放 TD/answers/review-status-badge.tsx
├─ OwnPending                 設計系統無；新建，放 TD/answers/own-pending.tsx（「送出後顯示」與那一句說明）
├─ CellPages                   button.md：沿用 UI/button.tsx；新建，放 TD/answers/cell-pages.tsx（「上一頁」「第 {n} 頁」「下一頁」）
├─ UnreadNote                  沿用 frontend/src/components/large-answer/unread-note.tsx（#1524）
└─ 通知                         toast.md：沿用 UI/toast.tsx，經 TaskDetailView 的 notify，放右下角
```

不是元件的檔案：

| 檔案                                                                                                                                                                        | 異動                                                                                                                                                                |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TD/progress/use-progress-params.ts`                                                                                                                                        | 新建。認領 `ap_` 開頭的參數；頁碼沿用 `frontend/src/lib/use-page-params.ts`，字首 `ap_slot_`、`ap_member_`；排序的讀寫沿用 `frontend/src/lib/list-sort.ts`（#1369） |
| `TD/visible-tabs.ts`                                                                                                                                                        | 標記進度對審核員也打開（#1259 已對專案負責人打開），見 §概覽的「前往標記進度」；標記結果仍未開放                                                                    |
| `TD/progress/use-slot-actions.ts`                                                                                                                                           | 新建。重新指派與排除：擋重複送出、送出後重讀、`401` 重查登入，沿用 #1147 的 `use-overview-action.ts`                                                                |
| `frontend/src/pages/task-management-task-detail/use-leader-blocks.tsx`、`frontend/src/features/annotation/leader-rulings/` 的 `final-exception-card.tsx`、`ruling-lists.ts` | 各改一小處：別的回合時例外池寫已清空；裁定之後摘要跟著重讀（`design.md` D19）                                                                                       |
| `TD/answers/use-deferred-answers.ts`                                                                                                                                        | 新建。一般的任務不送請求；細項放不下的那一份捲進畫面才補讀，一次一個，只留正在看的那一頁                                                                            |
| `TD/progress/slot-errors.ts`                                                                                                                                                | 新建，純函式。錯誤碼對到通知與視窗去留，沿用 #1147 的 `action-failure.ts`                                                                                           |
| `TD/progress/exclusion-store.ts`                                                                                                                                            | 新建。排除視窗看的是哪一筆、打的原因、是不是送出中；以工作頁籤加任務為鍵，只在記憶體                                                                                |
| `TD/unsaved-work.ts`                                                                                                                                                        | 加上 `exclusion-store.ts`                                                                                                                                           |

共用元件只動 `UI/metric.tsx`（`metric.md` 已有的 `.metric-desc`），元件展示頁同步加一個樣本。

**程式不看輸出類型的名稱**（Hard Rule 5），只看後端給的呈現方式，見 §答案怎麼呈現。新增輸出類型不必改這個分頁。

### 現在不出現的

| 區塊                   | 之後放在哪裡                                                                                                                   | 誰做  |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------------------- | :---- |
| 負責人裁定、最終例外池 | #1259 已做，不是「不出現」：本單排在成員進度表與成員標記細項**之間**；只對專案負責人；選了別的回合時裁定不出現、例外池寫已清空 | #1259 |

還沒有的那幾塊不放空的外框或停用的按鈕。

## 資料來源

欄位、可空與錯誤碼以 `api-contract.md` 為準，這裡只寫畫面怎麼用。

| 區塊                                             | operationId                                                           | 快取鍵／失效時機                 |
| :----------------------------------------------- | :-------------------------------------------------------------------- | :------------------------------- |
| 回合切換、進度條、六個數字、審核四項、成員進度表 | `getTaskAnnotationProgress`（`stage`、`sort`）                        | 生成的查詢鍵；見「什麼時候重讀」 |
| 未指派清單與可以派的人                           | `listTaskUnassignedAnnotations`（`stage`、`limit`、`offset`）         | 同上                             |
| 成員標記細項                                     | `listTaskMemberAnnotations`（成員識別碼、`stage`、`limit`、`offset`） | 同上                             |
| 一份放不下的作答                                 | `getTaskAnnotationAnswer`                                             | 生成的查詢鍵；跟著細項一起失效   |
| 重新指派                                         | `createTaskAnnotationReassignment`                                    | 寫入                             |
| 排除                                             | `createTaskAnnotationExclusion`                                       | 寫入                             |
| 標頭、角色                                       | `getTask`                                                             | 既有                             |

### 網址和請求的換算

| 網址                                               | 請求              | 說明                                                                                                                                                                                                                          |
| :------------------------------------------------- | :---------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ap_stage`                                         | `stage`           | 沒有就不帶。**回應的 `stage` 是實際用的那一個**：和網址不同，或是 `null`，就拿掉 `ap_stage`。標記進度的三個讀取帶同一個值；沒選過時都不帶，後端用同一個預設；剛好有人推進而三個回應的 `stage`、`cycleNo` 不同時，一起再讀一次 |
| `ap_sort`                                          | `sort`            | 同值，不必轉換：網址與請求都是 `completed.desc`（#1370）。後端排好，前端不重排；預設值可以不帶                                                                                                                                |
| `ap_slot_page`、`ap_member_page` 與各自的 `_limit` | `limit`、`offset` | 只用 `use-page-params.ts` 的 `toApiRange` 換算；頁數看回應的 `totalPages`，超過就回第 1 頁                                                                                                                                    |

人一律是 `membershipId`。送出前先拿掉格式不對的值，免得整個請求變成 `422`；在不在名單上，讀到之後再判斷。

### 欄位怎麼變成畫面

| 欄位                                                                                 | 畫面                                                                                               |
| :----------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- |
| `stages[]` 的 `status`、`iaaStatus`、`agreement`                                     | 回合鈕與狀態標籤，和概覽同一個函式；`official` 是 `not_started` 時寫「未開始」                     |
| `stages` 是空的（`cycleNo` 是 `null`）                                               | 沒有目前這一輪：只有空狀態                                                                         |
| `summary` 是 `null` 而 `stages` 不是空的                                             | 選了還沒開始的正式標記                                                                             |
| `itemCount`／`submittedCount`、`assignmentCount`／`unassignedCount`、`excludedCount` | 總樣本數／提交進度的分子、分母／後綴                                                               |
| `submissionRate`（摘要與每位成員）                                                   | 所有百分比、進度條的寬度與給讀螢幕的數值；**畫面不自己算**，只固定寫到小數一位                     |
| `averageSpeed`、`remainingHours` 是 `null`                                           | 「未知」                                                                                           |
| `review` 是 `null`                                                                   | 「尚無審核資料」；已定稿的分母是 `submittedCount`                                                  |
| 成員的時間、`riskLevel` 是 `null`                                                    | `—`；`averageSpeed` 是「未知」，審核員也是。`insufficientData` 是 `true` 時寫 `資料不足`           |
| 成員的 `status`                                                                      | `disabled`「已停用」、`removed`「已移除」                                                          |
| `name` 是 `null`                                                                     | 用 `deletedCode` 寫「已刪除的使用者 #短碼」                                                        |
| `assignableMembers`、`unavailableMembershipIds`                                      | 可以派的人是前者扣掉後者。前者是空的：沒有啟用中的標記員；扣完才空：N2；**`null`：審核員，寫 `—`** |
| `sourceMember`、`releaseReason` 是 `null`                                            | 兩格都是「未知」                                                                                   |
| 未指派清單的階段                                                                     | 每一筆都是回應的 `stage`，契約不逐筆給                                                             |
| 細項的 `member` 是 `null`                                                            | 不是這個任務的標記員：關掉細項，拿掉三個 `ap_member*`                                              |
| `summary`（文字）是 `null`                                                           | `—`                                                                                                |
| `answersWithheld` 是 `true`                                                          | 見 §自己還沒送出的那一筆；先看它，再看下一列                                                       |
| `answersDeferred` 是 `true`                                                          | 骨架，並補讀；見 §放不下的作答                                                                     |

- 標記的位置不會送到這一頁，只有文字；所以不標出原文的哪一段，也沒有起訖數字
- 契約裡沒有標準答案、資料切分、測試集標記、別人的草稿內容、「無法判定」的理由、備註、作答時間與 Email；畫面也不向別處要

### 放不下的作答

一般的任務沒有這回事，一個請求就畫完。`api-contract.md` §放不下的作答 的標記出現時，前端自己補讀：

- **看得到才讀**：細項的每一列，捲進畫面（用 `IntersectionObserver`，上下各多一個畫面高）才讀那一份 `getTaskAnnotationAnswer`，由上往下一次一個；還沒讀就捲出去的不讀。讀到之前那一格是骨架，其他欄照常
- **一格一頁，只留正在看的那一頁**：標記值一頁最多 200 項、20,000 個字元，先到的算；有好幾種輸出類型時算那一格的合計（V23）。超過時格子下面一排是「上一頁」、看得見的「第 {n} 頁」（N27）、「下一頁」；兩顆的字用 `taskDetail` 分頁列既有的（`Previous page`／`Next page`）。按了**換掉**這一頁，不往下接。一項自己就超過 20,000 個字元時，接到下一頁。格子裡的「重試」「上一頁」「下一頁」都是表格的小框線按鈕（`neutral-outline`、`xs`）
- **補讀回來的整份不留**：切出這一頁就丟，`gcTime: 0`。換頁時再讀一次那一份、切出要的那一頁；捲出去就連那一頁也放掉，格子保持高度、捲回來再讀第 1 頁。換頁、換人、換回合或離開分頁全部放掉
- **不用 #1259 的 `long-text.tsx` 與 `answer-text.tsx`**：它們在工作區把整份答案放進頁面，再分塊排版；這裡一格最多 20,000 個字元，正好是它不分塊的大小，而且整份不留。標記值的寫法也不同（各自照自己的頁）
- **不必補讀的一般作答**超過一頁時，同樣分頁，從已經在手上的資料切，不再送請求
- **換頁時**：舊的一頁留到新的回來，按鈕顯示載入中；沒讀到的字寫在格子下面，舊的一頁還在。焦點留在按的那一顆；到頭或到底的那一顆用 `aria-disabled`，焦點不會掉。兩顆放在一個群組裡，名稱是欄名加樣本編號；中間的「第 {n} 頁」是 `aria-live="polite"`，換了就會唸
- **列很高的時候**：細項的每一列，所有格子都靠上對齊
- **沒讀到只影響那一格**：等了 30 秒沒有回應、斷線或 `5xx` 時，那一格寫 N26 與「重試」，不自動再試。其他列與整個分頁照常，**不寫成 `—` 或空的**。`401`、`403`、`404` 照既有的整頁處理。一次只讀一份，不排隊，所以沒有「忙碌」那一句
- 換頁、換人或離開分頁時，正在讀的取消，還沒開始的不再讀
- 補讀回來 `answers` 是 `null` 而 `answersWithheld` 是 `false`：剛剛有人改變了它，重讀細項一次

### 什麼時候重讀

| 什麼時候                     | 重讀                                                                                                                                                   |
| :--------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩個寫入的成功、`400`、`409` | `getTask`、`getTaskOverview`、`getTaskAnnotationProgress`、`listTaskUnassignedAnnotations` 一起讀、同一次換上；細項、結果、成員清單與 `listTasks` 失效 |
| 負責人裁定有了結果（#1259）  | `getTaskAnnotationProgress` 跟著兩塊一起重讀；細項、結果與成員清單失效                                                                                 |
| 沒有收到回應                 | 先讀 `listTaskUnassignedAnnotations` 與 `getTaskAnnotationProgress`，見「沒有成功」                                                                    |
| 切換介面語言                 | 四個讀取：輸出類型的名稱與部分摘要依語言。換好之前保留舊畫面                                                                                           |
| 切換分頁、切回工作頁籤       | 那個分頁的讀取                                                                                                                                         |

### 晚到的回應

重新指派與排除送出之後，使用者可能已經離開那個畫面。規則和 #1259 的裁定相同：**結果套用到現在的畫面，而且一定有人聽到**。

| 回應到的時候       | 怎麼做                                                                                                                                              |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| 換了回合或頁碼     | 通知照樣出現，寫明是哪一筆；重讀的是**現在**看的回合，不把舊回合的清單放回來。不移動焦點，除非那一列原本的按鈕還在而且焦點還在它上面                |
| 換了分頁           | 通知照樣出現；進度與結果的快取失效，回來時是新的                                                                                                    |
| 離開頁面、換了頁籤 | 送出的流程不隨元件結束；通知走外殼的 `showToast`，用回應到的當時的語言。排除視窗與原因記在 `exclusion-store.ts`，只有那一次送出自己的鎖還在時才清掉 |
| 登入已結束         | 不通知、不重讀、清掉視窗與原因，同 `use-overview-action.ts`                                                                                         |

視窗、原因與送出中的鎖**只有一處清**（`exclusion-store.ts`）：成功、取消、放棄、無權限都走那裡。補讀很大的作答照 §放不下的作答：回應只屬於它那一次的清單，清單換了就不套用。

### 狀態管理

| 狀態                               | 放哪裡                           |
| :--------------------------------- | :------------------------------- |
| 進度、清單、細項、結果             | TanStack Query                   |
| 回合、排序、篩選、頁碼、細項看誰   | 網址                             |
| 每一列選了誰、展開了哪幾列         | 元件自己的 state                 |
| 排除視窗與打的原因、哪一筆正在送出 | `exclusion-store.ts`，只在記憶體 |

不需要新的全域 store。

- **離開前先問**：排除原因已經打了字，或任何一筆正在送出，算未儲存，和 #1147 的退回草稿相同，沿用同一句「放棄未儲存的變更？」。選了「指派給」但沒按不算
- 切到別的工作頁籤再回來，視窗與原因還在；取消、成功、放棄時清掉
- 原因可能引用答案，不進瀏覽器儲存、網址與 log

## 標記進度

由上而下：整體進度摘要、未指派標記作業（有才出現）、成員進度表、負責人裁定、最終例外池、成員標記細項（按了才出現）。中間兩塊是 #1259 的，只給專案負責人，內容與字都不改，見 `design.md` D19。

### 整體進度摘要

- **回合切換**：每個試標回合一顆「R{n} · 狀態」（G1），最後一顆「正式標記」一直在、不帶狀態。一次只選一個。整組是有名稱的群組，每顆有 `aria-pressed`；Tab 逐顆走，Enter 或空白鍵選取。回合很多時換行，不超出卡片
- **進度條**：上面是狀態標籤。試標寫「R{n} · 狀態」；正式標記先寫「正式標記」，再接「進行中」「已完成」或「未開始」。下面是「2/3（66.7%）」。試標填 `--color-primary`，正式標記填 `--color-cta`
- **六個數字**，順序固定：總樣本數、已完成數、標記送出進度、平均速度、剩餘估計時間、IAA。有未指派或已排除時，標記送出進度下面多一行後綴（G4）。分母是 0 時寫「0 / 0 · 0.0%」
- **百分比**用後端的 `submissionRate`，固定寫到小數一位；還有沒送出的最多 99.9%。分母是 0 時它是 `null`，寫 0.0%
- 平均速度與剩餘估計時間現在都是「未知」。IAA 的寫法和概覽同一個函式（#1147 的 `agreement-text.ts`）；回合裡有未指派的作業時也是 `—`
- **審核定稿狀態**：已定稿「N / 總數」、爭議中、待仲裁、最終例外待處置，一項一段，不相加
  - 審核單位與爭議項單位不同，四項**一律**帶單位（「個審核單位」「項」）；原型只有好幾種輸出類型時才帶
  - 這一回合一筆都沒提交：四項換成一句「尚無審核資料」，沒有個數
- 換回合時，整張卡與下面各塊一起換（S232）

### 未指派標記作業

- 這一回合有未指派的才出現；一筆作業一列，下面有分頁列與總筆數。欄位順序照 S224
- 來源成員與原因是空值時，兩格都寫「未知」（決定 4）
- **指派給**：只列這一筆可以派的人（決定 3），預設第一位，同原型。每列的選單有自己的名稱「把 {樣本} 指派給」
- **一個人都沒有**：不畫選單，那一格直接寫原因；「重新指派」停用，用 `aria-describedby` 指到那句原因，仍可聚焦。「排除」照樣能按
- **審核員**：說明下面多一句既有的「只有專案負責人能操作」；「指派給」寫 `—`，兩顆按鈕在原位、停用
- 按鈕的名稱帶樣本編號（「重新指派 CLS-004」），讀螢幕才分得出是哪一筆
- 樣本編號由後端決定，整個資料集版本用同一種（資料的 `id` 或列號），最多 200 個字元加「…」；畫面照給的畫，太長時在格子裡斷行，不把表格撐開

**重新指派**：按下就送出，沒有確認視窗，同原型。那顆按鈕轉圈，同一張表的其他按鈕暫時不能按。

**排除**：

1. 開視窗（`role="alertdialog"`），焦點在「排除原因」。字照 G2；另外在內文下面寫出是哪一筆（樣本與階段），不然按錯列看不出來
2. 原因必填，去掉頭尾空白後 1 到 500 字。不邊打邊檢查，也不截斷，按「排除」才檢查；沒填或超過 500 字（N21）時欄位紅框、下方寫錯誤，焦點回欄位；一改內容就清掉錯誤
3. 送出中：紅色按鈕轉圈，欄位唯讀，「取消」與 `Esc` 不作用
4. 「取消」或 `Esc`：關掉、清掉原因，焦點回那一列的「排除」。點遮罩不關（UXC-10）
5. 390：視窗左右各留 16px，按鈕在右下，放不下就換行；內容比畫面高時在視窗裡捲動

**成功之後**：關掉視窗、跳通知。那一列不見了，焦點到同一個位置的下一列的同一顆按鈕；沒有下一列就到上一列；整塊消失就到「整體進度摘要」標題。這一頁空了就回第 1 頁。排除之前是試標中、回應的 `taskStatus` 是 `waiting_iaa_confirmation` 時，用 N9 的第三句，標頭同時變成等待確認。

**沒有成功**（只看錯誤碼，不顯示後端的訊息；通知放右下角）：

| 後端的回應                                                 | 畫面                                                                                                                                                                            |
| :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `409 TASK_ANNOTATION_SLOT_CHANGED`                         | 重讀。視窗關掉，警告通知 N10。那一列消失，焦點規則同成功                                                                                                                        |
| `409 TASK_ANNOTATION_ASSIGNEE_UNAVAILABLE`（只有重新指派） | 重讀。那一列還在，名單換新，選回第一位；警告通知 N11，焦點回那一列的選單                                                                                                        |
| `409 TASK_ANNOTATION_RUN_CLOSED`                           | 重讀，因為這個碼也包含同時送出的衝突。那一筆不在了，或回合已結束：視窗關掉，警告通知 N12。那一筆還在而且回合仍在進行：警告通知 N23，視窗與原因留著，可以再按                    |
| `400 TASK_ANNOTATION_EXCLUSION_INVALID`（只有排除）        | 視窗留著，焦點到欄位；欄位下方依 `errors[0].code`：`blank` 是「請填寫排除原因。」、`too_long` 是 N21、`invalid_characters` 是既有的「內容有無法儲存的字元，請重新輸入這一欄。」 |
| 沒有回應、`500`、`403 CSRF_FAILED`、不認得的               | 見下方                                                                                                                                                                          |
| `401`                                                      | 既有的登入流程                                                                                                                                                                  |
| `403 PERMISSION_DENIED`、`404`                             | 關掉視窗並清掉原因，整頁換成既有的無權限或找不到                                                                                                                                |

沒有收到回應時結果不明，先重讀未指派清單與進度：

1. 那一筆還在：沒有成立。錯誤通知 N13，視窗與原因留著，可以再按
2. 那一筆不在了：自動再送**一次**同樣的請求。`200` 或 `201` 和成功一樣；`409` 照上表；還是沒有回應時，重新指派用 N14、排除用 N24，視窗關掉。**這一筆已經在選的那個人名下就是成功**，就算他在這段時間已經提交了，後端也回 `200`，不說「被處理過」
3. 連重讀都失敗：保留舊畫面，用 N20，視窗與原因留著

「那一筆還在」以作業識別碼在重讀的這一頁找。清單可能剛換過頁，找不到不代表真的處理掉了；這時走第 2 步仍然正確：還沒處理就照使用者的意思處理，已經成立的不會重複寫入。

### 成員進度表

## 答案怎麼呈現

後端給每一種輸出類型的 `presentation`：`labels`、`scores`、`spans`、`relations`、`text`，依序就是下表的五列。畫面只看它，不看 `outputType`。不認得的呈現方式照「文字」畫。

| 呈現方式 | 現在有哪些類型     | 成員細項                                     |
| :------- | :----------------- | :------------------------------------------- |
| 標籤     | 單一標籤、多標籤   | 一個標籤一顆 chip                            |
| 評分     | 單維度、多維度     | 一個維度寫數字，多個寫 `[6, 5.5]`            |
| 範圍     | 實體辨識、序列標註 | `類型:文字`，以逗號隔開                      |
| 關係     | 關係識別           | `(類型:文字)→關係→(類型:文字)`，**一筆一行** |
| 文字     | 自由文字           | 原文，保留換行                               |

- **「無法判定」**：標記值寫「無法判定 (Bypass)」，中性色。字取語言檔 `answerControls` 的 `bypass.label`，和工作區、審核員清單同一份（V21）。理由不在這個分頁出現
- 一個任務有好幾種輸出類型時，依設定的順序一種一塊，前面寫類型名稱；只有一種時不寫名稱（G5）
- 某一種類型沒有內容時那一塊是 `—`
- 評分的顏色：先看有沒有任一維度高於上界，有就是紅；沒有才看任一低於下界，是藍；都在範圍內是綠。一個維度偏高、另一個偏低時是紅，箭頭與給讀螢幕的字也只有「高於範圍」，同原型。由後端的 `band` 給，`band` 是 `null` 就不上色：成員細項一律如此，看的人自己還沒送出的那一份也是（S398）。**紅與藍另外加 `ArrowUp`、`ArrowDown` 圖示**，三種都有給讀螢幕的字（N15–N17），不只靠顏色（F9）。少於四位標記員時算不出超界，全是綠色；只有一位標記員的任務（#1406）也是
- 很長的答案換行，不截斷，也不把右邊的狀態擠掉。標籤保持內容的寬度，不拉成整列（規格 第 29 條）
- 所有答案都當純文字畫，不解析 HTML

### 自己還沒送出的那一筆

規格 03-03 §標記進度 第 28 條、Q102；S397、S399。

看的人自己也被指派標記這一筆、而且還沒送出（只存草稿也算）時，後端不給**別人的**答案，那一筆的 `answersWithheld` 是 `true`。專案負責人與審核員都一樣。畫面只看這個欄位，不自己判斷角色。

| 成員標記細項的標記結果 | `送出後顯示`；表格上方一句說明，這一頁有藏起來的列才出現 |
| 其他欄位（樣本、摘要、時間、審核狀態） | 照舊 |

- 說明是 `自己還沒送出的資料，要送出之後才看得到其他人的答案。`（英文 `For items you have not submitted yet, other people's answers appear after you submit.`）；`送出後顯示` 的英文是 `Shown after you submit`
- 有好幾種輸出類型時整格只有一句，不逐類型重複；不用標籤或圖示，也不當成錯誤
- 他送出之後，下一次讀取就看得到，那一句說明也不見了
- 進度的數字與 IAA 不受影響（S399）

## 畫面狀態

| 狀態            | 呈現                                                                                                                                                                                                                                                                                                               |
| :-------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading         | 補讀放不下的作答：捲進畫面的那一格是骨架，見 §放不下的作答。 第一次讀：卡片與表格的骨架，加一則「載入中」。換回合：下面各塊的資料換成骨架，回合切換留著。**換篩選、排序、頁碼：舊的列留到新的回來**，做法沿用 `frontend/src/lib/use-keeps-old-rows.ts`；篩選列、表頭與分頁列一直都在。做完動作後的重讀也保留舊畫面 |
| error           | 補讀放不下的那一格失敗只影響那一列（§放不下的作答）。其他任何一個讀取失敗，本單的那幾塊一起換成既有的「這個分頁載入失敗」與「重試」（規格 §載入中 第 1、5 條），標頭與其他分頁照常；標記進度的負責人裁定與最終例外池仍在下面、照常可用（第 7 條；`clarification.md` Q7）。**不把讀不到寫成 0 或空的**              |
| empty，標記進度 | 沒有目前這一輪：只有「尚無成員進度資料」與「回到概覽」（S252）。選了還沒開始的正式標記：摘要卡片留著回合切換與「未開始」，沒有進度條與數字，下面是同一個空狀態（本份決定）                                                                                                                                         |
| empty，成員細項 | 「此成員尚無標記資料」                                                                                                                                                                                                                                                                                             |
| 無權限（403）   | 讀取或動作遇到 `403 PERMISSION_DENIED`、`404`：整頁換成既有的無權限或找不到，不給重試，視窗與打的原因清掉。標記員進不來                                                                                                                                                                                            |
| 欄位被遮蔽      | 自己還沒送出的那一筆寫 `送出後顯示`，不留白。草稿、「無法判定」的理由與受保護的欄位後端都不送                                                                                                                                                                                                                      |

### 各種回合

| 情況                 | 標記進度                                                     |
| :------------------- | :----------------------------------------------------------- |
| 進行中、還沒有人提交 | 成員都在，已完成 0；審核四項是「尚無審核資料」               |
| 進行中               | 可以重新指派與排除                                           |
| 已結束的回合         | 選得到，數字照舊；沒有未指派的作業，所以沒有那一塊           |
| 正式標記中           | 停在正式標記；試標回合仍可選，數字不合計（S254）             |
| 已完成               | 看最後那一輪，停在正式標記，狀態是「已完成」；試標回合仍可選 |
| 較早一輪的回合       | 不出現，在概覽的回合表（決定 5）                             |
| 退回草稿、還沒再發布 | 空狀態                                                       |

別人的動作不會自己更新到畫面：沒有輪詢，視窗回到前景也不重讀。切換分頁、切回工作頁籤、自己做完動作時重讀。

**測試集答案不外露**（Hard Rule 6）：標記員進不來這個分頁；回應裡也沒有標準答案、資料切分或測試集標記，錯誤訊息與骨架都不提。

## 文案

namespace 是 `taskDetail`。畫面一律寫「送出」，不寫「提交」（`design/system/brand.md` §按鈕用語）；本文說明行為時用規格的「提交」，意思相同。個數的千分位用逗號（1,248），包含「×N」、分頁的筆數與後綴；沿用 #1147 在概覽引入的共用格式函式，不另寫一份。答案裡的分數與統計值照 §答案怎麼呈現，不加千分位。

### 規格、gate 或原型已有

| 用途                     | 中文                                                                                                                                  | English                                                                                                                                                                                                                                              | 來源                                                   |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------- |
| 摘要標題                 | 整體進度摘要                                                                                                                          | Progress summary                                                                                                                                                                                                                                     | 規格；英文取原型                                       |
| 回合鈕與狀態標籤         | R{n} · 通過／未通過／計算中／計算失敗／無法判定／進行中                                                                               | R{n} · Passed／Failed／Computing／Computation failed／Undetermined／In Progress                                                                                                                                                                      | G1；計算中起的三個英文用概覽既有的字                   |
| 正式標記的狀態           | 進行中／已完成／未開始                                                                                                                | In Progress／Completed／Not Started                                                                                                                                                                                                                  | 原型                                                   |
| 六個數字                 | 總樣本數、已完成數、標記送出進度、平均速度、剩餘估計時間、IAA                                                                         | Total samples、Completed、Annotation submission progress、Average speed、Remaining ETA、IAA                                                                                                                                                          | 規格 第 6 條；英文取原型                               |
| 後綴                     | （未指派 {u} 筆，已排除 {e} 筆）                                                                                                      | (unassigned {u}, excluded {e})                                                                                                                                                                                                                       | G4                                                     |
| 審核四項                 | 審核定稿狀態；已定稿、爭議中、待仲裁、最終例外待處置                                                                                  | Review finalization status；Finalized、Disputed、Pending arbitration、Final exceptions pending                                                                                                                                                       | 規格 第 7 條；英文取原型                               |
| 速度算不出來             | 未知                                                                                                                                  | Unknown                                                                                                                                                                                                                                              | 規格 第 27 條                                          |
| 未指派標題與說明         | 未指派標記作業／未指派試標作業會阻擋進入等待 IAA 確認；正式標記未指派作業會影響完成率。請重新指派給啟用中的標記員，或排除並保留原因。 | Unassigned annotation assignments／Unassigned trial work blocks Awaiting IAA Confirmation; unassigned official work affects completion rate. Reassign it to an active annotator, or exclude it with an audit reason.                                 | 規格 第 10 條；字取原型                                |
| 未指派欄位               | 階段 / 回合、樣本、來源成員、原因、指派給、操作                                                                                       | Stage / round、Samples、Source member、Reason、Assign to、Actions                                                                                                                                                                                    | 規格 第 2 條；英文取原型                               |
| 階段／回合               | 試標 R{n}／正式標記                                                                                                                   | Trial R{n}／Official Run                                                                                                                                                                                                                             | 原型                                                   |
| 原因                     | 成員已移除／成員已停用                                                                                                                | Member removed／Member disabled                                                                                                                                                                                                                      | G3；英文取原型                                         |
| 一個啟用中的標記員都沒有 | 沒有可指派的啟用中標記員                                                                                                              | No active annotator available                                                                                                                                                                                                                        | 原型                                                   |
| 兩顆按鈕                 | 重新指派／排除                                                                                                                        | Reassign／Exclude                                                                                                                                                                                                                                    | 原型                                                   |
| 排除視窗                 | 確定要排除這筆作業？／排除後這筆作業不計入完成率與標記分布統計，試標也不計入 IAA。排除無法撤回。／排除原因／取消／排除                | Exclude this assignment?／An excluded assignment no longer counts toward the completion rate or the annotation distribution; a trial assignment does not count toward IAA either. Exclusion cannot be undone.／Reason for exclusion／Cancel／Exclude | G2；英文取原型                                         |
| 沒填原因                 | 請填寫排除原因。                                                                                                                      | Enter the reason for exclusion.                                                                                                                                                                                                                      | 原型                                                   |
| 自己還沒送出             | 送出後顯示／自己還沒送出的資料，要送出之後才看得到其他人的答案。                                                                      | Shown after you submit／For items you have not submitted yet, other people's answers appear after you submit.                                                                                                                                        | 規格 §標記結果 第 36 條                                |
| 成員進度表               | 成員進度表；成員姓名、角色、已完成數、待完成數、總數量、平均速度、個人進度條、最後送出時間、品質旗標、操作                            | Member progress；Member、Role、Completed、Pending、Total、Average speed、Personal progress、Last submitted、Quality flag、Actions                                                                                                                    | 規格 第 9 條；英文欄名取原型，英文標題照原型的表格名稱 |
| 品質旗標                 | 資料不足                                                                                                                              | Insufficient Data                                                                                                                                                                                                                                    | 規格 第 12 條                                          |
| 細項                     | 查看細項／{name} 的標記細項／此成員尚無標記資料                                                                                       | View details／{name}'s annotation details／No annotation data for this member                                                                                                                                                                        | 規格 第 14、15 條、S330；其餘取原型                    |
| 細項欄位                 | 樣本 ID、文本摘要、標記結果、送出時間、審核狀態                                                                                       | Sample ID、Text preview、Label result、Submitted at、Review status                                                                                                                                                                                   | 規格 第 16 條                                          |
| 進度空狀態               | 尚無成員進度資料／回到概覽                                                                                                            | No member progress data yet／Back to overview                                                                                                                                                                                                        | 規格 第 21 條；按鈕取原型                              |
| 審核狀態                 | 待審／爭議中／已定稿                                                                                                                  | Pending／Disputed／Finalized                                                                                                                                                                                                                         | 規格 第 20 條                                          |
| 分頁列                   | 共 {total} 筆 · 第 {page} / {pages} 頁；{n} 筆/頁；上一頁、下一頁                                                                     | Total {total} · Page {page} / {pages}；{n} / page；Previous page、Next page                                                                                                                                                                          | 原型                                                   |

### 自己補的字

照 [F6](../../../docs/development/rules/frontend-agent-rules.mdx#f6-視覺基準與-design-token-的映射) 的畫面文字通則補寫，合併後列給維護者看。

| 編號 | 用途                                                          | 中文                                                                                                                 | English                                                                                                                                            |
| :--- | :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1   | 本單上線前退回的作業，來源成員與原因                          | 未知                                                                                                                 | Unknown                                                                                                                                            |
| N2   | 啟用中的標記員都已經有這筆樣本                                | 啟用中的標記員都已經有這筆樣本，可以改為排除。                                                                       | Every active annotator already has this sample. You can exclude it instead.                                                                        |
| N4   | 成員狀態徽章                                                  | 已停用／已移除                                                                                                       | Disabled／Removed                                                                                                                                  |
| N5   | 審核四項的單位                                                | 個審核單位／項                                                                                                       | review units／items                                                                                                                                |
| N6   | 一筆都還沒提交時的審核四項                                    | 尚無審核資料                                                                                                         | No review data yet                                                                                                                                 |
| N9   | 通知：成功                                                    | 已把 {item} 重新指派給 {name}。／已排除 {item}。／已排除 {item}，這一回合已結束，任務進入等待 IAA 確認。             | {item} was reassigned to {name}.／{item} was excluded.／{item} was excluded. The round has ended and the task is now Awaiting IAA Confirmation.    |
| N10  | 通知：這一筆已經被處理                                        | 這筆作業剛被處理過，這次沒有執行，清單已更新。                                                                       | This assignment was just handled, so nothing was done. The list has been refreshed.                                                                |
| N11  | 通知：那個人不能再被指派                                      | {name} 現在不能接這筆作業，請改選其他人。                                                                            | {name} can no longer take this assignment. Choose someone else.                                                                                    |
| N12  | 通知：回合或任務的狀態變了                                    | 這一回合已經不能重新指派或排除，畫面已更新。                                                                         | Assignments in this round can no longer be changed. The page has been refreshed.                                                                   |
| N13  | 通知：沒有收到回應，那一筆還在                                | 沒有收到回應，這筆作業沒有變更，請再試一次。                                                                         | No response was received and the assignment has not changed. Please try again.                                                                     |
| N14  | 通知：重新指派沒有收到回應，那一筆已不在清單                  | 沒有收到回應，但這筆作業已不在未指派清單，請從成員進度表確認結果。                                                   | No response was received, but the assignment is no longer unassigned. Check the member progress table for the result.                              |
| N18  | 各種可存取名稱                                                | 選擇回合／把 {item} 指派給／重新指派 {item}／排除 {item}／查看 {name} 的細項／關閉標記細項／展開 {item}／收合 {item} | Choose a round／Assign {item} to／Reassign {item}／Exclude {item}／View {name}'s details／Close annotation details／Expand {item}／Collapse {item} |
| N19  | 排除視窗寫出是哪一筆                                          | {stage} · {item}                                                                                                     | {stage} · {item}                                                                                                                                   |
| N20  | 重讀也失敗，不知道結果                                        | 沒有收到回應，也無法確認結果，請稍後重新整理再看。                                                                   | No response was received and the result could not be checked. Refresh later to see it.                                                             |
| N21  | 排除原因太長                                                  | 最多 500 字，目前 {count} 字，請刪減後再排除。                                                                       | Up to 500 characters; you have {count}. Shorten it before excluding.                                                                               |
| N23  | 通知：剛好有別的動作同時進行                                  | 剛剛有其他變更同時進行，這次沒有執行，請再試一次。                                                                   | Another change happened at the same time, so nothing was done. Please try again.                                                                   |
| N24  | 通知：排除沒有收到回應，那一筆已不在清單                      | 沒有收到回應，但這筆作業已不在未指派清單，請看整體進度摘要的「已排除」筆數確認結果。                                 | No response was received, but the assignment is no longer unassigned. Check the excluded count in the progress summary for the result.             |
| N26  | 補讀很大的作答，這一筆沒有讀到；按鈕是既有的「重試」／`Retry` | 這一筆還沒有讀到。                                                                                                   | This one could not be read yet.                                                                                                                    |
| N27  | 一格分頁時，兩顆按鈕中間看得見的字                            | 第 {n} 頁                                                                                                            | Page {n}                                                                                                                                           |

「沒有收到回應」分三種：那一筆還在用 N13；不在了、再送一次仍沒有回應用 N14（重新指派）或 N24（排除）；連重讀都失敗用 N20，不說「沒有變更」。

## 版面與控制項對照

斷點依 `design/system/brand.md`：桌面 768 以上、手機 767 以下。每一列都在淺色與深色、中文與英文各看一次。「原型數值」是 `--prototype-only` 量到的。

| 區塊               | 視窗寬度  | 原型視圖                                                                                                | 畫面狀態                 | 可驗證的預期                                                                                                                                                           | 原型數值                                                                                                                                                                                                                             | 例外   |
| :----------------- | :-------- | :------------------------------------------------------------------------------------------------------ | :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 回合切換           | 桌面 1470 | `#tab-annotation-progress`                                                                              | 試標進行中               | 和標題同一列、靠右；「正式標記」是最後一顆；選中的只有一顆                                                                                                             | 外框 `--radius-md`、1px `--color-border`、內距 2px；鈕 13px（`--text-meta`）600、內距 7px 12px、圓角 6px；選中 `--color-primary-soft-bg` 底、`--color-primary-strong` 字                                                             | E1、E2 |
| 回合切換           | 手機 390  | 同上                                                                                                    | 同上                     | 在標題下一列、靠左；不超出卡片                                                                                                                                         | 同上                                                                                                                                                                                                                                 | E1、E2 |
| 進度條             | 桌面 1470 | 同上                                                                                                    | 試標進行中、未通過       | 在六個數字上方，滿寬；狀態標籤在條的上方靠左，「2/3（66.7%）」在下方靠左                                                                                               | 標籤 12px（`--text-label`）600、`--radius-sm`、內距 2px 8px；底 `--color-border-muted`、填 `--color-primary`；文字 13px                                                                                                              | E1     |
| 進度條             | 手機 390  | 同上                                                                                                    | 試標進行中               | 同桌面，滿寬                                                                                                                                                           | 同上                                                                                                                                                                                                                                 | E1     |
| 六個數字           | 桌面 1470 | 同上                                                                                                    | 試標進行中               | 六格排成一列、等寬；順序照 S233；後綴在標記送出進度的數值下方                                                                                                          | 外框 `--radius-lg`、內距 16px；名稱 11px 600；數值 21.6px 700；後綴 11px 600                                                                                                                                                         | E3     |
| 六個數字           | 手機 390  | 同上                                                                                                    | 同上                     | 兩格一列，共三列；數值與後綴不超出格子                                                                                                                                 | 同上                                                                                                                                                                                                                                 | E3     |
| 審核定稿狀態       | 桌面 1470 | 同上                                                                                                    | 有提交、一筆都沒提交     | 在六格下面自成一格、滿寬；四項同一列；沒有提交時只有一句「尚無審核資料」                                                                                               | 外框同上；一項 14px（`--text-caption`）700、`--color-ink`                                                                                                                                                                            | E3     |
| 審核定稿狀態       | 手機 390  | 同上                                                                                                    | 有提交                   | 滿寬；四項放不下就換行                                                                                                                                                 | 同上                                                                                                                                                                                                                                 | E3     |
| 未指派標記作業     | 桌面 1470 | 同上                                                                                                    | 有未指派，專案負責人     | 在摘要與成員進度表之間；一筆樣本一列；兩顆按鈕同一列、「重新指派」在左；分頁列在表格下方                                                                               | 表頭 11px 600、內距 12px 14px；內文 13px；選單 13px、內距 7px 10px、1px `--color-border-control`                                                                                                                                     | E1     |
| 未指派標記作業     | 桌面 1470 | 同上，`task_role=reviewer`                                                                              | 審核員                   | 兩顆按鈕在原位、停用；「指派給」是 `—`                                                                                                                                 | 無                                                                                                                                                                                                                                   | D9     |
| 未指派標記作業     | 手機 390  | 同上                                                                                                    | 有未指派                 | 表格在自己的框內左右捲動，整頁不左右滑動；樣本編號不逐字斷行                                                                                                           | 同桌面                                                                                                                                                                                                                               | E1     |
| 成員進度表         | 桌面 1470 | 同上                                                                                                    | 有標記員、審核員、已停用 | 表頭 13px、高 42px，四欄有箭頭、只有「已完成數」是主色向下箭頭；沒有排序按鈕；「查看細項」在最後一欄；審核員那一列有三個數字與進度條、沒有按鈕；「已停用」接在姓名後面 | 表頭 `--text-meta` 600、內距 4px 14px、字 `--color-ink-muted`；排序鈕 `--radius-sm`、內距 6px 8px，目前的欄 `--color-primary-strong`。姓名 13px 700；進度條寬 140px、底 `--color-border-muted`、填 `--color-primary`；角色徽章全圓角 | E2     |
| 成員進度表         | 手機 390  | 同上                                                                                                    | 同上                     | 標題與表格之間有排序按鈕，寫「已完成數：多到少」、高 44px、靠左；表格在框內捲動                                                                                        | 排序按鈕同未選的篩選按鈕                                                                                                                                                                                                             | E2     |
| 成員標記細項       | 桌面 1470 | 同上，按「查看細項」                                                                                    | 有資料、沒有資料         | 在成員進度表下方；標題靠左、關閉靠右；分頁列在表格下方；沒有資料時沒有表格                                                                                             | 標題同卡片標題；樣本 ID `--font-mono` 13px 700；標籤 chip 全圓角、12px、`--color-accent` 系                                                                                                                                          | 無     |
| 成員標記細項       | 手機 390  | 同上                                                                                                    | 有資料                   | 表格在框內捲動；標題與關閉同一列                                                                                                                                       | 同上                                                                                                                                                                                                                                 | 無     |
| 排除作業視窗       | 桌面 1470 | 同上，按「排除」再按一次                                                                                | 沒填原因                 | 置中；欄位紅框、錯誤在欄位下方；按鈕在右下，「取消」在左；焦點在欄位                                                                                                   | 標題 20px 700；內文 14px；欄位名稱 12px 600；錯誤 12px `--color-error`                                                                                                                                                               | E1、E4 |
| 排除作業視窗       | 手機 390  | 同上                                                                                                    | 剛打開                   | 左右各留 16px；按鈕在右下；看得到標題與兩顆按鈕                                                                                                                        | 同上                                                                                                                                                                                                                                 | E1、E4 |
| 自己還沒送出，細項 | 桌面 1470 | `task_id=T014&tab=annotation-progress&ap_stage=r1&sim_own_pending=dry-02-one-divergent`，按「查看細項」 | 有一筆藏起來             | 說明在細項的標題與表格之間；只有那一列寫「送出後顯示」，其他列照舊                                                                                                     | 同上                                                                                                                                                                                                                                 | 無     |

「D 編號」是 §和原型的差異 的編號，只談版面與行為，不影響樣式比對。

### 控制項變體與底色

| 控制項                       | 原型 class                   | 前端變體                                                                                                    | 底色                                                 |
| :--------------------------- | :--------------------------- | :---------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| 重新指派                     | `.mini-btn.mini-btn-primary` | `default`、`xs`                                                                                             | `--color-primary-strong`；原型 `--color-primary`，E4 |
| 排除（列上）                 | `.mini-btn.mini-btn-warning` | `warning-soft`、`xs`                                                                                        | `--color-warning-bg`，和原型相同                     |
| 查看細項                     | `.btn-view-detail`           | `neutral-outline`、`xs`，使用處加 `bg-background`、`text-primary`、`font-normal`、高度依內容、內距 2px 10px | `--color-surface`，和原型相同                        |
| 關閉細項                     | `.modal-close`               | `neutral-outline`，32×32，只放圖示，使用處加透明底與 `text-muted-foreground`                                | 透明，和原型相同                                     |
| 格子裡的重試、上一頁、下一頁 | 原型沒有                     | `neutral-outline`、`xs`                                                                                     | `--color-surface`                                    |
| 排除視窗 取消                | `.btn.btn-secondary`         | `outline`                                                                                                   | `--color-white`；原型透明，E4                        |
| 排除視窗 排除                | `.btn.btn-danger`            | `destructive`                                                                                               | `--color-error`，和原型相同                          |
| 回到概覽                     | `.btn.btn-secondary`         | `outline`                                                                                                   | 同「取消」                                           |

### selector 對照

- 對照檔：`style-map.json`。前端還沒有的元素先寫預定的 `data-testid`；示範任務的名稱取自既有的範例任務，實作後由 `frontend-developer` 校正
- 對照檔沒有列的：「已停用」（`T014`）、「已移除」（`T013&status=dry_run_in_progress`）、草稿與「待處理」的徽章、「爭議中」「已定稿」的徽章、評分的箭頭、「無法判定」（`T016`），原型看得到，驗收時用眼睛比。原型沒有畫的：兩種被拒絕的通知、沒有收到回應的通知、原因超過 500 字（N21）
- 篩選面板、多選的勾選框與選項的樣子由 #1369 的對照檔量，這裡不重複
- 可排序的表頭：#1369 給的左右內距與每格的底色是列表頁的；這兩張表的底色在整列，每格透明、左右內距 14px，由使用處覆寫，看起來相同
- 「自己還沒送出」那兩組要先有叫 `[驗收] 自己也在標記` 的任務：看的人是專案負責人也是標記員，有一筆別人已送出、他只存草稿

### 已核可例外

| 編號 | 區塊                                                                           | 與原型的差異                                                                                                                                                                                                                 | 依據                                                                                                                                |
| :--- | :----------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| E1   | 回合鈕（未選中）、回合進度文字、未指派說明、品質旗標（資料不足）、排除視窗內文 | 深色主題字色：前端 `rgb(156 163 175)`（`--color-ink-muted`），原型 `rgb(161 161 170)`（`--color-text-soft`，已棄用）；淺色同值                                                                                               | F6 取值通則                                                                                                                         |
| E2   | 回合鈕（選中）、回合鈕（未選中）、查看細項                                     | 圓角：前端 8px（`--radius-md`），原型 6px                                                                                                                                                                                    | F6 取值通則                                                                                                                         |
| E3   | 數字格名稱、數字格數值、送出進度後綴、審核定稿狀態名稱                         | 字級：名稱與後綴前端 12px（`--text-label`）、原型 11px；數值前端 18px（`--text-h3`）、原型 21.6px                                                                                                                            | F6 取值通則                                                                                                                         |
| E4   | 重新指派、排除視窗 取消、排除視窗 排除                                         | 重新指派：底 `--color-primary-strong`、框透明，原型底與框都是 `--color-primary`。視窗兩顆：內距 0 16px、固定高 44px，原型 10px 20px；取消是 `--color-white` 底、`--color-primary-border` 框，原型透明底、`--color-border` 框 | [維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 4 題：共用按鈕接受現狀 |

### 待維護者確認

都由主 session 依維護者 2026-12-22 的授權決定，等維護者覆核。W5 之後是版面與行為，不影響 `style-map.json`；原型已由 #1265、#1499 改成一樣。編號沿用拆單之前的，少掉的在 #1556。

下面幾項的圖維護者 2026-12-29 都看過，回覆「都照建議」（[裁定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-8187488583)），不再問：

- W1 排除視窗的兩顆按鈕
- W2 排除原因輸入框的錯誤狀態
- W3 「指派給」選單
- V10 補讀很大的作答時，那幾格的骨架（原型沒有畫）
- V22 沒有讀到的那一格（N26：`這一筆還沒有讀到。`／`This one could not be read yet.`，加 `重試`／`Retry`）
- V23 分頁的那一格（標記值超過 200 項或 20,000 個字元；`上一頁`／`Previous page`、中間的 N27 `第 {n} 頁`／`Page {n}`、`下一頁`／`Next page`）

**維護者還沒看過的**，合併後一起列給他看：

1. 六塊排在一起的整頁，與切到別的回合時的樣子：沒有負責人裁定，例外池寫「最終例外池已清空」
2. 進度讀不到時，上面是「這個分頁載入失敗」、下面兩塊照常（Q7）
3. 下表 W5 到 W11、W16、W18，與「自己補的字」裡 N25 到 N27 以外的字：原型已經改成相同，他還沒有逐項確認

| 編號 | 區塊                         | 與原型的差異                                                                                                       | 偏離原型的理由                                                                                                             | 裁定者與日期                                                                                                                                                                                                                                                                                                                                                      |
| :--- | :--------------------------- | :----------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1   | 排除視窗 取消、排除視窗 排除 | 字重前端 500，原型 600                                                                                             | 全站按鈕都是 500，只改這兩顆會讓同一頁有兩種粗細                                                                           | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W2   | 排除原因輸入框（錯誤）       | 內距前端 12px、最小高 100px，原型 8px 10px、88px                                                                   | 任務詳情其他視窗的文字框都用這個尺寸，只改這一個會不一致                                                                   | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W3   | 指派給選單                   | 右邊內距前端 32px，原型 10px 並用瀏覽器自己的箭頭                                                                  | 前端選單的箭頭是自己畫的，要 32px 才放得下；原型用瀏覽器的箭頭，它自己會留位置                                             | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W5   | 未指派標記作業（D3）         | 「指派給」不列已經有同一筆樣本的人；一個都沒有時寫出是哪一種原因。原型列出所有啟用中的標記員                       | 派給已經有同一筆的人，他會標到同一筆兩次，一致性會失真                                                                     | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W6   | 審核定稿狀態（D4）           | 一筆都沒提交時寫「尚無審核資料」，原型寫 0                                                                         | 寫 0 會被看成都審完了；和 #1147 的概覽說法相同                                                                             | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W7   | 未指派標記作業（D9）         | 審核員多看到「只有專案負責人能操作」，選單換成 `—`；原型只停用、不說明                                             | 停用要說明原因；審核員不能指派，不需要那份名單                                                                             | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W8   | 成員進度表（D10）            | 審核員的三個數字與進度條看得到；平均速度「未知」，最後送出時間 `—`，沒有「查看細項」。原本每一格都是 `—`，現在相同 | 數字由審核單位算得出來（主 session 2026-12-28 核可由本單做）；時間只存最近一次，規格沒有寫審核員看哪一個；細項是標記的細項 | 主 session，2026-12-28（[交接](https://github.com/label-suite/label-suite/issues/1258#issuecomment-8138633954)、[核可](https://github.com/label-suite/label-suite/issues/1258#issuecomment-8147927817)，含時間那一格）；「沒有查看細項」已寫進規格 §標記進度 第 14 條（#1504），原型已由 [#1499](https://github.com/label-suite/label-suite/issues/1499) 改成相同 |
| W9   | 成員進度表（D11）            | 已停用、已移除的標記員有提交過才列，加「已停用」「已移除」                                                         | 不列的話，各列加起來不等於已完成數；不標的話看不出為什麼不能再派給他                                                       | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W10  | 整體進度摘要（D13）          | 還沒開始的正式標記只有「未開始」與空狀態；原型照樣有進度條與數字                                                   | 沒有開始就沒有數字，寫 0 像是開始了卻沒人做                                                                                | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W11  | 標記進度（D14）              | 沒有目前這一輪時只有空狀態；原型仍有回合切換與摘要                                                                 | 沒有回合可以切換；舊的回合在概覽看                                                                                         | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W12  | 標記值（D15）                | 「無法判定」的答案寫「無法判定 (Bypass)」；原型寫「無法判定」，沒有「(Bypass)」                                    | 標記畫面允許這樣交；寫 `—` 會被看成沒有交。字和工作區、清單相同（V21）                                                     | 主 session，2026-12-29                                                                                                                                                                                                                                                                                                                                            |
| W16  | 成功的通知（D20）            | 說出做了什麼；原型寫「成員設定已更新」                                                                             | 這兩個動作改的是作業，不是成員設定                                                                                         | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W18  | 排除視窗（D23）              | 視窗多一行階段與樣本                                                                                               | 排除不能撤回，要看得出按的是哪一筆                                                                                         | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |

## 和原型的差異

原型同步單是 [#1265](https://github.com/label-suite/label-suite/issues/1265)，都已經改好（PR #1284；D10 再由 #1499 改），除了 D15 的字（V21）。「原型」一欄寫的是修改前的樣子；標「自訂」的另外列在「待維護者確認」；少掉的編號在 #1556。

| 編號 | 地方                         | 原型                                                                                                 | 前端                                                   | 判斷與理由                                                                                                                   | 原型現況                                         |
| :--- | :--------------------------- | :--------------------------------------------------------------------------------------------------- | :----------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------- |
| D1   | 用字                         | 「送出狀態」「已送出」「標記送出進度」「最後送出時間」「送出時間」「依最後送出」「標記員送出標記後」 | 相同                                                   | 沒有差異：畫面一律「送出」，照 `design/system/brand.md` §按鈕用語（維護者 2026-11-18）。規格的「提交」是業務用詞，不抄到畫面 | 沒有差異                                         |
| D2   | 未指派的一列                 | 一列好幾筆樣本，一次處理；沒有分頁                                                                   | 一筆一列，有分頁列                                     | 照規格 S224；停用一個人可能退回幾萬筆                                                                                        | 已改                                             |
| D3   | 可以指派的人                 | 所有啟用中的標記員                                                                                   | 扣掉已經有同一筆樣本的人；一個都沒有時寫出是哪一種原因 | 自訂，決定 3                                                                                                                 | 已改                                             |
| D4   | 一筆都沒提交時的審核四項     | 寫 0                                                                                                 | 「尚無審核資料」                                       | 自訂，和 #1147 的概覽相同                                                                                                    | 已改                                             |
| D5   | 總樣本數                     | 扣掉排除的                                                                                           | 不扣                                                   | 照規格 第 6 條與題目 2                                                                                                       | 已改                                             |
| D9   | 審核員看未指派               | 選單與按鈕停用，沒有說明                                                                             | 停用，加「只有專案負責人能操作」；選單換成 `—`         | 自訂：停用要說明原因；審核員不需要名單                                                                                       | 已改                                             |
| D10  | 審核員在成員進度表           | 有數字與「查看細項」                                                                                 | 有三個數字與進度條，沒有「查看細項」與最後送出時間     | 自訂，題目 3；數字 2026-12-28 改由本單做                                                                                     | 已改（#1499）                                    |
| D11  | 已停用、已移除的標記員       | 照原本的樣子列著，看不出來                                                                           | 有提交過的才列，加徽章                                 | 自訂，題目 4                                                                                                                 | 已改                                             |
| D13  | 還沒開始的正式標記           | 「未開始」，下面照樣有進度條與一排數字                                                               | 「未開始」與空狀態，沒有數字                           | 自訂，本份決定                                                                                                               | 已改                                             |
| D14  | 退回草稿或從沒發布過         | 仍有回合切換與摘要                                                                                   | 只有空狀態                                             | 自訂，本份決定                                                                                                               | 已改                                             |
| D15  | 「無法判定」的答案           | 沒有這種資料                                                                                         | 寫「無法判定 (Bypass)」                                | 自訂；字照 V21                                                                                                               | 原型寫「無法判定」，留給下一次原型同步，本單不改 |
| D17  | 打開的細項、未指派清單的頁碼 | 不在網址                                                                                             | 在網址                                                 | 照規格 §網址與畫面狀態同步 第 1 條                                                                                           | 已改                                             |
| D20  | 成功的通知                   | 「成員設定已更新」                                                                                   | 說出做了什麼（N9）                                     | 自訂：這兩個動作改的不是成員設定                                                                                             | 已改                                             |
| D21  | 審核四項的單位               | 好幾種輸出類型時才寫                                                                                 | 一律寫                                                 | 照規格 §標記進度 第 24 條                                                                                                    | 已改                                             |
| D23  | 排除視窗                     | 沒有寫是哪一筆                                                                                       | 多一行階段與樣本                                       | 自訂：不能撤回，要看得出按的是哪一筆                                                                                         | 已改                                             |
| D25  | 回合很多時                   | 一列到底（讀程式）                                                                                   | 換行                                                   | 照規格 §不同螢幕寬度的呈現 第 2 條                                                                                           | 已改                                             |
| D28  | 百分比                       | 整數（68%），差一筆也可能寫 100%                                                                     | 小數一位，沒有全部提交時最多 99.9%                     | 照 `design/system/brand.md` §標點與格式（維護者 2026-11-18）；上限是 `clarification.md` R9                                   | 已改                                             |
| D29  | 個數的千分位                 | 沒有                                                                                                 | 逗號                                                   | 照 `design/system/brand.md` §標點與格式（維護者 2026-11-18）                                                                 | 已改                                             |

## 元件與 design token

圖示一律 Lucide：`X`；排序的圖示由 #1369 的元件帶。

| 用途                                                                                   | token                                                                                          |
| :------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| 卡片標題                                                                               | 既有的 `heading-card`（`--font-serif-display`、`--text-body`）                                 |
| 選中的回合、標記值、正式標記的徽章                                                     | `--color-primary-soft-bg` 底、`--color-primary-strong` 字；後兩者框 `--color-info-border`      |
| 通過／未通過                                                                           | `--color-success`、`--color-error` 兩組                                                        |
| 計算中、計算失敗、無法判定、未開始、草稿、待處理、待審、試標、資料不足、已停用、已移除 | `--color-slate-50` 底、`--color-border` 框、`--color-ink-muted` 字。計算失敗不用紅色，同 #1147 |
| 已送出                                                                                 | `--color-success` 組                                                                           |
| 爭議中／已定稿                                                                         | `--color-error` 組／`--color-primary-soft-bg`、`--color-primary-border`                        |
| 細項的標籤 chip                                                                        | `--color-accent`、`--color-accent-bg`、`--color-accent-border`                                 |
| 等寬字                                                                                 | `--font-mono`                                                                                  |
| 「送出後顯示」／說明                                                                   | `--text-label`、`--color-ink-muted`／`--text-meta`、`--color-info`                             |

- 徽章用 `rounded-(--radius-sm)`、`font-semibold`（同任務列表的徽章形狀）；角色徽章維持全圓角
- `DataTable` 的格線畫在格子上而不是列上，寫法同 `trial-round-table.tsx`；內距 12px 14px
- 進度條沿用 `UI/progress.tsx`，底與填色由使用處換成上表的 token；每一條都有名稱（「R2 的送出進度」「{姓名} 的送出進度」）

## 響應式與 a11y

- 375、768、1440 都做得到：切回合、重新指派、排除、看細項。整頁不左右滑動，表格在自己的框內捲動，那個框可以用鍵盤聚焦與捲動
- 768 以下：六個數字兩欄、多一顆排序按鈕
- 換回合、換頁之後，以 `aria-live="polite"` 說出總筆數；換排序由 #1369 的元件說「已依〈欄位〉排序：〈方向〉」；骨架有 `aria-busy`
- 狀態一律有字，不只靠顏色。尊重「減少動態效果」：捲到細項不做動畫
- 英文比較長：回合切換與四項審核允許換行；欄名不折行

## 待決問題

沒有未決的題目；都是主 session 依授權決定（[紀錄](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)），維護者可覆核，還沒看過的列在 §待維護者確認。

其他限制，不必裁定：兩個人同名時分不出來（不顯示 Email）；#771 之前依速度排序沒有作用。
