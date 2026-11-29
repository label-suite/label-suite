# Design

本份只寫實作工作頁籤的技術決策。為什麼做見 `proposal.md` §Why；行為以 `specs/` 為準；畫面、元件位置、語言檔的鍵、token 與 ARIA 細節以 `ui-design.md` 為準；後端與 API 無異動，見 `system-design.md` §分層與類別、`api-contract.md`。下文的「clarification Qn／Dn」指 `clarification.md` 的決議與技術預設，「規格 07-02 Qn」指規格頁回寫後的題號，「D1」等不帶前綴的指本份的決策。

## Context

- 登入後外殼已存在：`frontend/src/app/app-shell-layout.tsx` 是 `features/auth` 與 `features/app-shell` 唯一會合的地方，把結果交給只負責畫的 `components/app-shell/AppShell`；路由在 `handle` 宣告 `navKey`，由 `features/app-shell/route-declaration.ts` 驗證後讀取；快捷鍵總覽的組別由 `handle.shortcutGroups` 宣告（`shortcut-registry.ts`）。
- 登入後的正式頁面只有儀表板；它沒有寫進網址的檢視狀態，用真實頁面最多開出一個頁籤（`system-analysis.md` §範圍 › 可驗收性）。驗收依 clarification Q1 用開發模式的外殼內夾具頁。
- 主要內容區跟著視窗捲動（側欄是 `sticky h-screen`），所以「捲動位置」就是視窗的直向捲動量。
- 登入狀態只有一個查詢（`features/auth/session-query.ts`），`staleTime` 為無限、視窗回焦不重查；主動登出以 `markSignedOut` 寫成 `signedOut`，被動失效由重查回 `signedOut`（`api-contract.md` §登出與任何登入狀態結束時清空頁籤）。
- 前端檔案上限 300 行、函式 80 行、複雜度 15，測試檔只豁免長度（主規格 `code-size-limits`）；本 change 不新增具名豁免，所以模型、外殼接線與畫面元件都要拆檔。
- 不新增套件（`proposal.md` §Impact）：Popover 與 Toast 用既有 `radix-ui`，圖示用 `lucide-react`。

## Goals / Non-Goals

**Goals:**

- 頁籤層完全由路由宣告驅動，新增頁面種類只加宣告與語言檔的鍵（Hard Rule 5）
- 開啟、去重、淘汰、關閉、重開、全部關閉與焦點落點全部是純函式，單元測試逐條覆蓋 `specs/workspace-tabs`
- 用夾具頁在 Vitest 與 Playwright 上驗完 07-02 的 84 條與 07-01 移交的 6 條（含 Q23 新增的一條）

**Non-Goals:**

- 不做頁面本身的檢視狀態寫進網址、各頁的確認對話內容、各頁的攔阻畫面字面（`proposal.md` §What Changes「不包含」）
- 不做跨瀏覽器分頁同步、不把頁籤存到伺服器（規格 07-02 Q7）
- 不引入全域 store 套件，也不做每個頁籤各自的瀏覽器歷史
- 不重新產生 07-02 的流程圖元件與 07-shared 的 Logic Flow（規格頁變更紀錄已註明「流程圖元件未重新生成」，屬規格頁的維護，不在本 change）

## Decisions

### D1. 頁籤狀態是 `features/app-shell` 裡的一個外部 store，持久在 `sessionStorage`（F4 例外的理由）

**決定**：`features/app-shell/workspace-tabs/` 放一個不依賴套件的小型 store（模組層的狀態、`subscribe`／`getSnapshot`，React 端以 `useSyncExternalStore` 讀），每次變更同步寫進 `sessionStorage` 的一個鍵 `labelsuite.workspaceTabs`。存的內容固定為：版本號、擁有者的使用者 id、頁籤陣列（每筆：內部 id、網址、宣告快照〔頁面種類、標題鍵與插值、頁面種類名稱鍵、圖示所屬導覽項、同一性鍵、是否回報未儲存〕、頁面回報的任務名稱（中英各一）、任務編號、最後成為作用中的時間、未儲存旗標、捲動位置）、作用中頁籤 id、最近關閉清單（最多 10 筆，只存重開需要的網址與宣告快照、名稱）。

**F4 的理由**（frontend-agent-rules F4 例外要在 design 寫明）：

