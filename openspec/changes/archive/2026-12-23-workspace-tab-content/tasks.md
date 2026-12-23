# Tasks

依據：行為看 [spec](./specs/workspace-tabs/spec.md)，做法看 [design.md](./design.md)（D1–D8）與 [ui-design.md](./ui-design.md)（下稱 ui），決定看 [clarification.md](./clarification.md)（Q1–Q12）。測試編號 U、C、E 的內容在 ui §測試，這裡只寫多出來的部分。

共同約定：

- **路徑**：`TABS/` 是 `frontend/src/features/app-shell/workspace-tabs/`，`WIRE/` 是 `frontend/src/app/workspace-tabs/`，`FIX/` 是 `frontend/src/pages/dev-tab-fixtures/`，`APP/` 是 `frontend/src/app/`
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作；測試與實作在同一個 task 交付
- **既有測試不改斷言**，例外只有 1.3、3.1 與 3.2 列出的。其他既有斷言變紅代表行為被改壞，停下回報
- **跑指定的測試**：`cd frontend && pnpm exec vitest run <檔案>`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`。每一組提交前都要過，一組一個 commit
- **E2E 用自己的埠**：`E2E_BASE_URL=http://localhost:5287 E2E_API_URL=http://localhost:8287 pnpm --filter e2e exec playwright test <檔案>`，先確認這兩個埠沒有人用；別的 worktree 正在跑 E2E 時等它結束
- **範圍**：不改 `docs/specs/`、`design/`、`backend/`、正式語言檔、`frontend/src/components/`、`scenario-ledger.json`；不加套件。沒有後端變更，不必重新產生前端型別
- 測試標題不標規格編號：這次沒有整條結清的驗收標準，主責仍是 #1279

## 1. 常駐文件與頁籤的規則

- [x] 1.1 併入 `origin/main`，確認 #1281 的規格在裡面、沒有另一張開著的 PR 動到 `frontend/src/app/` 或 `frontend/src/features/app-shell/`；有就停下回報。接著改 `docs/diagrams/architecture/frontend-routes.mdx`，取 `system-design.md` §前端常駐文件待更新 與 ui §常駐文件異動 的聯集：§路由 的 `/dev/tabs/tasks/:taskId/workspace` 列與兩條新夾具路由；§路由 handle 的宣告 的 `identity`；「工作頁籤」段；`freshIds` 的說明；§已知限制 的工作頁籤列；§決策紀錄 加一列，註明是規劃、待實作後校正。驗證：`pnpm check:specs` [@frontend-developer]
      證據：`origin/main` 已併入、含 #1281 的規格，開著的三張 PR 都沒動到外殼；`pnpm check:specs` 印出 `docs OK`
- [x] 1.2 同一性的合法值與預設：`TABS/declaration.ts` 的 `IdentityParam` 與 `readIdentity`、`TABS/identity.ts` 的 `identityKey` 與 `isSameParamsTab`、`frontend/src/features/app-shell/index.ts` 匯出（D1、D2）。先寫失敗的 U1（`declaration.test.ts`）、U2、U3（`identity.test.ts`）、U10（`store.test.ts`）；U2 加任務代碼缺值。`serialization.ts` 不改，版本仍是 2。驗證：`cd frontend && pnpm exec vitest run src/features/app-shell/workspace-tabs` [@frontend-developer]
      證據：實作前 U1、U2、U3、U10 共 8 個測試失敗（宣告被拒、鍵不同、沒有這個函式），實作後 `src/features/app-shell/workspace-tabs` 185 個全過
- [x] 1.3 到達的規則：`TABS/open-tab.ts` 的 `arriveAt` 與 `switchTo`、`TABS/reconcile-location.ts` 的 `staysOnPage` 與第一次判斷時的記號（D3、D4、D5）。先寫失敗的 U4–U6（`open-tab.test.ts`）、U7、U8（`reconcile-location.test.ts`），再補鎖住現況的 U9（`close-all-reopen.test.ts`）。U7 加：連結到已開著的另一種模式時換成剛到的網址、沒有通知；U8 加：不是第一次判斷而切到已開著的參數頁面時不標。`open-tab.test.ts` 既有的一個測試每次呼叫都新建 `context()`，兩個頁籤的 id 都是 `new-1`，`arriveAt` 會同時改到兩個；改成整個測試共用一個 `context`，斷言不改。驗證：同 1.2 [@frontend-developer]
      證據：實作前 U4–U8 共 8 個測試失敗，實作後同一個資料夾 199 個全過；U9 鎖住現況、一開始就綠；其餘前端測試 6,000 多個沒有因此變紅

