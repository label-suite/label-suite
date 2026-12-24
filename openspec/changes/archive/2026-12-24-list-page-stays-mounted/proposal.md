# Proposal

## Why

在任務列表、使用者管理、任務詳情與標記清單，搜尋、篩選、換頁或切分頁一改網址，整頁就被重建：打字的人停 0.3 秒就失去焦點與後面的字，畫面跳到最上面，讀螢幕的人每次都聽到「載入中」。規格沒有要求重建；規格 03-01 §空狀態與載入失敗 第 8 條還明寫改條件或換頁時保留目前的列。

## What Changes

沒有新的控制項、文字與配色，沒有破壞性變更。

- **頁面留著**：同一個頁籤、同一頁、同一個任務，只換搜尋、篩選、頁碼或分頁時，頁面不重建。焦點、打到一半的字、捲動位置與開著的對話都還在，舊的列標示忙碌，新的結果回來才換掉；原來沒有列時換成載入中，不先說「尚無任務」或「找不到」
- **該重新開的照舊**：換成另一個任務、切到另一個頁籤、篩到另一個已開頁籤的條件，都是重新開的頁面；沒寄出的邀請 Email 與開著的對話不會帶過去
- **搜尋框**：任務列表與使用者管理共用一份邏輯，寫進網址之後又打的字不會被蓋掉
- **焦點**：換到第一頁或最後一頁而按鈕停用時，焦點到目前頁碼；清除篩選後，焦點到表格框
- **靠重建才發生的事改成自己做**：權限重查與無權限的記號只對當時的條件有效、頁碼超過時打字仍等 0.3 秒、切設定區塊的播報、審核員被導回的通知、按上一頁時收掉還沒回答的離開確認、找不到之後重新讀取、換頁時放棄停用或移除的影響檢查。逐項見 [system-design.md](./system-design.md) §各頁靠重建才發生的事

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `workspace-tabs`：「只換內容時頁面留著」從標記工作區擴大到以完整檢視狀態判斷的頁面；新增一條，寫明換了任務、換了頁籤、從側欄來或停在攔阻畫面時重新開；「內容換了就取消還沒回答的關閉」補任務詳情的 Scenario
- `task-list`：補上搜尋、篩選、換頁與清除篩選時，搜尋框的字與焦點怎麼處理。保留目前的列本來就有條文，不重寫
- `user-management`：同上，另補換條件與換頁時保留目前的列
- `annotation-list`：「載入中、失敗與兩種空的分得出來」寫明換頁或換條件時原來有列就留著，原來是空的或失敗就換成載入中
- `task-detail`：新增一條，同一個任務改網址時留著什麼（邀請 Email、分頁的焦點），以及找不到之後重新讀取、換頁時放棄影響檢查、再次被導回時再通知

`frontend-routing`、`page-url-params`、`task-settings`、`task-members` 的條文不變，只當回歸驗證。

## Impact

- **前端外殼**：`frontend/src/app/workspace-tabs/`、`frontend/src/app/router.tsx`、`frontend/src/features/app-shell/`
- **頁面**：`frontend/src/features/task-management/`、`frontend/src/features/admin/user-management/`、`frontend/src/pages/task-management-task-detail/`；標記清單改路由宣告與 `use-annotation-list.ts`
- **共用**：新檔 `frontend/src/lib/use-keyword-box.ts` 與 `use-keeps-old-rows.ts`、`frontend/src/components/ui/pagination.tsx`、`frontend/src/lib/list-focus.ts` 的檔頭說明
- **測試**：新的外殼與頁面測試、`e2e/app-shell/list-page-stays.spec.ts`；CI 只跑 Chromium，WebKit 由驗收跑一次同一個旅程
- **常駐文件**：`docs/diagrams/architecture/frontend-routes.mdx`
- **API、資料表、權限、套件**：都不動
- **別的單**：#1338 改同一條 `annotation-list` 的 Requirement，也需要搜尋框，由它沿用本單的 `use-keyword-box.ts` 並以本單的條文重寫 delta；任務列表與使用者管理的讀取檔 #1385 也在改，那兩處等它合併之後才做；不碰 #778 的目錄
- **不在這次**：連到另一個任務的連結會改寫目前的頁籤（待決問題 5）；讓螢幕報讀說出結果筆數（Q7）；`docs/specs/`、`design/prototype/`、`design/system/tokens/`

## 引用的需求來源

- 規格 07-02 §開啟頁籤與去重 第 1、4 條與同一性規則表、§切換頁籤與狀態還原 第 2、7 條、07-02-S25、07-02-S84
- 規格 03-01 §業務流程「篩到要處理的那一筆」、§空狀態與載入失敗 第 7、8 條、§誰看得到哪些任務 第 11 條、Q30、03-01-S14、03-01-S73
- 規格 06-01 §帳號列表 第 1–7 條
- 規格 04-01 §空的與找不到 第 1、2 條、04-01-S29、04-01-S30；§分頁 第 63 條（分頁列與 03-01 一致）
- 規格 03-03 §六個分頁 第 3 條、03-03-S10、03-03-S80
- [issue #1395](https://github.com/label-suite/label-suite/issues/1395)
- 待決問題：[system-analysis.md](./system-analysis.md) §待決問題 第 1–6 題；決議見 [clarification.md](./clarification.md) Q1–Q9、P1–P7
