# Design

## Context

原因見 [proposal.md](./proposal.md)，先後見 [system-design.md](./system-design.md)。React Router 的 `<Navigate>` 在掛載後的 effect 轉址；位置換了而元件沒有重新掛載時，它的目的地沒變，effect 就不再執行。

## Goals / Non-Goals

**Goals:** 每一次來到守門都會轉走，最後停在同一個地方。

**Non-Goals:** 不改轉去哪裡，不改 #1312 與 #1396 的記號。

## Decisions

### D1. 轉址以歷史紀錄的識別為 `key`

`<Navigate>` 加 `key={location.key}`，`location` 取自 `useLocation()`。換了一筆紀錄就是新的元件，會重新掛載、再轉一次；同一筆重畫時識別不變，不會重新掛載。

整頁載入產生的紀錄沒有識別，路由一律讀成 `default`。這不影響修補：重新載入時整個程式重新掛載，轉址自然會執行；同一次載入裡，之後由路由產生的每一筆都有自己的識別，所以連按兩次時兩筆不會相同。

- **放棄**：自己寫 effect 呼叫 `navigate`。要重做 `<Navigate>` 已有的事
- **放棄**：以路徑當 `key`。兩筆都是登入頁時仍然不轉

### D2. 歷史紀錄會怎樣

- **不多出紀錄**：照舊是取代。連按兩次時，兩筆各自被換成儀表板，總數不變
- **不會轉個不停**：轉走後就離開這個守門；登入頁與儀表板各看登入狀態的相反兩面，不會互相轉回來
- **StrictMode**：開發模式下 effect 本來就跑兩次，會有兩次取代，換的是同一筆、目的地相同，所以筆數不變、最後的位置也相同。測試因此看筆數與最後的位置，不數轉了幾次
- **邀請連結只取用一次**：取用寫在 `PublicOnlyRoute` 自己的 layout effect，`key` 只加在 `<Navigate>`，守門不會重新掛載，它記著的狀態與 #1312 在紀錄上的記號都不變
- **頁籤的記號不變**：#1396 只在外殼裡寫；落到儀表板之後照舊由外殼寫上
- **不帶原本的頁面**：沒登入被帶回登入頁時照舊不記原本要去哪裡（規格 01-01 Q7）

### D3. 另外兩個守門先測再改

`RequireAuthRoute` 與 `RequireSystemAdminRoute` 用同一種寫法，但只從程式推論。各先寫會重現的測試：紅了才加同樣的 `key`，綠的不動並在 PR 寫明（clarification T1）。

## Risks / Trade-offs

- [測試沒有真的落在那個空檔，修補前就是綠的] → 測試在轉址的那一刻觸發上一頁，不靠等待；`PublicOnlyRoute` 那一則必須先紅，否則停下來回報。
- [既有旅程看起來變穩，其實是運氣] → `task-invitation-expiry.spec.ts` 不改，另加一則專門觸發空檔的 E2E。

## Migration Plan

無。回滾只要還原程式。
