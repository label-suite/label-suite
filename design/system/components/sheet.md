# Sheet

> 正典章節：`MASTER.md` 無對應章節（`shared/audit-drawer.css` 與 `shared/audit-drawer.js` 自己是來源，#422 由 G-38 抽成共用檔）｜#728 新增（使用者管理的異動紀錄面板）｜未標檔名的行號指 `design/prototype/pages/shared/audit-drawer.css`
>
> 程式實作：`frontend/src/components/ui/sheet.tsx`

prototype 叫它「異動紀錄抽屜」（`.audit-drawer`），但抽屜本身與內容無關：標題、副標、關閉鈕與可捲動的內容區是外框，紀錄卡片與徽章是各頁自己的。本規格只寫外框，也就是從畫面邊緣滑出、蓋住頁面的側邊面板。紀錄卡片（`.audit-log-*`）留在使用它的 feature。

## 結構

| 部分 | 必填 | 依據 |
| :--- | :--- | :--- |
| `.audit-drawer-overlay` 遮罩（`position: fixed`、`inset: 0`、`z-index: var(--z-modal)`） | 必填 | `:4`–`:9` |
| `.audit-drawer` 面板（固定在右緣、全高、寬 `480px`、`border-left`、`--shadow-xl`，層級在遮罩上一層） | 必填 | `:11`–`:20` |
| `.audit-drawer-header`（標題區與關閉鈕分置兩端，下緣分隔線） | 必填 | `:22`–`:26` |
| `.audit-drawer-title`（`h2`，`--font-serif-display`） | 必填 | `:27`–`:30` |
| `.audit-drawer-subtitle` | 選用 | `:31` |
| 關閉鈕（借用 [Modal](modal.md) 的 `.modal-close`，Lucide `x`） | 必填 | `shared/audit-drawer.js:43`–`:47` |
| `.audit-drawer-body`（`flex: 1`、`overflow-y: auto`，內容由頁面填） | 必填 | `:33` |

## 變體

| 放置 | 何時 | 依據 |
| :--- | :--- | :--- |
| 右側（`side="right"`） | 寬度 ≥768px：從右緣滑入，寬 `480px`、全高 | `:11`–`:20` |
| 底部（`side="bottom"`） | 寬度 ≤767px：從底部升起，整寬、高 `72vh`、上緣圓角 `--radius-xl` | `:57`–`:65` |

prototype 只有一個面板，在斷點自動換邊；實作的原語提供 `side`，使用端依斷點傳值，不另做兩個元件。

## 適用狀態

| 狀態 | 有沒有 | 依據 |
| :--- | :--- | :--- |
| 關閉（預設） | 有。面板 `transform` 移出畫面、遮罩 `opacity: 0` 且不吃點擊；面板同時是 `inert` 與 `aria-hidden="true"`，Tab 碰不到畫面外的關閉鈕 | `:6`、`:16`；`shared/audit-drawer.js:36`–`:37`、`:84`–`:89` |
| 開啟 | 有。`.open` → 面板滑入、遮罩出現，`body` 停止捲動 | `:9`、`:20`；`shared/audit-drawer.js:66`–`:74` |
| 進出場 | `transform` 與遮罩 `opacity` 都用 `--dur-normal` 加 `--ease-standard`；`prefers-reduced-motion` 時降到 `0.01ms` | `:7`、`:16`、`:66`–`:68` |
| hover | 只有關閉鈕有（沿用 Modal 的 `.modal-close`） | [Modal](modal.md) |
| focus | 關閉鈕的焦點外框照 Modal 的 `.modal-close`，**未觀察到專屬樣式** → `../design-gaps.md` G-05；實作用 `--color-primary` 的焦點環（與其他控制項同一個） | — |
| 載入中／錯誤／空 | 外框不管，由內容自理（使用者管理：骨架、錯誤橫幅加「重試」、`empty-state-compact`） | `shared/audit-drawer.js:51` |

## token

`--z-modal`（遮罩，面板在它上面一層）、`--dur-normal`、`--ease-standard`、`--space-md`、`--space-lg`、`--radius-xl`（底部變體的上緣）、`--shadow-xl`、`--color-white`、`--color-border`、`--color-ink`、`--color-text-soft`、`--font-serif-display`、`--color-primary`（焦點環）。

**遮罩**：prototype 寫死 `rgba(0,0,0,0.3)`（`:5`），不模糊。前端取 `--color-overlay`（`tokens.css:271`，黑 50%）的 60%，也就是黑 30%，不加 `backdrop-blur`（`bg-overlay/60`，`sheet.tsx` 的 `SheetOverlay`）；與 [Modal](modal.md) 的遮罩共用一個色票，所以比對話框的遮罩淡、不模糊（實測黑 30.1%，8 位元進位）。前一版沿用 Dialog 的 `bg-background/80`，已改掉。