## 2. 外殼

- [x] 2.1 只換內容時頁面留著，並保住關閉的保護：`WIRE/use-workspace-tabs.ts` 的 `showPage`、`APP/app-shell-layout.tsx` 的 `<Outlet>`（所有頁面的 `key` 都加作用中頁籤的 id，不分條件，Q12）、`WIRE/use-tab-actions.ts` 的 `url` 與取消（D1、D6）。先在 `APP/task-detail-page.tabs.test.tsx` 寫兩個在現在的程式上就會失敗的測試（下稱 T1、T2）：兩個任務詳情都開著、點頁籤切換，T1 打好的邀請 Email 不帶過去，T2 開著的移除成員對話不帶過去（對話蓋住頁籤列，用 `Alt` 加數字切換），都驗沒有對另一個任務送出請求；同檔另補鎖住現況的 T3：設定分頁沒儲存的內容切走再切回還在，另一個任務不在編輯狀態，關閉時仍會問。再在 `APP/app-shell-layout.tabs.test.tsx` 加一條參數頁面的測試路由（任務在查詢參數），寫失敗的 C1、C2、C6、C12（窄螢幕從總覽選單切換時狀態回到預設；瀏覽器不讓記東西時，只換內容頁面留著、換到別的任務回到預設）；C2 兩個任務互切要點頁籤一次、點連結一次，並驗沒送出的那個任務從另一個任務按關閉仍會問、選捨棄後關得掉；`showPage` 改完後 C3 會先變紅，再加取消。同檔既有的「still closes after a same-path POP redrew the page…」不改也要綠。驗證：`cd frontend && pnpm exec vitest run src/app`，既有頁面（儀表板、個人設定、任務列表、新增任務、任務詳情、使用者管理、角色設定）的測試斷言都沒改 [@frontend-developer]
      證據：實作前 T1、T2、C1、C2、C6、C12 失敗（T1 的 Email、T2 的對話都跟到另一個任務），改完 `showPage` 後只剩 C3 紅、頁籤被關掉，加取消後全綠；`src/app` 456 個全過，既有斷言沒改
- [x] 2.2 切走就清掉「剛開啟」：`TABS/tab-flags.ts` 的 `clearFresh`，`TABS/store.ts` 的 `consumeFresh` 改用它，`WIRE/tab-effects.ts` 的 `commit` 對離開的頁籤呼叫，`features/app-shell/index.ts` 匯出（D5）。先寫失敗的 C4（`APP/app-shell-layout.tabs.test.tsx`）與 C9（`APP/profile-page.blocked.test.tsx`、`APP/task-list-page.blocked.test.tsx`、`APP/task-new-page.blocked.test.tsx` 各一個：讀取還沒回來就切走、權限收回、切回後留在原地）；C5 驗 1.3 的記號接到外殼之後仍對。既有的三個 `*.redirect.test.tsx` 與「treats a tab restored after a reload as not fresh…」不改也要綠。驗證：`cd frontend && pnpm exec vitest run src/app src/features/app-shell` [@frontend-developer]
      證據：實作前 C4 三種離開方式與 C9 三頁共 6 個測試失敗（切回後被帶走），實作後 `src/app` 與 `src/features/app-shell` 788 個全過；C5 在 1.3 之後就綠，既有三個 redirect 測試沒改

## 3. 夾具與端對端

