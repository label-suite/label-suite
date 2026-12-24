# Tasks

依據：行為看 `specs/`，做法看 [system-design.md](system-design.md)（sd）與 [design.md](design.md)（D），裁定看 [clarification.md](clarification.md)。縮寫：`APP/` 是 `frontend/src/app/`，`TABS/` 是 `frontend/src/features/app-shell/workspace-tabs/`。

## 共同約定

- 一位前端開發者，照順序做。現在就能開始；**#1317 合併之後才開 PR**（4.1）
- 先寫測試並看到它失敗，回報裡附失敗的訊息；測試與實作同一個 task。標「回歸」的本來就綠，不改斷言
- 每一組結束時「前端檢查」全綠才提交：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- 旅程在本機一次只跑一個檔：`pnpm --filter e2e exec playwright test <檔案> --workers=1 --trace=off`；整套在 CI 跑
- 每個檔案最多 300 行（`max-lines`，不算空行與註解），放不下就拆，不加例外

### 和 #1317 都會動到的檔案

| 檔案                                                                                                                                      | #1317 改了什麼                   | 本單                                                       |
| :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------- | :--------------------------------------------------------- |
| `APP/router.tsx`                                                                                                                          | 路由宣告                         | 只在 `createAppRouter()` 加一行呼叫與 import               |
| `APP/router.test.tsx`、`APP/app-root.tsx`、`APP/account-change.ts`、`APP/annotation-workspace-page.*.test.tsx`、`e2e/shared/annotation-*` | 沒送出的作答依頁籤保存、測試步驟 | **不改**；旅程只使用裡面的步驟                             |
| `docs/diagrams/architecture/frontend-routes.mdx`                                                                                          | 標記工作區各列與決策紀錄         | 只改「工作頁籤」段與自己的決策紀錄那一列，其他單加的列都留 |

`TABS/`、`APP/workspace-tabs/` 與 `e2e/app-shell/` #1317 沒有動。

### 刻意要改的舊測試

只有這三則；有別的測試要改斷言才會過，停下回報。

| 檔案                                                                               | 怎麼改                                                                    | 組  |
| :--------------------------------------------------------------------------------- | :------------------------------------------------------------------------ | :-- |
| `TABS/reconcile-location.test.ts`「a POP inside the active tab's path updates it」 | 輸入多一個主人（B）；理由寫在測試裡：同路徑不是改寫的理由，主人是自己才是 | 1   |
| `e2e/app-shell/workspace-tab-content.spec.ts`「上一頁回到前一筆，不換成別的任務」  | 網址當場就換回來，等瀏覽器走到那一筆，不再等網址先變；其餘斷言不改        | 3   |
| `e2e/app-shell/list-page-stays.spec.ts`「在列表按上一頁離開又被導回」              | 多一條：剛打、還沒停頓的字與焦點都還在；原有斷言不改                      | 3   |

## 1. 規則（純函式）

檔案：`TABS/reconcile-location.ts`、`TABS/reconcile-location.test.ts`、`frontend/src/features/app-shell/index.ts`。

- [x] 1.1 加 `ownsEntry` 並匯出；`ReconcileInput` 加 `entryTabId`，上一頁或下一頁在改寫頁籤之前先看主人（sd §規則、§判斷）。測試：sd §新的單元案例 一列一案，另加「外殼第一次判斷不看主人」「主人是 null 時照舊」「單頁籤模式照舊」；同樣的狀態另加一案查詢參數順序不同；改上表第一則，旁邊加主人是 A 而導回 B 的一案 [@frontend-developer]

## 2. 紀錄與守門

檔案：新檔 `APP/workspace-tabs/tab-history.ts`、`APP/workspace-tabs/tab-history.test.ts`、`APP/app-shell-layout.history.test.tsx`（不是自己的紀錄）、`APP/app-shell-layout.history-owner.test.tsx`（主人與放行）、兩者共用的 `APP/tab-history.test-helper.tsx`；`APP/workspace-tabs/use-workspace-tabs.ts`、`APP/router.tsx`。

- [x] 2.1 `tab-history.ts` 的 `readEntryTab`、`markEntry`，三個條件照 sd §寫主人。測試 `tab-history.test.ts`：沒有 `key` 當成 `default`；路徑、查詢或 `key` 不同時不讀不寫；沒有呼叫過 `watchTabHistory()` 時不寫；`usr`、`key`、`idx` 留著；瀏覽器拒絕時不丟錯 [@frontend-developer]
- [x] 2.2 守門 `watchTabHistory`、`useTabHistoryGuard`，`createAppRouter()` 在建立路由之前呼叫；`useReconcile` 交出主人、判斷完寫主人；確定只會改寫作用中的頁籤時由 `ownNewEntries` 在寫下紀錄時就記（sd §守門、§誰寫主人、§每一種導頁）。測試 `app-shell-layout.history.test.tsx`，用 `createAppRouter` 與真的 `window.history`，每一項各一則：
  - 「別的頁籤的紀錄不動到打到一半的字」：沒有重新掛載、沒有一次畫著別的網址，之後切分頁再按上一頁都對
  - 「同一個任務的兩個頁籤」「已關閉的頁籤不會回來」「自己的上一個狀態開在另一個頁籤」「登入前看過的頁面」「外殼以外的頁面」（登入中打開信件連結，再按上一頁）
  - 「關閉的確認開著時帶回別的頁籤」：對話留著，選捨棄之後關閉
  - 每一種導頁（連結、側欄、改條件、切分頁、頁籤列、關閉、重開）之後，紀錄的主人是作用中的頁籤
  - 登出後守門不作用；沒有開著的頁籤時照開啟規則
  - 捲動回到外殼記的位置，即使 `popstate` 當下 `window.scrollY` 已被動過
  - 守門改寫時 `replaceState` 丟錯：頁面與字不動
  - 先後用瀏覽器路由與網址不同的記憶體路由：記憶體路由不改 `window.history.state`
  - 拿掉 `createAppRouter` 裡的呼叫，第一則要失敗；看過之後改回來，不提交，失敗訊息寫進回報 [@frontend-developer]
