# Design

## Context

前端外觀修正，沒有後端、API、資料或常駐文件異動（`system-design.md`、`api-contract.md`）。目標值、例外與元件位置都在 `ui-design.md`，這裡只寫做法與取捨。相關的現況：

- 標題各自寫字體與字級：十個檔案直接寫 `font-(family-name:--font-serif-display)`，九個元件是無襯線。
- `dialog.tsx` 的寬度預設 512px，八個使用處自己寫 `max-w-*`；三個使用處自己寫按鈕列上方的線。
- `DialogHeader` 不管有沒有關閉鈕都留右邊空位，兩個使用處寫 `pr-0` 抵銷。
- 主規格 `design-token-mapping` 要求 `tokens.css` 第 1 到 264 行不變，並要求兩個產生檔與它一致。

## Goals / Non-Goals

**Goals:**

- 標題的字體與對話框的外觀各只寫在一處，頁面改用選項或工具類別，靜態測試擋住重寫。
- 計算後的樣式等於 `ui-design.md` 的目標值，在 1470 與 390 兩種寬度、兩種主題成立。

**Non-Goals:**

- 按鈕的變體、文案、焦點與關閉的規則。
- 標記預覽的標題（#1177）、概覽的新功能（#1146）、設計系統的說明文件（`clarification.md` Q3）。

## Decisions

### D1. 遮罩色票加在檔案最後的新區塊

依據：`ui-design.md` §新增的 token；`clarification.md` Q2。`--color-overlay` 放在第 264 行之後另開的 `:root`，既有行號不動，引用行號的文件不會失準。只宣告一次，註解寫明深色刻意不重新宣告。

- 對照層是 `--overlay: var(--color-overlay)`，`@theme inline` 的鍵是 `--color-overlay`，與 token 同名，要加進 `theme.test.ts` 的 `KNOWN_COLLISIONS`。`inline` 讓工具類別編譯成 `var(--overlay)`，同名沒有影響。
- 側欄用 `bg-overlay/60`，等於黑 30%。替代方案是再加一個色票：否決，維護者只同意一個。瀏覽器可能以 `oklab()` 回報這個顏色，測試比較的是黑色與不透明度，不比字串。
- `tokens.json` 與基準檔都由工具產生，不手改。已試產一次：`tokens.json` 只多 `color-overlay` 一筆。

### D2. 標題用工具類別，不做元件

依據：`ui-design.md` §標題樣式放哪裡。`font-heading` 只管字體，`heading-card` 管字體、字級、行高與字重，不含顏色。

- 替代方案「做一個標題元件」否決：這些標題各有自己的標籤、`id`、`ref` 與 `tabIndex`，`DialogTitle` 又是 Radix 的元件，包一層只換到一個 class。
- 替代方案「照標籤套全域 `h1`、`h2` 規則」否決：原型有無襯線的 `h2`、前端有襯線的 `CardTitle`（`div`），而且 F6 不讓元素規則進前端。
- 字重 600 或 18px 的標題在後面加 `font-semibold`、`text-(length:--text-h3)`。`heading-card` 是多屬性的工具類別，Tailwind 排在單一屬性的前面；`cn` 不會把它們當成衝突而刪掉，已確認。

### D3. 寬度是 `size`，按鈕列的線是 `divided`

依據：`ui-design.md` §`Dialog` 的改動。`dialogSizeValues` 是 `sm`、`default`、`lg`、`xl`，都用 Tailwind 刻度寫成寬度上限（`max-w-100`、`max-w-130`、`max-w-190`、`max-w-320`），前三個的寬度是視窗減 `--space-xl`，`xl` 是 `92vw`。這樣沒有 `[Npx]` 任意值，不必登記 `PX_EXCEPTIONS`。

- 替代方案「使用處繼續傳 `className`」否決：這正是寬度各自不同的原因。
- `divided` 畫線，並補足線上下各 `--space-lg`。使用者管理三個對話框的標題區寫 `mb-(--space-md)`，加上面板的 16px 間隔，標題到內容是 32px；使用者表單原本的 `mb-(--space-lg)` 要換掉，留著會變成 40px。外距是版面，不算重寫外觀。
- 有沒有關閉鈕由 `DialogContent` 標在自己身上（`data-closable`），`DialogHeader` 用 CSS 的群組選擇器決定右內距，不加 context，也不必由使用處告知。
- 快捷鍵總覽用 `lg` 與共用外觀（W1）；資料集預覽用 `xl`，高度 88vh 與直向排列留在原檔。

### D4. 重寫由靜態測試擋

依據：#1185「各頁面不各自覆寫」。新增 `frontend/src/styles/shared-look.test.ts`，照 `token-aliases.test.ts` 的做法讀原始檔文字：`--font-serif-display` 只准出現在對照層與兩個品牌字標；使用共用對話框的檔案不准在 `DialogContent`、`DialogHeader`、`DialogFooter`、`DialogTitle` 四個元素自己的 `className` 寫外觀類別。對話框裡的其他元素不查：快捷鍵總覽、資料集預覽與刪除使用者的內容本來就有圓角、粗體或內距。測試先用假的字串證明兩面：四個元素上的違規認得出來，裡層元素的 `rounded-md` 不回報。

### D5. 三層驗證各管什麼

- **元件測試**：選項的宣告、class、預設值、關閉鈕空位、行為。jsdom 沒有版面，不量尺寸。
- **E2E**：以 `getComputedStyle` 與盒子的位置量目標值，含腳本量不到的遮罩、行高、寬度、陰影、間距、按鈕列方向與捲動。目標值放 `e2e/shared/prototype-look.ts` 一處；兩個主題的比對沿用 `agreement-thresholds.ts` 的 `expectStyleInBothThemes`。每個模組一個新檔，不改 #1146 會動的 `task-detail.spec.ts`。
- **比對腳本**：`style-map.json` 量原型與前端的固定屬性組，淺色與深色都跑，結束碼要是 0。390 寬的畫面加進同一個檔，元素名稱沿用 1470 的，例外表才對得上。

## Risks / Trade-offs

- **主規格與既有 E2E 斷言手機的按鈕上下疊** → `06-01-S86` 的條文與兩個 E2E 檔在同一個變更改成並排；規格頁不用改（`clarification.md` P1）。
- **390 寬的內容少 16px** → 儲存影響的三欄表格最可能放不下；`task-settings-thresholds.spec.ts` 已斷言不橫向捲動，第 3 組就要重跑。
- **英文按鈕並排時放不下** → 按鈕列可換行，不截斷；E2E 以英文介面看過每一個對話框。
- **`backdrop-filter` 截圖左右鏡像** → 只發生在 `--force-device-scale-factor=2` 的無頭 Chromium，截圖不要加這個參數（`ui-design.md` §selector 對照）。
- **開發者頁的 `fixture-unsaved.tsx` 也用共用對話框** → 它用預設尺寸、沒有自己的外觀，不改檔案；它的關閉確認在 `workspace-tabs.spec.ts`，第 3 組一起重跑。
- **與 #1146 改同一批畫面** → 本變更先合併。概覽只改 `overview-section.tsx`；`next-step-card.tsx` 與 `trial-round-table.tsx` 的標題在原型是無襯線，不改，由 E2E 斷言維持原樣。
- **W1 到 W4 之後可能被改判** → 每一項都只在共用元件或一個使用處，改判時不必動其他頁。

## Migration Plan

沒有資料或設定的遷移。部署後生效，還原 PR 就回到現狀；`--color-overlay` 是新增的名稱，還原時沒有其他使用者。合併後由主 session 開設計系統文件的 PR（`clarification.md` Q3）。
