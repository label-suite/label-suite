# design-token-mapping Specification

## Purpose

定義前端的色彩、字型、圓角與陰影如何只來自 token 正本（`design/system/tokens/`）的 design token：建置時只取 token 自訂屬性、不帶進外部字型與元素樣式，元件只用一層語意變數，語意變數對照到 token 名稱且同時涵蓋淺色與深色，讓前端畫面與 prototype 共用唯一的視覺基準（prototype 與前端都不再自帶 token 宣告）。

## Requirements

### Requirement: 建置只取 token 檔的自訂屬性

前端在開發與建置時 SHALL 從 token 正本 `design/system/tokens/tokens.css` 與資料色檔 `design/system/tokens/data-palette.css` 只取出 `:root` 與 `html[data-theme="dark"]` 兩個區塊中的自訂屬性（`--` 開頭的宣告），`tokens.css` 的宣告排在資料色之前；元素規則（例如 `body`、`h1`）與外部字型的 `@import` MUST NOT 進入前端的樣式。前端建置 MUST NOT 讀取 `design/prototype/` 底下的任何檔。任一個檔案不存在時建置 MUST 失敗並指出缺少的檔案路徑。取出的結果不提交進版控。

來源：ADR-005 D4（dashboard-shell 修訂：資料色另來自 `data-palette.css`）；frontend-agent-rules F6；clarification Q15；dashboard-shell clarification Q8 與其補充決議；`design/system/tokens/data-palette.css` 檔頭（載入順序在 `tokens.css` 之後）；規格 02-01 §還沒有任務角色的人看到什麼 第 2 條（三張卡的角色色以 prototype 為準）；issue #967 維護者裁定 2026-12-07 第二則（正本移到 `design/system/tokens/`，prototype 與前端都改讀這裡）。

#### Scenario: 取出的樣式只有自訂屬性

- **WHEN** token 檔含 `:root { --color-primary: #4F46E5; }`、`html[data-theme="dark"] { --color-primary: #818CF8; }`、`body { color: red; }` 與一行外部字型 `@import url(...)`，執行取出
- **THEN** 結果含 `:root` 的 `--color-primary: #4F46E5` 與深色區塊的 `--color-primary: #818CF8`
- **AND** 結果不含 `body` 規則，也不含 `@import`

#### Scenario: 資料色的淺深兩組都被取出且排在 token 之後

- **WHEN** 從實際的 `design/system/tokens/tokens.css` 與 `design/system/tokens/data-palette.css` 取出自訂屬性
- **THEN** 結果的 `:root` 區塊與 `html[data-theme="dark"]` 區塊都定義 `--data-role-emerald-bg`、`--data-role-violet-bg`、`--data-role-indigo-bg`
- **AND** 結果中第一個 `--data-` 宣告出現在最後一個來自 `tokens.css` 的宣告之後

#### Scenario: 頁面不載入外部字型

- **WHEN** 在開發模式開啟健康檢查頁
- **THEN** 瀏覽器沒有對 `fonts.googleapis.com` 發出請求

#### Scenario: token 檔不存在時建置失敗

- **WHEN** token 檔路徑不存在，執行正式建置
- **THEN** 建置以非 0 結束碼失敗，錯誤訊息含 `design/system/tokens/tokens.css`
- **AND** 錯誤訊息不含 `design/prototype/assets/`

#### Scenario: 資料色檔不存在時建置失敗

- **WHEN** 資料色檔路徑不存在，執行正式建置
- **THEN** 建置以非 0 結束碼失敗，錯誤訊息含 `design/system/tokens/data-palette.css`
- **AND** 錯誤訊息不含 `design/prototype/assets/`

#### Scenario: 前端映像只帶入 token 正本

- **WHEN** 以專案的容器建置內容建置前端映像
- **THEN** 建置成功，建置內容含 `design/system/tokens/`，不含 `design/prototype/`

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

### Requirement: 深色主題由 html 屬性切換

對照層 SHALL 同時對應淺色與深色：`<html>` 的 `data-theme` 為 `dark` 時，語意變數取得 token 檔深色區塊的值；沒有 `data-theme` 或為 `light` 時取得 `:root` 區塊的值。深色要指向另一個 token 名稱的語意變數才另列在以 `html[data-theme="dark"]` 為條件的區塊，該區塊同樣 MUST NOT 含色值。

