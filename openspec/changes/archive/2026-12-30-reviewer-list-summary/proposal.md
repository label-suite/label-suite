# Proposal

## Why

審核員看得到自己的列了（#1478），卻不知道整個任務審到哪裡、還有哪幾筆沒有人送出；「快速審核」固定說沒有待處理的審核，和下面的待審列說法相反，所以 #1478 現在不能發版。#1229 做好送出審核之後，單位的狀態真的會變，這兩件事才有得做。

## What Changes

- 任務資訊卡寫出審核員的摘要：任務覆蓋、待審、爭議中、IAA 與清單筆數；進度條是審核覆蓋率；徽章要全部定稿而且全部送出才寫「已完成」
- 摘要下面說明還有幾筆沒有任何人送出，一次列 20 個入口，按「顯示更多」再列 20 個
- 「快速審核」開下一個他能處理的單位；沒有時留在清單，分「沒有待處理的」與「先送出自己的標記」兩種說明
- 單位的個數、覆蓋率、「可處理」與摘要的句子各只有一份，工作區、清單與之後的儀表板共用
- 單位的個數扣掉被排除的名額，和清單的列一致；現在還沒有會排除已送出名額的動作，數字不變
- 拿掉 `CHANGELOG.md` 的「Do not release before #1479 is in」
- 輪次、回合和數字由同一個回應說；清單與入口是另一次執行的時候重讀，不混在同一張卡下
- 有已送出的標記缺了審核單位時，摘要失敗，不寫少算的數
- 沒有破壞性變更：既有的端點只有 `listReviewUnits` 多一個欄位

不做：儀表板的畫面與挑任務的審核員卡片上的摘要（#736；這一版先拿掉那張卡上空的進度條）；爭議中的單位算可處理（#1350）。

## Capabilities

### New Capabilities

- `review-task-summary`: 審核員在任務層級看到什麼數字、怎麼算、怎麼寫，哪幾筆還沒有人送出，以及快速審核開哪一個單位

### Modified Capabilities

- `annotation-list`: 拿掉「審核員的任務資訊卡在摘要上線前沒有數字」；「快速入口沒有目標時說明原因」裡快速審核改成真的推導
- `review-unit-state`: 單位的個數扣掉被排除的名額

## Impact

- 後端：`backend/app/modules/task/` 新增一組 router、schema、兩個 service、一個 repository 與一個純函式；修改 `review_units.py`、`review_progress.py`、`review_list.py`、`annotation_tasks.py`；`review_submission.py`（#1229）的一段搬出來共用。沒有 migration
- 前端：`frontend/src/features/annotation/annotation-list/`；共用層新增 `frontend/src/lib/review-summary.ts`、修改 `frontend/src/lib/annotation-address.ts`，`components/` 不改
- API：新增 `getReviewSummary`、`listUnsubmittedItems`、`getNextReviewUnit`；`listReviewUnits` 的一頁多 `runId`
- 依賴：#1478 與 #1229 要先合併

## 引用的需求來源

- 規格 04-01 §沒有人提交的樣本、§審核員的任務摘要、§每個數字都要寫出計數主體與分母（第 48–54 條）、§沒有可處理的審核單位、§自己還沒送出標記的那幾筆（第 92、93 條）、§任務資訊卡；§已確認決議 Q13、Q20、Q26、Q27、Q46、Q48、Q58、Q61、Q62
- 規格 02-01 §審核員任務列的摘要數字從哪裡來、§審核員看到的兩個區塊與「快速審核」；規格 03-03 §每一種輸出類型的 IAA 怎麼寫；規格 04-02 §定稿卡上的剩餘可處理量
- PRD §權限矩陣；`AGENTS.md` Hard Rule 5、6
- 已定案的問題：`clarification.md` Q1 到 Q6、W1 到 W4
