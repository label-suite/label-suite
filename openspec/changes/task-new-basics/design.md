# Design

## Context

動機與範圍見 `proposal.md` §Why、§What Changes。行為以本 change 的五份 spec delta 為準：新的 `task-creation`，以及修改的 `task-list`、`frontend-routing`、`frontend-i18n`、`component-gallery`。端點、欄位與錯誤碼以 `api-contract.md` 為準。後端分層、類別與 Sequence 圖以 `system-design.md` 為準，前端的元件位置、狀態、文案與版面以 `ui-design.md` 為準，裁定以 `clarification.md` 為準。本文只寫那幾份沒有定的實作決策，以及它們之間的接縫；寫過的不重抄。

現況與限制：

- `backend/app/modules/task/` 已有 `router.py`、`schemas.py`、`output_types.py`（`OutputTypeCatalog`，模組載入時讀 `output_types.json` 並驗證）與 `service/`。`task.create` 已在 `app/core/permissions.py` 登錄並啟用，`require_permission` 與 `PermissionMatrixProvider` 都可以直接用（sd §元件清單「沿用」列）。
- 前端已有：
  - 任務列表的頁籤標記做法：`pages/task-management-task-list/use-task-list-tab-marks.ts`，搭配 `removeTab`、`reportBlocked`、`consumeFresh`、`useActiveTabFresh`、`useActiveTabBlocked`
  - 未儲存回報：`reportUnsaved`、`registerUnsavedConfirm`
  - 失權判斷：`isAccessLoss`、`useAccessLoss`
  - 落點頁的擋下說明：`features/app-shell/blocked-notice.tsx`，依 router state 的 kind 顯示，任務列表頁已掛
  - 位址常數：`lib/route-paths.ts` 的 `TASK_NEW_HREF`
  - 頁籤層：已能宣告 `taskNew` 種類，只用在 `/dev/tabs/task-new` 夾具
- `features/auth/field-error.tsx` 目前只有 `features/auth` 的四個表單在用。
- 本單動到前端共用層（`components/`、`features/app-shell/`），依 `AGENTS.md` Dispatch 不與其他產品單並行（proposal §What Changes「共用 UI 元件」）。

## Goals / Non-Goals

**Goals:**

- 第一步的業務規則只有一份：寫成不依賴 React 的純函式，Web Worker 與畫面共用；並用一份案例清單鎖住，讓 #762 的後端重驗可以照同一份清單參數化。
- 頁籤切換、切回、失權、取消與關閉都走同一份頁面內容與同一個確認對話。#762 接上 F5 時只換保留方式，不重做這些路徑。
- 新增大分類、輸入類型或線索詞只改 `creation_options.json`。

**Non-Goals:**

- 不做 F5 還原與 `beforeunload`（clarification Q13）。
- 不送出或暫存資料集，不用 `app/core/upload_storage.py`（sd 技術待決第 4、5 列）。
- 第二步只有骨架，不預先替 #760 抽出設定欄位的元件。
- 不改工作頁籤的保存格式與頁籤層的行為；本單只宣告路由、呼叫既有的標記函式。

## Decisions

### 決策 1：建立選項是 `task` 模組的一個讀取端點，設定檔在模組載入時對照輸出類型名單驗證

依 sd §第一步要後端做什麼 第 1–3 列、§元件清單、§分層與類別，以及 api-contract §getTaskCreationOptions。

- `creation_options.py` 比照 `output_types.py`：模組層常數 `TASK_CREATION_OPTIONS = TaskCreationOptions.load(CREATION_OPTIONS_FILE, OUTPUT_TYPE_CATALOG)`，另提供 `from_data(data, catalog)` 給測試以替身設定與替身名單建構。
- 驗證一次收集所有問題，再丟一個 `TaskCreationOptionsError`；啟動失敗的訊息會列出全部問題。
- 驗證規則照 sd §關鍵情境「退役的輸出類型不出現」那張圖的 alt 條件。
- `TaskCreationService` 是同步的，不拿資料庫 session。授權依賴本身經 `get_db` 讀矩陣，與 03-01 相同。
- 依賴工廠 `get_task_creation_service` 讓 integration 測試可以用 `app.dependency_overrides` 換成替身設定（spec「名單隨設定改變而不改程式」）。