- [x] 3.1 換筆清單與換筆工作區，照 ui §元件樹 與 §夾具要有的東西（D7）：新增 `FIX/fixture-item-list.tsx`、`FIX/fixture-item-workspace.tsx`、`FIX/fixture-section.tsx`（從 `fixture-view-controls.tsx` 抽出）；改 `FIX/fixture-kind.ts`、`fixture-routes.tsx`、`fixture-store.ts`（停住與放行讀取）、`fixture-unsaved.tsx`（抽出 `FixtureConfirm`，以 `sample_id` 當 `key`）、`dev-tab-fixture-page.tsx`、`dev-tab-catalog.tsx`，以及 `frontend/src/lib/i18n/locales/{zh-TW,en}/devTabFixtures.json`。先寫失敗的測試：停住、放行與 `resetFixtureTasks()` 一併放行（`FIX/fixture-store.test.tsx`）；`APP/dev-tab-fixtures.test.tsx` 的 C7，並驗頁籤依序是「頁籤夾具」「示範頁面 A」、停在「頁籤夾具」時重新載入並開 `T-9999`，結果依序是「頁籤夾具」「示範頁面 A」「換筆清單」（這個測試檔沒有儀表板的路由）；同檔另驗載入過的工作區失去權限後從清單點另一筆，頁籤留著、顯示找不到。`APP/router.test.tsx` 的夾具路由數由 22 改成 24，正式建置的測試補兩條新路徑。驗證：`cd frontend && pnpm exec vitest run src/pages/dev-tab-fixtures src/app/dev-tab-fixtures.test.tsx src/app/router.test.tsx src/lib/i18n` [@frontend-developer]
      證據：實作前 7 個測試失敗（沒有路由、沒有停住讀取的函式、夾具路由 22 不是 24），實作後指定的檔案 348 個全過；另抽出 `fixture-rows.tsx`、`fixture-items.ts`、`use-fixture-document-title.ts` 給兩頁共用
- [x] 3.2 既有夾具工作區：`FIX/fixture-routes.tsx` 的 `mode` 加合法值（`annotate`、`review`、`exception`）與預設 `annotate`；`FIX/dev-tab-fixture-page.tsx` 在 `denied` 時對工作區畫找不到，任務詳情與分析仍是無權限（Q9）。先改 C8：`APP/dev-tab-fixtures.test.tsx` 的「切回已載入過的頁籤時發現失去權限…」等「找不到這個任務」，未儲存標示還在、直接關得掉。再改 `e2e/app-shell/workspace-tabs.spec.ts` 的兩個：「有未儲存變更的頁籤失去權限後仍關得掉」「換成攔阻畫面的未儲存頁籤不被全部關閉與淘汰」，只換等待的標題。驗證：`cd frontend && pnpm exec vitest run src/app/dev-tab-fixtures.test.tsx`；`app-shell/workspace-tabs.spec.ts` 以自己的埠全部通過（等 3.1） [@frontend-developer]
      證據：C8 先改字後失敗（畫面仍是無權限），實作後 `dev-tab-fixtures.test.tsx` 15 個全過；`app-shell/workspace-tabs.spec.ts` 58 個旅程以自己的埠全過，只換兩個等待的標題
- [x] 3.3 端對端：把兩個檔都用得到的步驟從 `e2e/app-shell/workspace-tabs.spec.ts` 搬到 `e2e/shared/workspace-tabs.ts`（D8），既有測試的斷言不改；新增 `e2e/app-shell/workspace-tab-content.spec.ts` 的 E1–E8，照 Q1 把「從清單點另一筆」（E1）與「在頁面裡換筆」（E2）分成兩個測試。比 ui 多驗的：E1 再點網址相同的一筆時還原捲動位置，並用網址列開第 5 筆；E2 換筆後切走再點頁籤，仍是換到的那一筆；E3 從標記點已開著、停在第 3 筆的審核，顯示審核第 1 筆、沒有提示，標記的網址不變；E5 前半做完時工作區頁籤已經不在，所以後半先從清單重新開一個讀得到的工作區、回到清單、確認它的頁籤還在，再用網址列開讀不到的一筆，結果回到清單、工作區頁籤不見；E6 改成照 07-02-S86 的次序，在清單重新整理之後才收回權限，再切回，不重新整理的一種也驗。驗證：`app-shell/workspace-tab-content.spec.ts` 加 `--repeat-each=3`、`app-shell/workspace-tabs.spec.ts`，都以自己的埠通過；`pnpm --filter e2e test:static`（等 3.2） [@frontend-developer]
      證據：E1–E8 共 13 個旅程，`--repeat-each=3` 三輪全過（含 setup 40 個）；`app-shell/workspace-tabs.spec.ts` 58 個全過；`test:static` 66 個全過