| F4 的三個去處   | 為什麼不適用                                                                                                                                       |
| :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| TanStack Query  | 頁籤不是伺服器狀態，沒有任何端點（`api-contract.md`）；放進 query cache 等於假造一個 server 來源                                                   |
| 網址            | 網址只能表達「目前這一頁」的檢視狀態；頁籤清單、其他頁籤的網址、捲動位置、最近關閉都不能進網址，規格 07-02 Q6 也只讓網址承載每個頁籤自己的檢視狀態 |
| 元件 `useState` | 狀態跨路由共用：外殼畫頁籤列、頁面回報名稱與未儲存、`src/app/AppRoot` 在登入狀態結束時清空，而且要撐過外殼卸載（登入頁沒有外殼）與重新整理         |

`sessionStorage` 剛好是規格 07-02 Q7 要的範圍：同一個瀏覽器分頁內重新整理還在、另開分頁從空白開始、關掉分頁即消失。

**替代方案**：(a) Zustand 等套件——要新增依賴，而且需求只有一個 store，拒絕；(b) 外殼 layout 的 React state 加 Context——外殼在登入頁卸載，清空要另外處理 storage，`AppRoot` 也拿不到，拒絕；(c) `localStorage`——跨分頁共享，違反規格 07-02 Q7，拒絕。

**讀寫失敗**：讀到的資料版本不符或形狀不對就當作沒有資料。`sessionStorage` 讀或寫丟出例外時，store 改成「單頁籤模式」：只保留目前這一頁一個頁籤，之後每次換頁都以新頁取代它，最近關閉保持空的，不顯示錯誤（規格 07-02 §邊界情況、`system-design.md` §前端技術要點）。

### D2. 頁面種類以 `handle.workspaceTab` 宣告，宣告的形狀由頁籤層定義、內容由各路由給

**決定**：照 `readRouteDeclaration` 的做法，新增 `readWorkspaceTabDeclaration(handles)`，驗證最深一層的 `handle.workspaceTab`，形狀為：

- `kind`：頁面種類代號（字串，頁籤層不列舉）
- `title`：沒有小標籤的頁面給頁面名稱鍵；有小標籤的頁面給「小標籤規則」——依網址的哪一個查詢參數、各值對到哪個小標籤鍵（試標另帶回合參數做插值），參數缺席時用哪個鍵；外加 `kindNameKey`（篩選比對用的頁面種類名稱，規格 07-02 Q20）
- `taskIdParam`：任務編號取自哪一個路徑參數（名稱退回鏈的最後一層用）
- `iconNavKey`：圖示所屬的導覽項（沿用 `nav-item-style.ts` 的 `NAV_ICONS`）
- `identity`：`"viewState"`（路徑加排序、去空值後的查詢字串）、`"single"`（同種類永遠一個）或 `{ params: [...] }`（路徑參數與指定查詢參數，標記工作區用任務加 `mode`）
- `reportsUnsaved`：是否會回報未儲存變更

宣告的鍵都放 `appShell`（夾具頁放 `devTabFixtures`，見 D9），文字在畫的時候才以目前語言解析，所以換語言整列一起換。頁籤記的是**宣告快照**而不是每次重新比對路由，因為非作用中的頁籤沒有掛載、拿不到它的 `handle`。儀表板加 `{ kind: "dashboard", title: 頁面名稱鍵, identity: "viewState", reportsUnsaved: false, iconNavKey: "dashboard" }`。

路由測試走過 `AppShellLayout` 底下的每一條路由（含開發模式的夾具），缺 `workspaceTab` 或驗證不過就失敗並印出路徑（`specs/workspace-tabs`「外殼內路由缺宣告時測試失敗」）。對應 Hard Rule 5 與 `system-design.md` §前端技術要點「頁面種類由頁面宣告」。

**替代方案**：在頁籤層寫一張「路徑樣式 → 種類」的表——等於外殼列舉頁面，違反 Hard Rule 5，拒絕。

### D3. 開啟規則掛在位置變化上，頁籤層自己的切換一律以取代歷史紀錄的方式導覽

**決定**：外殼不攔截連結點擊；`AppShellLayout` 在每次位置變化時把「目前的頁籤狀態＋新位置＋新位置的宣告」交給純函式 `reconcileLocation`，它回傳下列結果之一，外殼在 `useLayoutEffect` 套用：