替代方案：

- 沿用 `getTaskOutputTypeCatalog`：它掛 `task.list.view`，分組也不是大分類（sd §元件清單 的搜尋結果）。不採用。
- 把大分類寫進 `output_types.json` 每一筆：03-01 讀的檔要跟著改，大分類自己的名稱與選擇方式也沒有地方放。不採用。

### 決策 2：資料集只在瀏覽器處理；Worker 只回傳有上限的摘要與檢視，主執行緒只留 `File` 與摘要

理由見 sd §為什麼資料集不送到後端。檢查順序照 sd §前端檢查的順序與規則。檔案與職責照 ui-design §元件樹 的「非畫面的程式」表，路徑都在 `frontend/src/features/task-management/task-new/` 下。訊息的完整形狀記在 tasks.md 3.2、3.5、4.3 的實作備註。

- **`dataset/dataset-worker.ts`（Worker 入口）**
  - 一次處理一個檔案。請求有兩種：`summarize`（帶 `file`、`append`、`sourcePath`）與 `preview`（帶 `file`、`sourcePath`、頁碼 `page`）。每個請求帶 `requestId`。
  - 讀取：用 `File.stream()` 分段讀取，以串流的 `TextDecoder("utf-8", { fatal: true })`（每段 `stream: true`）邊讀邊解碼，依已讀位元組回報 `progress`；不保留分段、不拼接整份位元組。開頭的 BOM 去掉後照常處理（clarification Q19）。
  - 解析完回報 `analyzing`，再以 `dataset/record-source.ts`、`dataset/field-profile.ts` 與 `dataset/record-views.ts` 算出結果。
  - 回覆：`{ type: "result", requestId, outcome }` 或 `{ type: "preview", requestId, page: { text, index, count } | null }`。
    - `outcome` 帶 `FileSummary`：候選資料列來源與筆數、被摘要的來源，以及該來源的 `SourceSummary`。`SourceSummary` 包含欄位聯集、各欄型別、各欄有值與缺值筆數、每欄最多 50 筆缺值紀錄的 `id` 或列號、含物件陣列的欄位，以及下面三種依用途算好的有界檢視。
    - 不帶任何紀錄、根節點或整段文字。主執行緒的頁面狀態不持有任何紀錄物件。
  - 三種有界檢視（`record-views.ts`）：
    - 表格：前 2 列，每格是顯示字串（上限 200 字，格子本來就只顯示一行）與滑過時的原始 JSON（上限 600 字，附 `truncated` 旗標；超過時畫面加「…」與「完整內容請開預覽」，clarification Q20）
    - 清單標題：前 3 列，每列帶指定欄位的標題、自動模式取用的文字、對話串各子欄位串接的文字（各上限 2,000 字）與 `id` 文字。畫面依規格 03-02 §清單標題 第 6、7 條：明確選了某一欄時超過 40 字截斷加「…」；選「自動」時不截斷，完整顯示到 Worker 的 2,000 字上限，超過上限才在結尾加「…」（Q21）
    - 對話串偵測：前 20 列，只帶結構（子欄位名稱與值的性質），每欄最多 100 個子欄位，名稱超過 200 字的不列
  - 每個檔案的摘要有整體預算 `SUMMARY_BUDGET = 4,000,000`，以字元數加元素數計算；Worker 照下面的順序填入，主執行緒收到後依同一個預算再驗一次，超過就當作讀不了（clarification Q21）：
    1. 必要資料：欄位剖析與表格前 2 列。光是這些就超過預算時，那個檔案顯示為無法讀取
    2. 清單標題列，不含自動模式的文字
    3. 對話串偵測列
    4. 清單標題的自動文字，從第一段放不下的地方起全部捨去

    放不下的部分照這個順序捨去：自動文字先捨，對話串偵測列次之。被捨去時，畫面上對應的自動標題或對話串提議就沒有資料可用。

  - 其他實作上限（clarification Q21）：`id` 參照最多 200 字；候選資料列來源最多 100 個（只送分數最高的 100 個）；欄位最多 1,000 個，超過時那個檔案逐檔顯示為無法讀取；欄名與路徑每段最多 1,000 字；路徑最多 16 段。
  - 單檔預覽分頁：每一頁是一個 `preview` 工作。Worker 重讀檔案，把該檔第一筆紀錄以縮排 2 序列化，回傳第 `page` 頁，每頁最多 1,000,000 字；頁界不切開 UTF-16 代理對。三段退路照 spec「預覽單一檔案的第一筆紀錄」。
  - 追加檔：`append` 帶「目前的資料列來源」與「已上傳的欄位集合」，由 Worker 比對後在 `outcome` 回報接受或擋下。
  - 大小與副檔名在主執行緒、送進 Worker 之前檢查（spec「資料集超過上限」）。
