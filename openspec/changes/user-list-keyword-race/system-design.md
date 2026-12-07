# System Design

本次是前端缺陷修正（issue #952）：**沒有後端異動**，沒有 Router、Service、Repository、Model、Pydantic schema 的新增或修改，沒有資料模型異動，也沒有 API 變更（見 `api-contract.md`）。以下只在設計層描述前端狀態流，不含程式碼。

## 分層與類別

後端分層：本次不適用。前端涉及的元件與職責（沿用，不新增共用元件）：

```mermaid
classDiagram
  class UserManagementView
  class UserListToolbar {
    text : string
    onTextChange(text)
    onRoleChange(role)
    onStatusChange(status)
  }
  class UserListPagination {
    onPageChange(page)
    onLimitChange(limit)
  }
  class useUserListParams {
    params
    text : string
    setText(text)
    setRole(role)
    setStatus(status)
    setLimit(limit)
    setPage(page)
    clearFilters()
  }
  UserManagementView --> UserListToolbar
  UserManagementView --> UserListPagination
  UserManagementView --> useUserListParams
  useUserListParams --> ReactRouterSearchParams : 讀寫網址
```

- `useUserListParams`（修正後）：持有搜尋框文字 `text` 與 `setText`，以及 300ms 延遲（`SEARCH_DELAY_MS`，計時器用 `useEffectEvent` 取最新的 `update`，不因 `update` 換身分而重啟）；不再有 `setQuery`。所有變更仍走同一條 `update`，但 `q` 預設取 `text` trim 後的值，除非該次變更自己帶 `q`。網址 `q` 與上一次渲染相比真的變了，且與 `text` 不同時，才把 `text` 改成網址值（返回上一頁等外部改變）。`clearFilters` 清空 `text` 並寫入空 `q`。
- `UserListToolbar`（修正後）：不再有 `q`、`applied`、`onQueryChange`；只收 `text`（prop）與 `onTextChange`，是純受控輸入，沒有本地計時器。
- 角色、狀態、每頁筆數、換頁、清除篩選都不經過搜尋框的延遲，立即寫網址。

## 缺陷成因假說（待失敗測試確認）

兩個結構性弱點，假說 1 已由失敗測試重現，假說 2 未在 jsdom 重現（見 tasks 1.3），修正仍一併移除它：

1. **寫入來源錯位**：篩選／換頁／每頁筆數寫網址時，`q` 取自「網址上目前的值」。搜尋框已清空但 300ms 未到時，網址仍是舊關鍵字，所以被整串寫回「舊關鍵字 + 新條件」，與規格 06-01 §帳號列表 第 5、6 條（保留「目前的關鍵字」，即搜尋框當下顯示的文字）不符。
2. **鏡像比對的外部改變判斷（未在 jsdom 重現）**：「網址 `q` ≠ `applied`」同時被用來判斷「外部改變」與「自己剛寫入、網址還沒跟上」。計時器觸發時先 `setApplied("")` 再寫網址；只要有任何一次渲染看到「網址仍是舊值、`applied` 已是新值」（路由更新晚於本地狀態，或網址在篩選寫入後才落地），就會被當成外部改變，把搜尋框與 `applied` 改回舊關鍵字，並在下一次渲染一併送出舊關鍵字的查詢。另一個可能的放大因素：`useSearchParams` 的 setter 隨網址改變而換身分，`onQueryChange` 因此換身分，會使計時器的 effect 重置。

兩者的精確先後（計時器觸發、路由更新、渲染）用元件測試重現後確認，不在這裡下定論。

## 前端狀態流設計（修正方向）

原則：搜尋框當下顯示的文字，就是「目前的關鍵字」；網址是它的結果，不是它的來源。

- **單一寫入路徑帶著關鍵字**：任何非關鍵字的變更（角色、狀態、每頁筆數、換頁）寫網址時，`q` 取搜尋框當下 trim 後的文字，不取網址舊值；「清除篩選」把關鍵字與兩個篩選一併清空，並使待套用的計時器作廢（第 5 條）。換頁元件不在搜尋框內，所以「待套用的關鍵字」需由 params hook 與搜尋框共同可見（例如把輸入中文字提升到 hook 或 view 持有，由 hook 的 `update` 合併），而不是靠網址轉達。
- **外部改變的判斷只看「網址 `q` 是否真的變了」**：比較前一次渲染的網址值，而不是與 `applied` 比較，這樣「自己剛寫入、網址還沒跟上」不再被誤判成外部改變；清除篩選、上一頁等真正的外部變更仍會覆蓋搜尋框。
- **計時器不因 setter 換身分而重置**：讓計時器的觸發不依賴會變身分的 callback（或以穩定參考呼叫最新的 callback）。
- 已定案：修在 hook，三點都採用（見上方「修正後」）。

### 時序（修正後的期望）

