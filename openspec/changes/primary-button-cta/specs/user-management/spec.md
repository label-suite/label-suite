## ADDED Requirements

### Requirement: 新增使用者與表單儲存使用主要行動按鈕的變體

使用者管理的「新增使用者」按鈕，以及新增與編輯使用者表單的「儲存」按鈕，SHALL 以主要行動的 `cta` 變體呈現，淺色與深色主題都與原型 `.btn-primary` 一致；表單的「取消」MUST 維持原有的次要樣式，不得變成 `cta`。按鈕的位置、尺寸、顯示條件與行為不變。

來源：規格頁 06-01 沒有規定顏色，依據是 issue #1040 的草圖元素清單（維護者 2026-12-11 核定「做」）、`design/system/components/button.md` §變體與 §與前端 `Button` 變體的對照，以及原型 `design/prototype/pages/admin/user-management.html:312`、`:514`、`:565`、`design/prototype/pages/shared/button.css:4`。與 06-01-S18、S21 至 S24、S27、S30、S48 的行為互補，不改它們。

#### Scenario: 新增使用者使用 cta 變體

- **WHEN** 系統管理員進入使用者管理，讀取篩選列最右側「新增使用者」按鈕的變體
- **THEN** 該按鈕的變體是 `cta`

#### Scenario: 新增表單的儲存使用 cta 變體

- **WHEN** 系統管理員點「新增使用者」開啟表單，讀取對話框頁腳「儲存」與「取消」的變體
- **THEN** 「儲存」的變體是 `cta`，「取消」的變體不是 `cta`

#### Scenario: 編輯表單的儲存使用 cta 變體

- **WHEN** 系統管理員點某一列的「編輯」開啟表單，讀取對話框頁腳「儲存」的變體
- **THEN** 「儲存」的變體是 `cta`

#### Scenario: 送出中的儲存仍是靜音外觀

- **WHEN** 系統管理員在表單點「儲存」，請求尚未回應時讀取該按鈕
- **THEN** 按鈕顯示載入中、帶 `aria-disabled`，再點一次不會重複送出；外觀是停用的靜音樣式，不是 `cta` 底色