- **`dataset/dataset-worker-client.ts`**
  - 每個工作開一個新的 Worker，答完就 `terminate()`。建立方式固定為 `new Worker(new URL("./dataset-worker.ts", import.meta.url), { type: "module" })`，讓 Vite 把它輸出成 `dist` 裡同源的獨立檔案。`frontend/nginx.conf` 的 CSP 沒有 `worker-src`，會退回 `script-src`，所以不得用 blob 或 data URL 建立 Worker。
  - 工作有三種，全部依序排隊：
    - `read`：第一次讀，含追加比對
    - `summarize`：換到沒摘要過的資料列來源時，對每個檔案以新的 Worker 重讀一次
    - `preview`：單檔預覽的一頁
  - 每個工作有編號，送給 Worker 作為 `requestId`，Worker 的每則訊息都帶回；編號不符的訊息當作讀不了。
  - `enqueue` 回傳 `{ jobId }` 或 `{ blocked }`；`cancelJob(jobId)` 對執行中的工作終止它的 Worker、對排隊中的工作移出佇列，兩者都不再回報。移除鈕、清除與關閉預覽視窗都走 `cancelJob`。
  - 訊息驗證是精確的：每個物件只能有規定的鍵，多一個就拒收；清單與字串的上限照上面各條檢查；結束訊息依工作種類限定，`preview` 工作只收 `preview`，`read` 與 `summarize` 只收 `result`，其餘一律當作讀不了。
  - 選每個工作一個 Worker，而不是共用一個長駐 Worker，是因為取消時 `terminate()` 立刻釋放它的記憶體，不必在 Worker 裡做可中斷的解析。
- **主執行緒保留的內容**：每個檔案只留原始 `File` 參照與 `FileSummary`，各來源的摘要依來源記著。多檔以 `mergeSummaries` 合併，列號依檔案順序接續。
  - 缺值、覆蓋率、輸入欄位數量與「至少 2 筆」由合併後的摘要計算。各欄的缺值筆數在摘要時就算好、與用途無關，所以改用途不必重讀檔案。
  - 表格、清單標題預覽與對話串偵測取自對應的有界檢視。
  - 換回已摘要過的來源直接用記住的摘要；換到新來源時畫面顯示同一套讀取進度。
- **預覽視窗**：只保留已載入的頁。捲到接近底部時以 `IntersectionObserver` 的哨兵元素載入下一頁，鍵盤使用者用「載入更多」，可以一路讀到最後一個字。關閉視窗時以 `cancelJob` 停掉等待中的頁，重開後舊的回覆一律忽略。
- **檔案列與報讀**：檔案列只有檔名是按鈕（開預覽），大小、進度條與狀態文字在按鈕外。讀取狀態另以 `aria-live="polite"` 的隱藏區域報讀：進度條出現時報一次，之後只在進度跨進下一個四分之一或開始分析時再報。
- **純規則**：`record-source.ts`、`field-profile.ts`、`record-views.ts`、`auto-input-guess.ts`、`field-preview/list-title.ts`、`field-preview/dialogue-detect.ts`、`step-one-conditions.ts`。只吃資料、回資料，不 import React 或 i18n；Worker 與畫面共用同一份。
- **讀取失敗與取消**：Worker 的 `error` 與 `messageerror` 事件、驗證不過的訊息都轉成「無法讀取」；使用者取消的檔案不產生說明（spec「讀取中的檔案顯示進度並可取消」）。
- **300 毫秒內讀完不畫進度條**：由 `dataset-file-row.tsx` 以計時器延後顯示，計時器在元件卸載時清掉。
- **測試環境**：jsdom 沒有 Worker。Vitest 以注入的同步替身跑 client 的排隊、取消、編號比對與訊息驗證；規則直接測純函式；真 Worker 由 E2E 驗。