```mermaid
sequenceDiagram
  participant User as 使用者
  participant Box as 搜尋框 (受控輸入)
  participant Hook as useUserListParams (text, 300ms 計時器)
  participant URL as 網址 (search params)
  participant List as 列表查詢
  Note over URL: q=old（已套用）
  User->>Box: 清空搜尋框
  Box->>Hook: onTextChange("")，hook 啟動 300ms 計時器
  User->>Hook: 300ms 內切換狀態 = deleted
  Hook->>URL: 寫入 q=""（取搜尋框當下文字）+ status=deleted，offset 歸零
  URL-->>Hook: 網址 q 由 old 變為 ""（與 text 一致，不覆蓋 text）
  Hook->>Hook: 網址 q 已等於 text，計時器 effect 解除，不再寫入
  URL-->>List: 只送出 status=deleted，不帶 q
```

沒修之前的缺陷順序（業務語意見 system-analysis）：篩選寫入「舊 q + 新狀態」→ 計時器到期或渲染時看到網址 q 與 `applied` 不同 → 搜尋框回到舊關鍵字並送出查詢。

## 關鍵情境

情境名稱沿用規格 06-01 §驗收標準；本缺陷在 specs 另命名為「延遲中的關鍵字不被立即套用的條件覆蓋」一類，追溯到 S09～S15。

### Scenario: 延遲中清空關鍵字後切換狀態（S13，狀態保留）

見上方時序圖。結果：搜尋框維持空、網址 `status=deleted`、不含 `q`、列表只依狀態查詢；`offset` 歸零。

### Scenario: 延遲中輸入新關鍵字後切換角色／狀態

使用者把搜尋框改成「new」（尚未滿 300ms）後切換角色：網址寫入 `q=new` + 新角色，列表送出一次含兩者的查詢；到期的計時器因與網址一致而不再重複寫入。

### Scenario: 延遲中換頁、換每頁筆數（S14、S15）

搜尋框為待套用文字時換頁或換每頁筆數：保留搜尋框當下文字為 `q`；換每頁筆數 offset 歸零，換頁改 offset。

### Scenario: 延遲中按「清除篩選」（S11）

清空關鍵字與兩個篩選、offset 歸零、保留每頁筆數；待套用的計時器作廢，之後不得把舊文字寫回。

## 失敗測試先行計畫

先寫測試並確認以修正前的程式失敗，再修；測試用 `vi.useFakeTimers()` 控制 300ms，路由用既有的 `render-user-management.test-helper.tsx`，API 用既有 mock，並斷言「網址」「搜尋框文字」「最後一次列表請求的參數」三者。

| 測試檔                                            | 案例               | 交錯                                                                                                 | 斷言                                                                                                    |
| :------------------------------------------------ | :----------------- | :--------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| `user-list.test.tsx`（`searching and filtering`） | 狀態               | 先套用 `q=old`；清空搜尋框；不推進計時器切換狀態為「已刪除」；再 `advanceTimersByTime(300)` 與 flush | 搜尋框為空、網址無 `q`、`status=deleted`、最後請求不含 `q`（這是 issue 回報的情境，必須先在修正前失敗） |
| 同上                                              | 角色               | 同上，改切換角色                                                                                     | 同上，`role` 為新值                                                                                     |
| 同上                                              | 每頁筆數           | 同上，改切換每頁筆數 50                                                                              | `limit=50`、offset 0、`q` 不回到舊值                                                                    |
| `user-list.test.tsx`（`pagination`）              | 換頁               | 有待套用的新關鍵字時換到第 2 頁                                                                      | `q` 為搜尋框當下文字、offset 為第 2 頁                                                                  |
| `user-list.test.tsx`（`searching and filtering`） | 清除篩選           | 有待套用的關鍵字時按「清除篩選」，再推進計時器                                                       | 搜尋框空、網址無 `q`／`role`／`status`、計時器到期後不寫回舊字                                          |
| `use-user-list-params.test.tsx`                   | hook 層            | 若修在 hook：待套用文字提供時 `setStatus` 等取該文字為 `q`                                           | 與上面的元件測試同一根因，補在最小層                                                                    |
| `e2e/admin/account-deletion.spec.ts`              | `[06-01-S64]` 旅程 | 還原繞過寫法：清空關鍵字後立即切換為「已刪除」，不再等不帶 `q` 的讀取                                | 旅程通過，成為這個缺陷的回歸防線；改寫該段註解，不再把等待理由寫成 S84                                  |

另保留既有 S10～S15、S82～S84 的測試不變，確認沒有倒退。

## 常駐文件異動

本次無常駐文件異動（`backend-modules.mdx` 不動，沒有後端模組變更）。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動（沒有動 `backend/app/core/`）。

## 權限檢查點

不變：只有系統管理員可進入使用者管理頁（PRD §權限矩陣；規格 06-01 §存取與分頁切換）。沒有遮蔽欄位，不涉及測試集答案，標記員到不了這個頁面。

## 技術待決問題

- 修在 hook 或搜尋框：依失敗測試的重現結果決定，於 tasks 記錄。
- 待套用文字提升到 hook／view 後，`UserListToolbar` 的 props 與 `useUserListParams` 的簽章會變，需同步更新 `user-list-pagination.tsx` 與 `user-management-view.tsx` 的呼叫與既有測試；這是前端內部介面，不影響 API。
