# Button

> 正典章節：`MASTER.md` §Buttons ｜批次 `b1-shared-account` ｜交付包 commit `b1fd43c`
>
> 程式實作：`frontend/src/components/ui/button.tsx`

## 結構

單一 `<button>`（或 `<a>`）元素加一個 variant class，沒有必填的子結構。

| 部分 | 必填 | 依據 |
| :--- | :--- | :--- |
| variant class（`.btn-primary` 等七選一） | 必填 | `design/prototype/components-showcase.html:151`–`:291` |
| 文字 | 選用（`.btn-icon` 只有圖示） | `components-showcase.html:1042`（`.btn-icon` 僅有 `aria-label` 與 svg） |
| 前置圖示 `<svg>`／`<img>` | 選用 | `.btn-oauth` `components-showcase.html:1041`、`.btn-language` `:1043` |
| 狀態 class（`.btn-loading`／`disabled`） | 選用 | `components-showcase.html:213`–`:226` |

## 變體

| variant | 用途 | 定義處 |
| :--- | :--- | :--- |
| `.btn-primary`（別名 `.btn-cta`） | 主要行動 | `design/prototype/pages/shared/button.css:4`；別名僅存在於 `button.css`，showcase 正典區塊沒有 `.btn-cta` |
| `.btn-secondary` | 次要行動，外框 | `button.css:30` |
| `.btn-ghost` | 低強度行動（查看全部、取消） | `button.css:46` |
| `.btn-danger` | 破壞性確認 | `design/prototype/pages/shared/modal.css:80`（**實心**，維護者 2026-11-17 裁定為正典）；`components-showcase.html:181` 另有一份外框版，見 `../design-gaps.md` G-01 |
| `.btn-oauth` | 第三方登入入口 | **只有** `components-showcase.html:230` |
| `.btn-icon` | 純圖示觸發器 | `components-showcase.html:251`、另有 `pages/task-management/task-list.html:70` 與 `task-new.html:140` 各自一份 |
| `.btn-language` | 語言切換（zh-TW／EN） | **只有** `components-showcase.html:272`；細節見 [Language Toggle](lang-toggle.md)，依維護者 2026-11-17 裁定兩者是同一個元件 |
| `.mini-btn`（小尺寸） | 表格列、卡片列上的小按鈕，高 30px、字級 `--text-label`；色彩 variant `-primary`／`-success`／`-warning`／`-danger`／`-log`，`-icon` 縮內距 | `pages/shared/button.css:62`–`:158`（#423 收進正典，維護者 2026-11-18 裁定，見 `../design-gaps.md` G-37） |

`.btn.btn-danger` 另有一條還原規則（`modal.css:99`）：`.btn-danger` 的 (0,1,0) 會蓋掉 `:where(.btn)` 的零特異性，所以要把 `10px 20px` 的內距與 1px 透明邊框補回來，讓確認鈕和旁邊的「取消」等高。

## 與前端 `Button` 變體的對照

原型 class 與前端 `Button`（`frontend/src/components/ui/button.tsx` 的 `variantClasses`，`:53`–`:73`）名稱相近但意思不同：前端 `default` 用 `--color-primary-strong`（`frontend/src/styles/theme.css:21`），對應原型 `.mini-btn-primary`，**不是** `.btn-primary`。原型 `.btn-primary`（含別名 `.btn-cta`）一律對應前端 `variant="cta"`；日後 `task-management/task-detail` 各面板的 `.btn-primary` 實作時照用，不可沿用預設變體。

「一致程度」先依 token 層級逐項核對，再以 `/dev/gallery` 與原型在淺色與深色主題量測計算後的底色、文字色、框線與 hover，與 token 層級判定不同者改標「近似」並寫出差異。

