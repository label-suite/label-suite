# Design

## Context

動機見 [proposal.md](./proposal.md)，行為見 `specs/`。後端做法在 [system-design.md](./system-design.md)（下稱 sd），畫面在 [ui-design.md](./ui-design.md)（下稱 ui），欄位在 [api-contract.md](./api-contract.md)；這裡只記決策與理由。

限制有三個：

- 概覽的條件和發布的結果必須一致（`task-overview`「概覽給出現在可以走的發布與條件」）。
- 發布被擋下的通知和卡片共用缺口的文字，但通知不能變（clarification Q3）。
- 「標記進度」由 #1258 開放，本單不能依賴它。

## Goals / Non-Goals

**Goals:** 「能審核的人」與「哪些分頁已開放」各只有一處判斷；#1258 開放分頁時不必改卡片。

**Non-Goals:** 不改設定分頁的人數、停用或移除成員的試算、發布被擋下的通知；不做自動排進名冊。

## Decisions

### D1. 「能審核的人」放在一個 service 函式，概覽與發布共用

新增 `service/ready_roster.py` 的 `ready_reviewers`，由 `PublicationFactsReader` 算出三個數（sd §能審核的人：只在一個地方判斷）。

- 考慮過把帳號條件加進 repository 的 `counts`：設定分頁也用它，人數會跟著變；而且 `task` 只能經 `member_directory` 讀帳號。
- 考慮過只改概覽：概覽說不行、發布卻成功。

### D2. 沒勾選的人數是事實，不是條件

`unselectedReviewerCount` 和 `arbiterMissing` 放在同一層（api-contract §getTaskOverview）。做成條件的話，發布會多一種拒絕，按鈕也會被誤停用。後端也不給連結或文字：位址與文字屬於畫面。

### D3. 條件列只記去哪裡，由任務詳情決定位址與切換

`ConditionItem` 多一個可省略的 `link`：連結名稱與目的地（`basic`、`sampling`、`review`、`members`、`progress`）。`TaskDetailView` 把目的地換成分頁與區塊，給 `OverviewTab` 兩個函式：算位址、前往。現有的 `openMembers` 改用同一個前往（sd §前端、ui §元件樹）。

條件列自己組網址的話，切分頁的規則會有兩份。

### D4. 分頁與區塊一次寫好

`selectTab` 與 `tabHref` 多一個可省略的區塊參數，沿用 `use-settings-section.ts` 的 `withSection`（改成匯出），所以基本資料不寫 `section`。先切分頁再選區塊也到得了，但中間會先畫出基本資料，兩次寫入也可能互相蓋掉。

焦點沿用 `requestTabFocus`，等的是帶區塊的同一個位址；在離開確認通過之後才要求（ui §鍵盤與螢幕閱讀器）。

### D5. 「哪些分頁已開放」只記在 `visible-tabs.ts`

`visible-tabs.ts` 記還沒開放的分頁。`TaskDetailView` 的「這個分頁尚未開放」與概覽都問它，概覽再把結果以參數傳給 `completionConditions`，所以測試兩種都驗得到（sd §前端、ui §12 列）。

考慮過由後端給或看任務狀態：分頁有沒有做好是前端的事，和任務無關。

### D6. 新的說明寫在卡片那一層，`reviewerGap` 不改

`next-step-conditions.ts` 在 `reviewers` 沒滿足而且 `unselectedReviewerCount` 大於 0 時換成說明 A 或 B（ui §12 列）。`reviewerGap` 和通知共用，改它會連通知一起變。

說明 B 的前半句沿用現有的「還差幾位」，後半句另存一個字串，兩句以目前語言的標點接起來。

### D7. 判斷「要不要另開」的函式只留一份

`task-detail-tabs.tsx` 的 `opensElsewhere` 移到 `visible-tabs.ts`，連結與分頁列共用（ui §鍵盤與螢幕閱讀器）。

### D8. 型別重新產生時，同一個 commit 補上假資料

新欄位必有，前端假資料缺它就過不了型別檢查。後端第一個 task 重新產生型別時，一併在 `overview-fixtures.test-helper.ts` 補 `unselectedReviewerCount: 0`。之後前後端可以同時做，每個 commit 都能 build。

## Risks / Trade-offs

- [#1327 完成前，照說明 B 重新加入的人還不會排進名冊] → clarification Q2 接受；這段期間可以退回草稿重新勾選。`acceptance.md` 寫明，S420 由 #1327 驗。
- [現在只靠帳號已停用的審核員就能發布的任務，之後會被擋] → 規格要的行為（Q114）；草稿的卡片會說怎麼處理。
- [有審核員時多一句查詢] → 每 100 位一句，不隨資料筆數增加；句數測試守著（sd §句數與效能）。
- [讀完名冊之後帳號才被停用] → 這次照算，下次讀就不算（sd §交易與失敗）。
- [#1258 開放分頁卻忘了拿掉清單裡那一項] → 清單決定畫不畫「尚未開放」，漏改時分頁內容本身就不會出現。
- [#1338 也改發布的句數測試] → `FIXED` 兩張單各加 1，合併後是 `[23, 23, 21]`。後合併的那一張要重跑，不能只選一邊。
- [#1396 改上一頁的處理] → 本單只走一般的導覽；它合併後要再跑一次 S467。

## Migration Plan

沒有資料表或資料的 migration。先上後端再上前端：舊前端不讀新欄位，照樣可用；新前端遇到舊後端時欄位不存在，只是不顯示新說明。回滾只要還原程式，沒有要復原的資料。