| 情況                                                                                         | 判斷                                   | 結果                                                                                                                                          |
| :------------------------------------------------------------------------------------------- | :------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| 頁籤層自己發出的導覽（切換、關閉後換作用中、重開、回到原頁籤）                               | 頁籤層發出前先記下目標網址，位置等於它 | 只更新作用中頁籤，不套開啟規則                                                                                                                |
| 與作用中頁籤**同一個路徑**、只有查詢字串不同（頁內切換子分頁、篩選、翻頁，或上一頁／下一頁） | 路徑相同                               | 新的同一性鍵撞到另一個頁籤 → 切過去、原頁籤留在切換前的網址、顯示「已切換至既有頁籤」；沒撞到 → 更新作用中頁籤的網址                          |
| 瀏覽器上一頁／下一頁（`POP`）落到**不同路徑**                                                | 路徑不同且導覽型別為 `POP`             | 以取代方式導回作用中頁籤的網址，頁籤不增減（規格 07-02 §切換頁籤與狀態還原 第 7 條）                                                          |
| 其他換頁（側欄、頁內連結、通知、程式導覽）                                                   | 路徑不同                               | 依同一性規則：已開著 → 切過去（不提示）；沒開著 → 開新的（必要時淘汰）；8 個都有未儲存 → 擋下並以取代方式導回作用中頁籤的網址、顯示上限那一句 |

位置與頁籤狀態還沒一致的那一次 render（要切過去、要擋下、要導回），內容區不畫 `<Outlet />`，避免被擋下或被切走的那一頁閃一下。頁籤層發出的導覽一律 `replace: true`，所以切換頁籤不會在瀏覽器歷史留下跨頁籤的紀錄。

**取捨**：從連結開新頁籤時，那一次換頁本身是推進歷史的（連結預設行為），所以新頁籤按上一頁會落到舊頁籤的網址，再由 `POP` 那一列導回作用中頁籤——使用者看到的是上一頁在頁籤邊界「不動」，而不是跳到別的頁籤。這滿足規格 07-02 Q13 的「不跳到別的頁籤、不增減頁籤」。

**替代方案**：(a) 在外殼攔截所有站內連結的點擊、改成 `replace` 導覽——連結的歷史會更乾淨，但程式導覽與通知換頁攔不到，等於兩套開啟入口，拒絕；(b) 用 React Router 的 `useBlocker` 擋 `POP`——同一時間只能有一個 blocker，會和之後各頁自己的離開確認（規格 03-02）衝突，拒絕。

### D4. 未儲存只追旗標；關閉流程以頁面登記的確認函式為準

**決定**（clarification Q2、Q4；規格 07-02 Q15、07-01 Q23）：`features/app-shell/index.ts` 對外匯出三個頁面端接口，頁面只經 `index.ts` 使用（F1）：

- 回報任務名稱：頁面把已取得的任務名稱（中、英各自可缺）交給目前頁籤，查不到時回報「查不到」，頁籤退回記下的名稱、再退回任務編號（規格 07-02 §頁籤的標題 第 6 條）
- 回報未儲存：設定或清除目前頁籤的旗標；頁面卸載時**不**清除，旗標一直留到那一頁自己回報清除
- 登記確認：頁面登記一個「問使用者、回傳是否確認」的非同步函式，內容是那一頁自己的確認對話；卸載時取消登記

關閉流程（單一關閉、`Alt+W`、總覽選單的列）：沒有未儲存 → 直接關。有未儲存而且是作用中 → 呼叫登記的確認函式，取消就不動。有未儲存而且不是作用中 → 記下原本作用中的頁籤 → 切過去（取代導覽）→ 等那一頁掛載並登記確認後呼叫它 → 取消就停在那裡；確認就關掉它，並在原本作用中的頁籤還在時切回去、焦點落在它。確認對話開著時，同一個頁籤再收到關閉請求一律忽略（`ui-design.md` §表單與送出）。宣告 `reportsUnsaved` 卻沒有登記確認的頁面，關閉請求一律不關（寧可不關也不丟內容）；夾具頁的測試保證它們都會登記。

淘汰與上限判斷只讀觸發那一刻的旗標（規格 07-02 §邊界情況「淘汰判定只看觸發那一刻」）。全部關閉跳過有旗標的頁籤，不呼叫任何確認函式。

**替代方案**：頁籤層自己畫一個通用的「有未儲存變更，確定關閉？」對話——違反規格 07-02 §未儲存保護 第 6 條「不另外做第二套」，拒絕。

