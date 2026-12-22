# Spec Delta

## ADDED Requirements

### Requirement: 遮罩只有一個色票且兩個主題同值

token 正本 SHALL 以 `--color-overlay` 定義遮罩色，值是黑色 50%，淺色與深色主題同值；它 MUST 只在 `:root` 宣告一次，加在檔案最後，不更動既有的宣告與行號。對話框與側欄的遮罩 SHALL 都取自這個色票，前端 MUST NOT 另外寫遮罩的色值。

來源：issue #1185 工作項目第一項（維護者 2026-12-22 同意新增，兩個主題同值）；`design/prototype/pages/shared/modal.css` 的 `.modal-overlay`；ADR-005 D3、D4；frontend-agent-rules F6。

#### Scenario: 遮罩色票只宣告一次

- **WHEN** 讀取 `design/system/tokens/tokens.css`
- **THEN** `--color-overlay` 只宣告一次，在 `:root` 區塊，值是 `rgba(0, 0, 0, 0.5)`；第 1 到 264 行與新增之前逐字相同

#### Scenario: 切換主題時遮罩色不變

- **WHEN** 在瀏覽器讀取 `<html>` 上 `--color-overlay` 的計算值，把 `data-theme` 設為 `dark` 再讀一次
- **THEN** 兩次都是黑色、不透明度 0.5

#### Scenario: 遮罩色票與產生檔一致

- **WHEN** 新增遮罩色票後，執行 `tokens.json` 的一致性檢查與前端的取出結果測試
- **THEN** 兩者都通過；`tokens.json` 與基準檔都含 `--color-overlay`，除了它沒有其他差異

### Requirement: 卡片與區塊標題照原型用襯線體

原型用襯線體的卡片與區塊標題，在產品頁的計算字體 SHALL 等於 `--font-serif-display`，字級、字重與行高如下列 Scenario；原型用無襯線體的標題 MUST 維持 `--font-sans`。是否襯線以原型量到的字體為準，不看標題的層級。樣式 MUST 只定義在共用的一處，頁面 MUST NOT 自己寫標題的字體。標題的文字、層級、`id` 與焦點行為不變，淺色與深色主題的字色都是 `--color-ink`。

來源：issue #1176 與維護者 2026-12-22 的裁定（#1164 第 1 題）；原型 `design/prototype/assets/tokens.css` 的標題規則與各頁量到的值；字級沒有對應 token 時取最接近的一階（frontend-agent-rules F6）；ADR-005 D3、D4。規格頁不定字體。

#### Scenario: 儀表板的區塊標題

- **WHEN** 系統管理員開啟 `/dashboard/dashboard`，另一位沒有任務角色的平台成員也開啟它，讀取「平台使用者統計」與「開始你的第一個工作流程」的計算樣式
- **THEN** 兩者的 `font-family` 等於 `--font-serif-display`，`font-size` 16px，`font-weight` 600，`line-height` 22.4px

#### Scenario: 個人設定的卡片標題

- **WHEN** 開啟 `/account/profile`，讀取每一張卡片標題的計算樣式；再送出換 Email，讀取「驗證信已寄送」
- **THEN** 每一張卡片的標題都是襯線體、16px、600、行高 22.4px，標題下方的說明是無襯線體
- **AND** 「驗證信已寄送」是襯線體、24px、700、行高 43.2px，下方間距 8px

#### Scenario: 任務詳情的卡片標題

- **WHEN** 專案負責人開啟任務詳情，讀取概覽的「任務狀態與執行控制」、成員管理的「加入成員」「目前成員清單」「審核指派」，以及設定五個區塊的標題
- **THEN** 全部是襯線體、16px、行高 22.4px；概覽與成員管理的字重是 700，設定五個區塊是 600

#### Scenario: 角色權限矩陣的標題

- **WHEN** 開啟 `/admin/role-settings`，讀取「角色權限矩陣」的計算樣式
- **THEN** 襯線體、18px、600、行高 25.2px

#### Scenario: 每一頁的頁首一樣大

- **WHEN** 分別開啟新增任務、任務列表、任務詳情、角色設定、使用者管理、儀表板與個人設定，讀取一級標題的計算樣式
- **THEN** 七頁都是襯線體、24px、700、行高 31.2px

#### Scenario: 原型是無襯線的標題不變

- **WHEN** 讀取任務詳情的「下一步」「試標回合歷程」「搜尋平台成員」「電子郵件邀請」、標記說明的「提供給標記員」、新增任務的步驟卡片標題、分頁載入失敗與找不到畫面的標題
- **THEN** 每一個的 `font-family` 都等於 `--font-sans`，字級、字重與改之前相同

#### Scenario: 手機寬度與兩種語言的標題都是一行

- **WHEN** 視窗寬度為 390px，分別以中文與英文介面開啟儀表板、個人設定、任務詳情的概覽、成員管理與設定
- **THEN** 每一個改成襯線體的標題高度等於一行的行高，`scrollWidth` 不大於 `clientWidth`，文件寬度不大於視窗寬度