來源：ADR-005 D4；frontend-agent-rules F6；clarification Q13。

#### Scenario: 取出的 token 同時保留淺色與深色

- **WHEN** 從實際的 `design/system/tokens/tokens.css` 取出自訂屬性
- **THEN** 結果同時含 `:root` 區塊與 `html[data-theme="dark"]` 區塊，兩者都定義 `--color-surface`

#### Scenario: 切成深色時頁面底色改用深色 token

- **WHEN** 在瀏覽器開啟元件展示頁，把 `<html>` 的 `data-theme` 設為 `dark`
- **THEN** 頁面底色等於 token 檔深色區塊 `--color-surface` 的色值
- **AND** 移除 `data-theme` 後頁面底色回到 `:root` 區塊 `--color-surface` 的色值

### Requirement: 減少動態偏好時停止旋轉動畫

使用者的系統設定為減少動態（`prefers-reduced-motion: reduce`）時，載入中的旋轉圖示 SHALL 停止轉動，旁邊的狀態文字照常顯示。

來源：frontend-agent-rules F9；`brand.md` 鐵律 11；`ui-design.md` §用途 → token。

#### Scenario: 減少動態時旋轉圖示不轉

- **WHEN** 瀏覽器模擬 `prefers-reduced-motion: reduce`，健康檢查頁處於載入中
- **THEN** 旋轉圖示沒有動畫，「正在檢查後端狀態…」文字可見

### Requirement: 資料色不進對照層也不給原語用

資料色（`--data-` 開頭的變數）SHALL 只由需要它的功能元件直接引用，淺色與深色都取資料色檔對應區塊的值。對照層 MUST NOT 宣告或引用任何 `--data-` 變數，`components/ui/` 的元件也 MUST NOT 引用；shadcn 的語意變數仍只指向 `tokens.css`。

來源：ADR-005 D4（dashboard-shell 修訂）；frontend-agent-rules F6；dashboard-shell clarification Q8 補充決議；`design/system/tokens/data-palette.css` 檔頭（資料色不帶語意）。

#### Scenario: 對照層與原語都不引用資料色

- **WHEN** 搜尋對照層樣式檔與 `components/ui/` 下的所有原始碼
- **THEN** 都找不到 `--data-` 開頭的變數名

#### Scenario: 角色色隨主題取淺深兩組

- **WHEN** 在瀏覽器開啟 `/dashboard/dashboard`（平台成員、沒有任務角色），讀取卡 B 角色圓形圖示的計算後背景色，接著把 `<html>` 的 `data-theme` 設為 `dark` 再讀一次
- **THEN** 第一次等於資料色檔 `:root` 區塊 `--data-role-violet-bg` 的色值，第二次等於深色區塊 `--data-role-violet-bg` 的色值

#### Scenario: 引用 token 的資料色解得出值

- **WHEN** 在淺色主題讀取 `<html>` 上 `--data-role-emerald-fg` 的計算值
- **THEN** 它等於 `tokens.css` `:root` 區塊 `--color-cta-hover` 的色值，不是空值

### Requirement: 字級刻度含 13px 的 `--text-meta`

Type Scale SHALL 定義 `--text-meta`（`13px`），且 MUST NOT 更動 Type Scale 既有變數的值。原本寫死 13px 的七處（分頁資訊與頁碼、空狀態、Sheet 說明、稽核紀錄項說明、表單欄位 Label）SHALL 取用 `--text-meta`，渲染仍為 13px。

來源：issue #968 與維護者 2026-12-07 裁定（新增 13px 字級 token，名稱 `--text-meta`，畫面不變）；clarification T1、T2、T4；ADR-005 D3、D4；frontend-agent-rules F6。

#### Scenario: token 檔含 `--text-meta` 且既有字級不變

- **WHEN** 從實際的 `design/system/tokens/tokens.css` 取出自訂屬性
- **THEN** 結果的 `:root` 區塊含 `--text-meta: 13px`
- **AND** `--text-caption` 仍為 `14px`、`--text-label` 仍為 `12px`

