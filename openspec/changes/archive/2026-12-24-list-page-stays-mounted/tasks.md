# Tasks

依據：行為看 `specs/`，做法看 [system-design.md](system-design.md)（sd）與 [design.md](design.md)（D）。縮寫：`APP/` 是 `frontend/src/app/`，`TABS/` 是 `frontend/src/features/app-shell/workspace-tabs/`，`TL/` 是 `frontend/src/features/task-management/task-list/`，`TD/` 是 `frontend/src/features/task-management/task-detail/`，`UM/` 是 `frontend/src/features/admin/user-management/`，`AL/` 是 `frontend/src/features/annotation/annotation-list/`。

## 共同約定

- 一位前端開發者，照順序做；第 1 到 8 組現在就能開始，**第 9 組等 #1385 合併**
- 每一組結束時「前端檢查」全綠才提交：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- 先寫測試並看到它失敗。頁面測試在第 2 組之後會直接通過的，暫時讓 `pageStays` 回 `false` 看它失敗，再改回來，不提交
- 「測試」後面引號裡是測試標題的開頭；每個行為由那一則證明
- 打字的測試用 `userEvent.setup({ delay })` 或 `pressSequentially` 加間隔，不用一次填入。**至少有一處兩個字母之間停超過 0.3 秒，等網址變了才打下一個字**；等速打字會一直重新計時，沒修也會過
- 每個檔案最多 300 行（`max-lines`，不算空行與註解）；放不下就拆，不加例外

### 不能碰的檔案

| 單    | 不碰                                                                                                                                                                                                                                                                                                                                                                                                                |
| :---- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #778  | `frontend/src/features/annotation/annotation-workspace/`、`frontend/src/components/answer-controls/`、`frontend/src/features/task-management/task-new/`、`TD/members/member-list-panel.test.tsx`、`TL/task-delete.test.tsx`                                                                                                                                                                                         |
| #1385 | `frontend/src/api/`、`frontend/src/features/auth/`、`APP/` 的 `profile-page.test.tsx`、`session-ended.test.tsx`、`task-detail-page.test.tsx`、`task-detail-page.members.test.tsx`；`TL/task-list-states.test.tsx`、`UM/user-list.test.tsx`、`TD/members/use-member-list.ts`、`TD/overview/use-task-overview.ts`。`TL/use-task-list.ts`、`TL/task-list-area.ts` 與 `UM/use-user-list.ts` 等它合併之後才改（第 9 組） |

sd §測試 寫在這些測試檔的案例改放新檔：`TL/task-list-conditions.test.tsx`、`UM/user-list-conditions.test.tsx`、`TD/members/member-list-paging.test.tsx`。

### 刻意要改的舊測試

它們證明的是「頁面會重建」，其他舊測試的斷言都不改；有別的測試要改才會過時，停下回報。

| 檔案                                        | 測試                                                                          | 組  |
| :------------------------------------------ | :---------------------------------------------------------------------------- | :-- |
| `APP/app-shell-layout.tabs.test.tsx`        | still closes after a same-path POP redrew the page with its confirmation open | 2   |
| `APP/router.test.tsx`                       | declares the annotation list's sidebar item and workspace tab                 | 2   |
| `AL/annotation-list-card.test.tsx`          | keeps focus on the current page's button…through each unmount                 | 6   |
| `TD/settings/use-task-settings.test.tsx`    | reads again on mount after a tab switch, but not after a section switch       | 7   |
| `TD/settings/settings-section-nav.test.tsx` | 切換區塊會播報                                                                | 7   |
| `TD/task-detail-tabs.test.tsx`              | keeps focus on the tab switched to when the shell draws the page anew         | 7   |

## 1. 規則（純函式）

檔案：`TABS/reconcile-location.ts`、`frontend/src/features/app-shell/index.ts`、新檔 `TABS/page-stays.test.ts`。

- [x] 1.1 `TABS/reconcile-location.ts` 加 `pageStays` 並由 `index.ts` 匯出，介面與規則照 sd §分層與類別、§一條規則。測試 `TABS/page-stays.test.ts`：規則表一列一案，另加「關掉 A 換到同路徑的 B、網址還是 A 的」「頁籤層正要導頁」「沒有 `taskIdParam` 只看路徑」「標記工作區照舊由具名參數決定」。既有的 `TABS/reconcile-location.test.ts` 不改 [@frontend-developer]

## 2. 外殼，用假頁面證明

檔案：`APP/workspace-tabs/use-workspace-tabs.ts`、`APP/router.tsx`、`APP/router.test.tsx`、`APP/app-shell-layout.tabs.test.tsx`、新檔 `APP/app-shell-layout.page-stays.test.tsx`。`APP/app-shell-layout.tsx` 不改。