- [x] 2.3 回歸：`APP/` 用記憶體路由的外殼測試、`TABS/page-stays.test.ts`、`APP/list-pages-stay.test.tsx`、`APP/annotation-workspace-page.unsaved.test.tsx` 一個斷言都不改就要過。`APP/task-new-page.test.tsx` 只改等待的寫法、斷言不改：守門留住的紀錄路由不會知道，`navigate(-1)` 的 promise 因此不會結束，產品裡也不可以 `await` 它（寫進 `frontend-routes.mdx`）。驗證：`cd frontend && pnpm exec vitest run src/app src/features/app-shell` [@frontend-developer]

## 3. 旅程

檔案：新檔 `e2e/app-shell/tab-history-back.spec.ts`（任務詳情）、`e2e/app-shell/tab-history-annotation.spec.ts`（標記清單與工作區）、兩者共用的 `e2e/shared/tab-history.ts`；`e2e/app-shell/workspace-tab-content.spec.ts`、`e2e/app-shell/list-page-stays.spec.ts`。`e2e/shared/` 既有的檔只使用，不改。

- [x] 3.1 兩個新檔，每個 Scenario 一則，標題用 Scenario 名稱：「同種兩個頁籤按上一頁」「別的頁籤的紀錄不動到打到一半的字」（Email、焦點、`scrollY`）「同一個任務的兩個頁籤」「已關閉的頁籤不會回來」「下一頁也是同一條規則」（連按與交替）「沒送出的作答留著」（頁籤仍標未儲存）「標記清單換任務之後按上一頁」「重新整理之後按上一頁」「瀏覽紀錄只記頁籤的識別碼」。
  - 按上一頁之後等瀏覽器走到那一筆再斷言「沒有變」，不用固定的等待時間：守門停住了 `popstate`，後掛的監聽聽不到，所以用 `page.addInitScript` 先掛記錄，或看 `history.state` 的 `key` 或 `idx` 變了而 `tabId` 是作用中的頁籤；等不到就失敗，不吞掉逾時
  - 先暫時拿掉 `createAppRouter` 裡的呼叫，看到兩個任務、同一個任務、Email 與作答的旅程失敗，再改回來，不提交
  - 不用 Chromium 專有功能，驗收要用同一個檔跑 WebKit [@frontend-developer]
- [x] 3.2 改上表的兩個旅程。回歸，斷言不改，一個檔一個檔跑：`admin/user-management.spec.ts`（06-01-S97）、`task-management/list-pagination-acceptance.spec.ts`、`task-management/task-list-tabs.spec.ts`、`task-management/task-detail-tabs.spec.ts`、`task-management/task-detail.spec.ts`、`annotation/annotation-list.spec.ts`、`annotation/annotation-workspace-move.spec.ts`、`annotation/annotation-unsaved-work.spec.ts`、`app-shell/workspace-tabs.spec.ts`、`dashboard/dashboard.spec.ts`。前兩個同時證明「輸入網址之後按上一頁」 [@frontend-developer]

## 4. 併入、文件與完整檢查

- [x] 4.1 #1317 合併之後併入 `origin/main`，照上面的表核對共用的檔案；「前端檢查」全綠再往下 [@frontend-developer]
- [x] 4.2 `docs/diagrams/architecture/frontend-routes.mdx`：「工作頁籤」段對照程式，§目錄 或 §頁面與功能元件 列到 `APP/workspace-tabs/` 的地方補上 `tab-history.ts`，§決策紀錄 那一列由「規劃」改成已落地。驗證：`pnpm check:specs`；文件站的建置由 CI 跑（在 worktree 裡建會污染共用的快取） [@frontend-developer]
- [x] 4.3 完整檢查：「前端檢查」、`pnpm format:check`、`pnpm check:specs`、`pnpm exec openspec validate tab-history-back --strict`。`git diff --name-only origin/main...HEAD` 只有本檔列的檔案與本 change。推上 PR 之後 CI 每個 job 都是 `success`；偶發失敗查出原因，不靠重跑過關。回報通過與略過的數目 [@frontend-developer] （`736bc3c1e` 的 CI 全綠，見 `acceptance.md` §DoD；最後的 head 由主 session 在合併前看）

## 交給驗收

- WebKit 用倉庫外的暫時設定跑 3.1 的同一個檔，指令與結果寫進 `acceptance.md`
- 在真的 Safari 或 Firefox 看一次瀏覽器從快取還原整頁（Q3），以及短時間連按很多次上一頁時 WebKit 拒絕改寫的樣子；看不到就寫進「沒有查到的」
- 07-02 與 04-02-S25 的補寫在 #1407；它還沒合併時，覆蓋表只列 07-02-S25，04-02-S25 標「規格由 #1407 更新」
- 模組索引的實作進度預期不變
