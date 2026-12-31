# UI Design

change `task-progress-results`（issue #1258）的畫面設計：任務詳情的「標記進度」與「標記結果」。負責人裁定與最終例外池由 #1259 先做（同一個分頁），審核歷程是 #1531，匯出是 #1260。

依據：

- 規格 03-03 §標記進度、§未指派的標記作業、§標記結果、§網址與畫面狀態同步、§載入中、空的與載入失敗、§不同螢幕寬度的呈現
- [Ready gate 紀錄](https://github.com/label-suite/label-suite/issues/770#issuecomment-7932691663)的裁定第 1 條、G1–G5、G7 與小項「篩選」
- `system-analysis.md` 的決定 1–11 與題目 1–4；主 session 2026-12-23 對本份的五項決定（下面寫成「本份決定」）
- 長相：`design/prototype/pages/task-management/task-detail.html` 與 `task-detail.panels/annotation-progress.html`、`annotation-results.html`；2026-12-24 照 #1432 更新後的原型以 1470 與 390 看過、量過；2026-12-29 照 #1499、#1513 更新後的原型，以 `style-map.json` 重新量過，全部的 selector 仍然找得到
- 資料：`api-contract.md`（欄位、錯誤碼以它為準）與 `system-design.md`；2026-12-24 對齊過
- 篩選按鈕與排序：規格 03-01 §篩選按鈕、§表頭排序（Q37–Q39）與規格 03-03 Q128；元件由 [#1369](https://github.com/label-suite/label-suite/issues/1369) 做，狀態、鍵盤、焦點與字都看 `openspec/changes/archive/2026-12-24-list-controls/ui-design.md`，本份只寫給它什麼

**量測的範圍**：樣式數值都是 `compare-prototype-impl.mjs --prototype-only` 量到的。版面與行為中，標「讀程式」的沒有在瀏覽器量過，驗收時要另外看。

## Prototype 對照

網址是 `/prototype/pages/task-management/task-detail.html`，都加 `task_role=project_leader`；審核員改成 `reviewer`。原型已照 [#1265](https://github.com/label-suite/label-suite/issues/1265) 更新（PR #1284，已合併）：任務是草稿時沒有回合與結果，要看進行中的數字就帶 `status`；示範的數字依每個任務自己的筆數，只用來看長相。視圖 ID 省略前綴 `task-management/task-detail`。

| 畫面                                   | 視圖與重現方式                                                                                                                                                                                                | 規格 03-03                      |
| :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------ |
| 標記進度，試標進行中                   | `#tab-annotation-progress`，`task_id=T001&status=dry_run_in_progress&tab=annotation-progress&ap_stage=r1`                                                                                                     | §標記進度；S231–S234、S243–S245 |
| 未通過的回合                           | 同上，`task_id=T016&tab=annotation-progress&ap_stage=r1`                                                                                                                                                      | S232                            |
| 未指派標記作業                         | `task_id=T001&status=dry_run_in_progress&tab=annotation-progress&ap_stage=r1`（已停用）、`task_id=T003&tab=annotation-progress&ap_stage=official`（已移除）                                                   | §未指派的標記作業；S224、S225   |
| 排除作業視窗                           | 第一列的網址，按「排除」                                                                                                                                                                                      | S226；G2                        |
| 成員標記細項                           | `task_id=T003&tab=annotation-progress&ap_stage=official`，按第一位的「查看細項」                                                                                                                              | S246、S249–S251、S330           |
| 標記結果，展開一筆                     | `#tab-annotation-results`，`task_id=T001&status=official_run_in_progress&tab=annotation-results`，按第一列的展開鈕                                                                                            | §標記結果；S298、S301、S302     |
| 評分、關係識別                         | 同上，`task_id` 換成 `T005`、`T008`                                                                                                                                                                           | S303、S304；G5                  |
| 多種輸出類型，紅、藍、綠三種評分       | `task_id=T013&status=waiting_iaa_confirmation&tab=annotation-results`：六位標記員交了同一筆，只有這裡看得到紅與藍                                                                                             | S303；G5                        |
| 標記結果的空狀態，還沒開始標記的空狀態 | `task_id=T001&tab=annotation-results`、`task_id=T001&tab=annotation-progress`（不帶 `status` 是草稿）                                                                                                         | S309、S252                      |
| 篩選後沒有                             | `task_id=T001&status=official_run_in_progress&tab=annotation-results`，加上沒有符合的篩選                                                                                                                     | §載入中、空的與載入失敗         |
| 篩選與排序                             | `task_id=T001&status=official_run_in_progress`，`tab=annotation-progress` 或 `annotation-results`；25 筆以上加 `sim_many=1`                                                                                   | S245、S484–S495                 |
| 自己還沒送出的那一筆                   | `task_id=T014&tab=annotation-results&sim_own_pending=dry-02-one-divergent`，展開那一筆；細項用 `tab=annotation-progress&ap_stage=r1`。評分用 `task_id=T005&status=dry_run_in_progress&sim_own_pending=VA-004` | S394–S398                       |

## 頁面與路由

| 路由                                                             | 頁面             | 對應的規格                                                     | 需要的角色                                 |
| :--------------------------------------------------------------- | :--------------- | :------------------------------------------------------------- | :----------------------------------------- |
| `/task-management/task-detail?task_id=…&tab=annotation-progress` | `TaskDetailPage` | 03-03 §標記進度、§未指派的標記作業；Logic Flow 任務管理模組 P3 | 專案負責人可操作；審核員唯讀；其他人進不來 |
| `/task-management/task-detail?task_id=…&tab=annotation-results`  | `TaskDetailPage` | 03-03 §標記結果；Logic Flow 任務管理模組 P3                    | 專案負責人、審核員，都是唯讀；其他人進不來 |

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
| `ar_stage`                                                           | `dry`、`official`                                                                 | 沒有選                                                                                                  | 拿掉                                               |
| `ar_status`                                                          | `submitted`、`draft`、`pending`                                                   | 沒有選                                                                                                  | 拿掉                                               |
| `ar_annotator`                                                       | 成員識別碼，多個以逗號分隔                                                        | 沒有選                                                                                                  | **只拿掉不認得的那一個**，其餘保留（本份決定）     |
| `ar_reviewer`                                                        | 成員識別碼                                                                        | 沒有選                                                                                                  | 拿掉。#1531 之前沒有人可選，任何值都會拿掉         |
| `ar_review_status`                                                   | `pending`、`disputed`、`finalized`                                                | 沒有選                                                                                                  | 拿掉                                               |
| `ar_sort`                                                            | `sample_id`、`completed_at`，各接 `.asc` 或 `.desc`，共四種                       | `completed_at.desc`                                                                                     | 拿掉（S495）                                       |
| `ar_page`、`ar_limit`                                                | 結果表的頁碼、每頁筆數                                                            | 1、20                                                                                                   | 拿掉；超過總頁數回到第 1 頁                        |

- 全部用取代的方式寫，不留瀏覽歷史；切換六個分頁才留。人只放識別碼，不放姓名、Email、樣本文字或答案（S72）
- **換分頁**：兩組參數都留著，只有自己的分頁會整理自己的參數，所以切走再回來是同一個畫面（S28、S250）
- **換任務**：任務連結只帶 `task_id`，所以從預設開始
- 換回合：`ap_slot_page` 與 `ap_member_page` 回到第 1 頁；細項看的人在新的回合也有名字就保留，沒有就關閉
- 換一位成員：`ap_member_page` 回到第 1 頁（S251），每頁筆數保留。按關閉就拿掉三個
- 改任何一個篩選、結果表的排序或每頁筆數：`ar_page` 回到第 1 頁；按 × 也算改篩選。改排序不動篩選與每頁筆數。成員進度表沒有分頁，改 `ap_sort` 不動別的參數
- 名單還沒讀到之前不判斷 `ap_member`、`ar_annotator`，也不把它們拿掉
- 預設值不寫（`ap_stage` 除外）；`ap_stage` 由外殼整理格式，標記進度只判斷那個回合存不存在

**改網址時頁面留著**（[#1395](https://github.com/label-suite/label-suite/issues/1395)：同一個頁籤、同一個任務，只換檢視狀態就不重新掛載）。所以：

- 排序、篩選、回合切換的焦點自己留在原本的控制項；**前提是換資料時不能把篩選列、表頭或手機的排序按鈕換掉**
- 換頁與每頁筆數的焦點沿用共用的分頁列；需要指定焦點時用既有的 `frontend/src/lib/list-focus.ts`，不另寫一份
- **換排序而讀取失敗**時，整個分頁換成「這個分頁載入失敗」，剛按的表頭不見了：焦點移到「重試」。用既有的 `frontend/src/lib/use-sort-focus.ts` 與 `TD/tab-load-error.tsx` 的 `retryRef`，做法同成員管理（`TD/members/member-list-sorting.tsx`、`members-tab.tsx`）；使用者已經把焦點移到別處就不動
- 標記員多選勾一個就套用，選單仍然開著（S486）
- 展開的列以樣本的識別碼記在元件裡：改篩選、排序或換頁後，還在畫面上的那幾筆仍然展開，同原型

### 概覽的「前往標記進度」

[#1414](https://github.com/label-suite/label-suite/issues/1414) 在「下一步」卡片做五種條件的連結，連結只等這個分頁開放。#1259 先對專案負責人打開，那時分頁裡只有兩塊，連結只給爭議中與例外待處置。

- **誰打開**：本單的前端。標記進度接上內容的那一個 commit，對審核員也打開（`TD/visible-tabs.ts`），並讓 `TD/overview/overview-tab.tsx` 改用 `WHOLE_TAB`；標記結果接上時拿掉 `annotation-results`。#1259 放在分頁最上面的「每位成員的進度之後開放，這裡先處理裁定與例外。」同一個 commit 拿掉；草稿時的字換成「尚無成員進度資料」與「回到概覽」
- **會怎樣**：作業未指派、標註未送出、審核單位未定稿、爭議中、例外待處置，未滿足時五列一起出現「前往標記進度」，只有專案負責人看得到
- **連到哪裡**：`tab=annotation-progress`，焦點在「標記進度」分頁，不捲到某一塊，上一頁回到概覽。沒選過回合時停在目前的階段；網址已經帶著 `ap_stage` 就停在那個回合，和自己點分頁相同

| 哪一列         | 到了之後看哪裡                                             |
| :------------- | :--------------------------------------------------------- |
| 作業未指派     | 未指派標記作業：重新指派或排除                             |
| 標註未送出     | 成員進度表的「待完成數」                                   |
| 審核單位未定稿 | 審核定稿狀態的「已定稿 N / 總數」                          |
| 爭議中         | 審核定稿狀態的「爭議中」「待仲裁」；輪到他裁的在負責人裁定 |
| 例外待處置     | 「最終例外待處置」與最終例外池                             |

S463 的 (1)、(2) 與 S467 的 (5) 是 #1414 移交的畫面驗收，在本單的 55 條之外一起驗。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（現在和 `main` 相同；由寫那段程式的 task 照這張表與實作改）

| 節                                   | 異動     | 摘要                                                                |
| :----------------------------------- | :------- | :------------------------------------------------------------------ |
| §路由，任務詳情列                    | 修改     | 兩個分頁的內容、`ap_` 與 `ar_` 參數；做完之後尚未開放的只剩工時紀錄 |
| §頁面與功能元件，`TaskDetailPage` 列 | 修改     | `progress/`、`results/`、`answers/` 三個資料夾                      |
| §已知限制，任務詳情列                | 修改     | 改成剩下的缺口：歷程、匯出、速度、品質旗標                          |
| §決策紀錄                            | 新增一列 | 標為規劃                                                            |

## 元件樹

`TD` 代表 `frontend/src/features/task-management/task-detail/`，`UI` 代表 `frontend/src/components/ui/`。

```text
TaskDetailView 沿用 TD/task-detail-view.tsx，接上兩個分頁；「尚未開放」只剩工時紀錄（TD/visible-tabs.ts）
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
│  │  ├─ AnswerBlocks、ReviewStatusBadge   見下方「兩個分頁共用」
│  │  └─ 分頁列                 pagination.md：沿用 frontend/src/components/list-pagination.tsx
│  ├─ ProgressEmpty            empty-state.md：沿用 TD/progress/progress-empty.tsx（#1259）
│  └─ ExclusionDialog          modal.md：沿用 UI/dialog.tsx；新建，放 TD/progress/exclusion-dialog.tsx
│     ├─ 排除原因              input.md：沿用 TD/overview/dialog-text-field.tsx（#1147 抽出的那一份）
│     └─ 「取消」「排除」       button.md：沿用 UI/button.tsx（outline、destructive）
└─ ResultsTab                  設計系統無；新建，放 TD/results/results-tab.tsx
   ├─ ResultFilters             card.md：沿用 UI/card.tsx；新建，放 TD/results/result-filters.tsx（ListSorting 包住它和結果表）
   │  ├─ 四個單選               list-toolbar.md：沿用 frontend/src/components/list-controls/single-filter.tsx（#1369）
   │  ├─ 標記員                 list-toolbar.md：沿用 frontend/src/components/list-controls/people-filter.tsx（#1369）
   │  └─ 手機的排序按鈕         list-toolbar.md：沿用 frontend/src/components/list-controls/sort-menu.tsx（#1369）
   ├─ ResultTableCard          card.md、data-table.md：沿用 UI/card.tsx、UI/data-table.tsx；
   │  │                        新建，放 TD/results/result-table-card.tsx
   │  ├─ 樣本 ID、完成時間的表頭 data-table.md：沿用 frontend/src/components/list-controls/sortable-head.tsx（#1369）；DataTable 加 sortable
   │  ├─ ResultRow                父列；新建，放 TD/results/result-row.tsx
   │  │  └─ StageBadge badge.md：沿用 UI/badge.tsx；新建，放 TD/results/stage-badge.tsx（不用 components/run-stage-badge.tsx：原型這一頁的「正式標記」是主色，不是紫色）
   │  ├─ ResultAnswers         展開的那一格；新建，放 TD/results/result-answers.tsx
   │  └─ 分頁列                 pagination.md：沿用 frontend/src/components/list-pagination.tsx
   └─ ResultsEmpty             empty-state.md：沿用 UI/empty.tsx（圖示 FileText）；新建，放 TD/results/results-empty.tsx

兩個分頁共用
├─ AnswerBlocks                chip.md 的顯示 chip；新建，放 TD/answers/answer-blocks.tsx
├─ answer-presentation.ts      純函式：依呈現方式排出文字與統計；新建，放 TD/answers/answer-presentation.ts
├─ ReviewStatusBadge          badge.md：沿用 UI/badge.tsx；新建，放 TD/answers/review-status-badge.tsx
└─ OwnPending                 設計系統無；新建，放 TD/answers/own-pending.tsx（「送出後顯示」與那一句說明）
通知                            toast.md：沿用 UI/toast.tsx，經 TaskDetailView 的 notify，放右下角
```

不是元件的檔案：

| 檔案                                                                                                                                                                        | 異動                                                                                                                                                                    |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TD/progress/use-progress-params.ts`、`TD/results/use-result-params.ts`                                                                                                     | 新建。各自認領自己的參數；頁碼沿用 `frontend/src/lib/use-page-params.ts`，字首 `ap_slot_`、`ap_member_`、`ar_`；排序的讀寫沿用 `frontend/src/lib/list-sort.ts`（#1369） |
| `TD/visible-tabs.ts`                                                                                                                                                        | 標記進度對審核員也打開（#1259 已對專案負責人打開），拿掉 `annotation-results`，見 §概覽的「前往標記進度」                                                               |
| `TD/progress/use-slot-actions.ts`                                                                                                                                           | 新建。重新指派與排除：擋重複送出、送出後重讀、`401` 重查登入，沿用 #1147 的 `use-overview-action.ts`                                                                    |
| `frontend/src/pages/task-management-task-detail/use-leader-blocks.tsx`、`frontend/src/features/annotation/leader-rulings/` 的 `final-exception-card.tsx`、`ruling-lists.ts` | 各改一小處：別的回合時例外池寫已清空；裁定之後摘要跟著重讀（`design.md` D19）                                                                                           |
| `TD/answers/use-deferred-answers.ts`                                                                                                                                        | 新建。一般的任務不送請求；放不下的樣本或作答捲進畫面才補讀，一次一個，只留每一格正在看的那一頁                                                                          |
| `TD/progress/slot-errors.ts`                                                                                                                                                | 新建，純函式。錯誤碼對到通知與視窗去留，沿用 #1147 的 `action-failure.ts`                                                                                               |
| `TD/progress/exclusion-store.ts`                                                                                                                                            | 新建。排除視窗看的是哪一筆、打的原因、是不是送出中；以工作頁籤加任務為鍵，只在記憶體                                                                                    |
| `TD/unsaved-work.ts`                                                                                                                                                        | 加上 `exclusion-store.ts`                                                                                                                                               |

共用元件只動 `UI/metric.tsx`（`metric.md` 已有的 `.metric-desc`），元件展示頁同步加一個樣本。

**程式不看輸出類型的名稱**（Hard Rule 5），只看後端給的呈現方式，見 §答案怎麼呈現。新增輸出類型不必改這兩個分頁。

### 現在不出現的

| 區塊                   | 之後放在哪裡                                                                                                                   | 誰做  |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------------------- | :---- |
| 負責人裁定、最終例外池 | #1259 已做，不是「不出現」：本單排在成員進度表與成員標記細項**之間**；只對專案負責人；選了別的回合時裁定不出現、例外池寫已清空 | #1259 |
| 審核歷程               | 標記結果，每一位標記員那一列的下方                                                                                             | #1531 |
| 審核員的篩選選項       | 按鈕已在原位；沒有選項，所以是停用的外觀、按了不展開（#1369 的規則）。S484 的 (4) 等 #1531 才驗得到                            | #1531 |
| 匯出記錄表與兩顆匯出鈕 | 標記結果，結果表的下一張卡片                                                                                                   | #1260 |

還沒有的那幾塊不放空的外框或停用的按鈕。

## 資料來源

欄位、可空與錯誤碼以 `api-contract.md` 為準，這裡只寫畫面怎麼用。

| 區塊                                             | operationId                                                           | 快取鍵／失效時機                 |
| :----------------------------------------------- | :-------------------------------------------------------------------- | :------------------------------- |
| 回合切換、進度條、六個數字、審核四項、成員進度表 | `getTaskAnnotationProgress`（`stage`、`sort`）                        | 生成的查詢鍵；見「什麼時候重讀」 |
| 未指派清單與可以派的人                           | `listTaskUnassignedAnnotations`（`stage`、`limit`、`offset`）         | 同上                             |
| 成員標記細項                                     | `listTaskMemberAnnotations`（成員識別碼、`stage`、`limit`、`offset`） | 同上                             |
| 五個篩選的選項與結果表                           | `listTaskAnnotationResults`（五個條件、`sort`、`limit`、`offset`）    | 同上                             |
| 一頁放不下的樣本、一份放不下的作答               | `getTaskAnnotationResult`、`getTaskAnnotationAnswer`                  | 生成的查詢鍵；跟著清單一起失效   |
| 重新指派                                         | `createTaskAnnotationReassignment`                                    | 寫入                             |
| 排除                                             | `createTaskAnnotationExclusion`                                       | 寫入                             |
| 標頭、角色                                       | `getTask`                                                             | 既有                             |

### 網址和請求的換算

| 網址                                                          | 請求                                | 說明                                                                                                                                                                                                                          |
| :------------------------------------------------------------ | :---------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ap_stage`                                                    | `stage`                             | 沒有就不帶。**回應的 `stage` 是實際用的那一個**：和網址不同，或是 `null`，就拿掉 `ap_stage`。標記進度的三個讀取帶同一個值；沒選過時都不帶，後端用同一個預設；剛好有人推進而三個回應的 `stage`、`cycleNo` 不同時，一起再讀一次 |
| `ap_sort`、`ar_sort`                                          | `sort`                              | 同值，不必轉換：網址與請求都是 `completed.desc`（#1370）。後端排好，前端不重排；預設值可以不帶                                                                                                                                |
| `ap_slot_page`、`ap_member_page`、`ar_page` 與各自的 `_limit` | `limit`、`offset`                   | 只用 `use-page-params.ts` 的 `toApiRange` 換算；頁數看回應的 `totalPages`，超過就回第 1 頁                                                                                                                                    |
| `ar_stage`=`dry`／`official`                                  | `runType`=`dry_run`／`official_run` | —                                                                                                                                                                                                                             |
| `ar_status`                                                   | `status`                            | 同值                                                                                                                                                                                                                          |
| `ar_annotator`                                                | `annotatorId`，一個人一個           | 契約最多 100 個：勾滿 100 個時其餘的不能勾，網址超過時留前 100 個                                                                                                                                                             |
| `ar_reviewer`                                                 | `reviewerId`                        | 名單以 `reviewerOptions` 判斷，現在是空的                                                                                                                                                                                     |
| `ar_review_status`                                            | `reviewState`                       | 同值                                                                                                                                                                                                                          |

人一律是 `membershipId`。送出前先拿掉格式不對的值，免得整個請求變成 `422`；在不在名單上，讀到之後再判斷。

### 欄位怎麼變成畫面

| 欄位                                                                                   | 畫面                                                                                                                         |
| :------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `stages[]` 的 `status`、`iaaStatus`、`agreement`                                       | 回合鈕與狀態標籤，和概覽同一個函式；`official` 是 `not_started` 時寫「未開始」                                               |
| `stages` 是空的（`cycleNo` 是 `null`）                                                 | 沒有目前這一輪：只有空狀態                                                                                                   |
| `summary` 是 `null` 而 `stages` 不是空的                                               | 選了還沒開始的正式標記                                                                                                       |
| `itemCount`／`submittedCount`、`assignmentCount`／`unassignedCount`、`excludedCount`   | 總樣本數／提交進度的分子、分母／後綴                                                                                         |
| `submissionRate`（摘要與每位成員）                                                     | 所有百分比、進度條的寬度與給讀螢幕的數值；**畫面不自己算**，只固定寫到小數一位                                               |
| `averageSpeed`、`remainingHours` 是 `null`                                             | 「未知」                                                                                                                     |
| `review` 是 `null`                                                                     | 「尚無審核資料」；已定稿的分母是 `submittedCount`                                                                            |
| 成員的時間、`riskLevel` 是 `null`                                                      | `—`；`averageSpeed` 是「未知」，審核員也是。`insufficientData` 是 `true` 時寫 `資料不足`                                     |
| 成員的 `status`                                                                        | `disabled`「已停用」、`removed`「已移除」                                                                                    |
| `name` 是 `null`                                                                       | 用 `deletedCode` 寫「已刪除的使用者 #短碼」                                                                                  |
| `assignableMembers`、`unavailableMembershipIds`                                        | 可以派的人是前者扣掉後者。前者是空的：沒有啟用中的標記員；扣完才空：N2；**`null`：審核員，寫 `—`**                           |
| `sourceMember`、`releaseReason` 是 `null`                                              | 兩格都是「未知」                                                                                                             |
| 未指派清單的階段                                                                       | 每一筆都是回應的 `stage`，契約不逐筆給                                                                                       |
| 細項的 `member` 是 `null`                                                              | 不是這個任務的標記員：關掉細項，拿掉三個 `ap_member*`                                                                        |
| `summary`（文字）、`completedAt` 是 `null`                                             | `—`                                                                                                                          |
| `answersWithheld` 是 `true`（結果表與成員細項都有，每筆樣本一個）                      | 見 §自己還沒送出的那一筆；先看它，再看下一列                                                                                 |
| `answersDeferred` 或 `deferred` 是 `true`                                              | 骨架，並補讀；見 §放不下的作答                                                                                               |
| `answersWithheld`、`answersDeferred` 是 `false` 而 `statistics` 或 `answers` 是 `null` | `—`：還沒有人提交，或那一份還沒提交                                                                                          |
| `reviewState` 是 `null`                                                                | 還沒提交：徽章寫 `status` 的「草稿」或「待處理」                                                                             |
| `hasSubmissions`                                                                       | `false`「尚無標記結果」；`true` 而 `total` 是 0 是 N7、N8                                                                    |
| `slots` 是空的                                                                         | 這筆樣本的作業都還沒有人：展開寫 N22                                                                                         |
| `annotatorOptions`、`reviewerOptions`、`reviewStates`                                  | 三個篩選的選項，照回應的順序。標記員的選項包含這一輪送出過的已停用或已移除的人；帳號已刪除時寫既有的「已刪除的使用者 #短碼」 |

- 作業全部被排除的樣本不在結果表，所以結果表的總筆數可以比「總樣本數」少
- 標記的位置不會送到這一頁，只有文字；所以不標出原文的哪一段，也沒有起訖數字
- 契約裡沒有標準答案、資料切分、測試集標記、別人的草稿內容、「無法判定」的理由、備註、作答時間與 Email；畫面也不向別處要

### 放不下的作答

一般的任務沒有這回事，一個請求就畫完。`api-contract.md` §放不下的作答 的標記出現時，前端自己補讀：

- **看得到才讀**：結果表的樣本那一列、展開後的每一份、細項的每一列，捲進畫面（用 `IntersectionObserver`，上下各多一個畫面高）才讀，由上往下一次一個；還沒讀就捲出去的不讀。父列的統計讀 `getTaskAnnotationResult`，只留統計與評分；展開後的標記值每一份各讀 `getTaskAnnotationAnswer`。讀到之前那一格是骨架，其他欄照常
- **一格一頁，只留正在看的那一頁**：**統計一頁 20 項，標記值一頁 200 項**，兩種都最多 20,000 個字元，先到的算；有好幾種輸出類型時算那一格的合計（規格 03-03 §標記結果 第 45 條；V27：200 項統計會讓一列有九個畫面高）。超過時格子下面一排是「上一頁」、看得見的「第 {n} 頁」（N27）、「下一頁」；兩顆的字用 `taskDetail` 分頁列既有的（`Previous page`／`Next page`）。按了**換掉**這一頁，不往下接。關係的統計、範圍、關係、標籤與自由文字都一樣；一項自己就超過 20,000 個字元時，接到下一頁。格子裡的「重試」「上一頁」「下一頁」都是表格的小框線按鈕（`neutral-outline`、`xs`）
- **補讀回來的整份不留**：切出這一頁就丟，`gcTime: 0`。標記值換頁時再讀一次那一份、切出要的那一頁；統計留著平台給的那一段（最多 200 種、20,000 個字元），在段內翻頁不送請求，翻過頭才帶 `statisticsCursor`，往回用記住的上一個。標記值捲出去就連那一頁也放掉，格子保持高度、捲回來再讀第 1 頁；統計的那一段留著，因為重算比較久。換頁、換篩選或離開分頁全部放掉
- **所以留下的量有上限，不必另外算誰該放掉**：最多是一頁 100 筆樣本各一段統計，加上畫面內外三個畫面高的標記值各一頁，每一格 20,000 個字元。看得到的每一格都很大時也一樣
- **不用 #1259 的 `long-text.tsx` 與 `answer-text.tsx`**：它們在工作區把整份答案放進頁面，再分塊排版；這裡一格最多 20,000 個字元，正好是它不分塊的大小，而且整份不留。標記值的寫法也不同（各自照自己的頁）
- **不必補讀的一般作答**超過一頁時，同樣分頁，從已經在手上的資料切，不再送請求
- **換頁時**：舊的一頁留到新的回來，按鈕顯示載入中；忙碌與沒讀到的字寫在格子下面，舊的一頁還在。焦點留在按的那一顆；到頭或到底的那一顆用 `aria-disabled`，焦點不會掉。兩顆放在一個群組裡，名稱是那一格的欄名加標記員姓名或樣本編號；中間的「第 {n} 頁」是 `aria-live="polite"`，換了就會唸
- **列很高的時候**：結果表的父列與細項的每一列，所有格子都靠上對齊
- **版本不同就整列重讀**：補回來的一份（含換頁時）`answersVersion` 和那一列不同，那一列回到骨架與第 1 頁，以 `getTaskAnnotationResult` 整列換掉；連續 3 次都不同，當成沒有讀到
- **忙碌只影響那一列**：`503 TASK_ANNOTATION_ANSWERS_BUSY` 時，那一格的骨架下面寫 N25，5 秒後自動再送。連續 6 次都忙碌、等了 30 秒沒有回應、斷線或其他 `5xx`：那一格寫 N26 與「重試」。其他列與整個分頁照常，**不寫成 `—` 或空的，也不換成「這個分頁載入失敗」**。`401`、`403`、`404` 照既有的整頁處理
- **審核員的標記清單（#1524 照這一條做）**：清單一筆樣本讀一次，卻可能有好幾列（一份作答一列）。忙碌的那一句（N25）與「重試」只放在**那一筆樣本的第一列**，在「標記結果」那一格：
  - 忙碌時：第一列是骨架加 N25；其他列只有骨架
  - 沒有讀到時：第一列寫 N26 與「重試」；其他列只寫 N26，沒有按鈕；每一列的「標記分布統計」都是 `—`
  - 按一次「重試」重讀那一筆樣本，所有列一起換上
  - 按鈕的樣子和上面相同
- 換頁、篩選、排序或離開分頁時，正在讀的取消，還沒開始的不再讀
- 補讀回來 `result` 或 `answers` 是 `null` 而 `answersWithheld` 是 `false`：剛剛有人改變了它，重讀清單一次

### 什麼時候重讀

| 什麼時候                     | 重讀                                                                                                                                                   |
| :--------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩個寫入的成功、`400`、`409` | `getTask`、`getTaskOverview`、`getTaskAnnotationProgress`、`listTaskUnassignedAnnotations` 一起讀、同一次換上；細項、結果、成員清單與 `listTasks` 失效 |
| 負責人裁定有了結果（#1259）  | `getTaskAnnotationProgress` 跟著兩塊一起重讀；細項、結果與成員清單失效                                                                                 |
| 沒有收到回應                 | 先讀 `listTaskUnassignedAnnotations` 與 `getTaskAnnotationProgress`，見「沒有成功」                                                                    |
| 切換介面語言                 | 六個讀取：輸出類型的名稱與部分摘要依語言。換好之前保留舊畫面                                                                                           |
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
- 樣本編號由後端決定，整個資料集版本用同一種（資料的 `id` 或列號），最多 200 個字元加「…」；兩個分頁都照給的畫，太長時在格子裡斷行，不把表格撐開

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

- 欄位順序照 S243。**已完成數、待完成數、平均速度、最後送出時間**的表頭可以排序，種類依序是 `number`、`number`、`rate`、`date`；預設是已完成數多到少。其他六欄只有文字
- 手機另有一顆排序按鈕，在標題與表格之間，八個選項照 S492 的順序。它的英文欄名和表頭相同，平均速度是 `Average speed`
- 順序由後端排好：沒有數字的排最後，標記員與審核員的速度不放在一起比（S245）。#771 之前每個人的速度都是「未知」，照速度排沒有作用
- **審核員**：角色徽章「審核員」；已完成數、待完成數、總數量是審核單位，個人進度條照這三個數畫；平均速度「未知」，最後送出時間與品質旗標 `—`，沒有「查看細項」（題目 3）。還沒有單位時是 0，不寫 `—`
- **已停用或已移除**的標記員在這一回合有提交過才列，姓名後面接一個中性徽章（題目 4）。帳號已刪除時，姓名寫既有的「已刪除的使用者 #短碼」
- 同一個人兩個角色是兩列
- 品質旗標：資料不足寫 `資料不足`，其餘 `—`（決定 7）。之後的三個等級由 #785 接上
- 人很多時不分頁，同原型；姓名很長時在格子裡斷行，不把表格撐開。兩個人同名時這裡分不出來，因為不顯示 Email

### 成員標記細項

- 在最下面，成員進度表、負責人裁定與最終例外池之後（審核員沒有中間兩塊）。標題「{姓名} 的標記細項」，右上角關閉
- 按「查看細項」：打開並捲到這一塊，焦點到標題；**用網址直接打開時不搶焦點，也不捲動**。關閉後焦點回那一列的「查看細項」
- 欄位：樣本 ID、文本摘要（一行，`title` 的內容同結果表）、標記結果、送出時間、審核狀態。只列已提交的，由新到舊；他還有草稿時不在這裡出現
- 分頁列一直在表格下方，每頁 20／50／100
- 一筆都沒有：「此成員尚無標記資料」（S330），沒有表格與分頁列

## 標記結果

由上而下：篩選卡片、結果表卡片。全部唯讀，沒有任何標記或審核的按鈕（S308）。

### 篩選

- 五顆按鈕順序固定：標記階段、完成狀態、標記員、審核員、審核狀態（S484）。沒選時寫欄位名稱，**沒有「全部」**，要清掉就按 ×。桌面一列，手機放不下就換行，排序按鈕接在最後
- 沒有「清除篩選」與搜尋框，規格沒有寫；卡片標題「篩選」留著，同原型
- 審核狀態的選項由狀態清單推出，不寫死
- **標記員多選**：勾一個就套用、回到第 1 頁，選單不收合。選一位寫姓名，兩位以上寫「丁語彤 等 2 人」，第一位照選項的順序（S485）。契約最多 100 人：第 101 個勾選不套用
- 篩選留下的是樣本；展開之後仍列出那一筆樣本的每一位標記員，同原型。看的人自己還沒送出的那幾筆，篩選照常可用

### 結果表

- 兩層。父列：展開鈕、樣本 ID、完成狀態、完成時間、標記階段、文本摘要、標記分布統計。點整列也能展開，正式的控制項是展開鈕（`aria-expanded`、`aria-controls`，名稱帶樣本編號）；正在選取文字時點列不展開
- **樣本 ID 與完成時間**的表頭可以排序，種類是 `id`、`date`；預設是完成時間新到舊，沒完成的在最後。其他欄只有文字：拿答案排序會看出別人的答案（S491）。手機的排序按鈕在篩選卡片裡，四個選項照 S492
- **文本摘要**：結果表與成員細項的端點都最多給 1,000 個字元，超過時最後是「…」（`clarification.md` Q4）。摘要取不到是 `—`，不拿別的欄位頂替
  - 父列：一行，放不下由畫面加省略號；格子靠上（規格 第 11、13 條）
  - 展開的列：不重複摘要，同原型
  - 滑過父列的摘要：`title` 顯示端點給的全部，最多 1,000 個字元加「…」。讀螢幕也讀到這一份
  - 更長的原文在這一頁看不到，也不放「看全文」的連結。答案不截斷
- 完成時間寫到分鐘；還沒全部提交是 `—`
- 展開後，每一份作業一列：左邊標記員與標記值，右邊送出時間與審核狀態。未指派與已排除的不列；作業全部被排除的樣本整筆不列；都還沒有人的樣本展開後寫 N22
- **還沒提交的那一份**：標記值與時間是 `—`，右邊的徽章寫它的狀態「草稿」或「待處理」，**不寫「待審」**（本份決定）。看不到別人草稿的內容；**看的人自己的草稿看得到**，見 §自己還沒送出的那一筆
- 展開的那一格貼著捲動框的左邊、寬度等於看得見的寬度，左右捲表格時不跟著跑，所以審核狀態一定看得到（S310）。做法同 #1147 的分隔列：捲動框設成 container，裡面一層 `sticky left-0`、寬 `100cqi`
- 手機上展開的一列改成上下排，時間與狀態在標記值下面、靠左

## 答案怎麼呈現

後端給每一種輸出類型的 `presentation`：`labels`、`scores`、`spans`、`relations`、`text`，依序就是下表的五列。畫面只看它，不看 `outputType`。不認得的呈現方式照「文字」畫。

| 呈現方式 | 現在有哪些類型     | 標記值（結果表）                                  | 成員細項          | 分布統計                                                                        |
| :------- | :----------------- | :------------------------------------------------ | :---------------- | :------------------------------------------------------------------------------ |
| 標籤     | 單一標籤、多標籤   | 名稱以逗號隔開；階層標籤寫完整路徑「上層 / 下層」 | 一個標籤一顆 chip | `政治×2 · 科技×1`                                                               |
| 評分     | 單維度、多維度     | 一個維度寫數字，多個寫 `[6, 5.5]`，依上下界上色   | 同左，不上色      | `mean`、`std` 兩位小數各一行，每個維度一行 `±1.5std 名稱 : 下界~上界`，三位小數 |
| 範圍     | 實體辨識、序列標註 | `類型:文字`，以逗號隔開                           | 同左              | `類型×N`                                                                        |
| 關係     | 關係識別           | `(類型:文字)→關係→(類型:文字)`，**一筆一行**      | 同左              | 每一種關係一行，後面接 `×N`                                                     |
| 文字     | 自由文字           | 原文，保留換行                                    | 同左              | `—`                                                                             |

- **「無法判定」**：標記值寫「無法判定 (Bypass)」，中性色；分布統計多一項「無法判定 (Bypass)×N」。字取語言檔 `answerControls` 的 `bypass.label`，和工作區、審核員清單同一份（V21）；評分的平均與標準差不算它。理由不在這兩個分頁出現
- 一個任務有好幾種輸出類型時，依設定的順序一種一塊，前面寫類型名稱；只有一種時不寫名稱（G5）
- 某一種類型沒有內容時那一塊是 `—`
- 評分的顏色：先看有沒有任一維度高於上界，有就是紅；沒有才看任一低於下界，是藍；都在範圍內是綠。一個維度偏高、另一個偏低時是紅，箭頭與給讀螢幕的字也只有「高於範圍」，同原型。由後端的 `band` 給，`band` 是 `null` 就不上色：成員細項一律如此，看的人自己還沒送出的那一份也是（S398）。**紅與藍另外加 `ArrowUp`、`ArrowDown` 圖示**，三種都有給讀螢幕的字（N15–N17），不只靠顏色（F9）。少於四位標記員時算不出超界，全是綠色；只有一位標記員的任務（#1406）也是
- 很長的答案換行，不截斷，也不把右邊的狀態擠掉。標籤保持內容的寬度，不拉成整列（規格 第 29 條）
- 分布的數字和審核員清單（#1478）同一份算法，寫法與顏色各自照自己的頁：這裡看有沒有超出上下界，04-01 第 73 條看偏差幾個標準差，不互相套用。清單的 `distribution.tsx`、`distribution-text.ts`、`result-tags.tsx` 所以不能直接用：清單寫「平均…、標準差…」、最多 10 種、每段 40 個字，這裡是 `mean`／`std`、全部列出、不截。**寫幾位數的那一個函式共用**：從 `distribution-text.ts` 搬到 `frontend/src/lib/fixed-digits.ts`，兩頁都用它，同一個數不會一頁寫 `-0.00`、一頁寫 `0.00`
- 所有答案都當純文字畫，不解析 HTML

### 自己還沒送出的那一筆

規格 03-03 §標記結果 第 35–39 條、§標記進度 第 28 條、Q102；S394–S399。

看的人自己也被指派標記這一筆、而且還沒送出（只存草稿也算）時，後端不給**別人的**答案與統計，那一筆的 `answersWithheld` 是 `true`。專案負責人與審核員都一樣。畫面只看這個欄位，不自己判斷角色。

| 地方                                                       | `answersWithheld` 是 `true`                                                                                            |
| :--------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 結果表的標記分布統計                                       | `送出後顯示`                                                                                                           |
| 展開區最上面                                               | 一句說明，見下                                                                                                         |
| 展開後，別人**已送出**的標記值                             | `送出後顯示`                                                                                                           |
| 展開後，別人還沒送出的                                     | 照舊：`—`，徽章寫「草稿」或「待處理」                                                                                  |
| 展開後，**他自己的那一份**                                 | 看得到，草稿也看得到；評分不上色、沒有箭頭；時間是 `—`，徽章寫「草稿」。還沒作答的輸出類型寫 `—`，一格都沒有時也是 `—` |
| 成員標記細項的標記結果                                     | `送出後顯示`；表格上方一句說明，這一頁有藏起來的列才出現                                                               |
| 其他欄位（樣本、摘要、狀態、時間、階段、標記員、審核狀態） | 照舊                                                                                                                   |

- 說明是 `自己還沒送出的資料，要送出之後才看得到其他人的答案。`（英文 `For items you have not submitted yet, other people's answers appear after you submit.`）；`送出後顯示` 的英文是 `Shown after you submit`
- 哪一份是他自己的：`answersWithheld` 是 `true` 而那一份有 `answers`，就是他的。**已送出而 `answers` 是 `null`** 才寫 `送出後顯示`
- 有好幾種輸出類型時整格只有一句，不逐類型重複；不用標籤或圖示，也不當成錯誤
- `answersWithheld` 與 `answersDeferred` 都是 `false` 而答案或統計是 `null` 時仍是 `—`，不混用
- 他送出之後，下一次讀取就看得到，那一句說明也不見了（S395）
- 進度的數字與 IAA 不受影響（S399）

## 畫面狀態

| 狀態            | 呈現                                                                                                                                                                                                                                                                                                               |
| :-------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading         | 補讀放不下的作答：捲進畫面的那一格是骨架，見 §放不下的作答。 第一次讀：卡片與表格的骨架，加一則「載入中」。換回合：下面各塊的資料換成骨架，回合切換留著。**換篩選、排序、頁碼：舊的列留到新的回來**，做法沿用 `frontend/src/lib/use-keeps-old-rows.ts`；篩選列、表頭與分頁列一直都在。做完動作後的重讀也保留舊畫面 |
| error           | 補讀放不下的那一格失敗只影響那一列（§放不下的作答）。其他任何一個讀取失敗，本單的那幾塊一起換成既有的「這個分頁載入失敗」與「重試」（規格 §載入中 第 1、5 條），標頭與其他分頁照常；標記進度的負責人裁定與最終例外池仍在下面、照常可用（第 7 條；`clarification.md` Q7）。**不把讀不到寫成 0 或空的**              |
| empty，標記進度 | 沒有目前這一輪：只有「尚無成員進度資料」與「回到概覽」（S252）。選了還沒開始的正式標記：摘要卡片留著回合切換與「未開始」，沒有進度條與數字，下面是同一個空狀態（本份決定）                                                                                                                                         |
| empty，標記結果 | 這一輪一筆都沒有提交：「尚無標記結果」與引導文案，仍然看得到篩選卡片。有提交但篩選後沒有：N7、N8，**不說成沒有結果**                                                                                                                                                                                               |
| empty，成員細項 | 「此成員尚無標記資料」                                                                                                                                                                                                                                                                                             |
| 無權限（403）   | 讀取或動作遇到 `403 PERMISSION_DENIED`、`404`：整頁換成既有的無權限或找不到，不給重試，視窗與打的原因清掉。標記員進不來                                                                                                                                                                                            |
| 欄位被遮蔽      | 自己還沒送出的那一筆寫 `送出後顯示`，不留白。別人的草稿寫「草稿」；草稿內容、「無法判定」的理由與受保護的欄位後端都不送                                                                                                                                                                                            |

### 各種回合

| 情況                 | 標記進度                                                     | 標記結果                                 |
| :------------------- | :----------------------------------------------------------- | :--------------------------------------- |
| 進行中、還沒有人提交 | 成員都在，已完成 0；審核四項是「尚無審核資料」               | 「尚無標記結果」                         |
| 進行中               | 可以重新指派與排除                                           | 有提交的看得到答案，其他寫狀態           |
| 已結束的回合         | 選得到，數字照舊；沒有未指派的作業，所以沒有那一塊           | 同一張表，標出階段                       |
| 正式標記中           | 停在正式標記；試標回合仍可選，數字不合計（S254）             | 試標與正式的樣本同一張表，用標記階段篩選 |
| 已完成               | 看最後那一輪，停在正式標記，狀態是「已完成」；試標回合仍可選 | 同左                                     |
| 較早一輪的回合       | 不出現，在概覽的回合表（決定 5）                             | 不出現                                   |
| 退回草稿、還沒再發布 | 空狀態                                                       | 空狀態                                   |

別人的動作不會自己更新到畫面：沒有輪詢，視窗回到前景也不重讀。切換分頁、切回工作頁籤、自己做完動作時重讀。

**測試集答案不外露**（Hard Rule 6）：標記員進不來這兩個分頁；回應裡也沒有標準答案、資料切分或測試集標記，錯誤訊息與骨架都不提。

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
| 篩選                     | 篩選；標記階段、完成狀態、標記員、審核員、審核狀態。× 與選了之後的字由 #1369 的元件給                                                 | Filters；Stage、Status、Annotator、Reviewer、Review status                                                                                                                                                                                           | gate 小項、規格 第 1 條                                |
| 階段                     | 試標／正式標記                                                                                                                        | Dry Run／Official Run                                                                                                                                                                                                                                | 規格 第 1 條；英文取原型                               |
| 完成狀態                 | 已送出／草稿／待處理                                                                                                                  | Submitted／Draft／Pending                                                                                                                                                                                                                            | 規格 第 11 條                                          |
| 審核狀態                 | 待審／爭議中／已定稿                                                                                                                  | Pending／Disputed／Finalized                                                                                                                                                                                                                         | 規格 第 20 條                                          |
| 結果表                   | 標記結果表；樣本 ID、完成狀態、完成時間、標記階段、文本摘要、標記分布統計                                                             | Annotation results；Sample ID、Status、Completed at、Stage、Text preview、Distribution stats                                                                                                                                                         | 規格 第 9、11 條；英文取原型                           |
| 結果空狀態               | 尚無標記結果／標記員送出標記後，結果將顯示於此。                                                                                      | No annotation results yet／Results will appear here once annotators submit.                                                                                                                                                                          | 規格 第 33 條；說明取原型                              |
| 分頁列                   | 共 {total} 筆 · 第 {page} / {pages} 頁；{n} 筆/頁；上一頁、下一頁                                                                     | Total {total} · Page {page} / {pages}；{n} / page；Previous page、Next page                                                                                                                                                                          | 原型                                                   |

### 自己補的字

照 [F6](../../../docs/development/rules/frontend-agent-rules.mdx#f6-視覺基準與-design-token-的映射) 的畫面文字通則補寫，合併後列給維護者看。

| 編號 | 用途                                                          | 中文                                                                                                                 | English                                                                                                                                            |
| :--- | :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1   | 本單上線前退回的作業，來源成員與原因                          | 未知                                                                                                                 | Unknown                                                                                                                                            |
| N2   | 啟用中的標記員都已經有這筆樣本                                | 啟用中的標記員都已經有這筆樣本，可以改為排除。                                                                       | Every active annotator already has this sample. You can exclude it instead.                                                                        |
| N3   | 答案是「無法判定」；統計                                      | 無法判定 (Bypass)；無法判定 (Bypass)×{n}                                                                             | Unable to determine (Bypass)；Unable to determine (Bypass)×{n}                                                                                     |
| N4   | 成員狀態徽章                                                  | 已停用／已移除                                                                                                       | Disabled／Removed                                                                                                                                  |
| N5   | 審核四項的單位                                                | 個審核單位／項                                                                                                       | review units／items                                                                                                                                |
| N6   | 一筆都還沒提交時的審核四項                                    | 尚無審核資料                                                                                                         | No review data yet                                                                                                                                 |
| N7   | 篩選後沒有，標題                                              | 沒有符合篩選條件的樣本                                                                                               | No samples match these filters                                                                                                                     |
| N8   | 篩選後沒有，說明                                              | 請調整上方的篩選條件。                                                                                               | Adjust the filters above.                                                                                                                          |
| N9   | 通知：成功                                                    | 已把 {item} 重新指派給 {name}。／已排除 {item}。／已排除 {item}，這一回合已結束，任務進入等待 IAA 確認。             | {item} was reassigned to {name}.／{item} was excluded.／{item} was excluded. The round has ended and the task is now Awaiting IAA Confirmation.    |
| N10  | 通知：這一筆已經被處理                                        | 這筆作業剛被處理過，這次沒有執行，清單已更新。                                                                       | This assignment was just handled, so nothing was done. The list has been refreshed.                                                                |
| N11  | 通知：那個人不能再被指派                                      | {name} 現在不能接這筆作業，請改選其他人。                                                                            | {name} can no longer take this assignment. Choose someone else.                                                                                    |
| N12  | 通知：回合或任務的狀態變了                                    | 這一回合已經不能重新指派或排除，畫面已更新。                                                                         | Assignments in this round can no longer be changed. The page has been refreshed.                                                                   |
| N13  | 通知：沒有收到回應，那一筆還在                                | 沒有收到回應，這筆作業沒有變更，請再試一次。                                                                         | No response was received and the assignment has not changed. Please try again.                                                                     |
| N14  | 通知：重新指派沒有收到回應，那一筆已不在清單                  | 沒有收到回應，但這筆作業已不在未指派清單，請從成員進度表確認結果。                                                   | No response was received, but the assignment is no longer unassigned. Check the member progress table for the result.                              |
| N15  | 評分，給讀螢幕                                                | 高於範圍                                                                                                             | Above the range                                                                                                                                    |
| N16  | 同上                                                          | 低於範圍                                                                                                             | Below the range                                                                                                                                    |
| N17  | 同上                                                          | 在範圍內                                                                                                             | Within the range                                                                                                                                   |
| N18  | 各種可存取名稱                                                | 選擇回合／把 {item} 指派給／重新指派 {item}／排除 {item}／查看 {name} 的細項／關閉標記細項／展開 {item}／收合 {item} | Choose a round／Assign {item} to／Reassign {item}／Exclude {item}／View {name}'s details／Close annotation details／Expand {item}／Collapse {item} |
| N19  | 排除視窗寫出是哪一筆                                          | {stage} · {item}                                                                                                     | {stage} · {item}                                                                                                                                   |
| N20  | 重讀也失敗，不知道結果                                        | 沒有收到回應，也無法確認結果，請稍後重新整理再看。                                                                   | No response was received and the result could not be checked. Refresh later to see it.                                                             |
| N21  | 排除原因太長                                                  | 最多 500 字，目前 {count} 字，請刪減後再排除。                                                                       | Up to 500 characters; you have {count}. Shorten it before excluding.                                                                               |
| N22  | 展開的樣本，作業都還沒有人                                    | 這筆樣本的作業還沒有指派給任何人。                                                                                   | No one is assigned to this sample yet.                                                                                                             |
| N23  | 通知：剛好有別的動作同時進行                                  | 剛剛有其他變更同時進行，這次沒有執行，請再試一次。                                                                   | Another change happened at the same time, so nothing was done. Please try again.                                                                   |
| N24  | 通知：排除沒有收到回應，那一筆已不在清單                      | 沒有收到回應，但這筆作業已不在未指派清單，請看整體進度摘要的「已排除」筆數確認結果。                                 | No response was received, but the assignment is no longer unassigned. Check the excluded count in the progress summary for the result.             |
| N25  | 補讀很大的作答，前面還有人在讀                                | 目前讀取的人較多，稍後會自動再試。                                                                                   | Several large answers are being read right now. This will retry automatically.                                                                     |
| N26  | 補讀很大的作答，這一筆沒有讀到；按鈕是既有的「重試」／`Retry` | 這一筆還沒有讀到。                                                                                                   | This one could not be read yet.                                                                                                                    |
| N27  | 一格分頁時，兩顆按鈕中間看得見的字                            | 第 {n} 頁                                                                                                            | Page {n}                                                                                                                                           |

「沒有收到回應」分三種：那一筆還在用 N13；不在了、再送一次仍沒有回應用 N14（重新指派）或 N24（排除）；連重讀都失敗用 N20，不說「沒有變更」。

## 版面與控制項對照

斷點依 `design/system/brand.md`：桌面 768 以上、手機 767 以下。每一列都在淺色與深色、中文與英文各看一次。「原型數值」是 `--prototype-only` 量到的。

| 區塊               | 視窗寬度  | 原型視圖                                                                                                 | 畫面狀態                                             | 可驗證的預期                                                                                                                                                           | 原型數值                                                                                                                                                                                                                             | 例外    |
| :----------------- | :-------- | :------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------ |
| 回合切換           | 桌面 1470 | `#tab-annotation-progress`                                                                               | 試標進行中                                           | 和標題同一列、靠右；「正式標記」是最後一顆；選中的只有一顆                                                                                                             | 外框 `--radius-md`、1px `--color-border`、內距 2px；鈕 13px（`--text-meta`）600、內距 7px 12px、圓角 6px；選中 `--color-primary-soft-bg` 底、`--color-primary-strong` 字                                                             | E1、E2  |
| 回合切換           | 手機 390  | 同上                                                                                                     | 同上                                                 | 在標題下一列、靠左；不超出卡片                                                                                                                                         | 同上                                                                                                                                                                                                                                 | E1、E2  |
| 進度條             | 桌面 1470 | 同上                                                                                                     | 試標進行中、未通過                                   | 在六個數字上方，滿寬；狀態標籤在條的上方靠左，「2/3（66.7%）」在下方靠左                                                                                               | 標籤 12px（`--text-label`）600、`--radius-sm`、內距 2px 8px；底 `--color-border-muted`、填 `--color-primary`；文字 13px                                                                                                              | E1      |
| 進度條             | 手機 390  | 同上                                                                                                     | 試標進行中                                           | 同桌面，滿寬                                                                                                                                                           | 同上                                                                                                                                                                                                                                 | E1      |
| 六個數字           | 桌面 1470 | 同上                                                                                                     | 試標進行中                                           | 六格排成一列、等寬；順序照 S233；後綴在標記送出進度的數值下方                                                                                                          | 外框 `--radius-lg`、內距 16px；名稱 11px 600；數值 21.6px 700；後綴 11px 600                                                                                                                                                         | E3      |
| 六個數字           | 手機 390  | 同上                                                                                                     | 同上                                                 | 兩格一列，共三列；數值與後綴不超出格子                                                                                                                                 | 同上                                                                                                                                                                                                                                 | E3      |
| 審核定稿狀態       | 桌面 1470 | 同上                                                                                                     | 有提交、一筆都沒提交                                 | 在六格下面自成一格、滿寬；四項同一列；沒有提交時只有一句「尚無審核資料」                                                                                               | 外框同上；一項 14px（`--text-caption`）700、`--color-ink`                                                                                                                                                                            | E3      |
| 審核定稿狀態       | 手機 390  | 同上                                                                                                     | 有提交                                               | 滿寬；四項放不下就換行                                                                                                                                                 | 同上                                                                                                                                                                                                                                 | E3      |
| 未指派標記作業     | 桌面 1470 | 同上                                                                                                     | 有未指派，專案負責人                                 | 在摘要與成員進度表之間；一筆樣本一列；兩顆按鈕同一列、「重新指派」在左；分頁列在表格下方                                                                               | 表頭 11px 600、內距 12px 14px；內文 13px；選單 13px、內距 7px 10px、1px `--color-border-control`                                                                                                                                     | E1      |
| 未指派標記作業     | 桌面 1470 | 同上，`task_role=reviewer`                                                                               | 審核員                                               | 兩顆按鈕在原位、停用；「指派給」是 `—`                                                                                                                                 | 無                                                                                                                                                                                                                                   | D9      |
| 未指派標記作業     | 手機 390  | 同上                                                                                                     | 有未指派                                             | 表格在自己的框內左右捲動，整頁不左右滑動；樣本編號不逐字斷行                                                                                                           | 同桌面                                                                                                                                                                                                                               | E1      |
| 成員進度表         | 桌面 1470 | 同上                                                                                                     | 有標記員、審核員、已停用                             | 表頭 13px、高 42px，四欄有箭頭、只有「已完成數」是主色向下箭頭；沒有排序按鈕；「查看細項」在最後一欄；審核員那一列有三個數字與進度條、沒有按鈕；「已停用」接在姓名後面 | 表頭 `--text-meta` 600、內距 4px 14px、字 `--color-ink-muted`；排序鈕 `--radius-sm`、內距 6px 8px，目前的欄 `--color-primary-strong`。姓名 13px 700；進度條寬 140px、底 `--color-border-muted`、填 `--color-primary`；角色徽章全圓角 | E2      |
| 成員進度表         | 手機 390  | 同上                                                                                                     | 同上                                                 | 標題與表格之間有排序按鈕，寫「已完成數：多到少」、高 44px、靠左；表格在框內捲動                                                                                        | 排序按鈕同未選的篩選按鈕                                                                                                                                                                                                             | E2      |
| 成員標記細項       | 桌面 1470 | 同上，按「查看細項」                                                                                     | 有資料、沒有資料                                     | 在成員進度表下方；標題靠左、關閉靠右；分頁列在表格下方；沒有資料時沒有表格                                                                                             | 標題同卡片標題；樣本 ID `--font-mono` 13px 700；標籤 chip 全圓角、12px、`--color-accent` 系                                                                                                                                          | 無      |
| 成員標記細項       | 手機 390  | 同上                                                                                                     | 有資料                                               | 表格在框內捲動；標題與關閉同一列                                                                                                                                       | 同上                                                                                                                                                                                                                                 | 無      |
| 排除作業視窗       | 桌面 1470 | 同上，按「排除」再按一次                                                                                 | 沒填原因                                             | 置中；欄位紅框、錯誤在欄位下方；按鈕在右下，「取消」在左；焦點在欄位                                                                                                   | 標題 20px 700；內文 14px；欄位名稱 12px 600；錯誤 12px `--color-error`                                                                                                                                                               | E1、E4  |
| 排除作業視窗       | 手機 390  | 同上                                                                                                     | 剛打開                                               | 左右各留 16px；按鈕在右下；看得到標題與兩顆按鈕                                                                                                                        | 同上                                                                                                                                                                                                                                 | E1、E4  |
| 篩選               | 桌面 1470 | `#tab-annotation-results`                                                                                | 預設、選了一個                                       | 五顆按鈕同一列、靠左，高 36px，順序照 S484；沒有排序按鈕、「清除篩選」與搜尋框；選了的那顆是主色外框，右邊接 ×                                                         | `--text-caption`、400、`--radius-md`、1px `--color-border-control`、內距 0 10px 0 12px、底 `--color-white`、字 `--color-ink-muted`；選了是 `--color-primary` 框、`--color-primary-soft-bg` 底、`--color-primary-strong` 字、500      | 無      |
| 篩選               | 手機 390  | 同上                                                                                                     | 預設                                                 | 依內容寬度排，放不下就換行；排序按鈕在最後，寫「完成時間：新到舊」；都高 44px；沒有橫向捲動                                                                            | 同上                                                                                                                                                                                                                                 | 無      |
| 結果表，父列       | 桌面 1470 | 同上                                                                                                     | 已送出、草稿、待處理                                 | 文本摘要一行、放不下有省略號、貼齊格子上緣；標記階段是自己一欄的徽章；只有「樣本 ID」與「完成時間」的表頭有箭頭，完成時間是主色向下箭頭                                | 表頭同成員進度表；徽章 `--radius-sm`、12px 600、內距 2px 8px；摘要 15px 600；統計 12px 等寬字                                                                                                                                        | E3      |
| 結果表，展開       | 桌面 1470 | 同上，展開第一列；草稿與沒有人的是 `CLS-005`、`CLS-003`                                                  | 待審、草稿、作業還沒有人                             | 標記員與標記值在左，時間與狀態在右且靠右；草稿那一列沒有「待審」；作業還沒有人的正式樣本，父列是「待處理」，展開後只有 N22 那一句                                      | 標記員 13px 600；標記值 13px 等寬字、`--radius-md`、內距 3px 12px                                                                                                                                                                    | E1      |
| 結果表，展開       | 手機 390  | 同上                                                                                                     | 待審                                                 | 上下排，時間與狀態靠左；不捲動表格就看得到整個審核狀態徽章                                                                                                             | 同上                                                                                                                                                                                                                                 | E1、D12 |
| 自己還沒送出       | 桌面 1470 | `task_id=T014&tab=annotation-results&sim_own_pending=dry-02-one-divergent`                               | 他只存了草稿                                         | 說明在展開區最上面；別人的標記值與統計都是「送出後顯示」，時間與審核狀態照舊；自己的那一份看得到標記值，徽章是「草稿」                                                 | 「送出後顯示」`--text-label`、400、`--color-ink-muted`；說明 `--text-meta`、400、`--color-info`，下方 `--space-sm`                                                                                                                   | 無      |
| 自己還沒送出，細項 | 桌面 1470 | `task_id=T014&tab=annotation-progress&ap_stage=r1&sim_own_pending=dry-02-one-divergent`，按「查看細項」  | 有一筆藏起來                                         | 說明在細項的標題與表格之間；只有那一列寫「送出後顯示」，其他列照舊                                                                                                     | 同上                                                                                                                                                                                                                                 | 無      |
| 評分               | 桌面 1470 | 同上，`task_id=T013&status=waiting_iaa_confirmation`                                                     | 範圍內、高於、低於                                   | 綠、紅、藍各一；紅與藍有箭頭圖示；統計每個維度各一行                                                                                                                   | 顏色用 `--color-success`、`--color-error`、`--color-info` 三組                                                                                                                                                                       | 無      |
| 關係識別           | 桌面 1470 | 同上，`task_id=T008`                                                                                     | 有三筆關係（原型一份答案只有一筆，三筆用驗收資料看） | 父列與子列都是一筆一行，看得到完整的關係字串                                                                                                                           | 同標記值                                                                                                                                                                                                                             | 無      |
| 多種輸出類型       | 桌面 1470 | 同上，`task_id=T013&status=waiting_iaa_confirmation`                                                     | 三種輸出類型                                         | 依設定的順序一種一塊，每塊前面有類型名稱                                                                                                                               | 類型名稱 12px 400 `--color-ink-muted`                                                                                                                                                                                                | 無      |
| 空狀態             | 桌面 1470 | 同上，`task_id=T001`、不帶 `status`；篩選後沒有另外帶 `status=official_run_in_progress` 與沒有符合的篩選 | 沒有結果、篩選後沒有                                 | 篩選卡片仍在；沒有表格；兩種空狀態的標題不同                                                                                                                           | 外框 `--radius-lg`、1px 虛線 `--color-border`、內距 20px、`--color-slate-50` 底；標題 15px 700；說明 13px                                                                                                                            | E5      |
| 空狀態             | 手機 390  | 同上                                                                                                     | 沒有結果                                             | 同桌面，置中                                                                                                                                                           | 同上                                                                                                                                                                                                                                 | E5      |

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

| 編號 | 區塊                                                                                                         | 與原型的差異                                                                                                                                                                                                                 | 依據                                                                                                                                |
| :--- | :----------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| E1   | 回合鈕（未選中）、回合進度文字、未指派說明、品質旗標（資料不足）、排除視窗內文、子列送出時間、結果空狀態說明 | 深色主題字色：前端 `rgb(156 163 175)`（`--color-ink-muted`），原型 `rgb(161 161 170)`（`--color-text-soft`，已棄用）；淺色同值                                                                                               | F6 取值通則                                                                                                                         |
| E2   | 回合鈕（選中）、回合鈕（未選中）、查看細項                                                                   | 圓角：前端 8px（`--radius-md`），原型 6px                                                                                                                                                                                    | F6 取值通則                                                                                                                         |
| E3   | 數字格名稱、數字格數值、送出進度後綴、審核定稿狀態名稱、文本摘要標題                                         | 字級：名稱與後綴前端 12px（`--text-label`）、原型 11px；數值前端 18px（`--text-h3`）、原型 21.6px；文本摘要前端 14px（`--text-caption`）、原型 15px，14 與 16 一樣近，取 14                                                  | F6 取值通則                                                                                                                         |
| E4   | 重新指派、排除視窗 取消、排除視窗 排除                                                                       | 重新指派：底 `--color-primary-strong`、框透明，原型底與框都是 `--color-primary`。視窗兩顆：內距 0 16px、固定高 44px，原型 10px 20px；取消是 `--color-white` 底、`--color-primary-border` 框，原型透明底、`--color-border` 框 | [維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 4 題：共用按鈕接受現狀 |
| E5   | 結果空狀態外框、結果空狀態標題                                                                               | 外框內距前端 24px（`--space-lg`）、原型 20px，16 與 24 一樣近，取 24；標題字級前端 14px（`--text-caption`）、原型 15px，14 與 16 一樣近，取 14                                                                               | F6 取值通則                                                                                                                         |

### 待維護者確認

都由主 session 依維護者 2026-12-22 的授權決定，等維護者覆核。W5 之後是版面與行為，不影響 `style-map.json`。W5–W7、W9–W11、W13、W16–W18 原型已由 #1265 改成一樣，留著給維護者覆核；還和原型不同的是 W1–W4，與 W12 的字；W8 的原型由 #1499 改成一樣。W14、W15 是頁面會重新掛載時的做法，#1395 之後不需要，W19 已由規格 Q102 定案，三項都拿掉。

下面八項的圖維護者 2026-12-29 都看過，回覆「都照建議」（[裁定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-8187488583)），不再問：

- W1 排除視窗的兩顆按鈕
- W2 排除原因輸入框的錯誤狀態
- W3 「指派給」選單
- W4 標記結果的空狀態
- V10 補讀很大的作答時，那幾格的骨架（原型沒有畫）
- V22 忙碌的那一格（N25：`目前讀取的人較多，稍後會自動再試。`／`Several large answers are being read right now. This will retry automatically.`）
- V22 沒有讀到的那一格（N26：`這一筆還沒有讀到。`／`This one could not be read yet.`，加 `重試`／`Retry`）
- V23 分頁的那一格（統計超過 20 項、標記值超過 200 項，或超過 20,000 個字元；`上一頁`／`Previous page`、中間的 N27 `第 {n} 頁`／`Page {n}`、`下一頁`／`Next page`）

**維護者還沒看過的**，合併後一起列給他看（Q7 要先回答）：

1. 六塊排在一起的整頁，與切到別的回合時的樣子：沒有負責人裁定，例外池寫「最終例外池已清空」
2. 進度讀不到時，上面是「這個分頁載入失敗」、下面兩塊照常（Q7）
3. 下表 W5 到 W13、W16 到 W18，與 N1 到 N24 的字：原型已經改成相同，他還沒有逐項確認

| 編號 | 區塊                           | 與原型的差異                                                                                                                       | 偏離原型的理由                                                                                                             | 裁定者與日期                                                                                                                                                                                                                                                                                                                                                      |
| :--- | :----------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1   | 排除視窗 取消、排除視窗 排除   | 字重前端 500，原型 600                                                                                                             | 全站按鈕都是 500，只改這兩顆會讓同一頁有兩種粗細                                                                           | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W2   | 排除原因輸入框（錯誤）         | 內距前端 12px、最小高 100px，原型 8px 10px、88px                                                                                   | 任務詳情其他視窗的文字框都用這個尺寸，只改這一個會不一致                                                                   | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W3   | 指派給選單                     | 右邊內距前端 32px，原型 10px 並用瀏覽器自己的箭頭                                                                                  | 前端選單的箭頭是自己畫的，要 32px 才放得下；原型用瀏覽器的箭頭，它自己會留位置                                             | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W4   | 結果空狀態標題、結果空狀態說明 | 標題字重前端 600、說明 14px，原型 700、13px                                                                                        | 全站的空狀態都是這個寫法，只改這裡會和其他分頁不同                                                                         | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W5   | 未指派標記作業（D3）           | 「指派給」不列已經有同一筆樣本的人；一個都沒有時寫出是哪一種原因。原型列出所有啟用中的標記員                                       | 派給已經有同一筆的人，他會標到同一筆兩次，一致性會失真                                                                     | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W6   | 審核定稿狀態（D4）             | 一筆都沒提交時寫「尚無審核資料」，原型寫 0                                                                                         | 寫 0 會被看成都審完了；和 #1147 的概覽說法相同                                                                             | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W7   | 未指派標記作業（D9）           | 審核員多看到「只有專案負責人能操作」，選單換成 `—`；原型只停用、不說明                                                             | 停用要說明原因；審核員不能指派，不需要那份名單                                                                             | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W8   | 成員進度表（D10）              | 審核員的三個數字與進度條看得到；平均速度「未知」，最後送出時間 `—`，沒有「查看細項」。原本每一格都是 `—`，現在相同                 | 數字由審核單位算得出來（主 session 2026-12-28 核可由本單做）；時間只存最近一次，規格沒有寫審核員看哪一個；細項是標記的細項 | 主 session，2026-12-28（[交接](https://github.com/label-suite/label-suite/issues/1258#issuecomment-8138633954)、[核可](https://github.com/label-suite/label-suite/issues/1258#issuecomment-8147927817)，含時間那一格）；「沒有查看細項」已寫進規格 §標記進度 第 14 條（#1504），原型已由 [#1499](https://github.com/label-suite/label-suite/issues/1499) 改成相同 |
| W9   | 成員進度表（D11）              | 已停用、已移除的標記員有提交過才列，加「已停用」「已移除」                                                                         | 不列的話，各列加起來不等於已完成數；不標的話看不出為什麼不能再派給他                                                       | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W10  | 整體進度摘要（D13）            | 還沒開始的正式標記只有「未開始」與空狀態；原型照樣有進度條與數字                                                                   | 沒有開始就沒有數字，寫 0 像是開始了卻沒人做                                                                                | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W11  | 標記進度（D14）                | 沒有目前這一輪時只有空狀態；原型仍有回合切換與摘要                                                                                 | 沒有回合可以切換；舊的回合在概覽看                                                                                         | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W12  | 標記值、標記分布統計（D15）    | 「無法判定」的答案寫「無法判定 (Bypass)」，統計寫「無法判定 (Bypass)×N」；原型寫「無法判定」（`arUndetermined`），沒有「(Bypass)」 | 標記畫面允許這樣交；寫 `—` 會被看成沒有交。字和工作區、清單相同（V21，主 session 2026-12-29）                              | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W13  | 標記員篩選的網址（D16）        | 只拿掉不認得的那一個人；原型整個值作廢                                                                                             | 有一個人離開任務時，別人存下來的網址不該整個失效                                                                           | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W16  | 成功的通知（D20）              | 說出做了什麼；原型寫「成員設定已更新」                                                                                             | 這兩個動作改的是作業，不是成員設定                                                                                         | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W17  | 評分的標記值（D22）            | 紅與藍加箭頭圖示與給讀螢幕的字；原型只有顏色                                                                                       | 不能只靠顏色分辨（前端規範 F9）                                                                                            | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |
| W18  | 排除視窗、結果表（D23、D24）   | 視窗多一行階段與樣本；完成時間寫到分鐘，原型只有日期                                                                               | 排除不能撤回，要看得出按的是哪一筆；完成時間和同一張表的送出時間同一種寫法                                                 | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)）                                                                                                                                                                                                                                                  |

## 和原型的差異

原型同步單是 [#1265](https://github.com/label-suite/label-suite/issues/1265)，清單就是這一張表。D1 沒有差異；D26、D27 在那裡列為「不做」（D18、D19 也是，但前端改成和原型相同了），除了 D15 的字（V21），其餘原型都已經改好（PR #1284；D10 再由 #1499 改，都已合併），見「原型現況」一欄；「原型」一欄寫的是修改前的樣子。標「自訂」的另外列在「待維護者確認」。

| 編號 | 地方                         | 原型                                                                                                 | 前端                                                   | 判斷與理由                                                                                                                   | 原型現況                                                                                         |
| :--- | :--------------------------- | :--------------------------------------------------------------------------------------------------- | :----------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| D1   | 用字                         | 「送出狀態」「已送出」「標記送出進度」「最後送出時間」「送出時間」「依最後送出」「標記員送出標記後」 | 相同                                                   | 沒有差異：畫面一律「送出」，照 `design/system/brand.md` §按鈕用語（維護者 2026-11-18）。規格的「提交」是業務用詞，不抄到畫面 | 沒有差異                                                                                         |
| D2   | 未指派的一列                 | 一列好幾筆樣本，一次處理；沒有分頁                                                                   | 一筆一列，有分頁列                                     | 照規格 S224；停用一個人可能退回幾萬筆                                                                                        | 已改                                                                                             |
| D3   | 可以指派的人                 | 所有啟用中的標記員                                                                                   | 扣掉已經有同一筆樣本的人；一個都沒有時寫出是哪一種原因 | 自訂，決定 3                                                                                                                 | 已改                                                                                             |
| D4   | 一筆都沒提交時的審核四項     | 寫 0                                                                                                 | 「尚無審核資料」                                       | 自訂，和 #1147 的概覽相同                                                                                                    | 已改                                                                                             |
| D5   | 總樣本數                     | 扣掉排除的                                                                                           | 不扣                                                   | 照規格 第 6 條與題目 2                                                                                                       | 已改                                                                                             |
| D6   | 文本摘要                     | 切到 48 個字，仍會折成兩行；細項整段顯示                                                             | 一行截斷                                               | 照規格 §標記結果 第 11 條、§資料欄位                                                                                         | 已改                                                                                             |
| D7   | 還沒提交的作業               | 徽章寫「待審」                                                                                       | 寫「草稿」或「待處理」                                 | 照規格 04-01：提交之後才有審核單位                                                                                           | 已改                                                                                             |
| D8   | 篩選後沒有                   | 「尚無標記結果」                                                                                     | 另一種空狀態                                           | 照規格 §載入中、空的與載入失敗                                                                                               | 已改                                                                                             |
| D9   | 審核員看未指派               | 選單與按鈕停用，沒有說明                                                                             | 停用，加「只有專案負責人能操作」；選單換成 `—`         | 自訂：停用要說明原因；審核員不需要名單                                                                                       | 已改                                                                                             |
| D10  | 審核員在成員進度表           | 有數字與「查看細項」                                                                                 | 有三個數字與進度條，沒有「查看細項」與最後送出時間     | 自訂，題目 3；數字 2026-12-28 改由本單做                                                                                     | 已改（#1499）                                                                                    |
| D11  | 已停用、已移除的標記員       | 照原本的樣子列著，看不出來                                                                           | 有提交過的才列，加徽章                                 | 自訂，題目 4                                                                                                                 | 已改                                                                                             |
| D12  | 展開列的寬度                 | 和整張表一樣寬，窄螢幕要捲動才看得到狀態（讀程式）                                                   | 等於看得見的寬度                                       | 照規格 §標記結果 第 30、31 條、S310                                                                                          | 已改                                                                                             |
| D13  | 還沒開始的正式標記           | 「未開始」，下面照樣有進度條與一排數字                                                               | 「未開始」與空狀態，沒有數字                           | 自訂，本份決定                                                                                                               | 已改                                                                                             |
| D14  | 退回草稿或從沒發布過         | 仍有回合切換與摘要                                                                                   | 只有空狀態                                             | 自訂，本份決定                                                                                                               | 已改                                                                                             |
| D15  | 「無法判定」的答案           | 沒有這種資料                                                                                         | 寫「無法判定 (Bypass)」，統計「無法判定 (Bypass)×N」   | 自訂；字照 V21                                                                                                               | 原型寫「無法判定」；補「(Bypass)」與拿掉「×」前面的空格（規格 S517）留給下一次原型同步，本單不改 |
| D16  | `ar_annotator` 有一個不認得  | 整個值作廢                                                                                           | 只拿掉那一個                                           | 自訂，本份決定                                                                                                               | 已改                                                                                             |
| D17  | 打開的細項、未指派清單的頁碼 | 不在網址                                                                                             | 在網址                                                 | 照規格 §網址與畫面狀態同步 第 1 條                                                                                           | 已改                                                                                             |
| D18  | 標記員多選                   | 勾一個就套用                                                                                         | 相同                                                   | 沒有差異：#1395 之後頁面不重新掛載，照規格 S486                                                                              | 沒有差異                                                                                         |
| D19  | 展開的列                     | 改篩選後仍展開                                                                                       | 相同                                                   | 沒有差異，同上                                                                                                               | 沒有差異                                                                                         |
| D20  | 成功的通知                   | 「成員設定已更新」                                                                                   | 說出做了什麼（N9）                                     | 自訂：這兩個動作改的不是成員設定                                                                                             | 已改                                                                                             |
| D21  | 審核四項的單位               | 好幾種輸出類型時才寫                                                                                 | 一律寫                                                 | 照規格 §標記進度 第 24 條                                                                                                    | 已改                                                                                             |
| D22  | 評分超出範圍                 | 只有顏色                                                                                             | 加箭頭與給讀螢幕的字                                   | 自訂，F9：狀態不只靠顏色                                                                                                     | 已改                                                                                             |
| D23  | 排除視窗                     | 沒有寫是哪一筆                                                                                       | 多一行階段與樣本                                       | 自訂：不能撤回，要看得出按的是哪一筆                                                                                         | 已改                                                                                             |
| D24  | 完成時間                     | 只有日期                                                                                             | 日期與時間                                             | 自訂：和同一張表的送出時間同一種寫法                                                                                         | 已改                                                                                             |
| D25  | 回合很多時                   | 一列到底（讀程式）                                                                                   | 換行                                                   | 照規格 §不同螢幕寬度的呈現 第 2 條                                                                                           | 已改                                                                                             |
| D26  | 例外池、匯出記錄表           | 都有                                                                                                 | 例外池 #1259 已做；匯出記錄表現在不出現                | 不必改原型：#1260 會補上                                                                                                     | 不做                                                                                             |
| D27  | 輸出類型的鍵                 | `single_dim`、`multi_dim`                                                                            | `single_dimension`、`multi_dimension`                  | 後端目錄的名稱；畫面看不到                                                                                                   | 不做                                                                                             |
| D28  | 百分比                       | 整數（68%），差一筆也可能寫 100%                                                                     | 小數一位，沒有全部提交時最多 99.9%                     | 照 `design/system/brand.md` §標點與格式（維護者 2026-11-18）；上限是 `clarification.md` R9                                   | 已改                                                                                             |
| D29  | 個數的千分位                 | 沒有                                                                                                 | 逗號                                                   | 照 `design/system/brand.md` §標點與格式（維護者 2026-11-18）                                                                 | 已改                                                                                             |

## 元件與 design token

圖示一律 Lucide：`ChevronRight`（展開，展開時轉 90 度）、`X`、`ArrowUp`、`ArrowDown`、`FileText`；篩選與排序的圖示由 #1369 的元件帶。

| 用途                                                                                   | token                                                                                          |
| :------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| 卡片標題                                                                               | 既有的 `heading-card`（`--font-serif-display`、`--text-body`）                                 |
| 選中的回合、標記值、正式標記的徽章                                                     | `--color-primary-soft-bg` 底、`--color-primary-strong` 字；後兩者框 `--color-info-border`      |
| 通過／未通過                                                                           | `--color-success`、`--color-error` 兩組                                                        |
| 計算中、計算失敗、無法判定、未開始、草稿、待處理、待審、試標、資料不足、已停用、已移除 | `--color-slate-50` 底、`--color-border` 框、`--color-ink-muted` 字。計算失敗不用紅色，同 #1147 |
| 已送出                                                                                 | `--color-success` 組                                                                           |
| 爭議中／已定稿                                                                         | `--color-error` 組／`--color-primary-soft-bg`、`--color-primary-border`                        |
| 評分：範圍內／高於／低於                                                               | `--color-success`／`--color-error`／`--color-info` 三組                                        |
| 細項的標籤 chip                                                                        | `--color-accent`、`--color-accent-bg`、`--color-accent-border`                                 |
| 等寬字                                                                                 | `--font-mono`                                                                                  |
| 「送出後顯示」／說明                                                                   | `--text-label`、`--color-ink-muted`／`--text-meta`、`--color-info`                             |

- 徽章用 `rounded-(--radius-sm)`、`font-semibold`（同任務列表的徽章形狀）；角色徽章維持全圓角
- `DataTable` 的格線畫在格子上而不是列上，寫法同 `trial-round-table.tsx`；內距 12px 14px
- 進度條沿用 `UI/progress.tsx`，底與填色由使用處換成上表的 token；每一條都有名稱（「R2 的送出進度」「{姓名} 的送出進度」）

## 響應式與 a11y

- 375、768、1440 都做得到：切回合、重新指派、排除、看細項、篩選、展開。整頁不左右滑動，表格在自己的框內捲動，那個框可以用鍵盤聚焦與捲動
- 768 以下：六個數字兩欄、篩選換行、多一顆排序按鈕、展開列上下排
- 換回合、換頁、改篩選之後，結果區以 `aria-live="polite"` 說出總筆數；換排序由 #1369 的元件說「已依〈欄位〉排序：〈方向〉」；骨架有 `aria-busy`
- 展開鈕可按的範圍至少 24×24px
- 狀態一律有字，不只靠顏色。尊重「減少動態效果」：展開的箭頭與捲到細項都不做動畫
- 英文比較長：回合切換與四項審核允許換行；欄名不折行

## 待決問題

沒有未決的題目。D1–D29、N1–N24 與四處樣式差異都已決定；N25–N27 維護者 2026-12-29 看過；其他的是主 session 依授權決定（[紀錄](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)），維護者可覆核，還沒看過的列在 §待維護者確認。自己還沒送出的那一筆由維護者 2026-12-23 裁定、規格 Q102 寫定，原本自己補的 N25 換成規格的字。

其他限制，不必裁定：兩個人同名時分不出來（不顯示 Email）；歷程（#1531）之前，爭議中與已定稿只有狀態，沒有歷程行；#771 之前依速度排序沒有作用。
