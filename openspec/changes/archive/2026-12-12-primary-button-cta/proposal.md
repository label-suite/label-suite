# Proposal

## Why

原型的主要行動按鈕（`.btn-primary`）用 `--color-cta`（淺色 `#047857` 綠）底色，前端的「新增任務」「新增使用者」與使用者表單「儲存」卻傳了預設的 `default` 變體，渲染成 `--color-primary-strong` 的靛藍（issue 量測 `#4F46E5`）。前端 `Button` 的 `default` 對應的其實是原型的 `.mini-btn-primary`，不是 `.btn-primary`；兩個名稱相近、意思不同，`design/system/components/button.md` 又沒有對照，實作者因此選錯。維護者 2026-12-11 核可修正（issue #1040），並要求把對照寫進 `button.md`，避免後續畫面再選錯。

## What Changes

- 三顆按鈕改傳 `variant="cta"`，淺色與深色主題都與原型一致（ui-design §區塊對照、§色彩預期）：
  - 任務列表「新增任務」（`frontend/src/features/task-management/task-list/task-list-toolbar.tsx:90`）
  - 使用者管理「新增使用者」（`frontend/src/features/admin/user-management/user-list-toolbar.tsx:94`）
  - 新增與編輯使用者表單「儲存」（`frontend/src/features/admin/user-management/user-form-dialog.tsx:100`）
- 在 `design/system/components/button.md` 的 §變體之後新增「與前端 `Button` 變體的對照」一節，內容依 ui-design §`button.md` 對照表：`.btn-primary`／`.btn-cta` → `cta`，`.mini-btn-primary` → `default` 加 `size="xs"`，其餘 class 一併列出，沒有前端對應者標「尚無」或「不屬 `Button` 變體」。
- 新增前端單元測試：三顆按鈕渲染後帶 `data-variant="cta"`（system-analysis 待決 3 的決議）。淺色與深色的實際量測值記在 PR，不寫進自動測試。
- 沒有 **BREAKING** 變更。沒有後端、API、資料模型、路由、權限、錯誤碼或常駐文件異動（system-design、api-contract、ui-design 均已確認）。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `task-list`：在既有 Requirement「新增任務的入口依建立新任務那一格顯示」之外，補一條 Requirement，規定工具列「新增任務」是主要行動按鈕、使用 `cta` 變體。
- `user-management`：補一條 Requirement，規定「新增使用者」與新增、編輯表單的「儲存」是主要行動按鈕、使用 `cta` 變體。

現有主 spec 的查證：

- `openspec/specs/task-list/spec.md` 與 `openspec/specs/user-management/spec.md` 都沒有任何一條提到按鈕變體或顏色；規格 03-01、06-01 本身也沒有規定顏色（system-analysis §需求依據）。
- `design-token-mapping` 只規定 `components/ui/` 引用對照層的語意變數；`component-gallery` 只規定 `Button` 宣告的變體集合（`default`、`cta`、`outline`、`secondary`、`ghost`、`destructive`）與展示頁完整性。兩者都沒有「哪個畫面的哪顆按鈕用哪個變體」，`Button` 本身不變，因此都不列入。

為什麼提 delta 而不是 `skip_specs: true`：按鈕用哪個變體是使用者看得到、單元測試可以斷言的行為，沒有 spec 就沒有東西擋住它再被改回 `default`。兩條 Requirement 各只寫「該按鈕使用 `cta` 變體」與一個 Scenario，不重抄顏色值。依據是否足夠見待決問題 1，若 clarification 判定不寫，改設 `skip_specs: true`，並刪掉本節兩項。

## Impact

- 前端：三個 feature 元件各改一個 prop；對應的三個單元測試檔新增或補斷言（實際路徑由 tasks 依 F1 與既有測試位置列出）。`frontend/src/components/ui/button.tsx` 已有 `cta`，不改。
- 設計系統文件：`design/system/components/button.md` 新增一節。`design/prototype/` 與 `design/system/tokens/` 不動。
- 後端、`openapi.json`、前端產生的 client、資料庫、`docs/diagrams/architecture/` 常駐文件、`docs/specs/` 都不變。
- 可見影響：三顆按鈕由靛藍變綠；列上「編輯」（`default` 加 `xs`）維持靛藍，與原型 `.mini-btn-primary` 一致。

### 引用的需求來源

- issue #1040（問題描述、草圖元素清單、夜間決議 1 至 3）
- 規格 03-01 §驗收標準 S33、S54、S74；§業務流程 從列表進入任務詳情 A1（只規定有無、數量與導向，沒有規定顏色）
- 規格 06-01 §驗收標準 S18、S21 至 S24、S27、S30、S48；§規格 新增使用者、編輯使用者（同上）
- `design/system/components/button.md` §變體；`design/prototype/pages/shared/button.css:4`、`:5`、`:100`
- 系統分析待決問題 1 至 3（已依 issue 夜間決議 1 至 3 定案）；ui-design 待決問題 1 至 4

### 不在本次範圍

- `components/blocked-screen.tsx:61` 的「返回」：共用元件、原型沒有對應頁面，維持 `default`（夜間決議 1）。
- `.mini-btn-warning` 在前端沒有對應變體：`button.md` 只標「尚無」，不新增 `warning-soft`（ui-design 待決 3）。
- 原型 `task-detail` 各面板的 `.btn-primary`：前端畫面尚未實作，只在實作時提醒要用 `cta`（ui-design 待決 4）。
- 變體改名（夜間決議 2）、表格列「編輯」、已封存的 #730 文件。

### 待決問題（交給 clarification）

| #   | 問題                                                                                                                                                                                                                                                                                                              | 影響                                                                                                     |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| 1   | 兩條 delta Requirement 要不要寫？規格 03-01、06-01 沒有規定顏色，依 config 的追溯規則，來源只能是 `button.md`、原型與 issue #1040，不是 `docs/specs/` 或 ADR。建議：寫，來源標「`design/system/components/button.md`、`design/prototype/` 與 issue #1040」；不接受就設 `skip_specs: true`                         | 決定 `specs/` 有無檔案與 tasks 是否有 spec 同步項目；`openspec validate` 在零 delta 且未設 skip 時會失敗 |
| 2   | ui-design 待決 3：`.mini-btn-warning` 之後要不要補 `warning-soft` 變體？建議：目前沒有前端畫面使用，等有畫面需要再開卡，本次不處理                                                                                                                                                                                | 不影響本次；只決定 `button.md` 該列寫「尚無」還是「待補」                                                |
| 3   | ui-design 待決 4：task-detail 各面板日後實作要用 `cta`，這個提醒放哪裡？建議：寫進 `button.md` 對照表的備註一句，不另開 issue、不寫進 spec                                                                                                                                                                        | 決定 `button.md` 是否多一句備註；不影響程式                                                              |
| 4   | 對照表把 `.mini-btn-log` 對到 `info-soft` 加 `xs`，要不要先驗證？原型 `button.css:146` 是 info 系底色與框線，`button.tsx:48` 的 `info-soft` 同為 info 系；但前端尚無畫面使用 `info-soft`，沒有實際渲染可比。建議：實作者在 `/dev/gallery` 以計算後樣式比對一次，不一致就在對照表標「近似」並附差異，不改 `Button` | 對照表是之後選變體的依據，錯一列會重蹈這次的覆轍                                                         |