| 原型 class | 前端 `Button` | 一致程度 | 依據 |
| :--- | :--- | :--- | :--- |
| `.btn-primary`、`.btn-cta` | `variant="cta"`（`--color-cta` 底、`--color-on-cta` 字） | 近似：靜態底色與字色一致（淺色 `#047857`／`#FFFFFF`，深色 `#34D399`／`#1E1B4B`）；hover 不同，原型是透明度 .9 加上移 1px、底色不變，前端是 `--color-cta-hover` 底、不上移，見下方 E-1 | `button.css:4`、`:17`；`button.tsx:55` |
| `.mini-btn-primary` | `variant="default"` 加 `size="xs"`（`--color-primary-strong` 底） | 近似：`--color-primary-strong` 對 `--color-primary`，同為靛藍系，色值不同（淺色前端 `#4F46E5`、原型 `#6366F1`；深色前端 `#A5B4FC`、原型 `#818CF8`）；框線不同，原型框為 `--color-primary`（與底同色），前端 `default` 框透明；hover 前端只讓底色變為 90% 不透明度（`hover:bg-primary/90`），原型是整顆元件透明度 .9 | `button.css:100`；`theme.css:21`；`button.tsx:54` |
| `.btn-secondary` | `variant="outline"` | 近似：原型透明底、`--color-border` 框；前端 `bg-card` 底、`--color-primary-border` 框（深色底 `#16161F`、框 `#3730A3`，原型透明底、框 `#2A2A35`）。文字（`--color-primary-strong`）與 hover 底色（`--color-primary-soft-bg`）一致 | `button.css:30`、`:42`；`button.tsx:56` |
| `.btn-ghost` | `variant="ghost"` | 近似：原型文字 `--color-primary-strong`、hover 加底線；前端文字 `--color-ink`（`text-foreground`）、hover 換 `--color-primary-soft-bg` 底與靛藍字 | `button.css:46`、`:58`；`button.tsx:59` |
| `.btn-danger` | `variant="destructive"` | 近似：靜態底色與字色一致（淺色 `#B91C1C`／`#FFFFFF`，深色 `#F87171`／`#1E1B4B`）；hover 原型是整顆元件透明度 .9（文字也淡），前端只讓底色變為 90% 不透明度（`hover:bg-destructive/90`）、文字維持不透明 | `modal.css:80`、`:94`；`button.tsx:60` |
| `.mini-btn`（無色彩 class） | `variant="neutral-outline"` 加 `size="xs"` | 近似：底、字、框與 hover 的框色與字色量測一致（兩個主題）；focus 不同，原型 2px `--color-primary` 外框，前端 3px ring | `button.css:66`、`:84`、`:89`；`button.tsx:64` |
| `.mini-btn-success` | `variant="success-soft"` 加 `size="xs"` | 一致：兩個主題的靜態與 hover 量測相同 | `button.css:109`、`:115`；`button.tsx:61` |
| `.mini-btn-danger` | `variant="error-soft"` 加 `size="xs"` | 一致：兩個主題的靜態與 hover 量測相同 | `button.css:133`、`:139`；`button.tsx:62` |
| `.mini-btn-log` | `variant="info-soft"` 加 `size="xs"` | 一致：兩個主題的靜態與 hover 量測相同（底色為 info 系） | `button.css:146`、`:152`；`button.tsx:63` |
| `.entity-remove-btn`（`task-config.css`；清單與維度卡的移除鈕） | `variant="ghost-error"` 加 `size="sm"`、使用處傳 `size-8 p-0`、只放圖示（task-new 第二步採用，維護者 2026-12-22 裁定改照原型） | 近似：靜態與 hover 的顏色一致，都是透明底、無框，字色 `--color-ink-muted`（淺色 `#5E6B7F`、深色 `#9CA3AF`），hover 換 `--color-error-bg` 底（淺色 `#FEF2F2`、深色 `#2A1414`）與 `--color-error` 字（`#B91C1C`／`#F87171`），顏色由變體帶，使用處不另寫；差異只剩大小與圓角：原型 24×24px、圓角 `--radius-sm`（4px），前端 32×32px、圓角 8px（沿用共用按鈕的圓角與透明 1px 框，見 `openspec/changes/archive/2026-12-23-preview-remaining-styles/ui-design.md` 的 E4、W1） | `task-config.css:173`、`:174`；`button.tsx:67` |
| `.guideline-item-remove`（`task-new.html`；第四步附件列的移除鈕） | `variant="ghost-error"` 加 `size="sm"`、只放圖示（task-new 第四步採用，維護者 2026-12-22 裁定改照原型） | 近似：顏色與 `.entity-remove-btn` 一列相同，靜態與 hover 一致；差異只剩大小與圓角：原型 20×20px、圓角 4px，前端 38×36px、圓角 8px（E4、W1） | `task-new.html:127`、`:128`；`button.tsx:67` |
| `.upload-file-remove`（`task-config.css`；資料集檔案列的移除鈕） | `variant="ghost-error"` 加 `size="sm"`、只放圖示（task-new 資料集採用） | 近似：寫法同 `.guideline-item-remove`；顏色一致；差異只剩大小與圓角：原型 20×20px、圓角 4px，前端 38×36px、圓角 8px（E4、W1） | `task-config.css:26`、`:27`；`button.tsx:67` |
| `.add-row-btn`（`task-config.css`；清單下方的新增鈕） | `variant="neutral-outline"` 加 `size="xs"`，框改虛線（task-new 第二步採用，維護者 2026-12-22 核可） | 近似：框都是 1px 虛線 `--color-border`（虛線由使用處加）；底色不同，原型透明，前端 `bg-card`（淺色 `#FFFFFF`、深色 `#16161F`）；字色不同，原型 `--color-text-soft`（`#5E6B7F`／`#A1A1AA`），前端 `--color-ink`（`#1E1B4B`／`#E2E8F0`）。hover 一致：框換 `--color-primary`、字換 `--color-primary-strong` | `task-config.css:175`、`:176`；`button.tsx:64` |
| 關係識別預覽的步驟鈕（`task-config.engine.js` `stepBtn` 的 inline 樣式；「退回」與「新增」同此） | `variant="primary-solid"` 加 `size="step"`（task-new 第二步採用，維護者 2026-12-22 裁定改照原型） | 近似：底色、1.5px 框（`--color-primary`，淺色 `#6366F1`、深色 `#818CF8`）、字色（`--color-on-cta`）與 34px 高、4px 12px 內距一致；停用時透明底、`--color-border` 框、60% 不透明度也一致，字色改 `--color-ink-muted`（原型 `--color-text-soft`，深色主題不同，E3）；字級與圓角不同，原型 12.8px、6px，前端 13px（`--text-meta`）、8px（E2）；hover 不同，原型不變色，前端底與框換 `--color-primary-strong`（淺色 `#4F46E5`、深色 `#A5B4FC`），沒有反應看不出能不能按（W2） | `task-config.engine.js:2119`–`:2120`；`button.tsx:71`–`:72`、`:82` |
| 三元組的「類型」鈕（`task-config.engine.js` 的 inline 樣式） | `variant="primary-outline"` 加 `size="2xs"`（task-new 第二步採用，維護者 2026-12-22 裁定改照原型） | 近似：透明底、1.5px `--color-primary` 框（`#6366F1`／`#818CF8`）、`--color-primary-strong` 字（`#4F46E5`／`#A5B4FC`）、`--radius-sm` 圓角、2px 6px 內距與 27px 高一致；字級不同，原型 11.2px，前端 12px（`--text-label`，E2）；hover 不同，原型不變色，前端換 `--color-primary-soft-bg` 底（W2） | `task-config.engine.js:2259`；`button.tsx:70`、`:80`–`:81` |
| 清單與三元組的「刪除」鈕（`task-config.engine.js` 的 inline 樣式） | `variant="error-outline"` 加 `size="2xs"`（task-new 第二步採用） | 近似：底色透明、字色（`--color-error`，淺色 `#B91C1C`、深色 `#F87171`）、1.5px 實線 `--color-error` 框、`--radius-sm` 圓角與 2px 6px 內距、27px 高都與原型一致；字級不同，原型 11.2px，前端 12px（已核可例外 E3，取最接近的一階）；hover 不同，原型沒有，前端底換 `--color-error-bg`、框與字不變（已核可例外 E5）。1.5px 框寬是寫死的值，已登記於 `tokens-usage.test.ts` 的 `PX_EXCEPTIONS` | `task-config.engine.js:2212`、`:2295`；`button.tsx:66`、`:80`–`:81` |
| `.template-btn`（`task-config.css`；設定檔工具卡的範本鈕與「上傳設定檔」） | `variant="neutral-outline"` 加 `size="xs"`、全圓角（task-new 第二步採用，維護者 2026-12-22 核可） | 近似：底色、框線與字色一致（`--color-white` 底，淺色 `#FFFFFF`、深色 `#16161F`；`--color-border` 框，`#E2E8F0`／`#2A2A35`；`--color-ink` 字，`#1E1B4B`／`#E2E8F0`）；字重 500 由使用處加 `font-medium`；hover 不同，原型框換 `--color-primary`、底換 `--color-primary-soft-bg`（`#EEF2FF`／`#1E1B4B`）、字換 `--color-primary-strong`，前端框與字同原型、底維持 `--color-white` | `task-config.css:74`、`:75`；`button.tsx:64` |
| `.taxonomy-action-btn`（`task-config.css`；階層標籤樹每一列的五顆結構操作鈕） | `variant="neutral-outline"` 加 `size="xs"`、只放圖示（task-new 第二步採用，維護者 2026-12-22 核可；其中刪除鈕用 `variant="neutral-outline-error"`） | 近似：底色與框線一致（`--color-white`、`--color-border`）；字色不同，原型 `--color-text-soft`（`#5E6B7F`／`#A1A1AA`），前端 `--color-ink`（`#1E1B4B`／`#E2E8F0`）；hover 不同，原型框與字換 `--color-primary`（`#6366F1`／`#818CF8`）、底換 `--color-primary-soft-bg`，前端框換 `--color-primary`、字換 `--color-primary-strong`（`#4F46E5`／`#A5B4FC`）、底不變；刪除鈕 hover 與原型一致，框與字換 `--color-error`、底換 `--color-error-bg`；停用原型是透明度 .35，前端是 `control-disabled` 底與 `--color-ink-muted` 字 | `task-config.css:186`、`:204`–`:207`；`button.tsx:64`、`:68`–`:69` |
| `.taxonomy-disclosure`（`task-config.css`；階層標籤樹的展開收合鈕） | `variant="neutral-outline"` 加 `size="xs"`、只放圖示（task-new 第二步採用，維護者 2026-12-22 核可） | 近似：底色與框線一致（`--color-white`、`--color-border`）；字色不同，原型 `--color-text-soft`（`#5E6B7F`／`#A1A1AA`），前端 `--color-ink`（`#1E1B4B`／`#E2E8F0`）；原型 hover 不變色，前端 hover 框換 `--color-primary`、字換 `--color-primary-strong`；尺寸原型 28px，前端 24px（使用處 `size-6`） | `task-config.css:186`–`:188`；`button.tsx:64` |
| `.taxonomy-selector-close`（`task-config.css`；階層選擇器的關閉鈕） | `variant="neutral-outline"` 加 `size="xs"`、只放圖示（task-new 第二步採用，維護者 2026-12-22 核可） | 近似：底色與框線一致（`--color-white`、`--color-border`）；字色不同，原型 `--color-text-soft`（`#5E6B7F`／`#A1A1AA`），前端 `--color-ink`（`#1E1B4B`／`#E2E8F0`）；hover 框一致（`--color-primary`），字不同，原型 `--color-primary`（`#6366F1`／`#818CF8`），前端 `--color-primary-strong`（`#4F46E5`／`#A5B4FC`）；尺寸原型 32px、圓角 `--radius-md`，前端 28px（使用處 `size-7`）、圓角同 | `task-config.css:223`、`:224`；`button.tsx:64` |
| `.taxonomy-selected-path button`（`task-config.css`；已選標籤藥丸裡的移除鈕） | `variant="ghost"` 加 `size="xs"`、只放圖示（task-new 第二步採用，維護者 2026-12-22 核可） | 近似：兩者都透明底、無框、20px 圓形；字色不同，原型 `currentColor`（跟藥丸的 `--color-primary-strong`，`#4F46E5`／`#A5B4FC`），前端 `--color-ink`（`#1E1B4B`／`#E2E8F0`）；原型 hover 不變色，前端 hover 換 `--color-primary-soft-bg` 底與 `--color-primary-strong` 字 | `task-config.css:215`；`button.tsx:59` |
| `.mini-btn-warning` | `variant="warning-soft"` 加 `size="xs"`（任務成員列的操作鈕使用） | 一致：靜態與 hover 的底、框、字都取 `--color-warning-bg`、`--color-warning-border`（hover 換 `--color-warning`）、`--color-warning`，依 token 層級核對，未另量測 | `button.css:121`、`:127`；`button.tsx:65` |
| `.btn-oauth`、`.btn-icon`、`.btn-language` | 不屬 `Button` 變體，各有自己的元件或寫法 | 不適用 | 本檔 §變體 |