替代方案：

- 主執行緒同步解析：200 MB 會卡住畫面（sd 技術待決第 2 列）。不採用。
- Worker 回傳解析後的整份紀錄或根節點：實測兩個約 150 MB 的檔案讓主執行緒堆積到約 386 MB。Codex 審查後不採用。
- 摘要帶前 20 筆完整紀錄：一筆有 50,000,000 字欄位的第一筆紀錄讓主執行緒堆積到 148 MB。Codex 再審後改成有界檢視，不採用。
- 預覽一次送整筆、或截在固定字數：前者沒有記憶體上限，後者違反規格「顯示第一筆的完整原始內容」。改成分頁（Q20）。
- 共用一個長駐 Worker：取消要靠協作式中斷，記憶體要等 GC。不採用。

### 決策 3：資料集樣本以 TypeScript 在測試裡組出位元組，不提交資料檔

限制有兩條：`e2e/shared/fixtures/` 只能放 TypeScript（`e2e-testing`「共用 fixtures 不含資料檔」，`e2e/static/e2e-static-checks.test.mjs` 會擋）；unit 不碰檔案（testing-agent-rules T1 生命週期）。所以不設共用的樣本檔目錄。

- **前端**：`frontend/src/features/task-management/task-new/dataset/dataset-samples.test-helper.ts` 匯出一份案例清單，每個案例有名稱、位元組內容與預期結果。
  - 案例：一行一筆、帶 BOM、含 U+FFFD 的合法 UTF-8、Big5、空陣列欄、`0` 與 `false`、多候選來源、欄位集合不同、只有 1 筆、剛好 2 筆、對話串、沒有紀錄清單、線索詞與答案欄名、長標題。
  - Big5、BOM 與 U+FFFD 以位元組陣列寫死（例如 BOM 是 `[0xEF, 0xBB, 0xBF]`），其餘以 `TextEncoder` 編出。
  - 單元測試直接以 `new File([bytes], name)` 或 `Uint8Array` 餵給規則。
- **E2E**：`e2e/shared/fixtures/task-new-datasets.ts` 以同一份案例名稱與內容組出 `Buffer`，透過 `setInputFiles({ name, mimeType: "application/json", buffer })` 上傳，不經過磁碟。
- **200 MB 的超限檔**：E2E 在執行時於暫存目錄產生 `200 * 1024 * 1024 + 1` 位元組的檔案，跑完刪掉；150 MB 的進度用檔同樣在執行時產生。
- **#762 的後端重驗**：以 pytest 的 parametrize 照同一份案例清單（名稱與預期結果）重建位元組，不承諾共用檔案。

替代方案：提交一個樣本檔目錄給兩邊讀。違反上面兩條限制。不採用。

### 決策 4：頁面內容放在 feature 內的記憶體 store，頁籤清單裡沒有 `taskNew` 時清掉

依 ui-design §狀態管理。

- `task-new-draft-store.ts` 是模組層的外部 store，用 `useSyncExternalStore` 讀取，提供三個函式：
  - `isTaskNewDirty()`：和空白的第一步比較，比較的項目照 ui-design §狀態管理「未儲存回報」那一段
  - `clearTaskNewDraft()`：清空內容並終止所有讀取中的 Worker
  - `resetTaskNewDraft()`：給測試用
