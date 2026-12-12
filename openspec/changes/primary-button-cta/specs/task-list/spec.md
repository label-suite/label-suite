## ADDED Requirements

### Requirement: 新增任務採用主要行動的樣式

任務列表工具列的「新增任務」SHALL 以主要行動的樣式呈現，淺色與深色主題的靜態底色與文字色都與原型 `.btn-primary` 一致（hover 與原型不同，見 `button.md` 的 E-1，待維護者確認，不屬本 Requirement）；列上的「編輯」MUST 維持次一層的樣式，不得與主要行動相同。按鈕的位置、尺寸、顯示條件與導向不變。

來源：規格頁 03-01 沒有規定顏色，依據是 issue #1040 的草圖元素清單（維護者 2026-12-11 核定「做」）、`design/system/components/button.md` §變體（`.btn-primary` 為主要行動）與本 change 在該文件新增的「與前端 `Button` 變體的對照」，以及原型 `design/prototype/pages/task-management/task-list.html:229`、`design/prototype/pages/shared/button.css:4`。與 03-01-S33、S54、S74 的有無、數量與導向互補，不改它們；沒有建立任務權限時不顯示新增，已由 03-01-S74 涵蓋。

#### Scenario: 新增任務是主要行動

- **WHEN** 平台成員有建立任務的權限，進入任務列表，以連結角色找到名為「新增任務」的元素並讀取它的 `data-variant`
- **THEN** `data-variant` 是 `cta`

#### Scenario: 列上編輯不是主要行動

- **WHEN** 同一位使用者在列表至少有一列的狀態下，以連結角色找到名為「編輯」的元素並讀取它的 `data-variant` 與 `data-size`
- **THEN** `data-variant` 是 `default`、`data-size` 是 `xs`，不是 `cta`
