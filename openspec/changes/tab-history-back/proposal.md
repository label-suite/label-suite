# Proposal

## Why

同一種頁面開兩個頁籤時按瀏覽器的上一頁，目前的頁籤會被改成另一個頁籤以前的網址，或直接跳到另一個頁籤，打到一半的字也不見。規格 07-02-S25 要的是只在同一個頁籤裡移動。

## What Changes

沒有新的畫面、控制項與文字，也沒有破壞性變更。上一頁與下一頁是同一條規則。

- **每一筆瀏覽紀錄記著它屬於哪個頁籤**。帶回的紀錄屬於目前的頁籤時照舊回到上一個檢視狀態，標記清單頁首換任務也一樣
- **不屬於目前頁籤的紀錄**（別的任務、同一個任務的另一個頁籤、已關閉的頁籤、別種頁面）：畫面不動，焦點、捲動、打到一半的字與開著的對話都還在，頁籤數與作用中的頁籤不變，每按一次用掉一筆
- **自己的紀錄，但另一個頁籤正開著同樣的狀態**：同樣畫面不動，不跳過去
- **在同一個瀏覽器分頁輸入網址之後按上一頁**：重新載入後仍停在目前的頁籤，不再跳到前一個頁籤

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `workspace-tabs`：新增一條，上一頁帶回別的頁籤的紀錄時留在原地；「換了任務、頁籤或入口就重新開」的「按上一頁離開這一頁又被導回時不保留」改成保留，只有整頁重新載入時不保留；「頁籤只存在這個瀏覽器分頁」補上瀏覽紀錄裡只多一個頁籤識別碼
- `page-url-params`、`user-management`、`task-list`：三份主規格各有 Scenario 寫「從儀表板進入列表，按上一頁回到儀表板」，和 07-02-S25 不一致，改成留在列表的頁籤，也不回到整理前的網址

`task-detail`、`annotation-list`、`annotation-navigation`、`auth-guard` 的條文不變，只當回歸驗證。

## Impact

- **前端外殼**：`frontend/src/features/app-shell/workspace-tabs/reconcile-location.ts`、`frontend/src/features/app-shell/index.ts`、`frontend/src/app/workspace-tabs/`（新檔 `tab-history.ts`）、`frontend/src/app/router.tsx`
- **測試**：外殼的單元與真瀏覽紀錄測試、新旅程 `e2e/app-shell/tab-history-back.spec.ts`；既有的 `workspace-tab-content`、`list-page-stays`、`user-management`、`list-pagination-acceptance` 旅程有預期要改
- **常駐文件**：`docs/diagrams/architecture/frontend-routes.mdx`
- **存進瀏覽器的資料**：`sessionStorage` 的格式不變；`history.state` 多一個隨機的頁籤識別碼，不含任務、帳號或作答
- **API、資料表、權限、套件**：都不動
- **別的單**：疊在 #1317 之上，合併排在它之後；規格頁的補寫在 #1407（#1403 之後）
- **不在這次**：同一性規則、頁籤上限、切換頁籤的行為；`docs/specs/`、`design/prototype/`、`design/system/tokens/`

## 引用的需求來源

- 規格 07-02 §切換頁籤與狀態還原 第 4、7 條、§開啟頁籤與去重 第 1、4 條與同一性規則表、§未儲存保護、Q13、07-02-S25
- 規格 03-01 §查詢條件保留在網址 第 6 條、03-01-S73；規格 03-03 §網址與畫面狀態同步 第 4 條、Q80、03-03-S69、03-03-S332
- 規格 04-02 04-02-S25（由 #1407 改成同一條規則）；規格 03-02 Q31；規格 06-01 §帳號列表 第 8 條、06-01-S97
- [issue #1396](https://github.com/label-suite/label-suite/issues/1396)；待決問題：[system-analysis.md](./system-analysis.md) §待決問題 第 1–7 題，主 session 2026-12-24 已裁定

## 待決

規格 06-01-S97 寫「按上一頁回到進入前的頁面」，它的旅程用輸入網址進入，改了之後會停在使用者管理。建議照 07-02-S25，並把 06-01-S97 加進 #1407；決定記在 `clarification.md`。