寬 `480px`、高 `72vh` 與標題 `20px` 是版面尺寸，照抄字面值，不另立 token。前端的標題是 `font-heading`、`text-xl`（20px）、700、行高 `--leading-normal`（1.4），與原型相同；關閉鈕與對話框的同一個：32×32、透明底、`--radius-md`，hover 底 `surface-subtle`，位置距面板上、右各 `--space-lg`。標頭右內距是 `--space-3xl`（64px），讓出絕對定位的關閉鈕，原型是 24px，與原型登記的差異 W2（#1185），只有很長的副標會晚 8px 折行；見 `openspec/changes/archive/2026-12-22-prototype-headings-dialog/ui-design.md` §差異。

## 鍵盤與焦點

由 `shared/audit-drawer.js` 接上 `shared/modal-focus.js`（G-38 於 #422 修正）。

| 行為 | 依據 |
| :--- | :--- |
| 開啟時焦點移進面板（第一個可聚焦元素，通常是關閉鈕） | `shared/audit-drawer.js:75`–`:80`；`modal-focus.js:34`–`:39` |
| Tab／Shift+Tab 困在面板內 | `modal-focus.js:47`–`:64` |
| Esc 關閉 | `modal-focus.js:42`–`:45`；`admin/user-management.html:1262`–`:1267` |
| 點遮罩關閉：遮罩 `auditDrawerOverlay` 的 click 呼叫 `close`。這是唯讀面板，沒有要保護的輸入，所以與破壞性確認視窗不同（那邊點遮罩不關，見 [UXC-10](../ux-conventions.md#uxc-10-刪除分支要先確認)） | `shared/audit-drawer.js:63` |
| 關閉後焦點回到開啟它的按鈕：開啟時把 `trigger` 交給 `LabelSuiteModalFocus.open`，`modal-focus.js` 存成 `_modalFocusReturnEl`，關閉時由 `LabelSuiteModalFocus.close` 讀回 `returnEl` 並聚焦 | `shared/audit-drawer.js:77`、`:93`；`modal-focus.js:32`、`:80`–`:84` |
| 關閉時 `inert`，畫面外的關閉鈕不在 Tab 順序裡 | `shared/audit-drawer.js:89` |

無障礙語意：面板是 `role="dialog"`、`aria-modal="true"`，以 `aria-labelledby` 指向標題（`shared/audit-drawer.js:36`–`:37`）；關閉鈕的可讀名稱是「關閉」（`data-close-label`，`admin/user-management.html:648`）；內容是唯讀資料時不需要 `aria-describedby`。

## 樣式出處

`design/prototype/pages/shared/audit-drawer.css:1`–`:68`（版式）、`design/prototype/pages/shared/audit-drawer.js:1`–`:98`（掛載、開關與焦點）、`design/prototype/pages/shared/modal-focus.js`（焦點陷阱）。**沒有進 showcase 的正典區塊**。

## 可重現樣本

`admin/user-management#modal-audit-log`（點任一列的「查看異動紀錄」）；`admin/role-settings#modal-audit-log`（點「操作紀錄」）。兩頁載入的是同一份共用檔。底部變體把視窗縮到 390 看。

## shadcn 對照

候選原語 `Sheet`（`SheetTrigger`、`SheetContent` 帶 `side`、`SheetHeader`、`SheetTitle`、`SheetDescription`、`SheetClose`），底層與 [Modal](modal.md) 一樣是 Radix Dialog，所以 `role="dialog"`、`aria-modal`、`aria-labelledby`、焦點陷阱、Esc、點遮罩關閉與關閉後還焦點都由原語提供。

- **我們有而它沒有**：斷點自動換邊（右側 → 底部）；這交給使用端依斷點傳 `side`。
- **它有而我們沒有**：`top`、`left` 兩種放置（用不到，不做）。
- **語意對不上**：無。副標對到 `SheetDescription`；面板內容是唯讀資料時，`SheetDescription` 只放副標，不放整段內容。

## 用到它的畫面

| 畫面 | 怎麼用 |
| :--- | :--- |
| `admin/user-management#modal-audit-log` | 某一列的異動紀錄（`user-management.html:615`、`:648`；共用檔 `shared/audit-drawer.js`） |
| `admin/role-settings#modal-audit-log` | 角色設定的操作紀錄（`role-settings.html:1178` 以 `<script src="../shared/audit-drawer.js">` 載入同一份共用檔，見 [`admin-role-settings.md`](../pages/admin-role-settings.md)） |