- 清除的觸發集中在一處：`frontend/src/app/app-root.tsx` 的一個一般 effect，訂閱 `subscribeWorkspaceTabs`、卸載時取消訂閱，緊鄰既有的「登入狀態結束時 `clearWorkspaceTabs()`」。快照裡沒有任何 `kind === "taskNew"` 的頁籤時，呼叫 `features/task-management` 匯出的 `clearTaskNewDraft()`（ui-design §狀態管理「清除時機」）。
  - 這一處涵蓋確認離開、沒改過就關、淘汰、全部關閉、失權畫面上關閉、登入狀態結束（外殼清空頁籤清單），不必在每條路徑各清一次（spec「新增任務的內容只在記憶體並在離開時清掉」）。
  - 依 F1，`features/task-management` 不能 import `features/app-shell`，所以訂閱放在 app 層；`app-root.tsx` 在整個應用存活期間都掛著，停在別的頁籤或外殼卸載都不影響它。
  - 這是本單除了 `router.tsx` 的路由宣告以外，唯一動到 `frontend/src/app/` 的地方。
- 自動猜測的時點也由 store 決定（spec「自動猜測只指定輸入」「欄位用途的重設與依來源保存」）：
  - 重新上傳（檔案清單是空的時候上傳）或移除任一檔案：清掉所有來源的用途與「指定過」紀錄，再猜一次
  - 第一次換到某個來源：對那個來源猜一次
  - 選擇或改變輸入類型：只對沒指定過的欄位補猜到新的數量，不收回
  - 追加相容的檔案：不重設、不猜，只重算缺值與覆蓋率

  store 為每個來源記一份「指定過的欄位」集合，自動猜過與手動選過都放進去。

- store 不碰 `sessionStorage`、`localStorage` 或 IndexedDB。#762 要做 F5 時，換掉的是這個 store 的保存層，呼叫端不變（sd 技術待決第 4 列）。

替代方案：

- React context：頁面卸載就沒了，撐不過切頁籤。不採用。
- 寫進 `sessionStorage`：資料集可能含答案與個資，不落地（clarification Q1–Q11 決議 10）。不採用。

### 決策 5：頁籤標記比照任務列表；擋下說明加 `taskCreate`；07-03-S10 交給任務列表既有的轉址

- `pages/task-management-task-new/use-task-new-tab-marks.ts` 照 `use-task-list-tab-marks.ts` 的三段 effect 寫：
  - 這次新開的頁籤遇到 `isAccessLoss`：`removeTab(activeId)` 後以 `replace` 導向 `TASK_LIST_HREF`，帶 `blockedNoticeState("taskCreate")`
  - 已開著的頁籤遇到 `isAccessLoss`：`reportBlocked(true)`
  - 有結果：`consumeFresh`
  - 重新畫出內容：`reportBlocked(false)`
- `features/app-shell/blocked-notice-state.ts` 的 `blockedNoticeKinds` 加 `taskCreate`；`appShell` 語言檔加 `blocked.taskCreate` 兩種語言。任務列表頁已掛 `BlockedNotice`，不必改任務列表頁的程式。
- 07-03-S10（spec `task-list`「邊界：被權限矩陣帶回的那一頁也擋下他」）不另寫邏輯：
  1. 任務列表被這次到達打開時，自己判 `task.list.view`。
  2. 被拒時，它既有的 `use-task-list-tab-marks` 會移除這次新開的任務列表頁籤，再以 `replace` 帶 `taskListView` 去儀表板。
  3. router state 被換掉，`taskCreate` 那句不會出現。

  本單只補測試證明這條路成立。

- 失權的頁籤內畫面沿用 `frontend/src/components/blocked-screen.tsx`（ui-design §元件樹）。標題、說明與返回連結的字面放 `taskNew` 語言檔（clarification Q16）。

### 決策 6：「取消」與關閉頁籤共用一個確認對話，由頁面層的 hook 持有

依 clarification Q12、ui-design §離開確認視窗。