- [x] 2.1 `use-workspace-tabs.ts` 的 `showPage` 改問 `pageStays`，`useReconcile` 多回傳 `pageTabId`（sd §`pageTabId`）。測試 `APP/app-shell-layout.page-stays.test.tsx`，假頁面記掛載次數與每次畫出時的「頁籤加網址」：
  - 「打字時頁面留著」「同一個任務按上一頁」：同一個元素，字與焦點還在，掛載一次
  - 「同一個頁籤換成另一個任務」「搜尋到一半切到另一個列表頁籤」「帶著條件時從側欄點同一頁」「打字打到已開著的條件」「停在無權限的頁籤改變網址」與關閉、重開、達上限：重新掛載，之前的字不在
  - 「側欄的目標就是現在的網址」：掛載次數不變
  - 「在列表按上一頁離開又被導回」：被導回的頁面一次都沒有畫出
  - 「never draws a page under another tab's address」：上面每一案的紀錄都檢查 [@frontend-developer]
- [x] 2.2 `router.tsx` 的標記清單宣告加 `taskIdParam: { query: "task_id" }`，`router.test.tsx` 那一則跟著改；`app-shell-layout.tabs.test.tsx` 那一則改成斷言關閉作廢、之後的回答不關頁籤、再按一次會重問。開工前先看 `git diff origin/main...origin/fix/session-expired --name-only` 仍沒有這個測試檔（D7）；有的話停下回報。驗證：`cd frontend && pnpm exec vitest run src/app src/features/app-shell` 全綠 [@frontend-developer]

## 3. 兩個共用的 hook

檔案：新檔 `frontend/src/lib/use-keyword-box.ts`、`frontend/src/lib/use-keyword-box.test.ts`、`frontend/src/lib/use-keeps-old-rows.ts`、`frontend/src/lib/use-keeps-old-rows.test.ts`。

- [x] 3.1 `useKeywordBox`，介面與記號的三條規則照 sd §搜尋框；0.3 秒的常數放這裡。測試各一則：寫出去之後又打的字不被蓋掉；結尾空白留著；外來的改變會取代；回到剛寫過的字仍會顯示，中間只換過篩選或頁碼也一樣；要寫的字和網址相同時不留記號；清除後立刻打的字留著；有上限與沒有上限；組字中不改值 [@frontend-developer]
- [x] 3.2 `useKeepsOldRows`，介面與規則照 sd §換條件時的載入中；6.2、9.2、9.3 都用它。測試：上一份有列時留著；上一份是空的不留；上一次讀取失敗時不拿更早的列來墊；失敗之後真的答案回來，下一次換條件又能留著；不是暫代的答案一律留 [@frontend-developer]

## 4. 任務列表

檔案：`TL/use-task-list-params.ts`、`TL/use-task-list-params.test.tsx`、`TL/task-list-view.tsx`、`frontend/src/components/ui/pagination.tsx`、`frontend/src/components/ui/pagination.test.tsx`、新檔 `TL/task-list-conditions.test.tsx`、`APP/list-pages-stay.test.tsx`。

- [x] 4.1 `use-task-list-params.ts` 換成 `useKeywordBox`（上限 200），刪掉自己那一份；篩選、換頁、每頁筆數、清除前呼叫 `noteWrite`，`correctOverflow` 不呼叫。測試：`use-task-list-params.test.tsx` 加「停頓之後接著打不掉字」；舊的案例照過 [@frontend-developer]
- [x] 4.2 共用的 `pagination.tsx`：按下的上一頁或下一頁在換頁後停用時，焦點給 `aria-current="page"`。測試 `pagination.test.tsx`：到底、到頂各一則；沒停用時留在原來那顆；焦點不在那顆時不搶 [@frontend-developer]
- [x] 4.3 `task-list-view.tsx` 清除篩選後焦點到表格框，工具列與空結果兩顆都是。測試 `task-list-conditions.test.tsx`「清除篩選後的焦點」 [@frontend-developer]
- [x] 4.4 真的外殼走一次：新檔 `APP/list-pages-stay.test.tsx`，任務列表打含空白的字，中途照共同約定停下來等網址變了再接著打，輸入框是同一個元素、字完整、沒有「載入中」、舊的列標示忙碌；回應很慢時只畫最後一組條件的結果；「用鍵盤換到最後一頁」 [@frontend-developer]

## 5. 使用者管理

檔案：`UM/use-user-list-params.ts`、`UM/use-user-list-params.test.tsx`、`UM/user-management-view.tsx`、新檔 `UM/use-clear-focus.ts`、`UM/user-list-conditions.test.tsx`；`APP/list-pages-stay.test.tsx`。

