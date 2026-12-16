# Design

## Context

動機見 `proposal.md` §Why；行為見本 change 的 spec delta（`task-detail`、`task-overview`、`workspace-tabs`、`frontend-routing`、`frontend-i18n`、`component-gallery`）。後端的分層、授權落點、欄位 allowlist 與 Sequence 圖已在 `system-design.md`，端點契約在 `api-contract.md` §getTask，畫面、元件樹與文案在 `ui-design.md`，裁定在 `clarification.md` Q1–Q16、P1–P4。本文件只寫那幾份留給 design 的決定，以及跨前後端的做法。

現況中影響做法的幾件事：

- `features/app-shell/workspace-tabs/` 的宣告（`declaration.ts`）只認路徑參數的 `taskIdParam`，小標籤規則只能依參數的**完整值**選小標籤，回合數要另一個參數插值（`interpolate`）；任務名稱是 `{ zh, en }` 兩個值（`tab-model.ts` 的 `TaskName`、`tab-title.ts` 的 `resolveTaskName`），保存格式 `serialization.ts` 的 `FORMAT_VERSION = 1`。
- 頁籤的 runtime 標記 `freshIds` 只記「這次到達才新開、還沒有最終結果」的頁籤，重新整理後還原的頁籤不算 fresh；任務列表與個人設定以它決定「帶走」或「顯示無權限」（`pages/task-management-task-list/use-task-list-tab-marks.ts`）。
- `app/query-client.ts` 的預設已是不重試、不在回焦與恢復連線時重讀（#721 移交的 Q9 已在全域落地）。
- `features/task-management` 依 F1 不得 import `features/app-shell`；頁籤標記與通知在頁面層接上（任務列表的做法）。
- `components/ui/content-tabs.tsx` 有連結型與按鈕型，沒有鍵盤巡覽；`components/ui/` 沒有 breadcrumb。

## Goals / Non-Goals

**Goals:**

- 任務詳情的讀取只有 `getTask` 一個來源，進不進得來、分頁列、標頭與概覽都依同一次回應畫出（api-contract §定案說明）。
- 頁籤層的兩項擴充（查詢參數的任務編號、帶數字的小標籤）與單一任務名稱，仍只靠宣告運作，頁籤層不認得任務詳情（Hard Rule 5）。
- 後續五個分頁的子卡只需在分頁外框裡放內容、登記自己的網址參數與讀取，不改外殼。

**Non-Goals:**

- 不建回合、試標輪、IAA 或資料集總筆數的儲存（clarification §可行性；屬 #768、#737）。
- 不實作任何分頁的內容、推進操作或條件判斷；`ConditionList` 只以元件測試驗三種狀態，不接資料。
- 不改 `backend/app/core/`、資料表、`frontend/src/app/query-client.ts` 與 `frontend/src/lib/use-page-params.ts`。

## Decisions

### D1 後端照 system-design 落地，router 必要時拆成套件

`getTask` 的元件、授權點、交易與欄位照 `system-design.md` §元件清單、§權限檢查點、§交易與 session，契約照 `api-contract.md` §getTask，不在此重寫。`router.py` 現在 354 行，加上 `get_task` 若超過 B11 的 400 計數行，照 SD-5 改成 `router/` 套件（`__init__.py` 組裝、`listing.py`、`creation.py`、`detail.py`），路徑與 operationId 不變；判斷以 `backend/tests/unit/test_size_limits.py` 為準。

- 替代：在 `router.py` 加 `EXEMPTIONS`。不採用：B11 禁止新增例外。

### D2 頁籤宣告的兩項擴充

- **任務編號來源**：`taskIdParam` 的型別改成 `string | { query: string }`。字串仍是路徑參數（既有宣告不動），`{ query: "task_id" }` 讀查詢參數。`taskIdFor` 收網址（路徑參數與查詢字串），依型別取值。
- **帶數字的小標籤**：`ChipRule` 加可選的 `numbered: { prefix: string; chip: ChipValue; name: string }`。參數值是 `prefix` 加正整數（`^r[1-9][0-9]*$` 這類，前綴取自宣告、數字段固定為正整數）時選 `chip`，並以 `name`（例如 `round`）插值那個數字；`values` 的完整值比對優先，其他一律 `fallback`。既有的 `interpolate`（從另一個參數插值）保留，夾具頁沿用。
- 任務詳情的宣告：`kind: "taskDetail"`、小標籤規則 `param: "ap_stage"`、`values: { official: 正式/primary }`、`numbered: { prefix: "r", chip: 試標 R{round}/warning, name: "round" }`、`fallback: 詳情/neutral`、`kindNameKey` 為「任務詳情」、`taskIdParam: { query: "task_id" }`、`identity: "viewState"`、`reportsUnsaved: true`（07-02 §未儲存保護 第 4 條；本次恆回報沒有未儲存變更）。
- 替代 A：宣告裡放正規表示式。不採用：宣告是資料，放任意 regex 讓宣告的驗證與測試都變難，也開了 ReDoS 的口。
- 替代 B：回合數另開 `ap_round` 參數，沿用 `interpolate`。不採用：規格 03-03 §網址 第 10 條與 Q62、原型 `shared/sidebar.js:840` 都是 `ap_stage=r<n>` 一個參數，拆開會讓網址與規格不一致。

