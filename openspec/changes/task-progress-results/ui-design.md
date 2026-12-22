# UI Design

change `task-progress-results`（issue #1258）的畫面設計：任務詳情的「標記進度」與「標記結果」。負責人裁定、最終例外池與審核歷程是 #1259，匯出是 #1260。

依據：

- 規格 03-03 §標記進度、§未指派的標記作業、§標記結果、§網址與畫面狀態同步、§載入中、空的與載入失敗、§不同螢幕寬度的呈現
- [Ready gate 紀錄](https://github.com/label-suite/label-suite/issues/770#issuecomment-7932691663)的裁定第 1 條、G1–G5、G7 與小項「篩選」
- `system-analysis.md` 的決定 1–11 與題目 1–4；主 session 2026-12-23 對本份的五項決定（下面寫成「本份決定」）
- 長相：`design/prototype/pages/task-management/task-detail.html` 與 `task-detail.panels/annotation-progress.html`、`annotation-results.html`，2026-12-23 以 1470 與 390 實際開過，#1265 更新後再量一次
- 資料：`api-contract.md`（欄位、錯誤碼以它為準）與 `system-design.md`；2026-12-23 對齊過

**量測的範圍**：樣式數值都是 `compare-prototype-impl.mjs --prototype-only` 量到的。版面與行為中，標「讀程式」的沒有在瀏覽器量過，驗收時要另外看。

## Prototype 對照

網址是 `/prototype/pages/task-management/task-detail.html`，都加 `task_role=project_leader`；審核員改成 `reviewer`。原型已照 [#1265](https://github.com/label-suite/label-suite/issues/1265) 更新（PR #1284，已合併）：任務是草稿時沒有回合與結果，要看進行中的數字就帶 `status`；示範的數字依每個任務自己的筆數，只用來看長相。視圖 ID 省略前綴 `task-management/task-detail`。

| 畫面                                   | 視圖與重現方式                                                                                                                                              | 規格 03-03                      |
| :------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------ |
| 標記進度，試標進行中                   | `#tab-annotation-progress`，`task_id=T001&status=dry_run_in_progress&tab=annotation-progress&ap_stage=r1`                                                   | §標記進度；S231–S234、S243–S245 |
| 未通過的回合                           | 同上，`task_id=T016&tab=annotation-progress&ap_stage=r1`                                                                                                    | S232                            |
| 未指派標記作業                         | `task_id=T001&status=dry_run_in_progress&tab=annotation-progress&ap_stage=r1`（已停用）、`task_id=T003&tab=annotation-progress&ap_stage=official`（已移除） | §未指派的標記作業；S224、S225   |
| 排除作業視窗                           | 第一列的網址，按「排除」                                                                                                                                    | S226；G2                        |
| 成員標記細項                           | `task_id=T003&tab=annotation-progress&ap_stage=official`，按第一位的「查看細項」                                                                            | S246、S249–S251、S330           |
| 標記結果，展開一筆                     | `#tab-annotation-results`，`task_id=T001&status=official_run_in_progress&tab=annotation-results`，按第一列的展開鈕                                          | §標記結果；S298、S301、S302     |
| 評分、關係識別                         | 同上，`task_id` 換成 `T005`、`T008`                                                                                                                         | S303、S304；G5                  |
| 多種輸出類型，紅、藍、綠三種評分       | `task_id=T013&status=waiting_iaa_confirmation&tab=annotation-results`：六位標記員交了同一筆，只有這裡看得到紅與藍                                           | S303；G5                        |
| 標記結果的空狀態，還沒開始標記的空狀態 | `task_id=T001&tab=annotation-results`、`task_id=T001&tab=annotation-progress`（不帶 `status` 是草稿）                                                       | S309、S252                      |
| 篩選後沒有                             | `task_id=T001&status=official_run_in_progress&tab=annotation-results`，加上沒有符合的篩選                                                                   | §載入中、空的與載入失敗         |

## 頁面與路由

| 路由                                                             | 頁面             | 對應的規格                                                     | 需要的角色                                 |
| :--------------------------------------------------------------- | :--------------- | :------------------------------------------------------------- | :----------------------------------------- |
| `/task-management/task-detail?task_id=…&tab=annotation-progress` | `TaskDetailPage` | 03-03 §標記進度、§未指派的標記作業；Logic Flow 任務管理模組 P3 | 專案負責人可操作；審核員唯讀；其他人進不來 |
| `/task-management/task-detail?task_id=…&tab=annotation-results`  | `TaskDetailPage` | 03-03 §標記結果；Logic Flow 任務管理模組 P3                    | 專案負責人、審核員，都是唯讀；其他人進不來 |

沒有新路由。從分頁列進入，也可以直接用網址。做完重新指派或排除留在原地。空狀態的「回到概覽」切到概覽分頁，會留下瀏覽歷史，焦點落在「概覽」分頁上。

### 網址狀態

| 參數                                | 內容                                             | 預設（不寫）                                                                                            | 不認得的值                                         |
| :---------------------------------- | :----------------------------------------------- | :------------------------------------------------------------------------------------------------------ | :------------------------------------------------- |
| `ap_stage`                          | `r{n}` 或 `official`                             | 正式標記中與已完成是 `official`，其他是最新的試標回合。**使用者選過就寫進去，即使剛好等於預設**（S335） | 這一輪沒有那個回合時拿掉                           |
| `ap_sort`                           | `completed_desc`、`speed_desc`、`submitted_desc` | `completed_desc`                                                                                        | 拿掉                                               |
| `ap_member`                         | 細項看哪一位，成員識別碼                         | 沒有打開細項                                                                                            | 名單上沒有、是審核員時，三個 `ap_member*` 一起拿掉 |
| `ap_member_page`、`ap_member_limit` | 細項的頁碼、每頁筆數                             | 1、20                                                                                                   | 拿掉；超過總頁數回到第 1 頁                        |
| `ap_slot_page`、`ap_slot_limit`     | 未指派清單的頁碼、每頁筆數                       | 1、20                                                                                                   | 同上                                               |
| `ar_stage`                          | `dry`、`official`                                | 全部                                                                                                    | 拿掉                                               |
| `ar_status`                         | `submitted`、`draft`、`pending`                  | 全部                                                                                                    | 拿掉                                               |
| `ar_annotator`                      | 成員識別碼，多個以逗號分隔                       | 全部                                                                                                    | **只拿掉不認得的那一個**，其餘保留（本份決定）     |
| `ar_reviewer`                       | 成員識別碼                                       | 全部                                                                                                    | 拿掉。#1259 之前沒有人可選，任何值都會拿掉         |
| `ar_review_status`                  | `pending`、`disputed`、`finalized`               | 全部                                                                                                    | 拿掉                                               |
| `ar_page`、`ar_limit`               | 結果表的頁碼、每頁筆數                           | 1、20                                                                                                   | 拿掉；超過總頁數回到第 1 頁                        |

- 全部用取代的方式寫，不留瀏覽歷史；切換六個分頁才留。人只放識別碼，不放姓名、Email、樣本文字或答案（S72）
- **換分頁**：兩組參數都留著，只有自己的分頁會整理自己的參數，所以切走再回來是同一個畫面（S28、S250）
- **換任務**：任務連結只帶 `task_id`，所以從預設開始
- 換回合：`ap_slot_page` 與 `ap_member_page` 回到第 1 頁；細項看的人在新的回合也有名字就保留，沒有就關閉
- 換一位成員：`ap_member_page` 回到第 1 頁（S251），每頁筆數保留。按關閉就拿掉三個
- 改任何一個篩選或每頁筆數：`ar_page` 回到第 1 頁
- 名單還沒讀到之前不判斷 `ap_member`、`ar_annotator`，也不把它們拿掉
- 預設值不寫（`ap_stage` 除外）；`ap_stage` 由外殼整理格式，標記進度只判斷那個回合存不存在

**每次改網址，頁面都會重新掛載一次**（`app/workspace-tabs/use-workspace-tabs.ts` 的 `showPage`）。所以：

- 改排序、頁碼、篩選、回合之後，焦點要還給原本那個控制項。做法同 `settings/settings-focus.ts`：改之前記下元素的 id，下一次畫出來時交還一次
- 標記員多選的選單開著時不寫網址，**關起來才一次套用**；不然勾第一個人選單就會關掉
- 展開的列放在元件裡，改篩選或換頁之後全部收合

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（已先改好，實作後依程式校正）

| 節                                   | 異動     | 摘要                                                        |
| :----------------------------------- | :------- | :---------------------------------------------------------- |
| §路由，任務詳情列                    | 修改     | 兩個分頁的內容、`ap_` 與 `ar_` 參數；尚未開放的只剩工時紀錄 |
| §頁面與功能元件，`TaskDetailPage` 列 | 修改     | `progress/`、`results/`、`answers/` 三個資料夾              |
| §已知限制，任務詳情列                | 修改     | 改成剩下的缺口：裁定、例外池、歷程、匯出、速度、品質旗標    |
| §決策紀錄                            | 新增一列 | 2026-12-23，標為規劃                                        |

## 元件樹

`TD` 代表 `frontend/src/features/task-management/task-detail/`，`UI` 代表 `frontend/src/components/ui/`。

```text
TaskDetailView                 沿用 TD/task-detail-view.tsx，接上兩個分頁；「尚未開放」只剩工時紀錄
├─ ProgressTab                 設計系統無；新建，放 TD/progress/progress-tab.tsx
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
│  │  ├─ 「排序」               list-toolbar.md：沿用 UI/list-toolbar.tsx 的 NativeSelect
│  │  └─ MemberProgressTable   data-table.md：沿用 UI/data-table.tsx；新建，放 TD/progress/member-progress-table.tsx
│  │     ├─ 角色徽章            badge.md：沿用 TD/members/member-role-badge.tsx
│  │     ├─ 「已停用」「已移除」 badge.md：沿用 UI/badge.tsx（neutral）
│  │     ├─ 個人進度條          progress-bar.md：沿用 UI/progress.tsx
│  │     ├─ QualityFlag        badge.md：沿用 UI/badge.tsx（neutral）；新建，放 TD/progress/quality-flag.tsx
│  │     └─ 「查看細項」        button.md：沿用 UI/button.tsx（neutral-outline、xs）
│  ├─ MemberDetailCard         card.md：沿用 UI/card.tsx；新建，放 TD/progress/member-detail-card.tsx
│  │  ├─ 關閉                  button.md：沿用 UI/button.tsx（neutral-outline，只放圖示 X）
│  │  ├─ 細項表格              data-table.md：沿用 UI/data-table.tsx
│  │  ├─ AnswerBlocks、ReviewStatusBadge   見下方「兩個分頁共用」
│  │  └─ 分頁列                 pagination.md：沿用 frontend/src/components/list-pagination.tsx
│  ├─ ProgressEmpty            empty-state.md：沿用 UI/empty.tsx；新建，放 TD/progress/progress-empty.tsx
│  └─ ExclusionDialog          modal.md：沿用 UI/dialog.tsx；新建，放 TD/progress/exclusion-dialog.tsx
│     ├─ 排除原因              input.md：沿用 TD/overview/dialog-text-field.tsx（#1147 抽出的那一份）
│     └─ 「取消」「排除」       button.md：沿用 UI/button.tsx（outline、destructive）
└─ ResultsTab                  設計系統無；新建，放 TD/results/results-tab.tsx
   ├─ ResultFilters            card.md：沿用 UI/card.tsx；新建，放 TD/results/result-filters.tsx
   │  ├─ 四個單選               list-toolbar.md：沿用 UI/list-toolbar.tsx 的 NativeSelect
   │  └─ AnnotatorFilter       設計系統無；新建，放 TD/results/annotator-filter.tsx（沿用 UI/popover.tsx）
   ├─ ResultTableCard          card.md、data-table.md：沿用 UI/card.tsx、UI/data-table.tsx；
   │  │                        新建，放 TD/results/result-table-card.tsx
   │  ├─ ResultRow             父列；新建，放 TD/results/result-row.tsx
   │  │  └─ StageBadge         badge.md：沿用 UI/badge.tsx；新建，放 TD/results/stage-badge.tsx
   │  ├─ ResultAnswers         展開的那一格；新建，放 TD/results/result-answers.tsx
   │  └─ 分頁列                 pagination.md：沿用 frontend/src/components/list-pagination.tsx
   └─ ResultsEmpty             empty-state.md：沿用 UI/empty.tsx（圖示 FileText）；新建，放 TD/results/results-empty.tsx

兩個分頁共用
├─ AnswerBlocks                chip.md 的顯示 chip；新建，放 TD/answers/answer-blocks.tsx
├─ answer-presentation.ts      純函式：依呈現方式排出文字與統計；新建，放 TD/answers/answer-presentation.ts
└─ ReviewStatusBadge           badge.md：沿用 UI/badge.tsx；新建，放 TD/answers/review-status-badge.tsx
通知                            toast.md：沿用 UI/toast.tsx，經 TaskDetailView 的 notify，放右下角
```

不是元件的檔案：

| 檔案                                                                    | 異動                                                                                                           |
| :---------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| `TD/progress/use-progress-params.ts`、`TD/results/use-result-params.ts` | 新建。各自認領自己的參數；頁碼沿用 `frontend/src/lib/use-page-params.ts`，字首 `ap_slot_`、`ap_member_`、`ar_` |
| `TD/list-focus.ts`                                                      | 新建。改網址之後把焦點還給同一個控制項，兩個分頁共用                                                           |
| `TD/progress/use-slot-actions.ts`                                       | 新建。重新指派與排除：擋重複送出、送出後重讀、`401` 重查登入，沿用 #1147 的 `use-overview-action.ts`           |
| `TD/progress/slot-errors.ts`                                            | 新建，純函式。錯誤碼對到通知與視窗去留，沿用 #1147 的 `action-failure.ts`                                      |
| `TD/progress/exclusion-store.ts`                                        | 新建。排除視窗看的是哪一筆、打的原因、是不是送出中；以工作頁籤加任務為鍵，只在記憶體                           |
| `TD/unsaved-work.ts`                                                    | 加上 `exclusion-store.ts`。#1147 不改這個檔                                                                    |

共用元件只動 `UI/metric.tsx`（`metric.md` 已有的 `.metric-desc`），元件展示頁同步加一個樣本。

**程式不看輸出類型的名稱**（Hard Rule 5），只看後端給的呈現方式，見 §答案怎麼呈現。新增輸出類型不必改這兩個分頁。

### 現在不出現的

| 區塊                   | 之後放在哪裡                                           | 誰做  |
| :--------------------- | :----------------------------------------------------- | :---- |
| 負責人裁定、最終例外池 | 標記進度，成員進度表與成員標記細項**之間**，依這個順序 | #1259 |
| 審核歷程               | 標記結果，每一位標記員那一列的下方                     | #1259 |
| 審核員的篩選選項       | 選單已在原位，現在只有「全部」                         | #1259 |
| 匯出記錄表與兩顆匯出鈕 | 標記結果，結果表的下一張卡片                           | #1260 |

不放空的外框、停用的按鈕或「已清空」這類字。

## 資料來源

欄位、可空與錯誤碼以 `api-contract.md` 為準，這裡只寫畫面怎麼用。

| 區塊                                             | operationId                                                           | 快取鍵／失效時機                 |
| :----------------------------------------------- | :-------------------------------------------------------------------- | :------------------------------- |
| 回合切換、進度條、六個數字、審核四項、成員進度表 | `getTaskAnnotationProgress`（`stage`、`sort`）                        | 生成的查詢鍵；見「什麼時候重讀」 |
| 未指派清單與可以派的人                           | `listTaskUnassignedAnnotations`（`stage`、`limit`、`offset`）         | 同上                             |
| 成員標記細項                                     | `listTaskMemberAnnotations`（成員識別碼、`stage`、`limit`、`offset`） | 同上                             |
| 五個篩選的選項與結果表                           | `listTaskAnnotationResults`（五個條件、`limit`、`offset`）            | 同上                             |
| 重新指派                                         | `createTaskAnnotationReassignment`                                    | 寫入                             |
| 排除                                             | `createTaskAnnotationExclusion`                                       | 寫入                             |
| 標頭、角色                                       | `getTask`                                                             | 既有                             |

### 網址和請求的換算

| 網址                                                          | 請求                                | 說明                                                                                                                                                                                                                          |
| :------------------------------------------------------------ | :---------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ap_stage`                                                    | `stage`                             | 沒有就不帶。**回應的 `stage` 是實際用的那一個**：和網址不同，或是 `null`，就拿掉 `ap_stage`。標記進度的三個讀取帶同一個值；沒選過時都不帶，後端用同一個預設；剛好有人推進而三個回應的 `stage`、`cycleNo` 不同時，一起再讀一次 |
| `ap_sort`                                                     | `sort`                              | 後端排好，前端不重排                                                                                                                                                                                                          |
| `ap_slot_page`、`ap_member_page`、`ar_page` 與各自的 `_limit` | `limit`、`offset`                   | 只用 `use-page-params.ts` 的 `toApiRange` 換算；頁數看回應的 `totalPages`，超過就回第 1 頁                                                                                                                                    |
| `ar_stage`=`dry`／`official`                                  | `runType`=`dry_run`／`official_run` | —                                                                                                                                                                                                                             |
| `ar_status`                                                   | `status`                            | 同值                                                                                                                                                                                                                          |
| `ar_annotator`                                                | `annotatorId`，一個人一個           | 契約最多 100 個：勾滿 100 個時其餘的不能勾，網址超過時留前 100 個                                                                                                                                                             |
| `ar_reviewer`                                                 | `reviewerId`                        | 名單以 `reviewerOptions` 判斷，現在是空的                                                                                                                                                                                     |
| `ar_review_status`                                            | `reviewState`                       | 同值                                                                                                                                                                                                                          |

人一律是 `membershipId`。送出前先拿掉格式不對的值，免得整個請求變成 `422`；在不在名單上，讀到之後再判斷。

### 欄位怎麼變成畫面

| 欄位                                                                                 | 畫面                                                                                               |
| :----------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- |
| `stages[]` 的 `status`、`iaaStatus`、`agreement`                                     | 回合鈕與狀態標籤，和概覽同一個函式；`official` 是 `not_started` 時寫「未開始」                     |
| `stages` 是空的（`cycleNo` 是 `null`）                                               | 沒有目前這一輪：只有空狀態                                                                         |
| `summary` 是 `null` 而 `stages` 不是空的                                             | 選了還沒開始的正式標記                                                                             |
| `itemCount`／`submittedCount`、`assignmentCount`／`unassignedCount`、`excludedCount` | 總樣本數／提交進度的分子、分母／後綴                                                               |
| `averageSpeed`、`remainingHours` 是 `null`                                           | 「未知」                                                                                           |
| `review` 是 `null`                                                                   | 「尚無審核資料」；已定稿的分母是 `submittedCount`                                                  |
| 成員的個數、時間、`riskLevel` 是 `null`                                              | `—`；標記員的 `averageSpeed` 是「未知」。`insufficientData` 是 `true` 時寫 `資料不足`              |
| 成員的 `status`                                                                      | `disabled`「已停用」、`removed`「已移除」                                                          |
| `name` 是 `null`                                                                     | 用 `deletedCode` 寫「已刪除的使用者 #短碼」                                                        |
| `assignableMembers`、`unavailableMembershipIds`                                      | 可以派的人是前者扣掉後者。前者是空的：沒有啟用中的標記員；扣完才空：N2；**`null`：審核員，寫 `—`** |
| `sourceMember`、`releaseReason` 是 `null`                                            | 兩格都是「未知」                                                                                   |
| 未指派清單的階段                                                                     | 每一筆都是回應的 `stage`，契約不逐筆給                                                             |
| 細項的 `member` 是 `null`                                                            | 不是這個任務的標記員：關掉細項，拿掉三個 `ap_member*`                                              |
| `summary`（文字）、`completedAt` 是 `null`                                           | `—`                                                                                                |
| `answersWithheld` 是 `true`（結果表與成員細項都有，每筆樣本一個）                    | 見 §自己還沒提交的那一筆；先看它，再看下一列                                                       |
| `answersWithheld` 是 `false` 而 `statistics` 或 `answers` 是 `null`                  | `—`：還沒有人提交，或那一份還沒提交                                                                |
| `reviewState` 是 `null`                                                              | 還沒提交：徽章寫 `status` 的「草稿」或「待處理」                                                   |
| `hasSubmissions`                                                                     | `false`「尚無標記結果」；`true` 而 `total` 是 0 是 N7、N8                                          |
| `slots` 是空的                                                                       | 這筆樣本的作業都還沒有人：展開寫 N22                                                               |
| `annotatorOptions`、`reviewerOptions`、`reviewStates`                                | 三個篩選的選項，照回應的順序                                                                       |

- 作業全部被排除的樣本不在結果表，所以結果表的總筆數可以比「總樣本數」少
- 標記的位置不會送到這一頁，只有文字；所以不標出原文的哪一段，也沒有起訖數字
- 契約裡沒有標準答案、資料切分、測試集標記、草稿內容、「無法判定」的理由、備註、作答時間與 Email；畫面也不向別處要

### 什麼時候重讀

| 什麼時候                     | 重讀                                                                                                                                                   |
| :--------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩個寫入的成功、`400`、`409` | `getTask`、`getTaskOverview`、`getTaskAnnotationProgress`、`listTaskUnassignedAnnotations` 一起讀、同一次換上；細項、結果、成員清單與 `listTasks` 失效 |
| 沒有收到回應                 | 先讀 `listTaskUnassignedAnnotations` 與 `getTaskAnnotationProgress`，見「沒有成功」                                                                    |
| 切換介面語言                 | 四個讀取：輸出類型的名稱與部分摘要依語言。換好之前保留舊畫面                                                                                           |
| 切換分頁、切回工作頁籤       | 那個分頁的讀取                                                                                                                                         |

### 狀態管理

| 狀態                                                 | 放哪裡                           |
| :--------------------------------------------------- | :------------------------------- |
| 進度、清單、細項、結果                               | TanStack Query                   |
| 回合、排序、篩選、頁碼、細項看誰                     | 網址                             |
| 每一列選了誰、展開了哪幾列、多選選單裡還沒套用的勾選 | 元件自己的 state                 |
| 排除視窗與打的原因、哪一筆正在送出                   | `exclusion-store.ts`，只在記憶體 |

不需要新的全域 store。

- **離開前先問**：排除原因已經打了字，或任何一筆正在送出，算未儲存，和 #1147 的退回草稿相同，沿用同一句「放棄未儲存的變更？」。選了「指派給」但沒按不算
- 切到別的工作頁籤再回來，視窗與原因還在；取消、成功、放棄時清掉
- 原因可能引用答案，不進瀏覽器儲存、網址與 log

## 標記進度

由上而下：整體進度摘要、未指派標記作業（有才出現）、成員進度表、成員標記細項（按了才出現）。

### 整體進度摘要

- **回合切換**：每個試標回合一顆「R{n} · 狀態」（G1），最後一顆「正式標記」一直在、不帶狀態。一次只選一個。整組是有名稱的群組，每顆有 `aria-pressed`；Tab 逐顆走，Enter 或空白鍵選取。回合很多時換行，不超出卡片
- **進度條**：上面是狀態標籤。試標寫「R{n} · 狀態」；正式標記先寫「正式標記」，再接「進行中」「已完成」或「未開始」。下面是「2/3（66.7%）」。試標填 `--color-primary`，正式標記填 `--color-cta`
- **六個數字**，順序固定：總樣本數、已完成數、標記送出進度、平均速度、剩餘估計時間、IAA。有未指派或已排除時，標記送出進度下面多一行後綴（G4）。分母是 0 時寫「0 / 0 · 0.0%」
- **百分比**小數一位（`design/system/brand.md` §標點與格式）；沒有全部提交時最多寫 99.9%（1,999 / 2,000 是 99.9%），全部提交才是 100.0%，上限和 #1268 相同。進度條的寬度、個人進度條與給讀螢幕的數值用同一個函式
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

- 欄位順序照 S243。排序選單在表格右上，三個選項；順序由後端排好：沒有數字的排最後，同分依姓名、再依識別碼。`speed_desc` 在 #771 之前每個人都是「未知」，順序就是同分的規則
- **審核員**：角色徽章「審核員」，其餘每一格都是 `—`，沒有「查看細項」（題目 3）
- **已停用或已移除**的標記員在這一回合有提交過才列，姓名後面接一個中性徽章（題目 4）。帳號已刪除時，姓名寫既有的「已刪除的使用者 #短碼」
- 同一個人兩個角色是兩列
- 品質旗標：資料不足寫 `資料不足`，其餘 `—`（決定 7）。之後的三個等級由 #785 接上
- 人很多時不分頁，同原型；姓名很長時在格子裡斷行，不把表格撐開。兩個人同名時這裡分不出來，因為不顯示 Email

### 成員標記細項

- 在成員進度表下方；之後裁定與例外池會插在兩者之間。標題「{姓名} 的標記細項」，右上角關閉
- 按「查看細項」：打開並捲到這一塊，焦點到標題；**用網址直接打開時不搶焦點，也不捲動**。關閉後焦點回那一列的「查看細項」
- 欄位：樣本 ID、文本摘要（一行，`title` 的內容同結果表）、標記結果、送出時間、審核狀態。只列已提交的，由新到舊；他還有草稿時不在這裡出現
- 分頁列一直在表格下方，每頁 20／50／100
- 一筆都沒有：「此成員尚無標記資料」（S330），沒有表格與分頁列

## 標記結果

由上而下：篩選卡片、結果表卡片。全部唯讀，沒有任何標記或審核的按鈕（S308）。

### 篩選

- 五個欄位順序固定：標記階段、送出狀態、標記員、審核員、審核狀態（S298）。每個都有「全部」。桌面三欄、兩列；手機一欄
- 審核狀態的選項由狀態清單推出，不寫死
- **標記員多選**：按鈕外觀和旁邊的選單相同，箭頭換成 `ChevronsUpDown`。裡面是「全部」加每個人一個核取方塊；一個都沒勾就是「全部」，勾「全部」會清掉其他。按鈕上寫選到的姓名，用「、」隔開，放不下就截斷，`title` 給完整的名單
  - 鍵盤：Enter 或空白鍵打開，焦點在第一個核取方塊；Tab 逐個走，空白鍵勾選；`Esc`、點外面或 Tab 出去就關閉並套用，焦點回按鈕
  - 選單最高 240px，超過在裡面捲動
- 篩選留下的是樣本；展開之後仍列出那一筆樣本的每一位標記員，同原型

### 結果表

- 兩層。父列：展開鈕、樣本 ID、完成狀態、完成時間、標記階段、文本摘要、標記分布統計。點整列也能展開，正式的控制項是展開鈕（`aria-expanded`、`aria-controls`，名稱帶樣本編號）；正在選取文字時點列不展開
- **文本摘要**：結果表與成員細項的端點都最多給 1,000 個字元，超過時最後是「…」（`clarification.md` Q4）。摘要取不到是 `—`，不拿別的欄位頂替
  - 父列：一行，放不下由畫面加省略號；格子靠上（規格 第 11、13 條）
  - 展開的列：不重複摘要，同原型
  - 滑過父列的摘要：`title` 顯示端點給的全部，最多 1,000 個字元加「…」。讀螢幕也讀到這一份
  - 更長的原文在這一頁看不到，也不放「看全文」的連結。答案不截斷
- 完成時間寫到分鐘；還沒全部提交是 `—`
- 展開後，每一份作業一列：左邊標記員與標記值，右邊送出時間與審核狀態。未指派與已排除的不列；作業全部被排除的樣本整筆不列；都還沒有人的樣本展開後寫 N22
- **還沒提交的那一份**：標記值與時間是 `—`，右邊的徽章寫它的狀態「草稿」或「待處理」，**不寫「待審」**（本份決定）。看不到草稿的內容
- 展開的那一格貼著捲動框的左邊、寬度等於看得見的寬度，左右捲表格時不跟著跑，所以審核狀態一定看得到（S310）。做法同 #1147 的分隔列：捲動框設成 container，裡面一層 `sticky left-0`、寬 `100cqi`
- 手機上展開的一列改成上下排，時間與狀態在標記值下面、靠左

## 答案怎麼呈現

後端給每一種輸出類型的 `presentation`：`labels`、`scores`、`spans`、`relations`、`text`，依序就是下表的五列。畫面只看它，不看 `outputType`。不認得的呈現方式照「文字」畫。

| 呈現方式 | 現在有哪些類型     | 標記值（結果表）                                  | 成員細項          | 分布統計                                                                        |
| :------- | :----------------- | :------------------------------------------------ | :---------------- | :------------------------------------------------------------------------------ |
| 標籤     | 單一標籤、多標籤   | 名稱以逗號隔開；階層標籤寫完整路徑「上層 / 下層」 | 一個標籤一顆 chip | `政治 ×2 · 科技 ×1`                                                             |
| 評分     | 單維度、多維度     | 一個維度寫數字，多個寫 `[6, 5.5]`，依上下界上色   | 同左，不上色      | `mean`、`std` 兩位小數各一行，每個維度一行 `±1.5std 名稱 : 下界~上界`，三位小數 |
| 範圍     | 實體辨識、序列標註 | `類型:文字`，以逗號隔開                           | 同左              | `類型 ×N`                                                                       |
| 關係     | 關係識別           | `(類型:文字)→關係→(類型:文字)`，**一筆一行**      | 同左              | 每一種關係一行，後面接 `×N`                                                     |
| 文字     | 自由文字           | 原文，保留換行                                    | 同左              | `—`                                                                             |

- **「無法判定」**（本份決定）：標記值寫「無法判定」，中性色；分布統計多一項「無法判定 ×N」，評分的平均與標準差不算它。理由不在這兩個分頁出現
- 一個任務有好幾種輸出類型時，依設定的順序一種一塊，前面寫類型名稱；只有一種時不寫名稱（G5）
- 某一種類型沒有內容時那一塊是 `—`
- 評分的顏色：先看有沒有任一維度高於上界，有就是紅；沒有才看任一低於下界，是藍；都在範圍內是綠。一個維度偏高、另一個偏低時是紅，箭頭與給讀螢幕的字也只有「高於範圍」，同原型。由後端的 `band` 給，成員細項的 `band` 一律是空的，所以不上色。**紅與藍另外加 `ArrowUp`、`ArrowDown` 圖示**，三種都有給讀螢幕的字（N15–N17），不只靠顏色（F9）。少於四位標記員時算不出超界，全是綠色
- 很長的答案換行，不截斷，也不把右邊的狀態擠掉。標籤保持內容的寬度，不拉成整列（規格 第 29 條）
- 所有答案都當純文字畫，不解析 HTML

### 自己還沒提交的那一筆

**等維護者確認**（`clarification.md` Q1）。要放寬時整條拿掉：這一節、「待維護者確認」的 W19、§欄位怎麼變成畫面 裡 `answersWithheld` 是 `true` 的那一列（下一列留著，只去掉這個條件），與 §待決問題 指到這一節的那一句。

同一次執行裡，看的人自己也是標記員、而且這一筆樣本他還沒提交時，後端不給那一筆的答案與統計，那一筆的 `answersWithheld` 是 `true`：結果表的 `statistics` 與每一份的 `answers`、成員細項的 `answers` 都是 `null`。畫面只看 `answersWithheld`，不自己判斷角色。

| 地方                                                       | `answersWithheld` 是 `true`           |
| :--------------------------------------------------------- | :------------------------------------ |
| 結果表的標記分布統計                                       | N25                                   |
| 展開後，每一份**已提交**的標記值                           | N25                                   |
| 展開後，還沒提交的（包含他自己的）                         | 照舊：`—`，徽章寫「草稿」或「待處理」 |
| 成員標記細項的標記結果                                     | N25                                   |
| 其他欄位（樣本、摘要、狀態、時間、階段、標記員、審核狀態） | 照舊                                  |

| 編號 | 中文                       | English                             |
| :--- | :------------------------- | :---------------------------------- |
| N25  | 你送出這一筆之後才會顯示。 | Shown after you submit this sample. |

- 用一般的說明文字（`--text-meta`、`--color-ink-muted`），不用標籤、顏色或圖示，也不當成錯誤；一格一句，可以換行
- 有好幾種輸出類型時整格只有一句，不逐類型重複
- `answersWithheld` 是 `false` 而答案或統計是 `null` 時仍是 `—`，兩種不混用
- 他提交之後，下一次讀取就看得到，不必做別的事

## 畫面狀態

| 狀態            | 呈現                                                                                                                                                                       |
| :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading         | 第一次讀：卡片與表格的骨架，加一則「載入中」。換回合、頁碼、篩選時：分頁列、卡片標題、篩選與回合切換留著，只有資料那一塊是骨架。做完動作後的重讀保留舊畫面                 |
| error           | 這個分頁的任何一個讀取失敗，整個分頁內容換成既有的「這個分頁載入失敗」與「重試」（規格 §載入中 第 1、5 條），標頭與其他分頁照常。**不把讀不到寫成 0 或空的**               |
| empty，標記進度 | 沒有目前這一輪：只有「尚無成員進度資料」與「回到概覽」（S252）。選了還沒開始的正式標記：摘要卡片留著回合切換與「未開始」，沒有進度條與數字，下面是同一個空狀態（本份決定） |
| empty，標記結果 | 這一輪一筆都沒有提交：「尚無標記結果」與引導文案，仍然看得到篩選卡片。有提交但篩選後沒有：N7、N8，**不說成沒有結果**                                                       |
| empty，成員細項 | 「此成員尚無標記資料」                                                                                                                                                     |
| 無權限（403）   | 讀取或動作遇到 `403 PERMISSION_DENIED`、`404`：整頁換成既有的無權限或找不到，不給重試，視窗與打的原因清掉。標記員進不來                                                    |
| 欄位被遮蔽      | 沒有欄位以遮蔽值出現。草稿內容、「無法判定」的理由與受保護的欄位後端都不送；草稿寫「草稿」，不留白                                                                         |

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
| 排序                     | 排序；依已完成數（高到低）／依平均速度（高到低）／依最後送出（新到舊）                                                                | Sort by；Completed (high to low)／Average speed (high to low)／Last submitted (new to old)                                                                                                                                                           | 原型                                                   |
| 成員進度表               | 成員進度表；成員姓名、角色、已完成數、待完成數、總數量、平均速度、個人進度條、最後送出時間、品質旗標、操作                            | Member progress；Member、Role、Completed、Pending、Total、Avg speed、Personal progress、Last submitted、Quality flag、Actions                                                                                                                        | 規格 第 9 條；英文欄名取原型，英文標題照原型的表格名稱 |
| 品質旗標                 | 資料不足                                                                                                                              | Insufficient Data                                                                                                                                                                                                                                    | 規格 第 12 條                                          |
| 細項                     | 查看細項／{name} 的標記細項／此成員尚無標記資料                                                                                       | View details／{name}'s annotation details／No annotation data for this member                                                                                                                                                                        | 規格 第 14、15 條、S330；其餘取原型                    |
| 細項欄位                 | 樣本 ID、文本摘要、標記結果、送出時間、審核狀態                                                                                       | Sample ID、Text preview、Label result、Submitted at、Review status                                                                                                                                                                                   | 規格 第 16 條                                          |
| 進度空狀態               | 尚無成員進度資料／回到概覽                                                                                                            | No member progress data yet／Back to overview                                                                                                                                                                                                        | 規格 第 21 條；按鈕取原型                              |
| 篩選                     | 篩選；標記階段、送出狀態、標記員、審核員、審核狀態；全部                                                                              | Filters；Annotation stage、Submission status、Annotator、Reviewer、Review status；All                                                                                                                                                                | gate 小項、規格 第 1 條                                |
| 階段                     | 試標／正式標記                                                                                                                        | Dry Run／Official Run                                                                                                                                                                                                                                | 規格 第 1 條；英文取原型                               |
| 完成狀態                 | 已送出／草稿／待處理                                                                                                                  | Submitted／Draft／Pending                                                                                                                                                                                                                            | 規格 第 11 條                                          |
| 審核狀態                 | 待審／爭議中／已定稿                                                                                                                  | Pending／Disputed／Finalized                                                                                                                                                                                                                         | 規格 第 20 條                                          |
| 結果表                   | 標記結果表；樣本 ID、完成狀態、完成時間、標記階段、文本摘要、標記分布統計                                                             | Annotation results；Sample ID、Status、Completed at、Stage、Text preview、Distribution stats                                                                                                                                                         | 規格 第 9、11 條；英文取原型                           |
| 結果空狀態               | 尚無標記結果／標記員送出標記後，結果將顯示於此。                                                                                      | No annotation results yet／Results will appear here once annotators submit.                                                                                                                                                                          | 規格 第 33 條；說明取原型                              |
| 分頁列                   | 共 {total} 筆 · 第 {page} / {pages} 頁；{n} 筆/頁；上一頁、下一頁                                                                     | Total {total} · Page {page} / {pages}；{n} / page；Previous page、Next page                                                                                                                                                                          | 原型                                                   |

### 自己補的字

照 [F6](../../../docs/development/rules/frontend-agent-rules.mdx#f6-視覺基準與-design-token-的映射) 的畫面文字通則補寫，合併後列給維護者看。

| 編號 | 用途                                         | 中文                                                                                                                 | English                                                                                                                                            |
| :--- | :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1   | 本單上線前退回的作業，來源成員與原因         | 未知                                                                                                                 | Unknown                                                                                                                                            |
| N2   | 啟用中的標記員都已經有這筆樣本               | 啟用中的標記員都已經有這筆樣本，可以改為排除。                                                                       | Every active annotator already has this sample. You can exclude it instead.                                                                        |
| N3   | 答案是「無法判定」；統計                     | 無法判定；無法判定 ×{n}                                                                                              | Unable to determine；Unable to determine ×{n}                                                                                                      |
| N4   | 成員狀態徽章                                 | 已停用／已移除                                                                                                       | Disabled／Removed                                                                                                                                  |
| N5   | 審核四項的單位                               | 個審核單位／項                                                                                                       | review units／items                                                                                                                                |
| N6   | 一筆都還沒提交時的審核四項                   | 尚無審核資料                                                                                                         | No review data yet                                                                                                                                 |
| N7   | 篩選後沒有，標題                             | 沒有符合篩選條件的樣本                                                                                               | No samples match these filters                                                                                                                     |
| N8   | 篩選後沒有，說明                             | 請調整上方的篩選條件。                                                                                               | Adjust the filters above.                                                                                                                          |
| N9   | 通知：成功                                   | 已把 {item} 重新指派給 {name}。／已排除 {item}。／已排除 {item}，這一回合已結束，任務進入等待 IAA 確認。             | {item} was reassigned to {name}.／{item} was excluded.／{item} was excluded. The round has ended and the task is now Awaiting IAA Confirmation.    |
| N10  | 通知：這一筆已經被處理                       | 這筆作業剛被處理過，這次沒有執行，清單已更新。                                                                       | This assignment was just handled, so nothing was done. The list has been refreshed.                                                                |
| N11  | 通知：那個人不能再被指派                     | {name} 現在不能接這筆作業，請改選其他人。                                                                            | {name} can no longer take this assignment. Choose someone else.                                                                                    |
| N12  | 通知：回合或任務的狀態變了                   | 這一回合已經不能重新指派或排除，畫面已更新。                                                                         | Assignments in this round can no longer be changed. The page has been refreshed.                                                                   |
| N13  | 通知：沒有收到回應，那一筆還在               | 沒有收到回應，這筆作業沒有變更，請再試一次。                                                                         | No response was received and the assignment has not changed. Please try again.                                                                     |
| N14  | 通知：重新指派沒有收到回應，那一筆已不在清單 | 沒有收到回應，但這筆作業已不在未指派清單，請從成員進度表確認結果。                                                   | No response was received, but the assignment is no longer unassigned. Check the member progress table for the result.                              |
| N15  | 評分，給讀螢幕                               | 高於範圍                                                                                                             | Above the range                                                                                                                                    |
| N16  | 同上                                         | 低於範圍                                                                                                             | Below the range                                                                                                                                    |
| N17  | 同上                                         | 在範圍內                                                                                                             | Within the range                                                                                                                                   |
| N18  | 各種可存取名稱                               | 選擇回合／把 {item} 指派給／重新指派 {item}／排除 {item}／查看 {name} 的細項／關閉標記細項／展開 {item}／收合 {item} | Choose a round／Assign {item} to／Reassign {item}／Exclude {item}／View {name}'s details／Close annotation details／Expand {item}／Collapse {item} |
| N19  | 排除視窗寫出是哪一筆                         | {stage} · {item}                                                                                                     | {stage} · {item}                                                                                                                                   |
| N20  | 重讀也失敗，不知道結果                       | 沒有收到回應，也無法確認結果，請稍後重新整理再看。                                                                   | No response was received and the result could not be checked. Refresh later to see it.                                                             |
| N21  | 排除原因太長                                 | 最多 500 字，目前 {count} 字，請刪減後再排除。                                                                       | Up to 500 characters; you have {count}. Shorten it before excluding.                                                                               |
| N22  | 展開的樣本，作業都還沒有人                   | 這筆樣本的作業還沒有指派給任何人。                                                                                   | No one is assigned to this sample yet.                                                                                                             |
| N23  | 通知：剛好有別的動作同時進行                 | 剛剛有其他變更同時進行，這次沒有執行，請再試一次。                                                                   | Another change happened at the same time, so nothing was done. Please try again.                                                                   |
| N24  | 通知：排除沒有收到回應，那一筆已不在清單     | 沒有收到回應，但這筆作業已不在未指派清單，請看整體進度摘要的「已排除」筆數確認結果。                                 | No response was received, but the assignment is no longer unassigned. Check the excluded count in the progress summary for the result.             |

「沒有收到回應」分三種：那一筆還在用 N13；不在了、再送一次仍沒有回應用 N14（重新指派）或 N24（排除）；連重讀都失敗用 N20，不說「沒有變更」。

## 版面與控制項對照

斷點依 `design/system/brand.md`：桌面 768 以上、手機 767 以下。每一列都在淺色與深色、中文與英文各看一次。「原型數值」是 `--prototype-only` 量到的。

| 區塊           | 視窗寬度  | 原型視圖                                                                                                 | 畫面狀態                                             | 可驗證的預期                                                                                                                      | 原型數值                                                                                                                                                                 | 例外    |
| :------------- | :-------- | :------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------ |
| 回合切換       | 桌面 1470 | `#tab-annotation-progress`                                                                               | 試標進行中                                           | 和標題同一列、靠右；「正式標記」是最後一顆；選中的只有一顆                                                                        | 外框 `--radius-md`、1px `--color-border`、內距 2px；鈕 13px（`--text-meta`）600、內距 7px 12px、圓角 6px；選中 `--color-primary-soft-bg` 底、`--color-primary-strong` 字 | E1、E2  |
| 回合切換       | 手機 390  | 同上                                                                                                     | 同上                                                 | 在標題下一列、靠左；不超出卡片                                                                                                    | 同上                                                                                                                                                                     | E1、E2  |
| 進度條         | 桌面 1470 | 同上                                                                                                     | 試標進行中、未通過                                   | 在六個數字上方，滿寬；狀態標籤在條的上方靠左，「2/3（66.7%）」在下方靠左                                                          | 標籤 12px（`--text-label`）600、`--radius-sm`、內距 2px 8px；底 `--color-border-muted`、填 `--color-primary`；文字 13px                                                  | E1      |
| 進度條         | 手機 390  | 同上                                                                                                     | 試標進行中                                           | 同桌面，滿寬                                                                                                                      | 同上                                                                                                                                                                     | E1      |
| 六個數字       | 桌面 1470 | 同上                                                                                                     | 試標進行中                                           | 六格排成一列、等寬；順序照 S233；後綴在標記送出進度的數值下方                                                                     | 外框 `--radius-lg`、內距 16px；名稱 11px 600；數值 21.6px 700；後綴 11px 600                                                                                             | E3      |
| 六個數字       | 手機 390  | 同上                                                                                                     | 同上                                                 | 兩格一列，共三列；數值與後綴不超出格子                                                                                            | 同上                                                                                                                                                                     | E3      |
| 審核定稿狀態   | 桌面 1470 | 同上                                                                                                     | 有提交、一筆都沒提交                                 | 在六格下面自成一格、滿寬；四項同一列；沒有提交時只有一句「尚無審核資料」                                                          | 外框同上；一項 14px（`--text-caption`）700、`--color-ink`                                                                                                                | E3      |
| 審核定稿狀態   | 手機 390  | 同上                                                                                                     | 有提交                                               | 滿寬；四項放不下就換行                                                                                                            | 同上                                                                                                                                                                     | E3      |
| 未指派標記作業 | 桌面 1470 | 同上                                                                                                     | 有未指派，專案負責人                                 | 在摘要與成員進度表之間；一筆樣本一列；兩顆按鈕同一列、「重新指派」在左；分頁列在表格下方                                          | 表頭 11px 600、內距 12px 14px；內文 13px；選單 13px、內距 7px 10px、1px `--color-border-control`                                                                         | E1      |
| 未指派標記作業 | 桌面 1470 | 同上，`task_role=reviewer`                                                                               | 審核員                                               | 兩顆按鈕在原位、停用；「指派給」是 `—`                                                                                            | 無                                                                                                                                                                       | D9      |
| 未指派標記作業 | 手機 390  | 同上                                                                                                     | 有未指派                                             | 表格在自己的框內左右捲動，整頁不左右滑動；樣本編號不逐字斷行                                                                      | 同桌面                                                                                                                                                                   | E1      |
| 成員進度表     | 桌面 1470 | 同上                                                                                                     | 有標記員、審核員、已停用                             | 排序在表格上方靠右；「查看細項」在最後一欄；審核員那一列沒有按鈕；「已停用」接在姓名後面                                          | 姓名 13px 700；進度條寬 140px、底 `--color-border-muted`、填 `--color-primary`；角色徽章全圓角                                                                           | E2      |
| 成員進度表     | 手機 390  | 同上                                                                                                     | 同上                                                 | 排序靠左；表格在框內捲動                                                                                                          | 同上                                                                                                                                                                     | E2      |
| 成員標記細項   | 桌面 1470 | 同上，按「查看細項」                                                                                     | 有資料、沒有資料                                     | 在成員進度表下方；標題靠左、關閉靠右；分頁列在表格下方；沒有資料時沒有表格                                                        | 標題同卡片標題；樣本 ID `--font-mono` 13px 700；標籤 chip 全圓角、12px、`--color-accent` 系                                                                              | 無      |
| 成員標記細項   | 手機 390  | 同上                                                                                                     | 有資料                                               | 表格在框內捲動；標題與關閉同一列                                                                                                  | 同上                                                                                                                                                                     | 無      |
| 排除作業視窗   | 桌面 1470 | 同上，按「排除」再按一次                                                                                 | 沒填原因                                             | 置中；欄位紅框、錯誤在欄位下方；按鈕在右下，「取消」在左；焦點在欄位                                                              | 標題 20px 700；內文 14px；欄位名稱 12px 600；錯誤 12px `--color-error`                                                                                                   | E1、E4  |
| 排除作業視窗   | 手機 390  | 同上                                                                                                     | 剛打開                                               | 左右各留 16px；按鈕在右下；看得到標題與兩顆按鈕                                                                                   | 同上                                                                                                                                                                     | E1、E4  |
| 篩選           | 桌面 1470 | `#tab-annotation-results`                                                                                | 預設                                                 | 三欄兩列，順序照 S298；標記員那顆的框線、高度、底色和旁邊的選單相同，箭頭不同                                                     | 選單 14px、內距 9px 32px 9px 12px、高 44px、`--radius-md`、`--color-border-control`                                                                                      | 無      |
| 篩選           | 手機 390  | 同上                                                                                                     | 預設                                                 | 一欄五列，滿寬                                                                                                                    | 同上                                                                                                                                                                     | 無      |
| 結果表，父列   | 桌面 1470 | 同上                                                                                                     | 已送出、草稿、待處理                                 | 文本摘要一行、放不下有省略號、貼齊格子上緣；標記階段是自己一欄的徽章                                                              | 徽章 `--radius-sm`、12px 600、內距 2px 8px；摘要 15px 600；統計 12px 等寬字                                                                                              | E3      |
| 結果表，展開   | 桌面 1470 | 同上，展開第一列；草稿與沒有人的是 `CLS-005`、`CLS-003`                                                  | 待審、草稿、作業還沒有人                             | 標記員與標記值在左，時間與狀態在右且靠右；草稿那一列沒有「待審」；作業還沒有人的正式樣本，父列是「待處理」，展開後只有 N22 那一句 | 標記員 13px 600；標記值 13px 等寬字、`--radius-md`、內距 3px 12px                                                                                                        | E1      |
| 結果表，展開   | 手機 390  | 同上                                                                                                     | 待審                                                 | 上下排，時間與狀態靠左；不捲動表格就看得到整個審核狀態徽章                                                                        | 同上                                                                                                                                                                     | E1、D12 |
| 評分           | 桌面 1470 | 同上，`task_id=T013&status=waiting_iaa_confirmation`                                                     | 範圍內、高於、低於                                   | 綠、紅、藍各一；紅與藍有箭頭圖示；統計每個維度各一行                                                                              | 顏色用 `--color-success`、`--color-error`、`--color-info` 三組                                                                                                           | 無      |
| 關係識別       | 桌面 1470 | 同上，`task_id=T008`                                                                                     | 有三筆關係（原型一份答案只有一筆，三筆用驗收資料看） | 父列與子列都是一筆一行，看得到完整的關係字串                                                                                      | 同標記值                                                                                                                                                                 | 無      |
| 多種輸出類型   | 桌面 1470 | 同上，`task_id=T013&status=waiting_iaa_confirmation`                                                     | 三種輸出類型                                         | 依設定的順序一種一塊，每塊前面有類型名稱                                                                                          | 類型名稱 12px 400 `--color-ink-muted`                                                                                                                                    | 無      |
| 空狀態         | 桌面 1470 | 同上，`task_id=T001`、不帶 `status`；篩選後沒有另外帶 `status=official_run_in_progress` 與沒有符合的篩選 | 沒有結果、篩選後沒有                                 | 篩選卡片仍在；沒有表格；兩種空狀態的標題不同                                                                                      | 外框 `--radius-lg`、1px 虛線 `--color-border`、內距 20px、`--color-slate-50` 底；標題 15px 700；說明 13px                                                                | E5      |
| 空狀態         | 手機 390  | 同上                                                                                                     | 沒有結果                                             | 同桌面，置中                                                                                                                      | 同上                                                                                                                                                                     | E5      |

「D 編號」是 §和原型的差異 的編號，只談版面與行為，不影響樣式比對。

### 控制項變體與底色

| 控制項        | 原型 class                   | 前端變體                                                                                                    | 底色                                                 |
| :------------ | :--------------------------- | :---------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| 重新指派      | `.mini-btn.mini-btn-primary` | `default`、`xs`                                                                                             | `--color-primary-strong`；原型 `--color-primary`，E4 |
| 排除（列上）  | `.mini-btn.mini-btn-warning` | `warning-soft`、`xs`                                                                                        | `--color-warning-bg`，和原型相同                     |
| 查看細項      | `.btn-view-detail`           | `neutral-outline`、`xs`，使用處加 `bg-background`、`text-primary`、`font-normal`、高度依內容、內距 2px 10px | `--color-surface`，和原型相同                        |
| 關閉細項      | `.modal-close`               | `neutral-outline`，32×32，只放圖示，使用處加透明底與 `text-muted-foreground`                                | 透明，和原型相同                                     |
| 排除視窗 取消 | `.btn.btn-secondary`         | `outline`                                                                                                   | `--color-white`；原型透明，E4                        |
| 排除視窗 排除 | `.btn.btn-danger`            | `destructive`                                                                                               | `--color-error`，和原型相同                          |
| 回到概覽      | `.btn.btn-secondary`         | `outline`                                                                                                   | 同「取消」                                           |

### selector 對照

- 對照檔：`style-map.json`。前端還沒有的元素先寫預定的 `data-testid`；示範任務的名稱取自既有的範例任務，實作後由 `frontend-developer` 校正
- 對照檔沒有列的：「已停用」（`T014`）、「已移除」（`T013&status=dry_run_in_progress`）、草稿與「待處理」的徽章、評分的箭頭、「無法判定」（`T016`），原型看得到，驗收時用眼睛比。原型沒有畫的：兩種被拒絕的通知、沒有收到回應的通知、原因超過 500 字（N21）、N25

### 已核可例外

| 編號 | 區塊                                                                                                         | 與原型的差異                                                                                                                                                                                                                 | 依據                                                                                                                                |
| :--- | :----------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| E1   | 回合鈕（未選中）、回合進度文字、未指派說明、品質旗標（資料不足）、排除視窗內文、子列送出時間、結果空狀態說明 | 深色主題字色：前端 `rgb(156 163 175)`（`--color-ink-muted`），原型 `rgb(161 161 170)`（`--color-text-soft`，已棄用）；淺色同值                                                                                               | F6 取值通則                                                                                                                         |
| E2   | 回合鈕（選中）、回合鈕（未選中）、查看細項                                                                   | 圓角：前端 8px（`--radius-md`），原型 6px                                                                                                                                                                                    | F6 取值通則                                                                                                                         |
| E3   | 數字格名稱、數字格數值、送出進度後綴、審核定稿狀態名稱、文本摘要標題                                         | 字級：名稱與後綴前端 12px（`--text-label`）、原型 11px；數值前端 18px（`--text-h3`）、原型 21.6px；文本摘要前端 14px（`--text-caption`）、原型 15px，14 與 16 一樣近，取 14                                                  | F6 取值通則                                                                                                                         |
| E4   | 重新指派、排除視窗 取消、排除視窗 排除                                                                       | 重新指派：底 `--color-primary-strong`、框透明，原型底與框都是 `--color-primary`。視窗兩顆：內距 0 16px、固定高 44px，原型 10px 20px；取消是 `--color-white` 底、`--color-primary-border` 框，原型透明底、`--color-border` 框 | [維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 4 題：共用按鈕接受現狀 |
| E5   | 結果空狀態外框、結果空狀態標題                                                                               | 外框內距前端 24px（`--space-lg`）、原型 20px，16 與 24 一樣近，取 24；標題字級前端 14px（`--text-caption`）、原型 15px，14 與 16 一樣近，取 14                                                                               | F6 取值通則                                                                                                                         |

### 待維護者確認

都由主 session 依維護者 2026-12-22 的授權決定，等維護者覆核。W5 之後是版面與行為，不影響 `style-map.json`。W5–W13、W16–W18 原型已由 #1265 改成一樣，留著給維護者覆核；還和原型不同的是 W1–W4、W14、W15、W19。

| 編號 | 區塊                           | 與原型的差異                                                                                 | 偏離原型的理由                                                               | 裁定者與日期                                                                                                     |
| :--- | :----------------------------- | :------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| W1   | 排除視窗 取消、排除視窗 排除   | 字重前端 500，原型 600                                                                       | 全站按鈕都是 500，只改這兩顆會讓同一頁有兩種粗細                             | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W2   | 排除原因輸入框（錯誤）         | 內距前端 12px、最小高 100px，原型 8px 10px、88px                                             | 任務詳情其他視窗的文字框都用這個尺寸，只改這一個會不一致                     | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W3   | 指派給選單、排序選單           | 右邊內距前端 32px，原型 10px 並用瀏覽器自己的箭頭                                            | 前端選單的箭頭是自己畫的，10px 會讓長姓名壓到箭頭                            | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W4   | 結果空狀態標題、結果空狀態說明 | 標題字重前端 600、說明 14px，原型 700、13px                                                  | 全站的空狀態都是這個寫法，只改這裡會和其他分頁不同                           | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W5   | 未指派標記作業（D3）           | 「指派給」不列已經有同一筆樣本的人；一個都沒有時寫出是哪一種原因。原型列出所有啟用中的標記員 | 派給已經有同一筆的人，他會標到同一筆兩次，一致性會失真                       | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W6   | 審核定稿狀態（D4）             | 一筆都沒提交時寫「尚無審核資料」，原型寫 0                                                   | 寫 0 會被看成都審完了；和 #1147 的概覽說法相同                               | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W7   | 未指派標記作業（D9）           | 審核員多看到「只有專案負責人能操作」，選單換成 `—`；原型只停用、不說明                       | 停用要說明原因；審核員不能指派，不需要那份名單                               | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W8   | 成員進度表（D10）              | 審核員每一格都是 `—`，沒有「查看細項」；原型有數字                                           | 審核的資料還沒有（#1229），寫 0 是錯的數字；規格的欄位有「角色」，所以仍要列 | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W9   | 成員進度表（D11）              | 已停用、已移除的標記員有提交過才列，加「已停用」「已移除」                                   | 不列的話，各列加起來不等於已完成數；不標的話看不出為什麼不能再派給他         | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W10  | 整體進度摘要（D13）            | 還沒開始的正式標記只有「未開始」與空狀態；原型照樣有進度條與數字                             | 沒有開始就沒有數字，寫 0 像是開始了卻沒人做                                  | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W11  | 標記進度（D14）                | 沒有目前這一輪時只有空狀態；原型仍有回合切換與摘要                                           | 沒有回合可以切換；舊的回合在概覽看                                           | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W12  | 標記值、標記分布統計（D15）    | 「無法判定」的答案寫「無法判定」，統計寫「×N」；原型沒有這種資料                             | 標記畫面允許這樣交；寫 `—` 會被看成沒有交                                    | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W13  | 標記員篩選的網址（D16）        | 只拿掉不認得的那一個人；原型整個值作廢                                                       | 有一個人離開任務時，別人存下來的網址不該整個失效                             | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W14  | 標記員多選（D18）              | 關閉選單才套用；原型勾一個就套用                                                             | 每次改網址頁面都會重新掛載，逐個套用會把選單關掉                             | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W15  | 結果表展開的列（D19）          | 改篩選或換頁後收合；原型仍展開                                                               | 同上；換了一批樣本之後，展開的也不是原本那幾筆                               | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W16  | 成功的通知（D20）              | 說出做了什麼；原型寫「成員設定已更新」                                                       | 這兩個動作改的是作業，不是成員設定                                           | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W17  | 評分的標記值（D22）            | 紅與藍加箭頭圖示與給讀螢幕的字；原型只有顏色                                                 | 不能只靠顏色分辨（前端規範 F9）                                              | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W18  | 排除視窗、結果表（D23、D24）   | 視窗多一行階段與樣本；完成時間寫到分鐘，原型只有日期                                         | 排除不能撤回，要看得出按的是哪一筆；完成時間和同一張表的送出時間同一種寫法   | 主 session，2026-12-23（[決定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)） |
| W19  | 標記值、標記分布統計           | 自己還沒提交的那一筆，答案與統計換成一句話；原型沒有這條規則                                 | 見 §自己還沒提交的那一筆                                                     | 主 session，2026-12-23（`clarification.md` Q1），**由維護者確認**                                                |

## 和原型的差異

原型同步單是 [#1265](https://github.com/label-suite/label-suite/issues/1265)，清單就是這一張表。D1 沒有差異；D18、D19、D26、D27 在那裡列為「不做」，其餘原型都已經改好（PR #1284，已合併），見「原型現況」一欄；「原型」一欄寫的是修改前的樣子。標「自訂」的另外列在「待維護者確認」。

| 編號 | 地方                         | 原型                                                                                                 | 前端                                                   | 判斷與理由                                                                                                                   | 原型現況 |
| :--- | :--------------------------- | :--------------------------------------------------------------------------------------------------- | :----------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :------- |
| D1   | 用字                         | 「送出狀態」「已送出」「標記送出進度」「最後送出時間」「送出時間」「依最後送出」「標記員送出標記後」 | 相同                                                   | 沒有差異：畫面一律「送出」，照 `design/system/brand.md` §按鈕用語（維護者 2026-11-18）。規格的「提交」是業務用詞，不抄到畫面 | 沒有差異 |
| D2   | 未指派的一列                 | 一列好幾筆樣本，一次處理；沒有分頁                                                                   | 一筆一列，有分頁列                                     | 照規格 S224；停用一個人可能退回幾萬筆                                                                                        | 已改     |
| D3   | 可以指派的人                 | 所有啟用中的標記員                                                                                   | 扣掉已經有同一筆樣本的人；一個都沒有時寫出是哪一種原因 | 自訂，決定 3                                                                                                                 | 已改     |
| D4   | 一筆都沒提交時的審核四項     | 寫 0                                                                                                 | 「尚無審核資料」                                       | 自訂，和 #1147 的概覽相同                                                                                                    | 已改     |
| D5   | 總樣本數                     | 扣掉排除的                                                                                           | 不扣                                                   | 照規格 第 6 條與題目 2                                                                                                       | 已改     |
| D6   | 文本摘要                     | 切到 48 個字，仍會折成兩行；細項整段顯示                                                             | 一行截斷                                               | 照規格 §標記結果 第 11 條、§資料欄位                                                                                         | 已改     |
| D7   | 還沒提交的作業               | 徽章寫「待審」                                                                                       | 寫「草稿」或「待處理」                                 | 照規格 04-01：提交之後才有審核單位                                                                                           | 已改     |
| D8   | 篩選後沒有                   | 「尚無標記結果」                                                                                     | 另一種空狀態                                           | 照規格 §載入中、空的與載入失敗                                                                                               | 已改     |
| D9   | 審核員看未指派               | 選單與按鈕停用，沒有說明                                                                             | 停用，加「只有專案負責人能操作」；選單換成 `—`         | 自訂：停用要說明原因；審核員不需要名單                                                                                       | 已改     |
| D10  | 審核員在成員進度表           | 有數字與「查看細項」                                                                                 | 每一格 `—`，沒有按鈕                                   | 自訂，題目 3；#1229 接上後恢復數字                                                                                           | 已改     |
| D11  | 已停用、已移除的標記員       | 照原本的樣子列著，看不出來                                                                           | 有提交過的才列，加徽章                                 | 自訂，題目 4                                                                                                                 | 已改     |
| D12  | 展開列的寬度                 | 和整張表一樣寬，窄螢幕要捲動才看得到狀態（讀程式）                                                   | 等於看得見的寬度                                       | 照規格 §標記結果 第 30、31 條、S310                                                                                          | 已改     |
| D13  | 還沒開始的正式標記           | 「未開始」，下面照樣有進度條與一排數字                                                               | 「未開始」與空狀態，沒有數字                           | 自訂，本份決定                                                                                                               | 已改     |
| D14  | 退回草稿或從沒發布過         | 仍有回合切換與摘要                                                                                   | 只有空狀態                                             | 自訂，本份決定                                                                                                               | 已改     |
| D15  | 「無法判定」的答案           | 沒有這種資料                                                                                         | 寫「無法判定」，統計「×N」                             | 自訂，本份決定                                                                                                               | 已改     |
| D16  | `ar_annotator` 有一個不認得  | 整個值作廢                                                                                           | 只拿掉那一個                                           | 自訂，本份決定                                                                                                               | 已改     |
| D17  | 打開的細項、未指派清單的頁碼 | 不在網址                                                                                             | 在網址                                                 | 照規格 §網址與畫面狀態同步 第 1 條                                                                                           | 已改     |
| D18  | 標記員多選                   | 勾一個就套用                                                                                         | 關閉選單才套用                                         | 自訂：改網址會重新掛載頁面，逐個套用會把選單關掉                                                                             | 不做     |
| D19  | 展開的列                     | 改篩選後仍展開                                                                                       | 改篩選或換頁後收合                                     | 自訂，同上                                                                                                                   | 不做     |
| D20  | 成功的通知                   | 「成員設定已更新」                                                                                   | 說出做了什麼（N9）                                     | 自訂：這兩個動作改的不是成員設定                                                                                             | 已改     |
| D21  | 審核四項的單位               | 好幾種輸出類型時才寫                                                                                 | 一律寫                                                 | 照規格 §標記進度 第 24 條                                                                                                    | 已改     |
| D22  | 評分超出範圍                 | 只有顏色                                                                                             | 加箭頭與給讀螢幕的字                                   | 自訂，F9：狀態不只靠顏色                                                                                                     | 已改     |
| D23  | 排除視窗                     | 沒有寫是哪一筆                                                                                       | 多一行階段與樣本                                       | 自訂：不能撤回，要看得出按的是哪一筆                                                                                         | 已改     |
| D24  | 完成時間                     | 只有日期                                                                                             | 日期與時間                                             | 自訂：和同一張表的送出時間同一種寫法                                                                                         | 已改     |
| D25  | 回合很多時                   | 一列到底（讀程式）                                                                                   | 換行                                                   | 照規格 §不同螢幕寬度的呈現 第 2 條                                                                                           | 已改     |
| D26  | 例外池、匯出記錄表           | 都有                                                                                                 | 現在不出現                                             | 不必改原型：#1259、#1260 會補上                                                                                              | 不做     |
| D27  | 輸出類型的鍵                 | `single_dim`、`multi_dim`                                                                            | `single_dimension`、`multi_dimension`                  | 後端目錄的名稱；畫面看不到                                                                                                   | 不做     |
| D28  | 百分比                       | 整數（68%），差一筆也可能寫 100%                                                                     | 小數一位，沒有全部提交時最多 99.9%                     | 照 `design/system/brand.md` §標點與格式（維護者 2026-11-18）；上限是 `clarification.md` R9                                   | 已改     |
| D29  | 個數的千分位                 | 沒有                                                                                                 | 逗號                                                   | 照 `design/system/brand.md` §標點與格式（維護者 2026-11-18）                                                                 | 已改     |

## 元件與 design token

圖示一律 Lucide：`ChevronRight`（展開，展開時轉 90 度）、`ChevronsUpDown`、`X`、`ArrowUp`、`ArrowDown`、`FileText`。

| 用途                                                                                   | token                                                                                          |
| :------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| 卡片標題                                                                               | 既有的 `heading-card`（`--font-serif-display`、`--text-body`）                                 |
| 選中的回合、標記值、正式標記的徽章                                                     | `--color-primary-soft-bg` 底、`--color-primary-strong` 字；後兩者框 `--color-info-border`      |
| 通過／未通過                                                                           | `--color-success`、`--color-error` 兩組                                                        |
| 計算中、計算失敗、無法判定、未開始、草稿、待處理、待審、試標、資料不足、已停用、已移除 | `--color-slate-50` 底、`--color-border` 框、`--color-ink-muted` 字。計算失敗不用紅色，同 #1147 |
| 已送出                                                                                 | `--color-success` 組                                                                           |
| 爭議中／已定稿（之後才會出現）                                                         | `--color-error` 組／`--color-primary-soft-bg`、`--color-primary-border`                        |
| 評分：範圍內／高於／低於                                                               | `--color-success`／`--color-error`／`--color-info` 三組                                        |
| 細項的標籤 chip                                                                        | `--color-accent`、`--color-accent-bg`、`--color-accent-border`                                 |
| 等寬字                                                                                 | `--font-mono`                                                                                  |
| 多選選單                                                                               | `--z-dropdown`、`--shadow-lg`                                                                  |

- 徽章用 `rounded-(--radius-sm)`、`font-semibold`（同任務列表的徽章形狀）；角色徽章維持全圓角
- `DataTable` 的格線畫在格子上而不是列上，寫法同 `trial-round-table.tsx`；內距 12px 14px
- 進度條沿用 `UI/progress.tsx`，底與填色由使用處換成上表的 token；每一條都有名稱（「R2 的送出進度」「{姓名} 的送出進度」）

## 響應式與 a11y

- 375、768、1440 都做得到：切回合、重新指派、排除、看細項、篩選、展開。整頁不左右滑動，表格在自己的框內捲動，那個框可以用鍵盤聚焦與捲動
- 768 以下：六個數字兩欄、篩選一欄、展開列上下排
- 換回合、換頁、改篩選之後，結果區以 `aria-live="polite"` 說出總筆數；骨架有 `aria-busy`
- 展開鈕可按的範圍至少 24×24px
- 狀態一律有字，不只靠顏色。尊重「減少動態效果」：展開的箭頭與捲到細項都不做動畫
- 英文比較長：回合切換與四項審核允許換行；欄名不折行

## 待決問題

沒有未決的題目。D1–D27、N1–N20 與四處樣式差異都已決定（[紀錄](https://github.com/label-suite/label-suite/issues/1258#issuecomment-7962044822)），維護者可覆核。對齊契約時改了 N10（同一個人開兩個視窗也會遇到，不能說「被別人」），補了 N21–N23；規劃檢查之後補了 N24、N25。Q1 等維護者確認，見 §自己還沒提交的那一筆。

其他限制，不必裁定：兩個人同名時分不出來（不顯示 Email）；#1229 之前審核狀態一律是「待審」；#771 之前依速度排序沒有作用。
