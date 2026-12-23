# System Design

只改前端。後端沒有類別、流程、資料表或權限異動，所以不畫後端的 Class Diagram；「關鍵情境」畫的是瀏覽器裡的先後。待決 1、2、3、4、6 照 system-analysis 的建議定案，待決 5 見 [§待決 5 的查證](#待決-5-的查證)。

## 分層與類別

| 檔案（`frontend/src/`）                                   | 異動 | 做什麼                                                                                                         |
| :-------------------------------------------------------- | :--- | :------------------------------------------------------------------------------------------------------------- |
| `features/app-shell/workspace-tabs/reconcile-location.ts` | 修改 | 新增純函式 `pageStays`，和判斷網址的規則放在一起，共用 `pathOf`、`taskIdFor`、`findSameTab`、`isSameParamsTab` |
| `features/app-shell/index.ts`                             | 修改 | 匯出 `pageStays`                                                                                               |
| `app/workspace-tabs/use-workspace-tabs.ts`                | 修改 | `showPage` 改問 `pageStays`；`useReconcile` 多回傳 `pageTabId`                                                 |
| `app/router.tsx`                                          | 修改 | 標記清單的宣告加 `taskIdParam: { query: "task_id" }`；它沒有小標籤，頁籤的名字不變                             |
| `app/app-shell-layout.tsx`                                | 不改 | `<Outlet>` 的 `key` 維持「使用者加頁籤 id」                                                                    |

```ts
export function pageStays(input: {
  state: WorkspaceTabsState;
  arrival: Arrival;
  /** 上一次判斷完、留在畫面上的那一頁屬於哪個頁籤；頁籤層還要自己導頁時是 null。 */
  pageTabId: string | null;
  sidebarLink: boolean;
  /** 網址是怎麼到的；攔阻的標記工作區以取代換回自己的網址時留著。 */
  navigationType: NavigationKind;
}): boolean;
```

搜過 `features/app-shell/workspace-tabs/`：`isSameParamsTab` 只管用具名參數辨識的頁面，`staysOnPage` 只比路徑，都不能直接用。宣告不必加新欄位（待決 2 的 A 就夠）。

### 一條規則：什麼時候頁面留著

> 作用中的頁籤網址和現在相同，頁面就在。網址不同時，只有**同一個頁籤、同一個路徑、同一個對象，而且這次改變只會改寫這個頁籤**，頁面才留著；其餘照現在先拿掉，判斷完再畫。

「對象」是宣告的 `taskIdParam` 從網址讀出的值，兩邊都從網址算，不看頁籤裡存的；沒有宣告就只看路徑。用具名參數辨識的頁面（標記工作區）先過同樣的頁籤、側欄與攔阻檢查，再由 `isSameParamsTab` 決定。

| 情況                                           | 頁面     | 由哪個條件決定                                                                                                            |
| :--------------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------ |
| 頁面自己搜尋、篩選、換頁、切分頁、整理網址     | 留著     | 全部成立                                                                                                                  |
| 同一個頁籤裡的上一頁、下一頁，對象相同         | 留著     | 同上；按到別的路徑時路徑不同，拿掉後導回                                                                                  |
| 通知之類的連結，同一頁、同一個對象、別的條件   | 留著     | 現在就是改寫這個頁籤；不必分辨是誰點的                                                                                    |
| 側欄連結，同一個路徑、別的條件                 | 拿掉     | `sidebarLink`：會切到別的頁籤或新開；目標就是目前網址時什麼都不變，頁面留著                                               |
| 同一個路徑、另一個對象                         | 拿掉     | 對象不同；頁籤仍改寫（現在的行為），但頁面是新的                                                                          |
| 改成另一個已開頁籤的狀態                       | 拿掉     | `findSameTab` 找到別的頁籤；切過去並顯示說明                                                                              |
| 切到同一種頁面的另一個頁籤                     | 重新掛載 | `key` 不同；網址還沒跟上的那一次由 `pageTabId` 擋下                                                                       |
| 關閉、重開、淘汰後換成另一個頁籤               | 重新掛載 | 同上。被關的頁籤已不在清單，`findSameTab` 找不到它，所以一定要有 `pageTabId`                                              |
| 開新頁籤被擋下、上一頁被導回                   | 拿掉     | 路徑不同，或 `sidebarLink`；頁籤層要導回時 `pageTabId` 是 null                                                            |
| 頁籤正停在無權限或找不到（`blockedIds`）       | 拿掉     | 沒有東西要保留，重新掛載才會照現在重新檢查                                                                                |
| 標記工作區被拒絕後，自己以取代換回上一筆的網址 | 留著     | `navigationType` 是 `REPLACE`，不是使用者再問一次；重建會讓標題失去焦點並多讀一次。上一頁與連結照上一列（design 決策 10） |

**`pageTabId`**：`useReconcile` 每次判斷完設定；`navigateTo` 是 null 時等於作用中的頁籤，否則是 null。它是 React state，和頁籤狀態在同一次畫面更新裡一起變。

**為什麼不會畫著別的頁籤的網址**：頁籤換了而網址還沒換，`pageTabId` 還是舊的，不畫；網址換了而頁籤還沒換，只有「判斷結果一定是改寫這個頁籤」時才畫。**為什麼沒送出的字不會到別的任務**：換頁籤時 `key` 不同，換對象時會有一次不畫，兩種都卸載。`2026-12-23-workspace-tab-content` 的三個 Scenario（邀請 Email、移除成員的對話、沒儲存的設定）不必改。

## 關鍵情境

### Scenario: 打字時頁面留著

```mermaid
sequenceDiagram
  participant U as 使用者
  participant P as 任務列表
  participant R as 路由
  participant S as 外殼
  U->>P: 打「news」，停 0.3 秒
  P->>R: 以取代的方式寫入 keyword，回第一頁
  R->>S: 新網址，頁籤還記著舊的
  S->>S: pageStays：同頁籤、同路徑、同對象、沒撞到
  S->>P: 頁面留著，條件是新的
  S->>S: 判斷完，頁籤改記新網址
  U->>P: 接著打，字與焦點都在
  P-->>U: 舊的列標示忙碌，答案到了換新的列
```

### Scenario: 同一個頁籤換成另一個任務

```mermaid
sequenceDiagram
  participant U as 使用者
  participant S as 外殼
  participant A as 任務 A 的詳情
  participant B as 任務 B 的詳情
  U->>A: 打好邀請 Email，還沒寄
  U->>S: 同一個頁籤的網址變成任務 B
  S->>S: pageStays：對象不同
  S->>A: 卸載
  S->>S: 判斷完，頁籤改記任務 B
  S->>B: 重新掛載，邀請欄是空的
```

## 各頁靠重建才發生的事

| 頁面                           | 現在靠重建                                                       | 之後                                                                                                                                                                                                                                                                                                                                                                     | 檔案（`frontend/src/features/`）                                                                                                                                                                        |
| :----------------------------- | :--------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 任務列表                       | 權限重查的結果（仍可看、重查失敗）只活到下一次改條件             | 必須改。不改的話，「重查失敗」讓之後換條件一直停在錯誤；「仍可看」讓快取裡還在的條件不再重讀。後者平常碰不到，因為條件一換，沒有頁籤用到的快取就被釋放，要有另一個頁籤還留著同樣條件的讀取才看得出來；仍然要改，對不對不該靠快取剛好被釋放。做法：這兩種結果只對重查的那一組條件有效，條件一換就當成沒有重查過，並呼叫既有的 `reset()`。「無權限」與進行中的重查不受影響 | `task-management/task-list/use-task-list.ts`                                                                                                                                                            |
| 任務列表                       | 「這一頁是從無權限開始的」（`startedBlocked`）只在掛載時判斷一次 | 必須改。不改的話，切回無權限的頁籤、第一次讀取失敗之後，改篩選會先閃出「無法開啟任務列表」。條件一換就改成頁籤當下有沒有標成無權限。換語言不算換條件                                                                                                                                                                                                                     | `task-management/task-list/use-task-list.ts`                                                                                                                                                            |
| 使用者管理                     | 失去權限的記號；重查登入狀態失敗時停在骨架，改條件會再試         | 必須改。條件一換就 `reset()`，再讀一次                                                                                                                                                                                                                                                                                                                                   | `admin/user-management/user-management-view.tsx`                                                                                                                                                        |
| 使用者管理                     | 頁碼超過最後一頁時回第一頁，連暫代的舊答案也算                   | 必須改。不改的話，回第一頁的答案還沒到之前，每打一個字都立刻寫進網址，跳過 0.3 秒。只有真的回來的答案（不是 `isPlaceholderData`）才導回第一頁；舊答案是空頁時畫骨架，不畫成「找不到」                                                                                                                                                                                    | `admin/user-management/use-user-list.ts`                                                                                                                                                                |
| 任務詳情                       | 切設定區塊後的播報只在導覽掛載時取一次                           | 必須改，否則 03-03-S80 失效。改成 `current` 一變就取                                                                                                                                                                                                                                                                                                                     | `task-management/task-detail/settings/settings-section-nav.tsx`                                                                                                                                         |
| 任務詳情                       | 切區塊前記「下一次掛載不要重讀」                                 | 必須拿掉 `markSectionSwitch`。設定分頁不再重新掛載，記號會留到下一次進來，害那一次漏讀                                                                                                                                                                                                                                                                                   | `task-management/task-detail/settings/use-task-settings.ts`、`settings-tab.tsx`                                                                                                                         |
| 任務詳情                       | 關頁籤的確認開著時按上一頁，確認跟著消失                         | 必須改。外殼已把那次關閉作廢，對話留著會變成「按了放棄，編輯沒了、頁籤還在」。網址一變就以「繼續編輯」收掉它。這是主規格「內容換了就取消還沒回答的關閉」；其他對話照待決 6 不關                                                                                                                                                                                          | `frontend/src/pages/task-management-task-detail/use-task-detail-unsaved.ts`                                                                                                                             |
| 任務詳情                       | 「審核員被導回」對同一個網址再通知一次                           | 必須改。網址整理好之後清掉 `notifiedFor`                                                                                                                                                                                                                                                                                                                                 | `task-management/task-detail/use-task-detail-params.ts`                                                                                                                                                 |
| 任務詳情                       | 找不到（404）之後，按上一頁回到同一個任務會再讀一次              | 必須改。和無權限一樣把頁籤標成攔阻（`reportBlocked(true)`），頁面規則就會重建它並重讀；讀到任務時既有的程式會清掉標示。比在讀取裡另外清 `denial` 小，也和標記清單相同                                                                                                                                                                                                    | `frontend/src/pages/task-management-task-detail/use-task-detail-tab-marks.ts`                                                                                                                           |
| 任務詳情                       | 停用、移除的影響檢查還沒回來就換頁，結果沒有地方顯示             | 必須改。成員清單的頁碼或每頁筆數一變就放棄那次檢查，並清掉按鈕的載入中；晚到的結果不開對話，也不動新一頁正在做的檢查。檢查被拒絕時的通知與失去權限照舊處理；已經開著的對話不關（待決 6）                                                                                                                                                                                 | `task-management/task-detail/members/member-list-panel.tsx`                                                                                                                                             |
| 任務詳情                       | 切分頁後把焦點還給分頁（`requestTabFocus`）                      | 程式不改。點擊的焦點本來就在；「前往成員管理」與放棄變更仍要靠它。只改註解                                                                                                                                                                                                                                                                                               | `task-management/task-detail/visible-tabs.ts`、`task-detail-tabs.tsx`                                                                                                                                   |
| 標記清單                       | 換頁、改筆數、快速審核、清除篩選後交還焦點（`list-focus`）       | 焦點的程式不改。要求在網址到達而且新的列回來之後才服務，頁面留著也一樣。換頁後焦點到目前頁碼，照它已驗收的行為。挑任務會換對象，照舊重建並把焦點放在任務名稱                                                                                                                                                                                                             | 無；`lib/list-focus.ts` 只有檔頭的說明過時，等 #1385 合併後改那兩句                                                                                                                                     |
| 任務列表、使用者管理、標記清單 | 換條件時，上一組條件的「沒有資料」或失敗不會留在畫面上           | 必須改，規則見表後的「換條件時的載入中」                                                                                                                                                                                                                                                                                                                                 | `task-management/task-list/task-list-area.ts`、`admin/user-management/use-user-list.ts`、`annotation/annotation-list/use-annotation-list.ts`（`areaOf`）；新檔 `frontend/src/lib/use-keeps-old-rows.ts` |
| 四頁共同                       | 換條件後的頁碼、選取                                             | 不受影響：頁碼本來就和條件一起寫進網址，四頁都沒有選取列                                                                                                                                                                                                                                                                                                                 | 無                                                                                                                                                                                                      |
| 四頁共同                       | 讀取失敗                                                         | 錯誤跟著那一組條件的讀取走，換條件就換掉。成員清單換頁讀取失敗會換掉整個分頁，還沒寄出的 Email 不見，和現在相同，不在本單                                                                                                                                                                                                                                                | 無                                                                                                                                                                                                      |
| 任務列表                       | 側欄擋下的說明，第一次篩選後就不見                               | 留到離開這一頁，和 `BlockedNotice` 自己寫的規則一致；重新整理後仍不再出現                                                                                                                                                                                                                                                                                                | 無                                                                                                                                                                                                      |

### 換條件時的載入中（待決 3 的 A）

新的答案回來之前，讀取會先給上一組條件的答案當暫代：

| 原來畫面上是 | 換條件後、答案回來之前                                                                                 |
| :----------- | :----------------------------------------------------------------------------------------------------- |
| 有列         | 舊的列留著並標示忙碌（03-01 §空狀態與載入失敗 第 8 條）                                                |
| 空的         | 換成載入中。**只有真的回來的答案才能說「沒有」**：不然篩到空的再按清除，會對有任務的人閃出「尚無任務」 |
| 失敗         | 換成載入中，不拿更早那一組條件的列來墊                                                                 |

- 「有列」四頁都已經設定好，頁面留著就生效。成員清單至少有一位負責人，不會是空的；換頁失敗時整個分頁換成錯誤，也沒有這個情況
- 後兩列由共用的 `useKeepsOldRows` 判斷，三頁各自在不能留時畫既有的骨架。它記住上一個真的結果是不是失敗，答案一回來就清掉

```ts
/** 暫代的舊答案能不能留在畫面上；不是暫代的答案一律回傳 true。 */
export function useKeepsOldRows(read: {
  isPlaceholderData: boolean;
  isError: boolean;
  /** 目前這份答案有幾列；還沒有答案是 0。 */
  rowCount: number;
}): boolean;
```

## 搜尋框

任務列表與使用者管理各有一份同樣的邏輯，而且有同一個小洞：0.3 秒到了寫入「ab」，網址還沒回到畫面前又打了「c」，畫面收到「ab」時會當成外來的改變，把「c」蓋掉。以前頁面反正會重建，看不出來。

把使用者管理既有的 `useKeywordText` 與 `useApplyKeywordAfterPause` 搬到 `frontend/src/lib/use-keyword-box.ts`，兩頁共用。

```ts
export function useKeywordBox(options: {
  /** 網址上現在的關鍵字。 */
  applied: string;
  /** 停 0.3 秒後寫入，從第一頁開始。 */
  apply: (keyword: string) => void;
  /** 字數上限，由頁面傳入；任務列表傳 200，使用者管理不傳，沒有上限。 */
  maxLength?: number;
}): {
  text: string;
  setText: (text: string) => void;
  /** 去掉頭尾空白、照上限截過的字；頁面每次寫網址都帶它。 */
  keyword: string;
  /** 頁面自己要寫網址之前呼叫；`keyword` 不給就是輸入框的字，清除篩選給空字串。 */
  noteWrite: (keyword?: string) => void;
};
```

「自己寫的字」是一個記號，規則只有三條：

1. **設**：停 0.3 秒、篩選、換頁、每頁筆數與清除篩選都會帶著關鍵字寫網址。要寫的字和 `applied` **不同**就記下它；相同就**清掉記號**，不然舊的記號會留著，之後按上一頁到那個字時會被當成自己寫的
2. **用**：`applied` 改變時，等於記號就不動輸入框；不等於記號，而且和輸入框的 `keyword` 不同，才換成網址的字
3. **清**：`applied` 每改變一次就清掉記號，不論有沒有用到

只整理網址、不帶輸入框的字的寫入（任務列表修正頁碼也是）不呼叫 `noteWrite`。使用者管理修正頁碼走的是同一個換頁，會帶輸入框的字，所以照樣呼叫。

| 情況           | 輸入框                                                                                                                                               |
| :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| 停 0.3 秒      | 字與游標不動，網址跟上                                                                                                                               |
| 結尾有空白     | 空白留著，網址用去掉空白的字；接著打不會黏在一起                                                                                                     |
| 打得很快       | 只有停下來才寫；寫出去之後又打的字留著，再等 0.3 秒寫一次                                                                                            |
| 用輸入法       | 組字中的字留著、組字不中斷。組到一半停 0.3 秒會先用目前的字查一次，和現在相同，不加新規則                                                            |
| 回應很慢       | 輸入框不等回應；舊的列標示忙碌，只有最後一組條件的答案會畫出來                                                                                       |
| 清除篩選       | 立刻清空，還沒寫出去的字也丟掉                                                                                                                       |
| 上一頁、下一頁 | 關鍵字變了就顯示網址的字，丟掉還沒寫出去的。列表改網址都用取代，所以上一頁通常指到別的頁面：外殼導回原頁籤、頁面重建，還沒寫出去的字不見，和現在相同 |
| 撞到另一個頁籤 | 照 07-02 §開啟頁籤與去重 第 4 條切過去，焦點不留在輸入框，還沒寫出去的字不見，和現在相同                                                             |

## 捲動與焦點

03-01、04-01、06-01 都沒有規定換條件或換頁後要捲到哪裡、焦點在哪裡；04-01 只規定從工作區返回時還原捲動。

| 動作                             | 捲動                           | 焦點                                                                                                                         |
| :------------------------------- | :----------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| 搜尋、篩選、每頁筆數             | 不動；內容變短時由瀏覽器收到底 | 留在那個控制項                                                                                                               |
| 滑鼠或鍵盤按下一頁、上一頁、頁碼 | 不動，**不捲到最上面**         | 留在按的那一顆；它因為到底而停用時，移到目前頁碼。標記清單照既有行為，一律到目前頁碼                                         |
| 清除篩選                         | 不動                           | 按鈕自己會消失，移到表格框，和標記清單相同。任務列表的表格框一直都在，立刻移；使用者管理等列回來再移，期間焦點已到別處就不搶 |
| 切分頁、切設定區塊               | 不動                           | 留在分頁或導覽（03-03-S80）                                                                                                  |

- 到底時的焦點改在共用的 `components/ui/pagination.tsx`：按下時焦點在上一頁或下一頁，換頁後那一顆停用了，就把焦點給 `aria-current="page"` 的那一顆。標記清單的焦點接力看到焦點已經移動，就不再動，落點相同
- 清除篩選改在 `task-list-view.tsx`（沿用既有的 `tableRegion`）與使用者管理的新檔 `use-clear-focus.ts`（照同目錄 `use-delete-focus.ts` 的寫法）。空狀態的按鈕會先被骨架換掉，焦點落到 `body` 算「還沒到別處」，照樣移到表格框；答案仍是空的或失敗就不移
- 外殼的捲動還原不改：頁面沒離開畫面就不會還原

## 待決 5 的查證

`reconcile-location.ts` 第 3 列用 `staysOnPage` 只比路徑，任務詳情開著 A 時到達 B 的網址，**確實會把 A 的頁籤改成 B**，不會新開。產品裡沒有從任務詳情連到另一個任務詳情的連結，通知也還沒做，但**用上一頁就碰得到**：任務 A、B 各開一個頁籤，在 A 切過分頁，切到 B 再按上一頁，到達的是 A 較早的網址，而作用中的是 B，B 的頁籤就被改寫成 A。這和 07-02-S25「上一頁只在同一個頁籤內移動」不符，`main` 現在就是這樣。

本單不改它，只保證對象不同時頁面會重建，B 的內容不會留在 A 的畫面上；修正另開一張卡。不能順手把規則改成「對象不同就新開」：標記清單挑任務就是在同一個頁籤裡換對象，已有驗收。

**觀察**（寫進 `acceptance.md`，不算本單的缺陷）：上面這種上一頁會讓 B 的頁籤變成 A。

## 測試

每一項在改之前都要先看到它失敗；打字的測試裡，至少有一次兩個字之間停超過 0.3 秒，並等網址變了才打下一個字，否則在還沒改的 `main` 上也會通過；標「回歸」的是原本就綠、要維持綠。

| 檔案                                                                                                    | 證明什麼                                                                                                                                                                                                                                         |
| :------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/features/app-shell/workspace-tabs/page-stays.test.ts`（新）                               | 上面那張規則表一列一案；「關掉 A 換到同路徑的 B、網址還是 A 的」與「頁籤層正要導頁」各一案                                                                                                                                                       |
| `frontend/src/app/app-shell-layout.page-stays.test.tsx`（新）                                           | 用假頁面記掛載次數與每次畫出時的「頁籤加網址」：自己改條件不重掛、字與焦點還在；上一頁留著；側欄、另一個對象、撞到、關閉、重開、被擋下都重掛；從頭到尾沒有一次畫著別的頁籤的網址                                                                 |
| `frontend/src/app/list-pages-stay.test.tsx`（新）                                                       | 四頁各走一次真的外殼。任務列表、使用者管理用 `userEvent.setup({ delay })` 打超過 0.3 秒的字，輸入框是同一個元素、字完整、沒有「載入中」。四頁用鍵盤換頁（任務詳情是成員清單，並切分頁、邀請 Email 還在；換任務就清空；找不到之後按上一頁會重讀） |
| `frontend/src/lib/use-keyword-box.test.ts`（新）                                                        | 寫出去之後又打的字不被蓋掉；結尾空白；外來的改變會取代；上一頁回到剛寫過的字仍會顯示，中間只換過篩選或頁碼也一樣；清除後立刻打的字留著；寫出和網址相同的字會清掉舊的記號；有上限與沒有上限各一案；組字中不改值                                   |
| `frontend/src/lib/use-keeps-old-rows.test.ts`（新）                                                     | 上一份有列、是空的、失敗各一案；失敗之後真的答案回來，下一次換條件又能留著列                                                                                                                                                                     |
| `frontend/src/features/annotation/annotation-list/use-annotation-list.test.tsx`                         | 篩到空的再換條件而回答很慢時是骨架，不出現兩種空的文案                                                                                                                                                                                           |
| `frontend/src/components/ui/pagination.test.tsx`                                                        | 到底、到頂時焦點到目前頁碼；沒停用時留在原來那顆                                                                                                                                                                                                 |
| `frontend/src/features/task-management/task-list/task-list-states.test.tsx`                             | 重查仍可看之後，換條件再換回來會重讀；重查失敗後換條件會讀新的；從無權限開始、第一次讀取失敗後改篩選，不出現無權限畫面；篩到空的再清除而回答很慢時，從頭到尾沒有「尚無任務」；清除後焦點在表格框                                                 |
| `frontend/src/features/admin/user-management/user-list.test.tsx`                                        | 重查失敗後換條件會再讀；頁碼超過而第一頁還沒回來時，打字仍等 0.3 秒才寫；篩到空的再換條件而回答很慢時畫骨架，不出現「找不到」；從空狀態清除後焦點仍到表格框；清除後焦點在表格框                                                                  |
| `frontend/src/features/task-management/task-detail/settings/settings-tab.test.tsx`                      | 不重掛也播報「已切換到〈區塊〉」，連切兩次各播一次；切區塊不重讀，離開再回來會重讀                                                                                                                                                               |
| `frontend/src/pages/task-management-task-detail/use-task-detail-unsaved.test.ts`                        | 網址變了，還開著的離開確認以「繼續編輯」收掉，編輯還在                                                                                                                                                                                           |
| `frontend/src/features/task-management/task-detail/use-task-detail-params.test.tsx`                     | 同一頁裡第二次到成員管理被導回，再通知一次                                                                                                                                                                                                       |
| `frontend/src/features/task-management/task-detail/members/member-list-panel.test.tsx`                  | 影響檢查進行中換頁，晚到的結果不開對話；新一頁自己的檢查照常                                                                                                                                                                                     |
| `e2e/app-shell/list-page-stays.spec.ts`（新）                                                           | 像人一樣打字的旅程：用 `pressSequentially` 加延遲打一串會跨過 0.3 秒的字（含空白），字完整、焦點在、`scrollY` 不變、沒出現「載入中」；接著用鍵盤換頁到底                                                                                         |
| `task-detail-page.tabs.test.tsx`、`e2e/task-management/task-detail-two-tasks.spec.ts`、標記工作區的測試 | 回歸                                                                                                                                                                                                                                             |

e2e 設定與 CI 只裝 Chromium，加 WebKit 要動 CI，不在本單。CI 以 Chromium 跑這個旅程；WebKit 由驗收者用倉庫外的暫時設定跑**同一個檔**，指令與結果寫進 `acceptance.md`。

### 要刻意改的舊測試

規劃時照上面的規則暫時改過外殼（已還原），跑外殼、頁籤、路由、任務列表、任務詳情與標記清單的頁面測試：546 個過 544 個，失敗的就是前兩列。其餘 feature 與 e2e 沒有跑，也沒有在瀏覽器驗這一版規則。

| 檔案（`frontend/src/`）                                                       | 測試                                                                          | 怎麼改                                                                                     |
| :---------------------------------------------------------------------------- | :---------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| `app/app-shell-layout.tabs.test.tsx`                                          | still closes after a same-path POP redrew the page with its confirmation open | 頁面不再重畫，假頁面的對話會留著。改成斷言那次關閉作廢、之後的回答不關頁籤，再按一次會重問 |
| `app/router.test.tsx`                                                         | declares the annotation list's sidebar item and workspace tab                 | 宣告多了 `taskIdParam`                                                                     |
| `features/task-management/task-detail/settings/use-task-settings.test.tsx`    | reads again on mount after a tab switch, but not after a section switch       | 拿掉 `markSectionSwitch` 那一半                                                            |
| `features/task-management/task-detail/settings/settings-section-nav.test.tsx` | 切換區塊會播報                                                                | 改成同一個導覽換 `current`                                                                 |
| `features/task-management/task-detail/task-detail-tabs.test.tsx`              | keeps focus on the tab switched to when the shell draws the page anew         | 改成不重掛，焦點仍在切過去的分頁                                                           |
| `features/annotation/annotation-list/annotation-list-card.test.tsx`           | keeps focus on the current page's button…through each unmount                 | 假外殼改成不拿下頁面，落點不變                                                             |

## 給同時開發的單

- 不改 `annotation-workspace/`、`components/answer-controls/`（#778），也不改 `frontend/src/api/`、`features/auth/`（#1385）
- 新的外殼測試都放新檔。`app-shell-layout.tabs.test.tsx` 與 `lib/list-focus.ts` 的小改等 #1385 合併後才做；實作本來就排在它之後

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

| 節                     | 異動     | 摘要                                                                                                                                                                                                       |
| :--------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §路由                  | 已改     | 「工作頁籤」段補上頁面留著與重新掛載的條件                                                                                                                                                                 |
| §決策紀錄              | 已改     | 加一列                                                                                                                                                                                                     |
| §頁面與功能元件、§目錄 | 實作時改 | 由 `frontend-developer` 依程式校正：任務詳情列提到「跨頁面重新掛載」的三處、使用者管理與任務列表的搜尋框改寫成共用的 `use-keyword-box`；三個列表的「改條件時保留目前的列」補上原來是空的或失敗時換成載入中 |

`backend-modules.mdx` 不動。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動（指 `backend/app/core/`）。

## 權限檢查點

不變。無權限的頁籤照舊在切回時重新檢查；測試集答案不受影響，沒有新的資料送到前端。