### D5. 關閉鈕與頁籤是兄弟元素，不用 `aria-owns`（決定 `ui-design.md` UQ-1）

**比較**：

| 做法                                                                                                                             | 讀屏器                                                                                                                                   | 規範                                                                                               | 鍵盤                                                 |
| :------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| A. 每個頁籤項目是一個 `role="presentation"` 的包裝，裡面依序是 `role="tab"` 與關閉按鈕，兩者是兄弟，全部放在 `role="tablist"` 裡 | 依 DOM 順序讀「頁籤、關閉 標題」，關閉鈕有自己的名稱                                                                                     | `tablist` 裡出現 `tab` 以外的按鈕，不符合 ARIA 1.2 對 `tablist` 子元素的要求；自動檢查工具會標出來 | Tab 從 roving 頁籤進到它的關閉鈕，再離開頁籤列       |
| B. 頁籤條本身不帶角色，另一個 `role="tablist"` 以 `aria-owns` 擁有所有 `tab`                                                     | 可及性樹裡頁籤被搬到 tablist 下，關閉鈕留在原處，讀屏器讀到的順序和焦點順序分家；WebKit 與 VoiceOver 對 `aria-owns` 的重新掛載支援不一致 | 樹結構合規                                                                                         | 同 A，但讀到關閉鈕時已失去「它屬於哪個頁籤」的上下文 |
| C. 關閉鈕放在 `tab` 裡面（prototype 的做法）                                                                                     | `tab` 的子元素是展示性的，關閉鈕的名稱讀不到                                                                                             | —                                                                                                  | Scenario「關閉按鈕有看得懂的名稱」失敗               |

**決定**：採 A，不加 `aria-owns`。理由：規格 07-02 §鍵盤操作 第 2 條要每個關閉鈕都有讀得到的名稱，A 是唯一在主流讀屏器上「名稱讀得到、順序與焦點一致」的做法；B 換來的只是靜態檢查合規，代價是 VoiceOver 上的實際可用性。只有取得 roving 焦點的頁籤與它的關閉鈕在 Tab 順序裡（其他關閉鈕 `tabIndex=-1`，滑鼠照常點得到）；總覽按鈕放在 `tablist` 外面。本專案 CI 沒有 axe 類的自動檢查，A 的偏離記在 Risks。總覽選單的列採同一個結構：篩選框是 `role="combobox"`、清單是 `role="listbox"`，每列的 `option` 只含圖示與標題，關閉鈕是 `option` 的兄弟（clarification D5、D9）。

### D6. 焦點落點由純函式算出，外殼在 commit 後套用

**決定**：關閉、全部關閉、重開的純函式除了新狀態，還回傳「焦點目標」：某個頁籤、空狀態標題、總覽按鈕或「不動」。規則依規格 07-01 §工作頁籤的位置 第 1–4 條與 clarification D6（`ui-design.md` UQ-2、3、12、13）：

- 關作用中、不是最右邊 → 右邊緊鄰的頁籤；是最右邊 → 左邊緊鄰的頁籤
- 關非作用中 → 不動；焦點原本在被關頁籤的關閉鈕上 → 作用中頁籤
- 確認關閉非作用中的未儲存頁籤 → 原本作用中的頁籤（07-01 Q23）
- 關到零個 → 空狀態標題（`tabIndex=-1`，不在 Tab 順序）。規格 07-01 第 3 條「沒有頁籤可以移焦」指的是沒有頁籤可以接焦點，焦點落在空狀態標題不與它衝突
- 全部關閉 → 最左邊的被跳過頁籤（規格 07-02 §全部關閉 第 3 條只要求「其中一個」，取最左邊是 `ui-design.md` 面板 D4）
- 總覽選單裡關閉一列 → 選單維持開著、焦點移到補位的列（最後一列則上一列，清單變空移到篩選框）；需要確認對話的先關選單；重開與全部關閉後關選單、焦點移到新的作用中頁籤，寬度 767px 以下還給總覽按鈕

外殼以頁籤 id 對應的 ref 在 `useLayoutEffect` 呼叫 `focus()`。

### D7. 捲動與「先顯示上次的內容」

