# Proposal

## Why

同一種頁面開兩個頁籤時按瀏覽器的上一頁，目前的頁籤會被改成另一個頁籤以前的網址，或直接跳到另一個頁籤，打到一半的字也不見。規格 07-02-S25 要的是只在同一個頁籤裡移動。

## What Changes

沒有新的畫面、控制項與文字，也沒有破壞性變更。上一頁與下一頁是同一條規則。

- **每一筆瀏覽紀錄記著它屬於哪個頁籤**。帶回的紀錄屬於目前的頁籤時照舊回到上一個檢視狀態，標記清單頁首換任務也一樣
- **不屬於目前頁籤的紀錄**（別的任務、同一個任務的另一個頁籤、已關閉的頁籤、別種頁面）：畫面不動，焦點、捲動、打到一半的字與開著的對話都還在，頁籤數與作用中的頁籤不變，每按一次用掉一筆
- **自己的紀錄，但另一個頁籤正開著同樣的狀態**：同樣畫面不動，不跳過去

只管同一份頁面裡的上一頁與下一頁。輸入網址之後按上一頁會整頁重新載入，照現在的開啟規則，不改（clarification Q2）。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `workspace-tabs`：新增一條，上一頁帶回別的頁籤的紀錄時留在原地；「換了任務、頁籤或入口就重新開」的「按上一頁離開這一頁又被導回時不保留」改成保留，只有整頁重新載入時不保留；「頁籤只存在這個瀏覽器分頁」補上瀏覽紀錄裡只多一個頁籤識別碼

`page-url-params`、`user-management`、`task-list`、`task-detail`、`annotation-list`、`annotation-navigation`、`auth-guard` 的條文不變，只當回歸驗證。

## Impact

- **前端外殼**：`frontend/src/features/app-shell/workspace-tabs/reconcile-location.ts`、`frontend/src/features/app-shell/index.ts`、`frontend/src/app/workspace-tabs/`（新檔 `tab-history.ts`）、`frontend/src/app/router.tsx`
- **測試**：外殼的單元與真瀏覽紀錄測試、新旅程 `e2e/app-shell/tab-history-back.spec.ts`；既有的 `workspace-tab-content`、`list-page-stays` 兩個旅程有預期要改，其餘旅程的斷言不改
- **常駐文件**：`docs/diagrams/architecture/frontend-routes.mdx`
- **存進瀏覽器的資料**：`sessionStorage` 的格式不變；`history.state` 多一個隨機的頁籤識別碼，不含任務、帳號或作答
- **API、資料表、權限、套件**：都不動
- **別的單**：疊在 #1317 之上，合併排在它之後；規格頁的補寫在 #1407（#1403 之後）
- **不在這次**：整頁重新載入之後的上一頁（Q2）、瀏覽器從快取還原整頁（Q3）、同一性規則、頁籤上限、切換頁籤的行為；`docs/specs/`、`design/prototype/`、`design/system/tokens/`

## 引用的需求來源

- 規格 07-02 §切換頁籤與狀態還原 第 4、7 條、§開啟頁籤與去重 第 1、4 條與同一性規則表、§未儲存保護、Q13、07-02-S25
- 規格 03-01 §查詢條件保留在網址 第 6 條、03-01-S73；規格 03-03 §網址與畫面狀態同步 第 4 條、Q80、03-03-S69、03-03-S332
- 規格 04-02 04-02-S25（由 #1407 改成同一條規則）；規格 03-02 Q31
- [issue #1396](https://github.com/label-suite/label-suite/issues/1396)；待決問題：[system-analysis.md](./system-analysis.md) §待決問題 第 1–7 題，決議見 [clarification.md](./clarification.md) Q1–Q3、P1–P5