### D3 任務名稱改成單一值，保存格式升版

- `TaskName` 改成 `string | null`；`reportTaskName` 收 `{ name: string } | "unavailable"`；`resolveTaskName(taskName, taskId)` 依序回報的名稱、記下的名稱、任務編號，不再看語言；`tabTitle` 三者都沒有時用頁面種類名稱（既有行為）。夾具頁 `pages/dev-tab-fixtures/` 改成回報單一名稱。
- `FORMAT_VERSION` 1 → 2。讀到第 1 版的保存資料依既有規則當成沒有資料（spec「舊格式的保存資料當成沒有資料」）。
- 替代：讀第 1 版時把 `zh ?? en` 轉成單一名稱。不採用：保存只在 `sessionStorage`、只活在一個瀏覽器分頁，部署後最多讓仍開著的分頁重開一次頁籤；為一次性的轉換留一段永遠要測的讀舊格式程式不划算。風險見下。

### D4 「這一頁已經開著」以頁面層的記憶體登記判斷

clarification Q6：這個工作頁籤自本次頁面載入以來曾成功顯示過這個任務，才算已經開著。

- 新增 `frontend/src/pages/task-management-task-detail/shown-tasks.ts`：模組層級的 `Set`，鍵是「頁籤 id ＋ 任務編號」；`getTask` 回 `200` 並畫出內容時登記，`hasShown(tabId, taskId)` 查詢；另匯出只給測試用的清空函式。記憶體裡的值在重新整理時自然消失，符合「重新整理算直接打開」。
- `use-task-detail-tab-marks.ts`（頁面層）依讀取結果做頁籤動作：`403` 而沒登記過 → `removeTab(activeId)`，以取代的方式 `navigate("/task-management/task-list", { state: { taskDetailDenied: true } })`，由外殼的開啟規則依同一性切到或開啟任務列表頁籤（Q7）；`403` 而登記過 → `reportBlocked(true)`、畫無權限面板；`404` → 畫找不到、不移除頁籤；`200` → 登記、`reportTaskName({ name })`、`reportBlocked(false)`、`consumeFresh`。讀取前 `reportTaskName("unavailable")` 不動記下的名稱。
- 替代 A：沿用 `freshIds`。不採用：重新整理後還原的頁籤不是 fresh，會被當成已經開著而顯示無權限面板，與 Q6 相反。
- 替代 B：在頁籤 store 加 runtime 欄位 `shownIds`。不採用：「顯示過哪個任務」是任務詳情自己的語意，放進共用層要讓頁籤層認得任務，違反 D2 的目標；改共用層也讓本單和其他動到 `features/app-shell` 的單不能並行。
- 替代 C：存在 `sessionStorage`。不採用：重新整理後仍在，違反 Q6。

### D5 讀取策略沿用全域預設，切分頁與切回時明確重讀

