# Design

## Context

兩頁列表（任務列表、使用者管理）各自讀寫網址頁次並各自換算 `page` 與 `offset`。後端與 API 不變（api-contract 全文）；只動前端共用層與兩頁的網址 hook。結構與資料流見 [system-design.md](./system-design.md) §分層與類別、§關鍵情境；網址狀態與畫面狀態見 [ui-design.md](./ui-design.md) §兩頁的網址狀態、§畫面狀態；裁定見 [clarification.md](./clarification.md) Q1–Q8。本檔只記取捨。

## Goals / Non-Goals

**Goals:**

- 頁次與每頁筆數的讀取、正規化、寫回與換算只在 `frontend/src/lib/use-page-params.ts` 一處（F4、A3）。
- 使用者管理網址改記 `page`，行為對齊規格 06-01 第 7～11 條。
- 任務列表行為不變。

**Non-Goals:**

- 不建 F4 的自動檢查（Q7）；不動標記清單、標記工作區、資料集分析列表（尚未實作）；不動後端、API、原型、規格書。

## Decisions

### D1 共用 hook 放 `frontend/src/lib/`，命名 `use-page-params.ts`

對應 system-design §分層與類別；命名依 clarification P1。放 `lib/` 是因為兩個功能模組都要用而功能之間不得互相 import（F1）。替代方案：放進任務列表模組讓使用者管理引用，違反 F1；放 `components/`，但它不是畫面元件。共用層被動，本單派工不與其他產品程式單同波。

### D2 共用 hook 只管讀、正規化、寫、換算

對應 system-design §資料流邊界、clarification Q5。超出總頁數怎麼修正由各頁決定，共用 hook 只提供純函式 `clampPage`。替代方案：共用 hook 也管超出修正，要引入「語言切換」概念而與任務列表耦合，被否決。

### D3 頁次判定：純數字、安全整數、大於 0；前導零有效

對應 clarification Q3。共用 hook 不拿「是否為字面等於 `String(n)`」當條件，`007` 讀成 7 後寫回 `page=7`。這與任務列表現況一致（任務列表不需改判定）；原型的 `/^[1-9]\d*$/` 由 `[UI]` 同步單處理。

### D4 超出頁次一律回第 1 頁，任務列表例外為語言切換後

對應 clarification Q1、system-design §關鍵情境第一張圖。使用者管理要把 `use-user-list.ts` 的「超過最後一頁就移到最後一頁」改成「回第 1 頁並整理網址」；回應回來前維持保留舊列／骨架，不顯示空白。任務列表的 `correctOverflow` 與 Q25 判斷留在它自己的 hook。

### D5 寫網址一律 replace，保留不認得的參數

對應 clarification Q4、Q6。共用 hook 的寫入函式接收既有 `URLSearchParams`，只改 `page` 與 `limit`。使用者管理現況重組整條 query，改成沿用任務列表的做法；它自己的 hook 另外明確 `delete("offset")`（Q2），不放進共用 hook，因為那是這一頁已退役的參數。替代方案：把 `offset` 相容放進共用 hook，會讓共用處理點認識某一頁的歷史，被否決。

### D6 整理網址完成前不送請求

對應 ui-design §畫面狀態。使用者管理進入時先把網址讀成正規化後的 `PageParams`，查詢以正規化後的值為準，所以舊 `offset` 與無效 `page` 不會送出請求。

### D7 測試分層

共用 hook 的換算與邊界用單元測試（`frontend/src/lib/use-page-params.test.ts`）；兩頁的行為用該頁既有的 hook／頁面測試（T1）；e2e 只驗網址與請求的端到端結果。

## Risks / Trade-offs

- **舊書籤與已存頁籤**：使用者管理 `?offset=N` 退化為第 1 頁（Q2，已由維護者裁定）；影響限於書籤。回滾：還原 `use-user-list-params.ts` 與共用 hook 的引用即可，無資料遷移、無 migration。
- **共用層改動的衝突面**：`frontend/src/lib/` 是共用層，與其他產品程式單並行會衝突；派工時單獨一波。
- **原型尚未對齊**：兩頁原型還夾到最後一頁、`007` 視為無效，與實作差異由 `[UI]` 同步單處理，不擋本單。
- **F4 沒有自動檢查**：頁面自行換算仍只靠審查（Q7）；驗收報告須註明。
- **無 migration 與資料表異動**。