`.mini-btn-icon` 是縮內距的修飾，不是獨立變體，不列入對照。

### 已核可例外

| 編號 | 與原型的差異 | 理由 | 狀態 |
| :--- | :--- | :--- | :--- |
| E-1 | `cta` 的 hover：原型 `.btn-primary:hover` 是透明度 .9 加上移 1px、底色不變；前端 `cta` 是 `bg-cta-hover`（`--color-cta-hover`），沒有上移 | `Button` 所有變體統一用 hover token 表達，`tokens.css` 另有 `--color-cta-hover`；為對齊原型而改共用元件超出 #1040 範圍 | 已核可：[維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 4 題，上表標「維護者 2026-12-22 核可」的列與 `.btn-secondary`、`.btn-ghost` 的差異同此 |

## 適用狀態

| 狀態 | 有沒有 | 依據 |
| :--- | :--- | :--- |
| 預設 | 有 | `button.css:4`、`:30`、`:46` |
| hover | 有。primary／cta 是 `opacity .9` 加上移 1px；secondary 換成 `--color-primary-soft-bg`；ghost 加底線 | `button.css:17`、`:42`、`:58`；showcase 的 `.btn-secondary:hover` 原本缺，#438 照 `button.css:42` 補上（`components-showcase.html:178`） |
| focus | 七個大尺寸 variant **未觀察到**，沒有任何 `:focus` 或 `:focus-visible` 規則，只靠瀏覽器預設；`.mini-btn` 有，`outline: 2px solid var(--color-primary)`（`button.css:89`） | 以 `:focus` 掃過 `button.css` 與 `components-showcase.html:151`–`:291`，0 命中 → `../design-gaps.md` G-05 |
| disabled | 有。`opacity .4`、`cursor: not-allowed` | `button.css:23`（只針對 primary／cta）、`components-showcase.html:221`（`.btn-disabled, button[disabled]`，適用所有 variant，另加 `pointer-events: none`） |
| 載入中 | 有。`.btn-loading`：`opacity .7` 加 `pointer-events: none` | `components-showcase.html:215` |
| 錯誤 | 不適用 | — |
| 空 | 不適用 | — |