#### Scenario: 七處 13px 改用 token 後計算字級仍為 13px

- **WHEN** 在元件展示頁與使用者管理表單、稽核紀錄頁讀取分頁資訊列、頁碼按鈕、省略號、空狀態面板、Sheet 說明、稽核紀錄項說明、表單欄位 Label 的計算字級
- **THEN** 七處皆為 `13px`，且 `line-height` 與替換前一致

#### Scenario: 已降為 12px 的位置不改用新 token

- **WHEN** 讀取側欄與登入頁中先前依裁定取 `--text-label` 的元素計算字級
- **THEN** 仍為 `12px`

### Requirement: 共用元件不得寫死 px 字級與尺寸，例外須登記理由且不得過期

`components/ui/` 的非測試元件檔（不含 `*.test.tsx`）原始碼 SHALL NOT 含 `[Npx]` 形式的任意值（例如 `text-[13px]`、`ring-[3px]`）；Tailwind 刻度類別、非 px 單位與 token 引用不算寫死。沒有對應 token 的值 SHALL 登記為例外，載明檔案、字面值與非空理由；未登記者 MUST 使測試失敗並列出檔名與字面值。例外 MUST NOT 過期：檔案不在非測試元件檔範圍、已不含該字面值或理由為空時，測試 MUST 失敗。

來源：issue #968 待辦（`tokens-usage.test.ts` 擋寫死 px 與尺寸）與維護者 2026-12-07 裁定；clarification T2、T3；ADR-005 D3、D4；frontend-agent-rules F6。

#### Scenario: 新增寫死的 px 字級會被擋下

- **WHEN** `components/ui/` 某檔含 `text-[13px]` 且未登記為例外，執行 `tokens-usage` 測試
- **THEN** 測試失敗，訊息含該檔名與 `text-[13px]`，並提示改用 token 或登記例外並寫理由

#### Scenario: 規則自證能辨識寫死形式且不誤殺

- **WHEN** 比對 `text-[13px]`、`h-[22px]`、`p-[3px]`、`ring-[3px]`、`w-[min(384px,calc(100vw-32px))]`、`h-[22PX]`
- **THEN** 六者皆匹配
- **AND** `p-3.5`、`text-(length:--text-meta)`、`tracking-[0.05em]` 皆不匹配

#### Scenario: 已登記的例外通過

- **WHEN** `components/ui/` 內僅有的 `[Npx]` 都在例外清單中（資料表表頭 `text-[11px]`、開關的 `h-[22px]`、`p-[3px]`、`translate-x-[18px]`，焦點環 `ring-[3px]`，容器寬度 `w-[min(384px,calc(100vw-32px))]`，與頁籤底線 `shadow-[inset_0_-2px_0_var(--border)]`），且每筆理由非空
- **THEN** 寫死 px 的檢查通過

#### Scenario: 過期的例外會失敗

- **WHEN** 例外清單登記某檔的某字面值，但該檔已不含該字面值
- **THEN** 例外過期檢查失敗，訊息指出該筆例外

#### Scenario: 例外理由為空會失敗

- **WHEN** 例外清單某筆的理由為空字串
- **THEN** 測試失敗

#### Scenario: 例外登記的檔案不在檢查範圍會失敗

- **WHEN** 例外清單某筆的檔案不屬 `components/ui/` 的非測試元件檔（例如測試檔或不存在的檔名）
- **THEN** 測試失敗

#### Scenario: 測試檔內的寫死 px 不算違規

- **WHEN** `components/ui/` 的某個 `*.test.tsx` 含 `ring-[3px]`（例如斷言焦點環類別），而對應元件檔已登記該例外
- **THEN** 寫死 px 的檢查不因該測試檔失敗
- **AND** 例外過期檢查不把測試檔計入

### Requirement: 前端不得使用已淘汰的 token 別名

`frontend/src` 的原始檔（含 `src/styles/theme.css`）SHALL NOT 出現已淘汰的 token 別名：`--color-text-muted`、`--color-text-soft`、六個 `--color-{error,success,warning}-soft-{bg,border}`、`--fg-2`、`--fg-3`。比對 MUST 以整個名稱為單位，正式名稱（如 `--color-primary-soft-bg`）MUST NOT 被判為別名。本條只約束前端使用，不約束 `tokens.css` 是否宣告（`--color-text-soft` 保留宣告並標棄用）。

