# Chip

> 正典章節：`MASTER.md` §Chip ｜批次 `b1-shared-account` ｜交付包 commit `b1fd43c` ｜未標檔名的行號指 `design/prototype/components-showcase.html`
>
> 程式實作：`frontend/src/components/ui/chip.tsx`

## 結構

正典把**兩類**放在同一章節，但它們結構不同：

| 類 | 結構 | 依據 |
| :--- | :--- | :--- |
| 選取 chip | `.task-type-chip-grid` > `<button class="task-type-chip">` > `.task-type-chip-check` ＋ 文字 | `components-showcase.html:476`–`:539` |
| 顯示 chip（唯讀） | 單一 `<span>` | `components-showcase.html:541`–`:586` |

`.task-type-chip-check` 的勾是 `::after` 的兩條 2px `--color-on-cta` 邊旋轉 −45°（`:521`–`:528`）；radio 模式下改成 6×6 的 `--color-on-cta` 實心圓（`:529`–`:539`）。

## 變體

| class | 類 | 色 |
| :--- | :--- | :--- |
| `.task-type-chip` | 選取，`role="checkbox"` 多選 | token（primary 系列） |
| `.task-type-chip[role="radio"]` | 選取，單選；勾選框改圓形 | 同上 |
| `.ar-classif-chip` | 顯示，分類結果 | `--color-accent-bg`／`--color-accent`／`--color-accent-border`（#420 Q2；原本寫死 violet-100／800／200） |
| `.ar-va-chip` ＋ `-normal`／`-outlier` | 顯示，數值與離群標記，`--font-mono` | `--color-success-bg`／`--color-success`／`--color-success-border` 與 error 族同三個（#420 Q3；原本寫死綠／紅各三色） |
| `.round-metric-chip` | 顯示，指標 | token |
| `.cause-chip` | 顯示，原因標籤 | token |

依據：`components-showcase.html:481`、`:529`、`:542`、`:552`、`:564`、`:576`。

## 適用狀態

| 狀態 | 有沒有 | 依據 |
| :--- | :--- | :--- |
| 預設 | 有 | `components-showcase.html:481` |
| hover | 有（僅選取 chip）：邊框與文字換 primary、底色 `--color-primary-soft-bg` | `components-showcase.html:496` |
| 選中 | 有：`.selected` 同 hover 的色，字重升到 600，勾選框填滿 | `components-showcase.html:501`、`:517` |
| focus | **未觀察到**。`.task-type-chip` 是 `<button>`，但沒有 `:focus` 或 `:focus-visible` 規則 | 以 `:focus` 掃 `:475`–`:586`，0 命中 → `../design-gaps.md` G-05 |
| disabled | **未觀察到** | 同上，無 `:disabled` |
| 載入中／錯誤／空 | 不適用 | — |

## token

`--color-border`、`--color-primary`、`--color-primary-strong`、`--color-primary-soft-bg`、`--color-primary-border`、`--color-ink`、`--color-white`、`--color-text-soft`、`--radius-full`、`--dur-fast`、`--font-mono`。

顯示 chip 原本寫死 9 個色值，#420 起全部改用 token（`components-showcase.html:542`–`:563`），原值見 `../design-gaps.md` G-02。作答區另有一組 `.chip`（`task-config.css`，#420 為 G-50 新增），每個標籤的顏色是任務資料，經 `--chip-color` 傳入（預設色盤裡的顏色由 `entityPaintColor()` 換成 `--data-entity-N`，深色主題跟著換）；前端實作是 `frontend/src/features/task-management/task-new/label-config/preview/answer-chip.tsx` 的 `AnswerChip`（不在 `components/ui/chip.tsx`）；它和本元件的 `.task-type-chip` 還沒合併 → `../design-gaps.md` G-50。
另有三處圓角寫 `9999px`／`999px` 字面值而不是 `--radius-full`（`:545`、`:556`、`:569`），同一個章節內三種寫法並存。

## 鍵盤與焦點

選取 chip 是原生 `<button>`，Tab 可達、Enter／Space 原生觸發 `click`，並帶 `role="checkbox"`／`role="radio"` 與 `aria-checked`（`components-showcase.html:1187`、`:1194`）。容器帶 `role="group"`／`role="radiogroup"` 與 `aria-label`（`:1186`、`:1193`）。

行為由腳本維持：`components-showcase.html:1588`–`:1605`，註解自稱「§Chip accessibility contract: aria-checked toggled on click」。checkbox 各自切換（`:1593`–`:1595`），radio 則把同組其他的設回 false（`:1602`）。

兩個缺口：**沒有焦點樣式**（見上）；`role="radiogroup"` 只綁 `click`（`:1601`），**沒有方向鍵巡覽**，而 radio group 的鍵盤契約是左右鍵切換、整組只佔一個 Tab 位。

## 樣式出處

`design/prototype/components-showcase.html:475`–`:586`。shipped 的那一份在 `pages/task-management/task-config.css`（b2）。

## 可重現樣本

`components-showcase#state-default` → `#comp-chips`（`components-showcase.html:1182`）：三組 demo——多選（`:1186`）、單選（`:1193`）、五種唯讀顯示 chip（`:1199`–`:1203`）。

## shadcn 對照

候選原語：選取 chip 對 `ToggleGroup`（`type="multiple"`／`"single"`），顯示 chip 對 `Badge`。

- **我們有而它沒有**：chip 內建的勾選框（checkbox 方形／radio 圓形）。
- **它有而我們沒有**：`ToggleGroup` 的方向鍵巡覽與 roving tabindex、focus ring。
- **語意對不上**：正典把「可點的選取器」與「唯讀標籤」收進同一個 §Chip，但前者該是 ToggleGroup、後者該是 Badge——這個章節其實是兩個元件 → `../design-gaps.md` G-11。

## 用到它的畫面

| 畫面 | 怎麼用 |
| :--- | :--- |
| `components-showcase#state-default` | 兩類全部樣本 |
| `task-management/task-new#state-step2` | `.task-type-chip`（`task-config.css:555`–`:558`），引擎依情境發 `role="checkbox"` 或 `"radio"` 與 `aria-checked`（`task-config.engine.js:6260`–`:6268`） |
| `task-management/task-detail#tab-settings` | 同一份，`settings.html:91`、`:95` |
| `dataset/dataset-analysis-detail`（`#state-quality-*`） | 唯讀的原因標籤 `.cause-chip`（`dataset-analysis-detail.html:156`），屬「唯讀標籤」那一類 → `../design-gaps.md` G-11 |

b1 的帳號頁一個都沒用。b2 已補上（見上表）。b4 已補上（見上表）。
