## ADDED Requirements

### Requirement: 新增任務使用主要行動按鈕的變體

任務列表工具列的「新增任務」SHALL 以主要行動的 `cta` 變體呈現，淺色與深色主題都與原型 `.btn-primary` 一致；列上的「編輯」MUST 維持 `default` 加 `xs` 的靛藍外觀，不得因此變成 `cta`。按鈕的位置、尺寸、顯示條件與導向不變。

來源：規格頁 03-01 沒有規定顏色，依據是 issue #1040 的草圖元素清單（維護者 2026-12-11 核定「做」）、`design/system/components/button.md` §變體與 §與前端 `Button` 變體的對照，以及原型 `design/prototype/pages/task-management/task-list.html:229`、`design/prototype/pages/shared/button.css:4`。與 03-01-S33、S54、S74 的有無、數量與導向互補，不改它們。

#### Scenario: 新增任務使用 cta 變體

- **WHEN** 平台成員有建立任務的權限，進入任務列表，讀取工具列「新增任務」的變體
- **THEN** 該按鈕的變體是 `cta`

#### Scenario: 列上編輯維持預設變體

- **WHEN** 同一位使用者在列表有至少一列的狀態下，讀取該列「編輯」按鈕的變體與尺寸
- **THEN** 變體是 `default`、尺寸是 `xs`，不是 `cta`

#### Scenario: 沒有建立任務權限時沒有新增任務按鈕

- **WHEN** 權限設定把平台成員的 `task.create` 關掉，他進入任務列表
- **THEN** 整頁沒有「新增任務」，因此沒有任何 `cta` 變體的按鈕出現在工具列