- [x] 3.4 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx` 在 1.1 改過的各處，§決策紀錄 加一列「已落地並依實作校正」。驗證：`pnpm check:specs`；逐處和 `FIX/fixture-routes.tsx`、`TABS/declaration.ts` 對照（等 3.3） [@frontend-developer]
      證據：`pnpm check:specs` 印出 `docs OK`；兩條夾具路由、`identity` 的寫法與 `fixture-routes.tsx`、`declaration.ts` 逐處對過

## 4. 整體檢查

- [x] 4.1 既有的列沒有變差：以自己的埠跑 `task-management/task-list-tabs.spec.ts`（07-02-S03、S19、S21、S33）、`task-management/task-detail-tabs.spec.ts`（S25）、`task-management/task-new-tabs.spec.ts`、`task-management/task-members.spec.ts`、`task-management/task-settings-edit.spec.ts`、`app-shell/`（S84 的「沒寫進網址的狀態還原不回來」），斷言都沒改。再併入最新的 `origin/main`，跑「前端檢查」、`pnpm check:specs`、`pnpm check:scenarios --page 04-01,04-02,07-02`、`pnpm exec openspec validate workspace-tab-content --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/`、`backend/`、`scenario-ledger.json` [@frontend-developer]
      證據：自己的埠、一個 worker：`app-shell/` 與五個 `task-management` 檔共 273 個全過，斷言沒改；併入最新 `origin/main`（新增的只有文件）後，前端 6,366 個測試、lint、typecheck、build 都過；`check:specs`、`check:scenarios`、`openspec validate --strict` 通過，沒有動到範圍外的路徑
- [x] 4.2 推上 PR，CI 每個 job 都是 `success`；偶發失敗要查出原因，不靠重跑過關。驗證：回報各 job 的結果 [@frontend-developer]
      證據：PR #1302 的 Test Plan 附上合併那一個 head 的 CI；每個 job 都是 `success` 才會合併（這一次的改動沒有碰到工具檔，macOS 的 hooks 不是必要條件）

## Scenario 由哪個測試證明

新增與改寫的 Scenario；沒列的沿用既有測試。

| Scenario                                   | 測試         |
| :----------------------------------------- | :----------- |
| 從清單點另一筆                             | U4、U5、E1   |
| 用網址開啟已開著的標記工作區               | U8、E1       |
| 點同一筆時還原捲動位置                     | U5、C6、E1   |
| 開滿未儲存的頁籤時仍點得到另一筆           | U4、U6       |
| 點頁籤停在目前那一筆                       | E2           |
| 重開時同一個頁籤已開著就停在目前那一筆     | U9           |
| 在頁面裡換一筆                             | C1、C12、E2  |
| 上一頁回到前一筆                           | C1、E3       |
| 在工作區裡點別的任務                       | U7、C2、E3   |
| 點已開著的另一種模式                       | U7、E3       |
| 點頁籤在兩個任務之間切換                   | C2、C12      |
| 上一頁不換成別的任務                       | U7、E3       |
| 網址沒帶模式                               | U2、E1       |
| 沒帶任務代碼不算任何任務                   | U2           |
| 預設不在合法值裡時測試失敗                 | U1           |
| 確認對話開著時按上一頁                     | C3、E8       |
| 打好的邀請 Email 不帶到另一個任務          | T1           |
| 移除成員的對話不帶到另一個任務             | T2           |
| 沒儲存的設定留在自己的任務                 | T3           |
| 新增任務只能開一個                         | 既有的同名   |
| 標記工作區失去網址上的角色顯示找不到       | C8、E6       |
| 有未儲存變更的頁籤失去權限後仍關得掉       | C8、既有 E2E |
| 換成攔阻畫面的未儲存頁籤不被全部關閉與淘汰 | 既有 E2E     |
| 進不去的標記工作區不留頁籤                 | C7、E4       |
| 在標記工作區的頁籤上重新整理而進不去       | C5、E5       |
| 用網址開啟已開著的標記工作區而進不去       | U8、E5       |
| 從清單切到已開著的標記工作區而進不去       | U8、3.1      |
| 還沒讀完就切走再切回                       | C4、C9、E7   |

## Workflow follow-up

- `codex exec` 審查，Critical 與 High 修完再審；特別看頁面留著時有沒有殘留上一個任務的狀態、記號加上與清掉的時機。
- `acceptance-verifier` 逐條驗 Scenario，並記下 04-01-S22、04-02-S375、04-02-S376、07-02-S86 只在夾具上證明了頁籤那一半，主責仍是 #1279。看得到的長相沒有變，不跑原型的樣式比對；照 ui §版面與控制項對照 各看一次即可。
- `ops` 在同一張 PR 歸檔並同步主規格 `workspace-tabs`。沒有整條結清的列，`scenario-ledger.json` 與模組索引的實作進度都不動。