- [x] 5.1 `use-user-list-params.ts` 換成 `useKeywordBox`（不傳上限）；`SEARCH_DELAY_MS` 仍從這裡轉出，`UM/user-list.test.tsx` 才不必改。篩選、換頁、每頁筆數、清除都呼叫 `noteWrite`；**頁碼修正走同一個換頁、會帶輸入框的字，也要呼叫**（D4）。測試 `use-user-list-params.test.tsx`：「停頓之後接著打不掉字」；「a page correction that carries the box's text keeps what is typed after it」 [@frontend-developer]
- [x] 5.2 `user-management-view.tsx`：條件一換就 `reset()` 並再讀；`use-clear-focus.ts` 在列回來後把焦點給表格框，期間焦點到別處就不搶。測試 `user-list-conditions.test.tsx`：「重查失敗後換條件」「清除篩選後的焦點」（含不搶焦點） [@frontend-developer]
- [x] 5.3 `list-pages-stay.test.tsx` 加使用者管理：打字、保留舊的列、鍵盤換到最後一頁，打法與斷言同 4.4 [@frontend-developer]

## 6. 標記清單

檔案：`AL/use-annotation-list.ts`、`AL/use-annotation-list.test.tsx`、`AL/annotation-list-card.test.tsx`、`APP/list-pages-stay.test.tsx`。

- [x] 6.1 `list-pages-stay.test.tsx` 加標記清單：「換頁時保留目前的列」（資訊卡沒有重讀，焦點在目前頁碼）、「換任務時顯示載入中」（從挑任務點 A，焦點在 A 的名稱）。`annotation-list-card.test.tsx` 那一則改成假外殼不拿下頁面，落點不變 [@frontend-developer]
- [x] 6.2 `use-annotation-list.ts` 的 `areaOf` 用 `useKeepsOldRows`（3.2）：不能留時是載入中，只有真的回來的答案才能說空的；有列照舊保留並標示忙碌。測試 `use-annotation-list.test.tsx`「原來是空的時換條件顯示載入中」 [@frontend-developer]

## 7. 任務詳情

檔案：`TD/use-task-detail-params.ts`、`TD/task-detail-tabs.tsx`、`TD/visible-tabs.ts`（後兩個只改註解）、`TD/settings/` 的 `settings-section-nav.tsx`、`settings-tab.tsx`、`use-task-settings.ts`、`settings-focus.ts`（只改註解）、`TD/members/member-list-panel.tsx`、`frontend/src/pages/task-management-task-detail/` 的 `use-task-detail-unsaved.ts`、`use-task-detail-tab-marks.ts`，與下列測試檔。

- [x] 7.1 設定：播報改成 `current` 一變就取；拿掉 `markSectionSwitch`。測試 `TD/settings/settings-tab.test.tsx`：「不重新掛載也播報」（連切兩次各一次）、「切區塊不重讀設定」（離開再回來重讀一次）；改表上的三則舊測試（`use-task-settings`、`settings-section-nav`、`task-detail-tabs`） [@frontend-developer]
- [x] 7.2 離開確認：網址一變就以「繼續編輯」收掉。測試 `use-task-detail-unsaved.test.ts`「任務詳情的離開確認開著時按上一頁」：確認不見、編輯還在、那次關閉作廢 [@frontend-developer]
- [x] 7.3 `use-task-detail-params.ts`：網址整理好就清掉 `notifiedFor`。測試 `TD/use-task-detail-params.test.tsx`「再次到達成員管理時再通知」 [@frontend-developer]
- [x] 7.4 `use-task-detail-tab-marks.ts`：找不到也 `reportBlocked(true)`。測試 `APP/list-pages-stay.test.tsx`「找不到之後按上一頁重新讀取」 [@frontend-developer]
- [x] 7.5 `member-list-panel.tsx`：頁碼或每頁筆數一變就放棄進行中的試算並清掉載入中；被拒絕的通知與失去權限照舊，已開的對話不關。測試新檔 `TD/members/member-list-paging.test.tsx`「換頁時放棄影響試算」：晚到的結果不開對話、不動新一頁的試算，新一頁的照常 [@frontend-developer]
- [x] 7.6 `list-pages-stay.test.tsx` 加任務詳情：「成員清單換頁不掉邀請 Email」「切分頁後焦點在分頁上」「同一個頁籤換成另一個任務」。`APP/task-detail-page.tabs.test.tsx`（換頁籤不帶走 Email、對話與設定）不改就要過 [@frontend-developer]

## 8. 像人一樣打字的旅程

檔案：新檔 `e2e/app-shell/list-page-stays.spec.ts`；需要的步驟沿用 `e2e/shared/`，不改 #778 與 #1385 在改的 `accounts.ts`、`annotation-workspace-page.ts`、`task_db.py`。

