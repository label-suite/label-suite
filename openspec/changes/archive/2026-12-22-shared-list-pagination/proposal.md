# Proposal

## Why

Epic #1087（列表分頁：頁碼式表格網址一律記 `page`）結束後的跨模型架構審查（issue #1130）找到兩處重複實作：使用者列表與任務列表只用了 `lib/use-page-params.ts` 的純函式，各自再用 `useSearchParams` 重做網址整理、取代式寫入、`setPage`、`setLimit`，成員列表雖呼叫共用 hook，網址整理也另寫一次；三個功能又各自拼了同一套分頁列（總筆數與頁數、每頁筆數選單、`PAGE_SIZES` 驗證、頁碼）。這違反 frontend-agent-rules F4、F5、api-agent-rules A3，再多一個頁碼式列表就會再複製一份，所以在還只有三份時收斂。維護者 2026-12-22 核可 #1130 的這兩條。

## What Changes

這是前端內部重構：**行為、網址形式、文案、畫面、無障礙名稱、API 都不變**，沒有 **BREAKING** 項目。

- **分頁網址的整理與寫入收進共用 hook**：`usePageParams` 提供能與各功能自己的篩選參數同一次寫入（原子更新）的介面，`page`、`limit` 的整理、取代式寫入、`setPage`、`setLimit` 都收在裡面。頁面自己的參數由頁面提供的函式在同一次寫入裡改寫，包括拿掉自己退役的參數；共用 hook 不認得它們，也沒有「要拿掉的參數」選項。三個功能只留篩選條件，以及「超出頁數怎麼處理」的業務決定。
- **列表分頁元件收進 `components/`**：新增 `frontend/src/components/list-pagination.tsx`，不認得業務與 i18n，文字由 props 傳入；三個功能的 `UserListPagination`、`TaskListPagination`、`MemberListPagination` 移除，由呼叫端直接使用。**不是**擴充 `components/ui/pagination.tsx`（它維持頁碼計算與零件層）。
- 補一支涵蓋兩種版型的元件測試（使用者列表分頁列目前沒有單元測試）。
- 校正常駐文件 `docs/diagrams/architecture/frontend-routes.mdx`（三個功能元件列的註記）。

已定、不重開的範圍（system-analysis 待決問題 1 至 3 的建議答案，由 clarification 一併確認）：

- 兩種分頁列版型都保留（使用者列表選單只有無障礙名稱、任務與成員列表有看得見的「每頁顯示」），共用元件以 props 支援兩種。
- 只有使用者列表整理網址時拿掉舊的 `offset`（規格 06-01 第 11 條），由它自己的改寫函式拿掉；任務列表與成員列表不處理。
- 超出頁數的偵測與處理留在各功能；共用層只提供「改到某頁」的寫入。
- system-analysis 的現有行為差異 D1–D16 全數保留。

不包含：後端、API、`docs/specs/`、`design/`、帳號異動紀錄與角色異動紀錄抽屜、開發用元件展示頁。

## Capabilities

### New Capabilities

無。三個功能的分頁列行為已由各自 capability 規範，共用元件只是實作歸屬，不為此新增 capability。

### Modified Capabilities

- `page-url-params`：唯一需要 delta 的 capability。現有 Requirement 已規範讀取、正規化、換算、保留不認識的參數與「共用處理點不決定超出頁數後怎麼修正」，這些文字維持不變；delta 新增（ADDED）一條 Requirement，把本次收斂所依據的可觀察行為寫成可測契約：頁次與每頁筆數的整理與寫入（含頁面自己的篩選參數同一次更新）只在共用處理點完成，頁面不得自己重做；同一次寫入只留一筆取代紀錄、以目前的網址為底、改每頁筆數回第 1 頁、頁面自己的參數（含退役的）由頁面在同一次更新裡改寫，沿用既有的「共用處理點不內建任何頁的舊參數處理」。依據是現有 `page-url-params` 只規範「換算」只在一處（Requirement 2），沒有規範「整理與寫入」也只在一處，才讓三份重複實作在契約下不被攔住。

不修改：`task-list`、`user-management`、`task-members`（行為不變，只有實作歸屬改變；它們已有的 Scenario 作為驗收對照）。`frontend-code-boundaries` 若 F5 條文已涵蓋共用元件放置，也不修改（見待決問題 2）。

## Impact

- 程式（共用層，不能與其他動到共用層的產品程式單並行；維護者 2026-12-22 已同意與只改後端的 #767 並行）：
  - `frontend/src/lib/use-page-params.ts`（及其測試）
  - `frontend/src/components/list-pagination.tsx`（新增，含測試）
  - `frontend/src/features/admin/user-management/`（`use-user-list-params.ts`、`user-list-pagination.tsx` 移除、呼叫端 `UserManagementView`）
  - `frontend/src/features/task-management/task-list/`（`use-task-list-params.ts`、`task-list-pagination.tsx` 移除、`TaskTableCard`）
  - `frontend/src/features/task-management/task-detail/members/`（`use-member-list-params.ts`、`member-list-pagination.tsx` 移除、`MemberListPanel`）
- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx` 的 §頁面與功能元件（三列）；§前端骨架無異動。後端模組、錯誤碼、端點授權常駐文件無異動。
- API：無異動（`listUsers`、`listTasks`、`getTaskMemberOverview` 的 `limit`／`offset` 契約不變）；無資料表、migration、權限異動。
- 既有測試作為行為不變的回歸證據：`use-page-params.test.ts`、三個 `use-*-params.test.tsx`、`pagination.test.tsx` 與 E2E（`e2e/admin/user-management.spec.ts`、`e2e/task-management/task-members*.spec.ts`、`task-list-*.spec.ts`）。

## 引用的需求來源

- 規格 03-01 §排序與分頁 第 2、3、4、7 條、§查詢條件保留在網址、§語言切換 第 2 條、§卡控機制、Scenario S15、S18、S19、S20、S24、S25、S66
- 規格 06-01 §帳號列表 第 6–11 條、§邊界情況、Scenario S93–S99、§已確認決議 Q22
- 規格 03-03 §網址與畫面狀態同步 第 4–8 條、§成員管理 第 20 條、Scenario S55、S71、S75
- 規格 07-02 §切換頁籤與狀態還原 第 7 條
- 技術 change 無新的 `docs/specs/` 需求可追溯（spec-migration D4），delta 改追溯到規則文件：frontend-agent-rules F4、F5、agent-rules R4、api-agent-rules A3；既有契約 `openspec/specs/page-url-params`
- 上游：本 change 的 system-analysis（§三份現有實作的行為差異 D1–D16、待決問題 1–3）、ui-design、system-design（無後端異動）、api-contract（無 API 變更）

## 待決問題

system-analysis 待決問題 1 至 3（兩種版型保留、`offset` 只在使用者列表拿掉、超出頁數處理留在各功能）建議答案皆為「完全保留現狀」，由 clarification 確認。另補兩點：

1. ui-design 待決問題 1：常駐文件 `frontend-routes.mdx` 的校正時機。建議：與實作同批，寫進實作 `[@frontend-developer]` task。
2. `page-url-params` 新增 Requirement 是否足夠，或是否另需修改 `frontend-code-boundaries`（共用元件放置）。建議：只動 `page-url-params`，因為元件放置已由 F5 與既有 `frontend-code-boundaries` 規範。