- `features/task-management/task-detail/use-task-detail.ts` 包生成的 `useGetTask`，不覆寫 `refetchOnWindowFocus`、`refetchOnReconnect`、`retry`：`createQueryClient()` 的預設已全部關掉，#721 移交的要求不必在這一頁另設；以頁面測試斷言回焦不重讀（spec「權限恢復也不自動換回」）。
- 頁內切分頁與切回這個工作頁籤時呼叫 `refetch()`：hook 收一個「檢查鍵」（作用中頁籤 id 加 D7 整理後的 `tab` 值，不是網址上的原值，所以 `tab=nope` 被拿掉時不多讀一次），值改變就重讀，**第一次執行略過**（掛載時的讀取已由 `refetchOnMount` 負責，不重複）。重讀期間保留上一次的資料，所以標頭與分頁列不閃（spec「切分頁時標頭與分頁列照常」）。
- 收到 `403`、`404` 時先把拒絕記在 hook 自己的 state（`denial: "denied" | "notFound"`，連同當時的 `taskId`），同一次 render 把查詢設成 `enabled: false`，**之後**才以 `queryClient.removeQueries({ queryKey: getGetTaskQueryKey(taskId) })` 丟掉這個任務的快取（A9），不 `clear()`。順序照 `features/task-management/task-list/use-task-list.ts` 的 `enabled: reading`（第 91 行起）與 `removeQueries`（第 127 行）、`features/account-profile/use-profile-data.ts`（第 73、95 行）：先停掉查詢再丟快取，否則移除後的下一次 render 會以空快取再送一次請求、把模型從拒絕帶回載入中。拒絕狀態在 `taskId` 改變或 `retryAll` 時才清掉。
- 「重試」（整頁與分頁兩種）呼叫同一個 `retryAll()`：清掉拒絕狀態後 `refetchQueries({ predicate })`，`predicate` 檢查查詢鍵的第一段是字串，且等於 `getGetTaskQueryKey(taskId)[0]`（Orval 產生的網址 `/api/v1/tasks/{taskId}`）或以它加 `/` 開頭；任務列表的 `/api/v1/tasks` 與別的任務不會被重讀。之後分頁的讀取只要路徑在 `/api/v1/tasks/{taskId}/` 底下就自動被涵蓋（Q16）。不呼叫 `window.location.reload()`。
- 替代：在這個 hook 設 `refetchOnWindowFocus: false`。不採用：與全域預設重複，`frontend-api-client` 規定只有例外才在 hook 設這兩項。

### D6 功能層回一個模型，頁面層接頁籤與通知

依 F1 與任務列表的做法：

- `features/task-management/task-detail/use-task-detail.ts` 回 `TaskDetailModel`：`{ kind: "loading" } | { kind: "ready", task } | { kind: "notFound", taskId: string | null } | { kind: "denied", taskId } | { kind: "error" }`，加上 `retryAll`。`task_id` 缺少時直接是 `notFound`、不送請求。
- `TaskDetailView` 只依模型與網址畫畫面；需要通知時呼叫 props 傳進來的 `notify`（頁面層給 `showToast`），需要整頁畫面時由頁面層決定畫 `BlockedScreen`。
- 頁面層 `pages/task-management-task-detail/task-detail-page.tsx` 組合：設定瀏覽器標題、取作用中頁籤 id、呼叫 `useTaskDetailTabMarks`、在 `denied`（已開著）與 `notFound` 時畫 `BlockedScreen`（`headingLevel={2}`，保留標頭的 h1「任務詳情」），其餘畫 `TaskDetailView`。

### D7 網址狀態由功能層的一個 hook 管理

`features/task-management/task-detail/use-task-detail-params.ts`：

- 讀 `task_id`、`tab`、`ap_stage`。`tab` 不在六個值或等於 `overview` → 以 `replace` 拿掉；切分頁以 `push` 寫入（概覽時拿掉 `tab`）。
- `ap_stage` 由外殼認領、只讀：符合 `official` 或 `r` 加正整數就保留，**不論 `tab` 是哪一個**；否則以 `replace` 拿掉（clarification Q17）。它雖然以 `ap_` 開頭，不屬於標記進度分頁的參數，任何分頁的整理規則都不得動它。
- 外殼只整理 `tab` 與 `ap_stage`；其他參數（`mm_`、`ap_` 其餘、`ar_`、`wl_`、`section` 與不認識的鍵）原樣保留、不驗證，由各分頁子卡落地時自己認領與整理（clarification Q17）。唯一的例外是下一項：生效角色不含專案負責人而被導回概覽時，連同 `tab` 一併拿掉 `mm_page`、`mm_limit`（S03、規格 03-03 §網址 第 8 條）。本次不建字首登記表。
- 生效角色不含專案負責人而 `tab=member-management` → 以 `replace` 拿掉 `tab`、`mm_page`、`mm_limit`，並呼叫 `notify` 一次（S03）。這一步要等 `getTask` 回 `200` 才做，角色未知前不改寫網址。
- 寫入時保留不認識的參數與順序，只動自己管的鍵；不使用 `lib/use-page-params`（本次沒有頁碼式清單，子卡用它）。

### D8 概覽由純函式推導

`overview/overview-model.ts` 的 `overviewModel(status, viewer)` 回六塊的呈現：節點位置、判定框字面鍵、四張數字卡（本次一律 `—`）、樣本池（`總筆數 —`、沒有區段）、「下一步」卡片（狀態句鍵、按鈕清單與各自的變體、停用、說明鍵、是否顯示條件清單位置）、回合歷程的空白說明鍵。