- `use-task-new-unsaved.ts` 持有 `LeaveConfirmDialog` 的開關，並以 `registerUnsavedConfirm` 登記一個回傳 `Promise<boolean>` 的確認函式，關閉頁籤時外殼呼叫它。
- 「取消」按鈕呼叫同一個確認函式：
  - 有改過：先問
  - 沒改過：直接當成確認
  - 確認後依序執行：`clearTaskNewDraft()` → `removeTab(新增任務頁籤的 id)` → 以 `replace` 前往 `TASK_LIST_HREF`，由外殼依開啟規則切到或開啟任務列表頁籤
  - 用 `replace`，是為了讓瀏覽器上一頁不會回到已經放棄的新增任務（spec「選離開就不建立任務」）
- 確認對話開著時再按關閉，不開第二個；這一點沿用外殼既有的行為（`workspace-tabs`「使用者主動關閉有未儲存變更的頁籤時…」）。
- 頁籤在失權畫面上時，外殼依 blocked 標記不呼叫確認；本頁不另判斷。

替代方案：「取消」維持可見但停用，交給 #762。clarification Q12 已裁定不採用。

### 決策 7：六個條件與說明的先後由 `step-one-conditions.ts` 一次算出

- 輸入：store 的內容與建立選項。
- 輸出：
  - `canProceed`
  - 頁首要列的第一個資料條件（`null` 表示不顯示）
  - 每個欄位下方要顯示的說明
- 先後順序照 ui-design §頁首說明與欄位下方的說明。計算的閘門照 clarification Q18：至少一個檔案讀完、而且沒有檔案在讀取，才回傳資料條件。
- 名稱空白與沒選輸出類型只影響 `canProceed`（Q22）。
- 輸入欄位數量的說明只有一個樣板「輸入類型是「{name}」，請恰好指定 {count} 個輸入欄位（目前 {n} 個）」（ui-design §文案），`{name}` 與 `{count}` 代入建立選項回傳的 `name` 與 `inputFieldCount`，前端不出現「單一項目」等字面（spec `frontend-i18n`「大分類與輸入類型的名稱不在前端語言檔」）。
- 缺值說明的「{用途}」是語言檔裡的「輸入」「背景」，不是設定值。

### 決策 8：三個共用元件照 ui-design §共用層異動；展示頁的位置由本文定

- 依 ui-design §元件樹、§共用層異動，新建或搬移三個元件：
  - `frontend/src/components/ui/chip.tsx`：以 `radix-ui` 的 `ToggleGroup` 為底，匯出 `chipSelectionValues = ["single", "multiple"] as const`，讓展示頁與完整性測試讀得到。
    - 與原型的視覺差異：chip 與勾選框的框線是 1px（原型 `chip.md` `.task-type-chip` 是 1.5px），方形勾選框的圓角是 `--radius-sm`（原型是 3px）。理由是 tokens 沒有 1.5px 的框線寬度、也沒有 3px 的圓角，改用最接近的既有刻度與 token，不新增 token（`design/system/tokens/` 不在本單範圍）。焦點改用 2px outline 加 2px offset，讓鍵盤焦點看得見。
  - `frontend/src/components/ui/progress.tsx`：以 `radix-ui` 的 `Progress` 為底
  - `frontend/src/components/field-error.tsx`：自 `features/auth/field-error.tsx` 搬入，連同 `field-error.test.tsx` 一起搬；四個 auth 表單改 import 新位置，行為不變
- 這幾個都不新增套件。
- 元件展示頁區塊的位置 ui-design 沒有定，本文定為：Chip 緊接在 Badge 之後（同屬小型選取與標示原語），Progress 緊接在 Skeleton · Empty 之後（同屬載入狀態）。這樣既有 Scenario「Popover 與 Toast 依序排在 Dialog 與 Skeleton · Empty 之間」的相對位置不變。
- 兩個新元件的顏色走既有的對照層語意名稱（ui-design §design token 對應：`--color-primary`、`--color-cta`、`--color-border`）。不需要新的對照變數，所以 `design-token-mapping` 不修改（proposal §Capabilities）。

### 決策 9：`taskNew` 語言檔啟動時載入

比照 task-list 決策 11，`taskNew` 啟動時載入（spec `frontend-i18n`），把啟動時載入的組數由七改成八。

