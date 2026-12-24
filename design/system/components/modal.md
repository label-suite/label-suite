# Modal

> 正典章節：`MASTER.md` 無對應章節（`shared/modal.css` 自己是來源）｜批次 `b1-shared-account` ｜交付包 commit `b1fd43c` ｜未標檔名的行號指 `design/prototype/pages/shared/modal.css`
>
> 程式實作：`frontend/src/components/ui/dialog.tsx`

## 結構

| 部分 | 必填 | 依據 |
| :--- | :--- | :--- |
| `.modal-overlay`（`position: fixed`、`inset: 0`、`backdrop-filter: blur(4px)`） | 必填 | `pages/shared/modal.css:5`–`:15` |
| `.modal` 對話框（`min(520px, 100%)`、`--radius-xl`、`--shadow-xl`，內距 `--space-xl`） | 必填 | `:18`–`:25` |
| `.modal-header`（標題與關閉鈕分置兩端） | 選用 | `:53` |
| `.modal-title`（或 `.modal` 下的 `h2`） | 必填 | `:27`–`:35` |
| `.modal-desc`（或 `.modal` 下的 `p`） | 選用 | `:37`–`:43` |
| `.modal-close`（32×32 方鈕） | 選用 | `:61`–`:75` |
| `.modal-footer` ／ `.modal-actions`（靠右、可換行） | 選用 | `:45`–`:51` |

**可見性契約**寫在檔頭註解（`modal.css:3`–`:4`）：`.modal-overlay` 預設 `display: none`，**只用切換 `.show` 開關**（`:16`）。頁面專屬的尺寸（`.modal-xl`）、預覽與表單留在各頁。

標題與說明各有兩種寫法：`:where(.modal) h2` 的零特異性版本讓頁面可以直接寫 `<h2>`，`.modal-title` 另外明寫 `--font-serif-display`（`:35`）。兩種都是襯線標題：直接寫 `<h2>` 時，字體來自全站的 `h2` 規則（`design/prototype/assets/tokens.css:31`）。

## 變體

版式只有一種，寬度與按鈕列的線是變體。原型的 `.modal` 預設 `min(520px, 100%)`（`modal.css:18`），其餘寬度由各頁自己寫；前端的 `Dialog` 以 `size` 收成四種，量到的值與原型相同。

| 寬度 | 前端 `size` | 原型 | 用在（只列產品的對話框，不含元件展示頁與開發用頁面） |
| :--- | :--- | :--- | :--- |
| 400px | `sm` | `role-settings.html:357`（`.modal-center`）、`user-management.html:577`（`#disableModal`） | 放棄變更、停用帳號、刪除使用者 |
| 520px | `default`（沒傳時） | `modal.css:18`（`.modal`） | 其餘九個：新增與編輯使用者、刪除任務、刪除分類分支、離開新增任務、關閉資料隔離、離開設定、儲存影響、成員操作 |
| 760px | `lg` | `sidebar.css:496`（`.shortcut-help-dialog`） | 快捷鍵總覽 |
| 1280px 或視窗的 92% | `xl` | `task-new.html:78`（`.modal-xl`，高 88vh） | 資料集預覽 |

前三種寬度在視窗窄時兩側各留 `--space-md`（`w-[calc(100%-var(--space-xl))]`，390 寬時面板 358px）；`xl` 是 `92vw`、上限 1280px（390 寬時 358.8px）。

**按鈕列的線**：`user-management.html:147`–`:150` 把 `.modal-footer` 加上 `margin-top: --space-lg`、`padding-top: --space-lg` 與 1px `--color-border` 上框，只有這一頁的三個對話框有（`modal.css` 的 `.modal-footer` 本身沒有線）。前端對應 `DialogFooter` 的 `divided`：線上方 24px（`--space-sm` 的 margin 加上父層 `--space-md` 的間距）、線與按鈕之間 `--space-lg`。其餘對話框的按鈕列沒有線。

`.btn-danger` 住在這個檔裡（`:80`，見 [Button](button.md)），因為破壞性確認幾乎只出現在 modal 裡。

## 適用狀態

| 狀態 | 有沒有 | 依據 |
| :--- | :--- | :--- |
| 關閉（預設） | 有，`display: none` | `modal.css:11` |
| 開啟 | 有，`.show` → `display: flex` | `:16` |
| hover | 只有 `.modal-close` 有（底色換 `--color-slate-50`、圖示換 `--color-ink`） | `:75` |
| focus | **未觀察到樣式**，但**行為完整**（見下） | 以 `:focus` 掃全檔，0 命中 → `../design-gaps.md` G-05 |
| disabled／載入中／錯誤／空 | 不適用，由內容自理 | — |

## token