**決定**：切換前把 `window.scrollY` 寫進目前頁籤；目標頁籤的頁面掛載、位置一致後，在下一個 animation frame 捲到記下的位置（頁面內容比記下的位置短時捲到底）。「已載入過的頁籤先顯示上次的內容、同時重新檢查」（規格 07-02 Q18、clarification Q6）由頁面自己的 TanStack Query 快取做到：頁面卸載後快取仍在（預設 `gcTime`），重新掛載時先畫快取、同時重查；重查回無權限或找不到就換成 `BlockedScreen`。會畫攔阻畫面的查詢設 `refetchOnWindowFocus: false`（#721 移交第 2 點）。頁籤層本身不碰任何查詢（`ui-design.md` §資料來源）。夾具頁照同一個模式做（D9），所以這條在夾具上驗得到。

### D8. 快捷鍵：依實體按鍵判斷，只在桌機作用

**決定**：`features/app-shell` 加一個掛在 `document` 的 `keydown` 處理，只在 `useShellViewport()` 為桌機時註冊（clarification D2）：`altKey` 為真、`ctrlKey`／`metaKey` 為假時，`event.code` 為 `Digit1`～`Digit8` 切到那個位置、`KeyW` 關閉作用中、`KeyT` 加 `shiftKey` 重開；焦點在可編輯元素時不處理（沿用 `shortcut-registry.ts` 的 `EDITABLE`，改為匯出共用）。依 `code` 而非 `key` 判斷，所以 macOS `Option`＋數字打出符號時仍切得到（規格 07-02 §快捷鍵 第 5 條）；處理了才 `preventDefault`。

「頁籤」快捷鍵組宣告在外殼那一層 layout route 的 `handle.shortcutGroups`，因此每一個登入後頁面的總覽都有這一組，排在「全域」之後；按鍵帽一律寫 `Alt`（clarification D2）。

### D9. 開發用夾具頁：外殼內、經守門、只在開發模式

**決定**（clarification Q1；`ui-design.md` §元件樹「夾具頁」、§頁面與路由）：

- `router.tsx` 在 `import.meta.env.DEV` 為真時，把 `/dev/tabs` 與六種夾具路由**加進 `AppShellLayout` 的 children**（`RequireAuthRoute` 底下），元件以 `lazy` 載入 `pages/dev-tab-fixtures/`；路由物件與宣告都在同一個 DEV 分支裡，正式建置連同字串一起被剪除
- `devTabFixtures` namespace 在建立 router 的 DEV 分支裡就註冊（不是等夾具頁的 chunk 載入），因為非作用中、沒有掛載的夾具頁籤也要畫得出標題（`specs/frontend-i18n`「夾具頁沒有掛載時夾具頁籤的標題仍畫得出來」）
- 夾具資料是 `pages/dev-tab-fixtures/` 自己的記憶體 store（任務名稱、權限、是否存在、名稱查不到），由目錄頁的控制切換；頁面以 TanStack Query 讀它（不經 `api/`，不送請求），`staleTime: 0`、`refetchOnWindowFocus: false`、`retry: false`，queryFn 回傳區分「可看／無權限／找不到」的結果，第一次載入有短暫延遲讓載入中看得到
- 標記工作區與新增任務夾具有示意輸入欄（輸入即回報未儲存）、示意送出（清除）、夾具自己的確認對話（沿用 `components/ui/dialog.tsx`）並登記確認函式；所有夾具都回報任務名稱
- 夾具的瀏覽器標題由夾具頁自己設，不寫進 `frontend-routing`「每頁設定瀏覽器標題」（clarification D7）
- 頁面名稱夾具 `/dev/tabs/pages/:pageKey`（八條：個人設定、任務列表、新增任務、標記清單、資料集分析列表、使用者管理、角色設定、資料匯入與版本）直接宣告 `appShell` 的 `pageName.*`，系統管理兩頁另宣告 `navKey: systemAdmin`、`adminSubKey`、`roleIndicator`；用來驗收九種頁面名稱與系統管理頁的頁籤列（clarification Q11）。**與 `ui-design.md` 的差異**：該檔 §語言檔的鍵 寫「其餘頁面名稱由各頁落地時加入」、夾具表沒有這八條，依 clarification Q11 由本份取代，ui-design 不改
- 夾具資料只有示意文字，不含任何作答或答案（Hard Rule 6）

**替代方案**：(a) 擴充 `/dev/gallery`——它在外殼與守門之外，頁籤列不存在，拒絕；(b) 以 MSW 假造真實頁面——真實頁面根本還不存在，拒絕。

### D10. 登入狀態結束時清空：在 `src/app/` 觀察登入狀態，不掛在登出按鈕上