來源：issue #969 待辦（加檢查禁止前端使用別名）與維護者 2026-12-07 裁定（`--color-text-soft` 保留並標棄用）；clarification T5；既有 Requirement「元件只用語意變數且對照層不寫色值」（對照層只指向正式名稱）。

#### Scenario: 前端原始檔不含任何已淘汰別名

- **WHEN** 掃描 `frontend/src` 內的 `.ts`、`.tsx`、`.css` 檔（含 `src/styles/theme.css`），排除檢查測試檔本身
- **THEN** 沒有任何檔案含清單中的名稱
- **AND** 掃描範圍包含 `src/styles/theme.css`

#### Scenario: 清單內每個名稱都能被比對到

- **WHEN** 對每個已淘汰別名各構造一段只含該名稱的 `var(...)` 文字，套用比對規則
- **THEN** 每一段都被判為命中，包含 `--color-text-soft`

#### Scenario: 正式名稱不被誤判為別名

- **WHEN** 對含 `--color-primary-soft-bg`、`--color-error-bg`、`--color-ink-muted` 的文字套用比對規則
- **THEN** 沒有任何一個被判為命中

#### Scenario: 前端出現別名時檢查失敗並指出檔名與別名

- **WHEN** 某個 `frontend/src` 檔案含 `var(--color-success-soft-bg)`
- **THEN** 前端測試失敗
- **AND** 失敗訊息含該檔路徑與 `--color-success-soft-bg`

#### Scenario: tokens.css 仍宣告保留的別名不影響前端檢查

- **WHEN** `tokens.css` 仍宣告 `--color-text-soft`，且 `frontend/src` 沒有使用它
- **THEN** 前端檢查通過

### Requirement: 別名改名後 prototype 畫面不變

把 `design/prototype/` 的舊別名換成值相同的正式名稱後，受影響頁面在淺色與深色主題下每個元素的計算樣式 SHALL 與改名之前相同（差異數 0）。改名 MUST 只置換名稱本身；被刪的 7 個別名（`--color-text-muted` 與六個 soft 別名）在 `design/prototype/` 與 `design/system/`（`bundle.css` 除外）MUST NOT 殘留，`--color-text-soft` 的使用處數 MUST 不變。

來源：issue #969 維護者 2026-12-07 裁定（design/ 核准限不改變畫面，改完畫面須與改之前完全相同）；clarification T6、T3；issue #967 維護者裁定 2026-12-07 第二則（token 宣告移到 `design/system/tokens/tokens.css`）。

#### Scenario: 淺色主題的計算樣式與改名之前相同

- **WHEN** 以改名之前的 prototype 與改名之後的 prototype 各載入含別名的頁面（`components-showcase.html`、`admin/role-settings`、`admin/user-management`、`annotation/annotation-list`、`annotation/annotation-workspace`、`account/profile`、`task-management/task-new`、`task-management/task-detail`、`dashboard`）於淺色主題，逐元素擷取 `color`、`background-color`、四邊 `border-*-color`、`outline-color`、`box-shadow`、`text-decoration-color`、`fill`、`stroke`、`caret-color`，頁面含各頁既有的 `state-*`、`modal-*`、`role-*` 視圖
- **THEN** 兩份擷取結果逐元素逐屬性的差異數為 0

#### Scenario: 深色主題的計算樣式與改名之前相同

- **WHEN** 同上頁面與狀態於深色主題（`html[data-theme]` 為 `dark`）擷取
- **THEN** 兩份擷取結果的差異數為 0

#### Scenario: 動態注入的樣式一併不變

- **WHEN** 載入由 `annotation-workspace.config.js` 注入元素的標註工作區頁面，淺色與深色各一次
- **THEN** 注入元素的底色與邊框色與改名之前相同

#### Scenario: 被刪除的別名沒有殘留

- **WHEN** 在 `design/prototype/`、`design/system/`（不含 `bundle.css`）、兩份 `label-suite-design/SKILL.md` 搜尋 7 個被刪別名
- **THEN** 命中數為 0