`--z-modal`（帶 `300` 的 fallback，`:10`）、`--space-md`（帶 `16px` fallback）、`--space-sm`、`--space-lg`、`--space-xl`、`--radius-xl`、`--radius-md`、`--shadow-xl`、`--color-white`、`--color-border`、`--color-ink`、`--color-text-soft`、`--color-ink-muted`、`--color-slate-50`、`--color-error`、`--color-on-cta`、`--font-serif-display`（帶 `inherit` fallback）。

**遮罩**：原型寫死 `rgba(0, 0, 0, 0.5)`（`:8`）加 `backdrop-filter: blur(4px)`（`:9`），兩個主題相同。前端取 `--color-overlay`（`tokens.css:271`，`rgba(0, 0, 0, 0.5)`，只在 `:root` 宣告一次，深色主題不重寫），經對照層的 `--overlay`（`frontend/src/styles/theme.css:121`、`:199`）以 `bg-overlay` 套用，加 `backdrop-blur-xs`（4px）。原型的 `modal.css` 沒有改，仍是寫死的色碼。

## 鍵盤與焦點

由 `pages/shared/modal-focus.js` 提供，是**全 prototype 唯一一個把焦點管理抽成共用模組**的元件。

| 行為 | 依據 |
| :--- | :--- |
| 開啟時把焦點移到第一個可聚焦元素，沒有就聚焦 modal 本身 | `modal-focus.js:34`–`:39` |
| Tab／Shift+Tab 困在 modal 內（繞回首尾） | `modal-focus.js:47`–`:64` |
| Escape 呼叫 `options.onClose` | `modal-focus.js:42`–`:45` |
| 關閉時把焦點還給 `trigger`（預設是開啟當下的 `activeElement`，存於 `_modalFocusReturnEl`） | `modal-focus.js:32`、`:80`–`:84` |
| 可聚焦判定排除 `offsetParent === null`（看不見的） | `modal-focus.js:19`–`:21` |

模組**不自己切換顯示**（`modal-focus.js:7`–`:8` 的註解明寫），開關仍是頁面的事；頁面要在自己的 open／close 裡顯式呼叫 `LabelSuiteModalFocus.open/close`。依據是 issue `singyichen/label-suite#195` / F-11 與 WCAG 2.1 AA 2.4.3（`:1`）。

**沒有的**：沒有 `role="dialog"`／`aria-modal`／`aria-labelledby` 的保證（CSS 與模組都不發），點遮罩關閉也不在模組裡 → `../design-gaps.md` G-23。

## 樣式出處

`design/prototype/pages/shared/modal.css:1`–`:99`（版式）、`design/prototype/pages/shared/modal-focus.js:1`–`:88`（焦點）。**沒有進 showcase 的正典區塊**。

## 可重現樣本

本批次**沒有可重現的視圖**：showcase 不含 modal，b1 的九個畫面也沒有一個用它。最近的樣本在 b2 的 `task-management/task-new#modal-dataset-preview` 與 `admin/user-management#modal-invite`。→ `../design-gaps.md` G-21

**b2 補上**：上面兩個加 `task-management/task-new#modal-leave-confirm`。三者都**沒有**接 `modal-focus.js`；要看完整的焦點行為，用 `task-management/task-list#sim-delete-error` 的刪除確認。

`shared/app-shell` 的 `#modal-shortcut` 與 `#modal-notification` 兩個視圖**不是這個元件**，它們整套寫在 `sidebar.js` 裡，見 [app-shell](app-shell.md)。

## shadcn 對照

候選原語 `Dialog`（`DialogOverlay`、`DialogContent`、`DialogHeader`、`DialogTitle`、`DialogDescription`、`DialogFooter`），底層是 Radix Dialog；結構一一對應。前端實作在 `frontend/src/components/ui/dialog.tsx`，外觀寫在這一個檔，使用處不重寫（`src/styles/shared-look.test.ts` 擋）。

| 部分 | 前端的值 |
| :--- | :--- |
| 遮罩 | `bg-overlay` 加 `backdrop-blur-xs`，`position: fixed`、`inset: 0`、`z-index: --z-modal` |
| 面板 | 置中；內距 `--space-xl`（32px）、圓角 `--radius-xl`（16px）、1px `border`、底 `card`、陰影 `--shadow-xl`、子元素間距 `--space-md`；最高 `100vh − --space-2xl`，內容太長時在面板內捲動 |
| 標題 `DialogTitle` | `font-heading`（襯線）、`text-xl`（20px）、700、行高 `--leading-snug`（1.3） |
| 說明 `DialogDescription` | `--text-caption`（14px）、行高 `--leading-body-zh`（1.8）、`muted-foreground` |
| 標題區 `DialogHeader` | 間距 `--space-sm`；有關閉鈕時右側留 `--space-2xl` |
| 關閉鈕 | 選用：傳 `closeLabel` 才有。32×32、透明底、1px 框、`--radius-md`，距面板內緣上、右各 `--space-xl`；hover 底 `surface-subtle`、圖示 `foreground`；它是面板的第一個可聚焦元素，使用處沒有改 `onOpenAutoFocus` 時，開啟後焦點先落在它；停用帳號與刪除使用者改落在確認鈕，使用者表單改落在第一個欄位 |
| 按鈕列 `DialogFooter` | 橫排、靠右、間隔 `--space-sm`、放不下的整顆換行，任何寬度都不上下疊；DOM 順序是取消、確認 |