- [x] 8.1 旅程：任務列表往下捲，用 `pressSequentially` 加間隔打含空白的字，中途停超過 0.3 秒、等網址變了再接著打，字完整、焦點在、`scrollY` 不變、沒出現「載入中」（用觀察器從頭記到尾，不只看最後）；套用後立刻接著打；用鍵盤換到最後一頁；按上一頁被導回；結尾空白。使用者管理打字一次；任務詳情換成員頁、Email 還在。檔案不得依賴 Chromium 專有功能，驗收要用同一個檔跑 WebKit。先暫時讓 `pageStays` 回 `false`，看到打字、捲動與 Email 的旅程失敗，再改回來，不提交；失敗的訊息寫進回報。驗證：`pnpm --filter e2e exec playwright test app-shell/list-page-stays.spec.ts` [@frontend-developer]

## 9. 等 #1385 合併之後

檔案：`TL/use-task-list.ts`、`TL/task-list-area.ts`、`UM/use-user-list.ts`、`TL/task-list-conditions.test.tsx`、`UM/user-list-conditions.test.tsx`、`frontend/src/lib/list-focus.ts`（只改檔頭註解）、`docs/diagrams/architecture/frontend-routes.mdx`。

- [x] 9.1 併入 #1385 的分支（它還沒合併，審查已完成；內含當時的 `main`）。確認 `git merge-base --is-ancestor 11ae5b142 HEAD`；衝突兩邊都留，「前端檢查」全綠再往下 [@frontend-developer]
- [x] 9.2 `use-task-list.ts`：重查結果只對那一組條件有效並 `reset()`；`startedBlocked` 在條件改變時改看頁籤當下的標示，換語言不算。測試 `task-list-conditions.test.tsx`：「重查失敗後換條件」「重查仍可看之後換回原來的條件」「切回之後讀取失敗再改篩選」，以及仍被拒絕時照樣顯示無權限。`task-list-area.ts` 用 `useKeepsOldRows`（3.2）：不能留時畫骨架，只有真的回來的答案才能說空的；測試同檔「清除篩選時不先說尚無任務」（回應延遲，用觀察器確認從頭到尾沒出現）「沒有結果之後換關鍵字」「載入失敗之後換條件」 [@frontend-developer]
- [x] 9.3 `use-user-list.ts`：只有真的回來的答案才導回第一頁或說「找不到」；用 `useKeepsOldRows`（3.2），不能留時畫骨架。測試 `user-list-conditions.test.tsx`「頁次超過時打字仍等停頓」「沒有結果之後換條件」「載入失敗之後換條件」；5.2 的「清除篩選後的焦點」在骨架期間按鈕不見之後仍要過 [@frontend-developer]
- [x] 9.4 `lib/list-focus.ts` 檔頭說頁面會拿下再放回的兩句改成現況，程式不改 [@frontend-developer]
- [x] 9.5 `frontend-routes.mdx`：§頁面與功能元件、§目錄 照 sd §常駐文件異動 改，§路由 對照程式，§決策紀錄 那一列由「規劃」改成已落地；#1385 與 #778 加的列都留。驗證：`pnpm check:specs`；文件站的建置由 CI 跑（在 worktree 裡建會污染共用的快取） [@frontend-developer]
- [x] 9.6 完整檢查：「前端檢查」、`pnpm format:check`、`pnpm check:specs`、`pnpm exec openspec validate list-page-stays-mounted --strict`、`pnpm --filter e2e exec playwright test app-shell task-management annotation admin`；`git diff --name-only origin/main...HEAD` 沒有上表的檔案。回報通過與略過的數目；CI 要跑過這四個資料夾的旅程 [@frontend-developer] （由 PR 1397 在 `d3fb983f8` 的 CI 證明；歸檔後的 head 由主 session 在合併前再看一次）

## 交給驗收

- WebKit 用倉庫外的暫時設定跑 8.1 的同一個檔，指令與結果寫進 `acceptance.md`（Q9）
- 輸入法在 Chromium 與 WebKit 手動試：組字不中斷、字不重複
- 記進「觀察」：打字打到已開頁籤的條件會切過去、還沒寫進網址的字不見（Q8）；成員清單換頁讀取失敗時 Email 不見（P7）；搜尋後螢幕報讀不說筆數（Q7）
- 「原來是失敗就換成載入中」在標記清單要有篩選的控制項才走得到：本單由 3.2 的單元測試證明，頁面上由 #1338 驗
- 模組索引的實作進度預期不變：沒有新結清的驗收列

## 交給 #1338

- 搜尋框沿用並擴充本單的 `frontend/src/lib/use-keyword-box.ts`，不另寫 `use-search-text.ts`
- 換條件時舊的列能不能留，用本單的 `frontend/src/lib/use-keeps-old-rows.ts`，不另外判斷；標記清單已在 6.2 接好
- 兩張單都改 `annotation-list` 的「載入中、失敗與兩種空的分得出來」，換條件那一句用同樣的字；本單先歸檔，#1338 以歸檔後的條文重寫 delta，保留本單新增的 Scenario