**決定**（clarification Q5；`system-design.md` §前端技術要點「登出清空的觸發點」）：

- `features/auth` 加一個只讀快取、不發請求的登入狀態 hook（`useQuery` 加 `enabled: false` 的觀察者，資料來自既有的同一個快取鍵）。`AppRoot` 包住每一條路由（含開發頁），在那裡用它，不會讓不經守門的開發頁多送一個 `GET /api/v1/current-session`
- `AppRoot` 看到登入狀態為 `signedOut` 就呼叫 `features/app-shell` 匯出的清空（頁籤、捲動、最近關閉、擁有者），可重複呼叫。主動登出（`markSignedOut`）、過期與被所有裝置登出（重查回 `signedOut`）、重新整理後才發現已失效，都走這一條
- 外殼讀頁籤狀態時帶入目前登入者的 id，擁有者不同就當作空的並清掉——防住「同一個瀏覽器分頁沒觀察到 `signedOut`、cookie 卻已換成另一個人」的情況，也避免清空晚一個 effect 時前一位的任務名稱閃一下
- `features/app-shell` 仍不 import `features/auth`，兩者只在 `src/app/` 會合（`app-shell-layout.tsx` 開頭的註解、F1）

### D11. Popover 與 Toast 原語

**決定**（`ui-design.md` §元件樹）：

- `components/ui/popover.tsx`：shadcn 的 Popover 寫法包 Radix Popover，開啟時讓使用端決定初始焦點（總覽選單把焦點給篩選框），`Esc` 與點外面關閉並把焦點還給觸發鈕是 Radix 的預設；沒有 variant，元件展示頁一個樣本
- `components/ui/toast.tsx`：包 Radix Toast，宣告 variant 陣列 `success`、`info`、`warning`、`error` 與存續時間 3000／5000／8000／0 毫秒（0 為不自動消失），照 `design/system/components/toast.md` 與 UXC-07；整頁一則，新的一則以新的 key 取代舊的；每則都有關閉鈕，可存取名稱取 `common` 的 `notification.close`；容器 `aria-live="polite"`，不搶焦點
- 頁籤說明：切到既有頁籤與全部關閉跳過用 `info`、上限擋下用 `warning`（clarification D1）；位置是主要內容區底部置中，寬度 767px 以下在底部導覽之上（`ui-design.md` UQ-5）
- `design/system/components/toast.md` 的「程式實作」與 `design/system/screen-inventory.md` 元件表 Toast 列的「程式實作」欄一起改成 `frontend/src/components/ui/toast.tsx`，因為 `scripts/check-component-reuse.mjs` 要求兩處一致；Popover 沒有元件規格，不補（`ui-design.md` §元件樹）

### D12. 其餘技術預設照 clarification 定案

| clarification         | 落在哪裡                                                                                                                                                                                                                                                                               |
| :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D3 淘汰不提示         | 純函式的淘汰結果不產生提示                                                                                                                                                                                                                                                             |
| D4 窄螢幕按鈕「N 頁」 | 總覽觸發鈕依 viewport 選 `overview.countShort`／`overview.count`，可讀名稱一律完整句                                                                                                                                                                                                   |
| D8 0 個頁籤的選單     | 清單位置「沒有開啟的頁籤」、「全部關閉」停用                                                                                                                                                                                                                                           |
| D10 不新增 token      | 小標籤 `--text-label` 加粗、內距間距 `--space-xs`／`--space-sm`、選單陰影 `--shadow-card`；選單寬 320px 放 `components/app-shell/dimensions.ts`；`styles/theme.css` 比照 `--nav-active` 加兩個只指向既有 token 的語意變數（`--color-tab-active-bg`、`--color-tab-hover-bg`），不寫色值 |
| D11 停留提示          | 頁籤元素的原生 `title` 是純文字標題                                                                                                                                                                                                                                                    |
| D12 修飾鍵點擊        | 不攔截點擊（D3），所以帶修飾鍵或非左鍵的點擊由瀏覽器處理，原分頁沒有位置變化；側欄既有的 `isPlainClick` 不變                                                                                                                                                                           |

### D13. 測試分層