## token

`--color-cta`、`--color-on-cta`、`--color-primary-strong`、`--color-primary-soft-bg`、`--color-border`、`--color-error`、`--radius-md`、`--text-caption`。

`.btn-danger`（showcase 版）、`.btn-oauth`、`.btn-icon`、`.btn-language` 在 #420 之前共寫死 18 處色值（9 個相異值）。#420 起全部改用 token：`.btn-danger` 用 `--color-error*` 與 `--color-border`；`.btn-oauth`、`.btn-icon`、`.btn-language` 底色 `--color-white`、文字 `--color-ink`（`.btn-icon` 為 `--color-ink-muted`，hover 轉 `--color-ink`）、框線 `--color-border-control`，hover 換 `--color-slate-50` 底與 `--color-border-hover` 框（`components-showcase.html:181`–`:291`）。Google 標誌改用 `assets/google-g.svg`。原值見 `../design-gaps.md` G-02。

## 鍵盤與焦點

原生 `<button>` 的 Tab 與 Enter／Space 行為，沒有額外的腳本。`.btn-loading` 與 `.btn-disabled` 都用 `pointer-events: none`，**但沒有加 `disabled` 屬性**，所以鍵盤仍然聚焦得到、Enter 仍然觸發得了（`components-showcase.html:215`、`:221`）→ `../design-gaps.md` G-06。