#### Scenario: 保留的別名與正式名稱沒有被誤改

- **WHEN** 在 `design/prototype/` 排除 `assets/tokens.css` 後計算 `--color-text-soft` 與 `--color-primary-soft-bg` 的出現處數
- **THEN** 兩者都與改名之前相同（`--color-text-soft` 為 206 處，分布於 28 個檔案）
- **AND** token 正本 `design/system/tokens/tokens.css` 內 `--color-text-soft` 的宣告在淺色與深色區塊各恰好一個

#### Scenario: 改名只置換名稱

- **WHEN** 以逐詞差異檢視 `design/prototype/` 的改動
- **THEN** 每一個被刪除的詞與新增的詞恰為「舊別名 → 對應正式名稱」的一組，沒有其他字元變動

### Requirement: 設計系統產生物與 tokens.css 一致

`design/system/artifact/project/tokens.json` SHALL 由 token 正本 `design/system/tokens/tokens.css`、prototype 入口檔 `design/prototype/assets/tokens.css` 的字級元素規則與 `token-usage.json` 產生、不得手改，`tokens.css` 刪除別名後 MUST 重新產生，不一致時檢查 MUST 失敗。`token-usage.json` 的旁注與 `contrast` 前景色 MUST 只引用 `tokens.css` 仍宣告的 token：已刪別名與 `--fg-2`、`--fg-3` 的 `contrast` 條目一律刪除（`color-ink-muted` 已涵蓋 `color-text-muted` 的同一組對比，不是改名），保留的 `--color-text-soft` 條目保留並標棄用。

來源：issue #969 維護者 2026-12-07 裁定（同步 `token-usage.json`、重新產生 `tokens.json` 並以 `--check` 驗證）；clarification T7；`design/system/artifact/README.md`；issue #967「規劃中的決定（2026-12-08）」（註解隨宣告搬到正本、本次不重跑交付包）。

#### Scenario: 刪除別名後重新產生的檔案通過一致性檢查

- **WHEN** `tokens.css` 已刪除 7 個別名與 `--fg-2`、`--fg-3`，`token-usage.json` 已同步，重新產生 `tokens.json` 後執行一致性檢查
- **THEN** 檢查通過
- **AND** `tokens.json` 不含已刪除的 token，仍含 `--color-text-soft`

#### Scenario: 旁注指向未宣告的 token 時失敗

- **WHEN** `token-usage.json` 為 `tokens.css` 未宣告的 token 保留旁注，執行產生
- **THEN** 執行（含一致性檢查）以非 0 結束碼失敗，訊息指出該 token

#### Scenario: tokens.json 的值與 tokens.css 不符時一致性檢查失敗

- **WHEN** `tokens.json` 中某個 token 的值與 `tokens.css` 宣告的值不同，執行一致性檢查
- **THEN** 檢查以非 0 結束碼失敗，訊息含該 token 名稱與兩邊的值

#### Scenario: 對比清單不引用已刪除的 token

- **WHEN** 檢視 `token-usage.json` 的 `contrast` 清單
- **THEN** 前景色沒有 `color-text-muted`、`fg-2`、`fg-3`
- **AND** `color-ink-muted` 的條目仍涵蓋 `color-text-muted` 原有的對比組合
- **AND** `color-text-soft` 的條目仍在

#### Scenario: 正本搬移後未重新產生仍通過一致性檢查

- **WHEN** token 宣告已移到 `design/system/tokens/tokens.css`，`tokens.json` 沒有重新產生，執行一致性檢查
- **THEN** 檢查通過，`tokens.json` 的內容與搬移前相同

### Requirement: token 正本只放宣告

token 的宣告 SHALL 只存在於 `design/system/tokens/tokens.css` 與 `design/system/tokens/data-palette.css`。這兩個檔 MUST 只含註解與 `:root`、`html[data-theme="dark"]` 兩種選擇器的區塊，MUST NOT 含 `@import` 或元素規則。prototype 的入口檔 `design/prototype/assets/tokens.css` 與 `design/prototype/assets/data-palette.css` MUST NOT 宣告任何 `--` 開頭的自訂屬性。