理由：

- 頁籤標題已在 `appShell`，但「離開此頁面？」對話要在本頁沒有掛載、只是從頁籤關閉時也能顯示。外殼先切到那個頁籤再問，屆時本頁已掛載；不過啟動時載入可以排除第一次掛載時語言檔還沒到的空檔。
- 這組文字量小。

替代方案：比照 `systemHealth` 延遲載入，要多處理載入中的狀態。不採用。

### 決策 10：路由宣告與頁面組裝

- `frontend/src/app/router.tsx` 在正式與開發模式都註冊 `/task-management/task-new` → `TaskNewPage`，用 lazy import。`handle` 照 ui-design §路由 handle（`navKey: "taskManagement"`、`workspaceTab` 的 `kind: "taskNew"`、`identity: "single"`、`reportsUnsaved: true`）。
- 頁面放 `frontend/src/pages/task-management-task-new/`，含 `index.ts`、`task-new-page.tsx`、`use-task-new-tab-marks.ts`、`use-task-new-unsaved.ts`；業務元件全在 `features/task-management/task-new/`。分層依 F1，路徑照 ui-design §元件樹。
- `document.title` 由頁面依 `taskNew` 的頁名設定（spec `frontend-routing`「新增任務的瀏覽器標題」）。
- 建立選項的讀取包在 `use-task-creation-options.ts`：快取鍵帶介面語言、`staleTime: 0`、`refetchOnMount: "always"`，換語言時以前一份當佔位（ui-design §資料來源）。

### 決策 11：測試分層與 Scenario 標籤

依 testing-agent-rules T1，並比照 task-list 決策 14。

- **後端 unit**：`backend/tests/unit/task/test_creation_options.py`，測設定驗證與替身建構。
- **後端 integration**：`backend/tests/integration/task/test_task_creation_options.py`，測授權、`401`、`403`、`405`、`406`、`500`、內容、語言、標頭、忽略未宣告參數與答案隔離。授權用真矩陣（`backend/tests/support/profile.py` 的 `set_cell`）。這支測試只讀矩陣，SQLite 與 PostgreSQL 都跑。
- **前端純規則與 store**：與原始碼同目錄的 `*.test.ts`。
- **元件與互動**：`*.test.tsx`，以 MSW 回建立選項。
- **經真 router、守門與外殼的頁面測試**：放 `frontend/src/app/task-new-page*.test.tsx`。
- **E2E**：`e2e/task-management/task-new.spec.ts`（第一步旅程、上傳、讀取進度、預覽、權限帶回、07-03-S10）與 `e2e/task-management/task-new-tabs.spec.ts`（#725 移交的四項：新增任務只能開一個、切到別的頁籤後仍記得未儲存、達上限時的淘汰、全部關閉跳過未儲存的；另加切回還原、失權顯示、取消與關閉的確認、登出清除）。
- **Scenario 標籤**：完整驗證某條驗收標準 Then 的測試，在標題開頭帶 `[03-02-S<n>]`、`[03-01-S54]`、`[07-03-S10]`、`[07-02-S08]` 等 ID。spec 裡沒有規格 ID 的 Scenario 寫 spec 的 Scenario 名稱。同一個 ID 由兩層各驗一半時，兩層都標，並在 `scenario-ledger.json` 記 `owner`。
- **ledger**：
  - 實作期間只為兩層都標了同一個 ID 的情形加 `owner`（例如 `07-02-S08`、`03-02-S01`、`S03`、`S04`、`S05`、`S10`、`S11`、`S12`、`S181`）。
  - `03-01-S54` 與 `07-03-S10` 兩筆指向 #759 的 `partial`，由 `ops` 在歸檔時直接刪除。
  - S47 移交 #760 的 `partial` 由 acceptance-verifier 在驗收時加入（clarification §移出本次的驗收標準）。

## Risks / Trade-offs