## 樣式出處

`design/prototype/pages/shared/button.css:1`–`:60`（四個 variant）、`:62`–`:158`（`.mini-btn` 小尺寸 variant）、`design/prototype/pages/shared/modal.css:77`–`:99`（`.btn-danger` 實心版）、`design/prototype/components-showcase.html:151`–`:291`（正典區塊，七個 variant 加兩個狀態）。

## 可重現樣本

`components-showcase#state-default` → `#comp-buttons`（`components-showcase.html:1033`）：第一列七個 variant，第二列 loading 與兩個 disabled。

## shadcn 對照

候選原語 `Button`。

- **我們有而它沒有**：`.btn-language`（語言切換器）、`.btn-oauth` 的固定圖示＋文字排版；`.btn-loading` 是獨立 class 而不是 `disabled` 的衍生。
- **它有而我們沒有**：`size` 維度（`sm`／`lg`／`icon` 是尺寸而非語意）、`asChild`、內建 focus ring。
- **語意對不上**：shadcn 的 `variant="destructive"` 是實心紅底，對得上 `modal.css` 那份；`variant="outline"` 才是 showcase 那份。我們用同一個 class 名承載兩者。

## 用到它的畫面

| 畫面 | 用到的 variant |
| :--- | :--- |
| `components-showcase#state-default` | 全部七個加兩個狀態 |
| `account/profile`（`state-default`） | `.btn-primary`（`profile.html:821`） |
| `account/register#sim-no-mail` | 本頁的 `.submit-btn` 寫成 `<a>`「回到登入」（`register.html:542`），去底線靠 `.closed-notice .submit-btn`（`:287`）；不是正典 variant → `../design-gaps.md` G-03 |
| `admin/role-settings`（`#state-default`、`#state-dirty`） | `.btn-ghost`／`.btn-cta` **本頁重新定義**（`role-settings.html:77`–`:78`、`:306`–`:307`）；`.btn-danger`（`:1131`） |
| `admin/user-management`（`#state-default`、`#toast-action`） | `.btn-primary`／`.btn-ghost` 本頁只補版面規則（`user-management.html:56`），外觀來自 `button.css`；`.btn-danger`（`user-management.html:604`） |
| `dashboard/dashboard`（全部視圖） | 本頁的 `.btn` 外框（`dashboard.layout.css:228`–`:258`）加正典 variant：`.btn-primary`、三個角色 CTA 的 `.btn-cta`、`.btn-secondary.slim`；彩色鈕已於 #423 刪除 → `../design-gaps.md` G-37 |
| `task-management/task-list#sim-delete-error` | 正典 `.btn-secondary` ＋ `.btn-danger`（`task-list.html:396`–`:404`） |
| `task-management/task-new`（全部視圖） | 正典 `button.css` 的 variant |
| `task-management/task-detail`（全部視圖） | 正典 variant ＋ `.mini-btn`（#423 起用正典，頁內不再重新定義）→ G-37 |
| `annotation/annotation-list`（`#param-entry-nav`、`#param-view-empty`） | 任務卡的「進入」`.btn.btn-primary.slim`（`annotation-list.html:2902`，是連結，#1273）；空狀態的「回儀表板」`.btn.btn-secondary.empty-state-action`（`:2936`） |
| `annotation/annotation-list`（`#state-default`） | `.btn.btn-primary.slim` 快速繼續（`annotation-list.html:548`，在任務資訊卡 `:531`–`:557` 裡；標記員有目標時是連結，沒有目標時用 `aria-disabled` 停用、仍可聚焦，`renderQuickEntry`，`:2425`，#1273）；自己還沒送出標記的那幾列，`.mini-btn.mini-btn-primary` 用 `aria-disabled` 停用、仍可聚焦，原因寫在下方（`buildOwnPendingAction`，`:1596`，#1303）；回儀表板用正典 `.mini-btn`，清除篩選用 `.clear-btn` → `../design-gaps.md` G-37 |
| `annotation/annotation-workspace`（`#modal-guideline-gate`、`#state-review-decision`、`#state-arbitration`） | 指引閘門的確認是 `.btn.btn-cta`（`annotation-workspace.html:1274` 起）；審核三向決策是正典 `.mini-btn` 加本頁的 `mini-btn-active-*` 選中狀態，帶 `aria-pressed`（`annotation-workspace.config.js:4195`–`:4236`）→ G-37 |
| `dataset/dataset-analysis-detail`（`#state-stats-empty`、`#param-q-state-*`、`#param-error`、`#state-quality-*`） | 載入正典 `button.css`，用 `.btn.btn-secondary.btn-sm`（空狀態的連結、重試、`.risk-action-btn`）；頁內又在 `dataset-analysis-detail.html:178`–`:184` 重寫 `.btn` → `../design-gaps.md` G-37 |

五個登出狀態的帳號頁**一個正典 variant 都沒用**，它們自己寫 `.login-btn`／`.submit-btn`／`.sso-btn`／`.lang-toggle`／`.eye-toggle`／`.proto-btn` → `../design-gaps.md` G-03。
b2、b3、b4 已補上（見上表）。`dataset-analysis-list` 沒有載入 `button.css`，它的按鈕是 [List Toolbar](list-toolbar.md) 的 `.clear-btn` 與 [Pagination](pagination.md) 的 `.page-btn`。