來源：issue #967 任務項目第二項；issue #967 維護者裁定 2026-12-07 第二則、「規劃中的決定（2026-12-08）」（兩個檔名沿用、只放宣告與其註解；prototype 入口檔保留字型 `@import` 與元素規則）；ADR-005 D4；frontend-agent-rules F6。

#### Scenario: 正本只有宣告

- **WHEN** 去掉 `design/system/tokens/tokens.css` 與 `design/system/tokens/data-palette.css` 的註解後檢查內容
- **THEN** 兩檔都不含 `@import`
- **AND** 每個區塊的選擇器都是 `:root` 或 `html[data-theme="dark"]`

#### Scenario: 入口檔不宣告 token

- **WHEN** 去掉 `design/prototype/assets/tokens.css` 與 `design/prototype/assets/data-palette.css` 的註解後搜尋 `--` 開頭的宣告
- **THEN** 兩檔都沒有任何自訂屬性宣告

#### Scenario: 正本的宣告行號與搬移前相同

- **WHEN** 比對 `design/system/tokens/tokens.css` 第 1–264 行與搬移前 `design/prototype/assets/tokens.css` 第 1–264 行
- **THEN** 只有第 7 行不同（外部字型的 `@import` 換成一行註解），其餘每一行逐字相同
- **AND** `design/system/tokens/data-palette.css` 與搬移前的 `design/prototype/assets/data-palette.css` 逐字相同

### Requirement: 取出結果與提交的基準逐位元組相同

前端從 token 正本取出的 `virtual:design-tokens.css` 內容 SHALL 與版控中的基準檔 `frontend/build/fixtures/virtual-design-tokens.css` 逐位元組相同，前端測試 MUST 比對兩者，不同時 MUST 失敗並指出差異。基準檔 MUST NOT 被格式化工具改寫；刻意改 token 的變更 MUST 在同一個變更中更新基準檔。

來源：issue #967 任務項目第四項（`virtual:design-tokens.css` 輸出與搬移前逐字相同）；issue #967「規劃中的決定（2026-12-08）」（逐位元組相同並留成常駐測試基準）；clarification T2。

#### Scenario: 取出結果與搬移前逐位元組相同

- **WHEN** 從 `design/system/tokens/tokens.css` 與 `design/system/tokens/data-palette.css` 取出自訂屬性，與基準檔比對
- **THEN** 兩者逐位元組相同
- **AND** 搬移當下（#967 驗收時一次性核對，不是常駐斷言），提交的基準檔與搬移前 `main` 的取出結果逐位元組相同：238 行、8396 位元組，SHA-256 為 `ebf3f8e6dc88054266c9a7c2f9eff0d6418174ab6b897816e6e70ebf45fd7e90`

#### Scenario: 正本改了而基準沒更新時測試失敗

- **WHEN** 正本中某個 token 的值被修改，基準檔沒有更新，執行前端測試
- **THEN** 測試失敗，輸出指出取出結果與基準檔的差異

#### Scenario: 合併區塊時測試失敗

- **WHEN** 正本中別名的 `:root` 區塊被併入第一個 `:root` 區塊（宣告的文字不變），執行前端測試
- **THEN** 測試失敗

#### Scenario: 格式化不改寫基準檔

- **WHEN** 對整個專案執行格式檢查
- **THEN** 基準檔被略過，內容不變

### Requirement: prototype 經入口檔載入 token 正本

prototype 頁面 SHALL 照舊載入 `design/prototype/assets/tokens.css`、`design/prototype/assets/data-palette.css`，由入口檔以相對路徑載入 token 正本；經 prototype 本機伺服（含文件站嵌入的 prototype）與直接開檔兩種方式都 MUST 取得正本。本機伺服除 `design/prototype/` 外 MUST 只再開放 `design/system/tokens/`，解析後落在這兩個目錄以外的請求 MUST 被拒絕。

來源：issue #967 任務項目第三項；issue #967「規劃中的決定（2026-12-08）」（伺服另外開放 `design/system/tokens/`；入口檔 `@import` 新位置；17 個頁面的 `<link>` 不改）；`AGENTS.md` §Ready gate。

#### Scenario: 經本機伺服載入正本