#### Scenario: 頁面不自己寫標題的字體

- **WHEN** 掃描 `frontend/src` 的非測試原始檔，找直接引用 `--font-serif-display` 的地方
- **THEN** 只有對照層與兩個品牌字標（外殼的品牌列、登入類頁面的品牌區）引用它；其他檔案出現時測試失敗，訊息含檔案路徑

## MODIFIED Requirements

### Requirement: 元件只用語意變數且對照層不寫色值

`components/ui/` 的元件 SHALL 只引用對照層的語意變數（shadcn 的語意變數加上 `--cta`、`--success`、`--warning`、`--info` 等擴充語意），MUST NOT 直接引用 token 檔的變數名或寫死色值。對照層 SHALL 只把語意變數指向 token 檔的變數名，MUST NOT 含任何色值，也 MUST NOT 改變 token 檔任何變數的值。已核可的對照為 `--primary` ← `--color-primary-strong`、`--destructive` ← `--color-error`、`--background` ← `--color-surface`、`--input` ← `--color-border-control`，以及「正式標記」徽章的 `--official-run` ← `--color-accent`、`--official-run-bg` ← `--color-accent-bg`、`--official-run-border` ← `--color-accent-border`，以及遮罩的 `--overlay` ← `--color-overlay`。

來源：ADR-005 D3、D4；frontend-agent-rules F6；clarification Q9、Q17；畫面 artifact 第 4 版 Gallery.dc.html §Token 對照；`docs/development/architecture.mdx` §決策紀錄「shadcn 沒有的語意在對照層新增」；task-list clarification D18；issue #1185（遮罩色票由對照層取用）。

#### Scenario: 對照層的已核可對照

- **WHEN** 讀取對照層樣式檔的淺色區塊
- **THEN** `--primary` 的值為 `var(--color-primary-strong)`、`--destructive` 為 `var(--color-error)`、`--background` 為 `var(--color-surface)`、`--input` 為 `var(--color-border-control)`
- **AND** `--official-run` 為 `var(--color-accent)`、`--official-run-bg` 為 `var(--color-accent-bg)`、`--official-run-border` 為 `var(--color-accent-border)`；深色區塊不重新宣告這三個名稱
- **AND** `--overlay` 為 `var(--color-overlay)`，深色區塊不重新宣告它

#### Scenario: 對照層不含色值

- **WHEN** 搜尋對照層樣式檔中所有宣告的值
- **THEN** 沒有十六進位色碼、`rgb(`、`rgba(`、`hsl(`、`oklch(` 等色值寫法

#### Scenario: token 檔的變數值不被對照層覆寫

- **WHEN** 在瀏覽器開啟元件展示頁，讀取 `<html>` 上 `--color-primary`、`--color-border`、`--color-success` 的計算值
- **THEN** 三者分別等於 token 檔 `:root` 區塊同名變數的色值，沒有變成空值或其他變數的值

#### Scenario: 元件不直接引用 token 檔變數

- **WHEN** 搜尋 `components/ui/` 下的所有原始碼
- **THEN** 找不到 `--color-` 開頭的變數名，也找不到十六進位色碼

### Requirement: 元件展示頁列舉的 token 不變

prototype 元件展示頁 `components-showcase.html` 的 token 圖庫 SHALL 列出正本宣告的 token，搬移前就有的 token，名稱的集合與順序 MUST 與搬移前相同，每個色票在淺色與深色主題的計算值也 MUST 相同；搬移之後新增的 token MUST 排在它們後面。除了新增的 token，頁面上的文字 MUST NOT 改變。

來源：issue #967「規劃中的決定（2026-12-08）」（元件展示頁必須與搬移前完全相同）；issue #967「設計階段的維護者裁定（2026-12-08）」（圖庫改為讀 `@import` 進來的 `tokens.css`，名稱與順序不變）；issue #1185（新增遮罩色票）。

#### Scenario: 圖庫列出的 token 名稱與順序與搬移前相同

- **WHEN** 以搬移前與搬移後的 prototype 各經 `pnpm prototype` 開啟 `components-showcase.html`，讀取 token 圖庫依序列出的名稱
- **THEN** 去掉搬移之後新增的 token，兩份名稱序列逐項相同，且不為空

#### Scenario: 圖庫色票的值與搬移前相同

- **WHEN** 同上兩份頁面於淺色與深色主題讀取每個色票的計算值
- **THEN** 兩份結果的差異數為 0

#### Scenario: 圖庫不讀外部字型的樣式表

- **WHEN** 開啟 `components-showcase.html`
- **THEN** 主控台沒有讀取樣式表規則造成的跨來源錯誤，圖庫照常列出 token

#### Scenario: 搬移後新增的 token 排在最後

- **WHEN** 開啟 `components-showcase.html`，讀取 token 圖庫色彩那一區依序列出的名稱
- **THEN** `--color-overlay` 恰好出現一次，而且是最後一個；其他名稱的集合與順序和新增它之前相同