- 按鈕組依狀態（spec「下一步卡片依狀態給出狀態句與按鈕」）；`canManageLifecycle` 為否時全部停用。生效角色含專案負責人 → 說明「推進操作尚未開放」、卡身「這個動作需要的條件尚未開放。」、不加「（唯讀）」；不含 → 加「（唯讀）」、說明「只有專案負責人能操作」、沒有卡身（Q5、Q8）。專案負責人兼審核員以專案負責人呈現。
- 標頭的階段文字與四節點共用 `task-detail/stage-label.ts` 的同一個對照（§共用任務標頭 第 6 條）。
- 元件只依模型畫，模型以 unit 測試把五個狀態乘兩種角色各驗一次。

### D9 Breadcrumb 原語與 Content Tabs 的方向鍵

- `frontend/src/components/ui/breadcrumb.tsx`：`Breadcrumb`（`nav`，必填 `aria-label`）、`BreadcrumbList`、`BreadcrumbItem`、`BreadcrumbLink`（`asChild` 給 router 的 `Link`）、`BreadcrumbPage`（`aria-current="page"`、單行截斷、`title` 是完整文字）、`BreadcrumbSeparator`（內容由使用處給，`aria-hidden`）。不做省略號節點與下拉，原型沒有。
- 同步 `design/system/components/breadcrumb.md` 的「程式實作」、`design/system/screen-inventory.md` 的 Breadcrumb 列與 `design/system/MASTER.md` 的對照表；元件展示頁在 Sheet 與 Content Tabs 之間加 Breadcrumb 區塊（區塊 26 → 27），放在新檔 `pages/dev-gallery/navigation-sections.tsx`，避免 `dev-gallery-page.tsx` 超過行數上限。
- `content-tabs.tsx` 的 `ContentTabs` 加可選的 `arrowKeys`（只適用連結型）：以 context 讓 `ContentTab` 在 `arrowKeys` 時把 `tabIndex` 設成選中 0、其餘 -1；容器的 `keydown` 在沒有修飾鍵時處理左右鍵，移動焦點並觸發那個分頁的點擊（頭尾循環）；選中的分頁在掛載與改變時 `scrollIntoView({ block: "nearest", inline: "nearest" })`。預設關閉，既有使用處不變。`design/system/components/content-tabs.md` 的「程式實作」記下這個選項。
- 替代：方向鍵寫在 `task-detail-tabs.tsx` 裡。不採用：`content-tabs.md` 已把鍵盤巡覽列為元件的行為，其他頁之後用到不該各寫一次。

### D10 語言檔 `taskDetail` 啟動時載入

新增 `frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json`，登記成啟動時載入（與 `taskList`、`taskNew` 同），字面照 ui-design §文案。標頭的階段文字與四節點共用 `taskDetail` 的四個新鍵（草稿／試標階段／正式標記中／已完成，`Draft`／`Trial stage`／`Official run in progress`／`Completed`）：它們和 `taskList` 的狀態名稱不同（「試標階段」不是任何一個狀態名稱，正式標記中的英文也不同），只有逐字相同的字面才沿用別組的鍵；被拒通知沿用 `taskList.detailDenied`，頁籤小標籤沿用 `appShell` 的 `workspaceTabs.chip.detail`、`chip.dryRun`（插值名 `round`）、`chip.official`，頁面種類名稱沿用 `workspaceTabs.kindName.taskDetail`；`appShell` 不加鍵。

- 替代：依路由延遲載入。不採用：頁籤列需要的字面已在啟動時載入的 `appShell`，但延遲載入讓第一次進頁多一段沒有文字的時間，也和任務列表、新增任務的做法不同；這組字面很小，啟動時載入的成本可忽略。

### D11 E2E 的資料與檔案

- 任務與成員以 `e2e/shared/task_db.py` 直接寫資料庫（既有做法）；加一個 `set-member` 指令改成員的角色與狀態（`active`、`invited`、`disabled`、`removed`，照 `backend/app/modules/task/models/memberships.py` 的 `MEMBERSHIP_STATUSES` 與資料庫的 CHECK），供 S07、S54 與「整個被移出」的旅程在頁面開著時改權限。對應的 TypeScript 包裝加在 `e2e/shared/tasks.ts`。
- 旅程分三個檔，避免單檔過長：`e2e/task-management/task-detail.spec.ts`（進入、標頭、分頁、網址、概覽、寬度）、`task-detail-access.spec.ts`（`403`、`404`、找不到、無權限面板、帶回任務列表、07-03-S09、06-02-S42／S44／S81）、`task-detail-tabs.spec.ts`（#725 的工作頁籤旅程與 07-02-S23／S24／S25、07-01-S11、03-01 與 03-02 的到達端）。