- **WHEN** 執行 `pnpm prototype`，瀏覽器開啟 `/pages/admin/user-management.html`
- **THEN** 頁面請求 `/assets/tokens.css` 得到 200，入口檔再請求 `/system/tokens/tokens.css` 得到 200
- **AND** 回應內容與 `design/system/tokens/tokens.css` 相同
- **AND** `<html>` 上 `--color-primary` 的計算值不為空

#### Scenario: 經本機伺服載入資料色正本

- **WHEN** 經 `pnpm prototype` 開啟一個 `<link>` 載入 `assets/data-palette.css` 的頁面
- **THEN** 請求 `/system/tokens/data-palette.css` 得到 200，`<html>` 上 `--data-role-violet-bg` 的計算值不為空

#### Scenario: 直接開檔載入正本

- **WHEN** 以 `file://` 直接開啟 `design/prototype/pages/` 底下一個載入 `../../assets/tokens.css` 的頁面
- **THEN** `<html>` 上 `--color-cta-hover` 的計算值等於正本 `:root` 區塊 `--color-cta-hover` 的色值

#### Scenario: 文件站嵌入的 prototype 載入正本

- **WHEN** 以文件站嵌入 prototype 所用的位址 `http://127.0.0.1:4331/pages/…` 開啟含資料色的儀表板頁
- **THEN** 樣式表請求都得到 200，沒有 400 回應
- **AND** 計算樣式與搬移前相同

#### Scenario: 編碼過的跳脫路徑被拒絕

- **WHEN** 向本機伺服請求 `/system/tokens/..%2f..%2fprototype/index.html`
- **THEN** 回應 400

#### Scenario: 不開放正本目錄以外的設計文件

- **WHEN** 向本機伺服請求 `/system/MASTER.md` 或 `/system/tokens-private/x`
- **THEN** 回應 404，不回傳 `design/system/` 底下的任何檔

#### Scenario: 正本目錄內不存在的檔

- **WHEN** 向本機伺服請求 `/system/tokens/missing.css`
- **THEN** 回應 404

#### Scenario: 入口檔的路徑與伺服開放的位置一致

- **WHEN** 取出兩個入口檔中指向正本的 `@import` 位址，分別以伺服位址 `/assets/<檔名>` 與入口檔的 `file://` 位址為基準解析
- **THEN** 兩種解析都對到 `design/system/tokens/<檔名>`，且該檔存在

### Requirement: 搬移後 prototype 畫面不變

把 token 宣告移到正本後，prototype 每個直接載入 `assets/tokens.css` 或 `assets/data-palette.css` 的頁面，在淺色與深色主題下每個元素的計算樣式 SHALL 與搬移前相同（差異數 0），頁面的 `<link>` MUST NOT 改變。

來源：issue #967 維護者裁定 2026-12-07 第二則（畫面不能變）；issue #967「規劃中的決定（2026-12-08）」（17 個頁面的 `<link>` 不改）。

#### Scenario: 淺色主題的計算樣式與搬移前相同

- **WHEN** 以搬移前的 prototype 與搬移後的 prototype 各經 `pnpm prototype` 載入 17 個載入 `tokens.css` 的頁面與 9 個載入 `data-palette.css` 的頁面（`components-showcase`、`annotation-list`、`annotation-workspace`、`dashboard`、`dataset-analysis-detail`、`dataset-analysis-list`、`task-detail`、`task-list`、`task-new`）於淺色主題，逐元素擷取顏色類屬性與 `font-family`、`font-size`、`line-height`、`font-weight`，並擷取 `<html>` 上所有自訂屬性的計算值
- **THEN** 兩份擷取結果逐元素逐屬性的差異數為 0

#### Scenario: 深色主題的計算樣式與搬移前相同

- **WHEN** 同上頁面於深色主題（`html[data-theme]` 為 `dark`）擷取
- **THEN** 兩份擷取結果的差異數為 0

#### Scenario: 頁面的樣式表連結不變

- **WHEN** 比對搬移前後 `design/prototype/` 底下所有 HTML 檔中載入 `tokens.css`、`data-palette.css` 的 `<link>`
- **THEN** 數量、順序與 `href` 都相同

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
