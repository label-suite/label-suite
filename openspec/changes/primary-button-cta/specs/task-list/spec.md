## ADDED Requirements

### Requirement: 新增任務採用主要行動的樣式

任務列表工具列的「新增任務」SHALL 以主要行動的樣式呈現，淺色與深色主題的靜態底色與文字色都與原型 `.btn-primary` 一致（hover 見 `button.md` E-1，待維護者確認，不在此限）；列上的「編輯」MUST 維持次一層的樣式，不得與主要行動相同。按鈕的位置、尺寸、顯示條件與導向不變。

來源：issue #1040 草圖元素清單（維護者 2026-12-11 核定）、`design/system/components/button.md` §變體與新增的對照節、原型 `task-management/task-list.html:229`；規格 03-01／06-01 未規定顏色，不改其 Scenario。

#### Scenario: 新增任務是主要行動

- **WHEN** 平台成員有建立任務的權限，進入任務列表，以連結角色找到名為「新增任務」的元素並讀取它的 `data-variant`
- **THEN** `data-variant` 是 `cta`

#### Scenario: 列上編輯不是主要行動

- **WHEN** 同一位使用者在列表至少有一列的狀態下，以連結角色找到名為「編輯」的元素並讀取它的 `data-variant` 與 `data-size`
- **THEN** `data-variant` 是 `default`、`data-size` 是 `xs`，不是 `cta`