### D12 Scenario ledger 與 ID 標註

依 clarification §移出本次的驗收標準與 Q18：

- **moved**（本單一點都驗不到或沒有帶 ID 的驗證，測試不標 ID）：S24、S58、S59、S60、S61、S62、S240、S241、S331 → #768；S49 → #764；S50、S69 → #771（S69 的 Scenario 從本單 delta 拿掉）。S49、S50 的分頁錯誤外框本單仍以不帶 ID 的元件測試驗，但那不是完整驗證。
- **partial**（本單驗到一半，E2E 標 ID）：一筆只能指一個 issue；clarification 寫「依 design D12 各指一張分頁子卡」的列，取 Given 或 When 指名的分頁所屬的子卡，沒有指名的取最先落地的 #764。

| Scenario                     | issue | 本單驗到哪裡                                         |
| :--------------------------- | :---- | :--------------------------------------------------- |
| S12、S15、S20、S21、S66、S68 | 768   | 版面、字面、沒有值的呈現（回合後綴與回合資料待接手） |
| S18                          | 768   | `—`；note 另寫總筆數待 #737                          |
| S56                          | 737   | 數字卡與樣本池的 `—`、沒有回合列                     |
| S53                          | 764   | 設定分頁的網址與外殼                                 |
| S55、S71                     | 766   | 網址的分頁座標保留                                   |
| S28、S72、S335               | 770   | 分頁參數保留、座標、小標籤規則                       |
| S25、S26、S52、S73、S333     | 771   | 網址參數保留、分頁外殼、寬度                         |

- **本單完整驗收**（Q18）：S27、S48、S51 與其餘不在上兩表的列。
- **ID 標註**（Q18、testing-agent-rules T3）：Vitest 元件與頁面測試只在「唯一完整驗證」時標 ID，本單只有 S63（條件三種圖示，只能以固定的元件 props 驗）；其餘完整驗收與 partial 的 ID 標在 E2E；moved 的（含 S49、S50）任何測試都不標。
- 指向 #763 的既有項目在驗完後處理：`07-02-S23`、`07-02-S24`、`07-02-S25`、`06-02-S42`、`06-02-S44`、`06-02-S81`、`03-01-S50`、`03-01-S51`、`03-01-S53`、`03-01-S64`、`03-01-S67`、`03-02-S203` 整筆移除（測試帶 ID、完整驗證）；兩層都完整驗同一個 ID 時改成 `owner`。`07-02-S64` 不動（Q13）。

## Risks / Trade-offs

- [部署後仍開著的瀏覽器分頁讀到第 1 版的頁籤保存資料，頁籤列只剩目前這一頁] → 只發生一次、只影響 `sessionStorage`；spec 以 Scenario 寫明這個結果，PR 本文列為已知影響。
- [`shown-tasks.ts` 的模組狀態在測試之間殘留] → 匯出只給測試用的清空函式，頁面測試的 `beforeEach` 呼叫；登出時頁籤 id 全部換新，殘留的鍵不會命中。
- [`canManageLifecycle` 恆為否，專案負責人在 #768 之前只看得到停用的推進按鈕] → clarification Q5 已接受；說明寫「推進操作尚未開放」，不讓人以為是權限問題。
- [三個權限布林與進得來的判定可能讀到不同版本的矩陣] → system-design SD-2 已接受，下一次讀取就一致。
- [`router.py` 拆套件會動到列表、建立與封存的 handler] → 只搬檔，不改程式；既有的整合測試全綠才算完成（D1）。
- [非草稿狀態沒有回合資料時的字面只在測試資料出現] → #768 之前正式資料只會有草稿；字面列在 PR「待維護者確認」。

## Migration Plan

- 沒有資料庫異動、沒有 migration。部署順序沒有限制：舊前端不呼叫 `getTask`；新前端在舊後端上讀 `getTask` 會拿到 `404`，畫找不到，不會壞（但正常部署前後端同版）。
- 回滾：還原本單的 commit 即可；前端回滾後頁籤保存格式回到第 1 版，第 2 版的保存資料依同一條規則當成沒有資料，只影響當時開著的分頁一次。