- Vitest 單元：純函式（開啟、去重、同一性鍵、淘汰、上限、關閉、焦點落點、重開、全部關閉、清空、擁有者、單頁籤模式、宣告驗證、標題組法與退回鏈、篩選比對）逐條對 `specs/workspace-tabs` 的 Scenario
- Vitest 元件：頁籤列與總覽選單的角色、名稱、鍵盤、焦點；`AppShellLayout` 接上記憶體路由的開啟與關閉流程；快捷鍵處理（含 `code` 與 `key` 不一致）；Popover、Toast 與元件展示頁完整性
- Playwright：`e2e/app-shell/workspace-tabs.spec.ts`，對開發伺服器上的夾具頁跑需要真瀏覽器的部分——捲動、重新整理、另開分頁、`sessionStorage` 被拒（以 init script 讓它丟例外）、被動失效（清掉瀏覽器的 cookie 後換頁）、寬度 375／820／1280px、真實鍵盤；`E2E_TARGET=compose` 只跑 `e2e/public-entry/`，碰不到夾具頁（`proposal.md` §Capabilities 不改 `e2e-testing` 的理由）
- 既有的 `e2e/app-shell/sidebar.spec.ts` 中「快捷鍵總覽只列目前頁面可用的」「手機能完整導覽」的斷言隨 `specs/app-shell-sidebar` 的 MODIFIED 一起改

## Risks / Trade-offs

- [`tablist` 裡有關閉按鈕，不合 ARIA 1.2 的子元素規定（D5）] → 讀屏器實際可用性優先；角色、名稱與 Tab 順序由元件測試固定。日後 CI 加入 axe 類檢查時，這一條要列為已知例外或回頭改做法，不得以關掉規則了事
- [連結開頁籤仍推進一次歷史，上一頁在頁籤邊界看起來不動（D3）] → 滿足規格 07-02 Q13 的可觀察行為；`POP` 導回以 `replace` 進行，不會越積越多
- [宣告 `reportsUnsaved` 的頁面若沒登記確認函式，頁籤關不掉（D4）] → 寧可不關也不丟內容；夾具頁有測試保證登記，之後 03-02、04-02 落地時由各頁的 change 補同樣的測試
- [切回已載入過的頁籤會短暫顯示失權前的內容（規格 07-02 Q18）] → 維護者已接受（clarification Q6）；內容是使用者離開前就看得到的，頁籤層不額外快取任何頁面資料
- [單頁籤模式下「重開剛關閉的」永遠不能點] → 規格 07-02 §邊界情況只要求退回單頁籤、不出錯，這是可接受的退化
- [模型與外殼接線容易超過 300 行／80 行／複雜度 15] → 依 D1–D8 拆檔（store、序列化、同一性、開啟、關閉、焦點、標題各自一檔），不新增具名豁免
- [規格 07-02 的部分 Scenario 只有真實頁面才驗得完整] → 依 clarification 的「移出本次的驗收標準」移交 #730、#763、#777、#759、#738、#782；九種頁面名稱與系統管理頁以頁面名稱夾具在本次驗收（clarification Q11）
- [頁籤層與日後頁面的確認對話、`useBlocker` 互動] → 頁籤層不使用 `useBlocker`（D3），把唯一的 blocker 留給各頁

## Migration Plan

- 純前端；沒有 migration、沒有 API、`backend/openapi.json` 與 `frontend/src/api/generated/` 應與 `main` 相同（Orval 漂移檢查證明）
- 上線後第一次載入，`sessionStorage` 沒有 `labelsuite.workspaceTabs`，從目前這一頁一個頁籤開始；之後格式要改時遞增版本號，讀到舊版本一律當作沒有資料
- 回滾：還原這張 PR 即可。舊版前端不讀 `labelsuite.workspaceTabs`，留在瀏覽器分頁裡的資料不影響任何行為，關掉分頁即消失
- 夾具頁只在開發模式，正式建置的輸出以 `specs/frontend-routing`「正式建置剪除開發頁」驗證不含 `/dev/tabs` 與夾具文字

## Open Questions

規劃時列出的兩題已由維護者 2026-11-29 裁定，記在 clarification Q11、Q12，這裡不再有未決項：

1. 沒有接手 issue 的頁面名稱與系統管理頁 → clarification Q11：九個頁面名稱的鍵（中英，含 05-03 `Data Import & Versions`）在本 change 落地，另加頁面名稱夾具驗收「英文介面的頁面名稱」「資料匯入與版本沒有小標籤」「每一頁都看得到頁籤列」（D9）
2. 回寫後的條目數 → clarification Q12：07-02 回寫後 84 條，維護者再確認維持一張卡、不拆單