- **[前後端各有一份資料集規則]** → 用決策 3 的案例清單鎖住；三個上限只有後端一份，前端從回應讀。#762 的後端重驗以 pytest parametrize 照同一份案例清單（sd 技術待決第 1 列）。
- **[Worker 內的記憶體]** 解析一個檔案時，Worker 裡同時有解碼後的文字與解析出的物件，單檔 200 MB 時 Worker 的堆積仍可能達數百 MB → 一次只跑一個 Worker、答完立刻 `terminate()`；經 `postMessage` 結構化複製的只有摘要與檢視，每個檔案的摘要受整體預算 4,000,000（字元加元素數）限制，主執行緒再驗一次。所以主執行緒為每個檔案保留的資料最多到這個預算；檔數越多，總量仍會跟著增加（見下一條「瀏覽器記憶體」）。
- **[換資料列來源要重讀檔案]** 換到沒摘要過的來源時要再讀一次每個檔案，大檔要等幾秒 → 顯示同一套讀取進度；換回摘要過的來源直接用記住的摘要。這是用時間換主執行緒記憶體的取捨。
- **[預覽每一頁都重讀檔案]** 預覽的每一頁都是一個新的工作，Worker 要重讀、重新解析整個檔案再序列化第一筆紀錄；第一筆紀錄極大、需要很多頁時，每翻一頁都要付一次讀檔與解析的延遲 → 一般紀錄只有一頁；超大紀錄的翻頁延遲以「載入更多」與哨兵元素按需觸發，關閉視窗立刻取消等待中的頁。這是用延遲換主執行緒與 Worker 都不保留整筆紀錄的取捨。
- **[實作上限會把極端檔案判為讀不了]** 超過 1,000 欄的檔案、連必要資料都超過摘要預算的檔案顯示為無法讀取，候選來源只列分數最高的 100 個；預算不足時自動標題文字與對話串偵測列會被捨去（clarification Q21）→ 這些上限遠超過標記資料集的實際形狀，用來擋下會撐爆主執行緒的異常檔案；記在 Q21 供日後調整。
- **[瀏覽器記憶體]** 檔數與合計大小不設上限，多個大檔可能讓分頁記憶體不足 → 主執行緒只留 `File` 參照與摘要，不留紀錄或整段文字；Worker 逐一執行；讀取失敗轉成逐檔說明，不讓整頁壞掉。規格沒有寫上限，這次不設（proposal §Impact「運行」）。
- **[正式環境到得了第二步但建立不了任務]** → clarification Q1–Q11 決議 7 已接受；第二步的「下一步」停用，不會送出任何東西。
- **[`field-error` 搬家可能影響登入、註冊、忘記密碼、設定密碼四個表單]** → 測試跟著元件一起搬，四個表單既有的測試不改斷言、照常全綠。
- **[清除只靠一個訂閱]** 訂閱沒有建立時，內容不會清 → `app-root.tsx` 的訂閱由頁面測試驗證：登出後再登入的人看到空白（spec「登出後下一位看不到上一位的內容」）。effect 卸載時取消訂閱，StrictMode 重跑 effect 不會留下兩個訂閱。
- **[嚴格解碼與規格 Q6 的字面不同]** → clarification Q19 已裁定；spec 有「帶 BOM 或含替代字元的 UTF-8 照常接受」的正向 Scenario。
- **[共用層變更]** → 本單不與其他產品單並行；只新增兩個原語並搬移一個元件，既有元件的行為不變。

## Migration Plan

- 沒有資料表、欄位或 Alembic migration（sd §資料模型異動），字典與 ER 不動。
- 部署：後端與前端同一次部署。舊前端不會呼叫新端點，新前端在新端點不存在時顯示載入失敗面板；兩者先後部署都不會壞。
- 回滾：還原這個 PR。端點只讀設定、前端沒有寫入任何持久狀態，沒有資料需要清理。使用者記憶體裡的頁面內容會隨頁面重新載入消失。
- `creation_options.json` 驗證失敗會讓服務起不來。這是刻意的：CI 的後端測試在合併前就載入同一份檔案。

## Open Questions

無。會影響 spec、做法或拆工的問題都已在 clarification Q1–Q19 定案。