- **我們有而它沒有**：`size`（四種寬度）、`divided`（按鈕列的線）、關閉鈕由 `closeLabel` 決定有沒有；標題與說明的襯線與行高。
- **它有而我們沒有**：進出場動畫（原型沒有，前端不加，所以減少動態沒有東西要關）；手機寬度把按鈕列上下疊（`flex-col-reverse`）；永遠出現的關閉鈕。
- **語意對不上**：原型把顯示留給頁面、只共用焦點，Radix 自己管開關，焦點陷阱、Esc、點遮罩關閉與關閉後還焦點都由原語給；改前改後逐項相同，點遮罩不關的是停用帳號、刪除使用者、放棄變更、刪除任務、刪除分支、關閉資料隔離、成員操作七個。
- **與原型登記的差異**：說明行高 1.8、原型 1.7（W3）；快捷鍵總覽不照 `.shortcut-help-dialog` 自己的一套外觀，只取它的寬度 760px（W1）；刪除使用者原型沒有這個對話框，外觀照停用帳號（W4）。見 `openspec/changes/archive/2026-12-22-prototype-headings-dialog/ui-design.md` §差異（#1185）。

## 用到它的畫面

| 畫面 | 怎麼用 |
| :--- | :--- |
| 無（b1） | — |
| `task-management/task-list#sim-delete-error` | `#deleteTaskModal`（`task-list.html:377`–`:385`）；**有接** `modal-focus.js`（`:897`、`:906`）；點遮罩不關（UXC-10，#423 起）→ `../design-gaps.md` G-45 |
| `task-management/task-new`（`#modal-dataset-preview`、`#modal-leave-confirm`） | `datasetPreviewModal`（`.modal-xl`，`task-new.html:557`）、`leaveModal`（`:533`）、`taxonomyDeleteModal`（`:545`）；**沒有接** `modal-focus.js` |
| `task-management/task-detail`（`#tab-*`、`#param-status`、`#param-section-labeling`） | 十一個 modal（`task-detail.html:2090`–`:2248`、`annotation-results.html:107`），全部接了 `modal-focus.js` → `../design-gaps.md` G-43 |
| `admin/user-management`（`#modal-invite`、`#toast-action`） | `addModal`（`user-management.html:473`）、`editModal`（`:526`）、`disableModal`（`:577`），帶 `role="dialog"`／`aria-modal`；**有接** `modal-focus.js`（`:642`） |
| `admin/role-settings`（離開確認，交付包未列） | `#dirtyModal`（`role-settings.html:1117`）；**沒有接** `modal-focus.js` |
| `annotation/annotation-list`（指南視窗，交付包未列） | `#guidelineWindow`（`annotation-list.html:695`）：試標歷史回饋的指南引用；**有接** `modal-focus.js`（`open`，`guideline-window.js:206`），焦點落在引用的那一段，沒有引用時落在「關閉」，Esc 與點遮罩都關閉（#1343） |
| `annotation/annotation-workspace`（關閉審核頁籤，交付包未列） | `#wsReviewCloseModal`（`annotation-workspace.html:1389`）：`role="alertdialog"`，**有接** `modal-focus.js`（`openReviewCloseDialog`，`annotation-workspace.config.js:4392`），焦點先落在「取消」，Esc 等於「取消」，點遮罩不關（#1345） |
| `annotation/annotation-workspace`（`#modal-guideline-gate`、`#modal-guideline-image`、`#modal-guideline-pdf`、`#modal-guideline-md`） | 五個 overlay 全部接 `modal-focus.js`（`annotation-workspace.config.js:7573`、`:7597`、`:7787`、`:6901`、`:8185`–`:8187`）。指引閘門自 #423 起把 `onClose` 設成空函式（`:8187`），**Esc 不關**，只能按確認或「返回標記清單」離開 → `../design-gaps.md` G-46；審核流程抽屜（`wsReviewFlowDrawer`，`annotation-workspace.html:1409`）的關閉鈕有 `aria-label`（G-49，#422 已修正） |

b2 已補上並核對（見上表）：五頁裡只有 `task-list` 全部接上 → G-43。b3 已補上（見上表）：`annotation-workspace` 全部接上，`annotation-list` 的一個也接上（#1343）。
