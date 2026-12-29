# Label Suite — Design System MASTER

> 批次 `b1-shared-account` 建立、`b2-admin-dashboard-task`／`b3-annotation-review`／`b4-dataset-sweep` 補寫 ｜交付包 commit `b1fd43c` → `eb9a884`（prototype tree `815b853`、specs tree `63b7a51`）

## 這份檔是重建的，不是原件

`design/prototype/` 裡有 **25 處**註解引用 `design/system/MASTER.md`，但在本批次之前這個檔**並不存在於本 repo**。那些引用指向的是原始 repo（`singyichen/label-suite`）的同名檔。

本檔是依 [`design-system-setup`](../../.claude/skills/design-system-setup/SKILL.md) 的四種依據，**從 prototype 的實際程式碼反推重建**的。因此：

- **章節名沿用**那些註解指名的名字（§Buttons、§Inputs、§Empty State、§Desktop Content Tabs、§Metric KPI Tile…），這樣既有註解才不會變成懸空引用。
- **版本號與行號引用無法重現**：`design/system/tokens/tokens.css:3`（「updated 2026-04-18」）、`:33` 與 `:210`（「MASTER.md v1.7.1」）、`:97`（「MASTER.md Changelog」）、`annotation-workspace.config.js:3985`（「MASTER.md:1423-1482」）、`:3988`（「MASTER.md:1482」）指的都是原件的版本與行數。本檔從第 1 版重新起算，**那五處引用在本 repo 解析不到**，記在 [`design-gaps.md`](design-gaps.md) G-25。
- 原始 repo 的 `design/system/` 依 `design-handoff` 鐵律是**參照，不是依據**，所以本檔沒有從它抄任何內容。

## 怎麼查

| 想知道 | 看哪裡 |
| :--- | :--- |
| 這個元件長什麼樣、有哪些狀態、用了哪些 token | [`components/<元件>.md`](components/) |
| 這個畫面用到哪些元件 | [`pages/<頁面>.md`](pages/) |
| 哪個元件被哪些畫面用（雙向對照） | [`screen-inventory.md`](screen-inventory.md)（**生成的，不要手改**） |
| 跨元件的共同約定 | [`ux-conventions.md`](ux-conventions.md) |
| 品牌層的規則：鐵律、內容與語氣、視覺語彙、圖示、logo 與 CIS 使用 | [`brand.md`](brand.md) |
| 原型和規格對不上、或缺證據的地方 | [`design-gaps.md`](design-gaps.md) |
| 某個視圖怎麼在 prototype 上叫出來 | [`handoff/manifest.json`](handoff/) 的視圖 ID 與 `how` |
| token 的實際值 | `design/system/tokens/tokens.css`（資料色 `design/system/tokens/data-palette.css`），或 `label-suite-design` skill。**除了 `tokens/` 這份正本，本目錄一律只寫 token 名，不抄 hex** |
| 業務規則 | `docs/specs/`。本目錄不重述規則，只連過去 |

## 命名約定

### 「工作頁籤」與「Content Tabs」是兩個東西

`sidebar.css:1075` 與 `sidebar.js:879` 都引用「MASTER.md 的 terminology note」來區分這兩者。本節就是那一節，內容由那兩處註解與程式碼反推：

| 名稱 | 是什麼 | 元件 |
| :--- | :--- | :--- |
| **工作頁籤**（workspace tabs） | 側欄上方的**跨頁面**頁籤列，記錄使用者開過哪些工作頁，有上限、重開堆疊與改鍵通知。狀態存在 `localStorage` 的 `labelsuite.workspaceTabs`（`sidebar.js:7`） | [App Shell](components/app-shell.md) |
| **Content Tabs** | 單一頁面**內部**的分頁列（`.admin-tabs` ／ `.admin-tab`），切的是同一頁的不同區塊 | [Desktop Content Tabs](components/content-tabs.md) |

兩者視覺相似、語意相反：前者是導覽歷程，後者是頁內結構。寫規格與 `ui-design.md` 時不要混用。

### 其他

- 元件檔名用 kebab-case 英文，和 `components/` 的檔名一致。
- 元件標題用正典章節名的英文原文（`Button`、`Metric KPI Tile`），不翻譯。
- 視圖 ID 沿用交付包的 `<模組>/<頁面>#<視圖>`，**一旦發出就不改字面**。

## 元件一覽

38 份。「正典」欄指 `MASTER.md` 的章節名是否由 prototype 註解指名；「b1」～「b4」欄是各批用到它的畫面數，來自 [`screen-inventory.md`](screen-inventory.md)。

### 規格與實作對照

規格檔的 React 實作在哪裡、元件展示頁的哪個錨點看得到它，查這一張表；「React 檔案」欄與各規格的「程式實作」欄一致，兩邊不同時以規格為準。本表由 `node scripts/check-component-reuse.mjs` 核對：每份規格恰好一列、React 檔案欄與規格的「程式實作」逐字一致、錨點是「無」或 `gallerySections` 裡它自己實作檔的區塊（未實作的一律「無」），對不上時 CI 的 `specs` job 失敗。元件展示頁在 `/dev/gallery`，錨點是 `#<id>`，來源是 `frontend/src/pages/dev-gallery/variant-catalog.ts` 的 `gallerySections`；寫「無」的元件不在展示頁。升級與重用規則見 [frontend-agent-rules.mdx F5](../../docs/development/rules/frontend-agent-rules.mdx#f5-重用與不過度抽象)。

| 規格檔 | React 檔案（`frontend/src/` 底下） | dev-gallery 錨點 |
| :--- | :--- | :--- |
| [accordion.md](components/accordion.md) | `components/ui/accordion.tsx` | `#accordion` |
| [alert-banner.md](components/alert-banner.md) | `components/ui/alert.tsx` | `#alert` |
| [app-shell.md](components/app-shell.md) | `components/app-shell/app-shell.tsx` | 無 |
| [auth-card.md](components/auth-card.md) | `features/auth/auth-card.tsx` | 無 |
| [auth-navbar.md](components/auth-navbar.md) | `features/auth/auth-layout.tsx` | 無 |
| [avatar.md](components/avatar.md) | 未實作 | 無 |
| [badge.md](components/badge.md) | `components/ui/badge.tsx`、`components/output-type-tags.tsx`、`components/run-stage-badge.tsx`、`components/task-role-badge.tsx` | `#badge` |
| [brand-mark.md](components/brand-mark.md) | `components/brand-mark.tsx` | 無 |
| [breadcrumb.md](components/breadcrumb.md) | `components/ui/breadcrumb.tsx` | `#breadcrumb` |
| [button.md](components/button.md) | `components/ui/button.tsx` | `#button` |
| [card.md](components/card.md) | `components/ui/card.tsx` | `#card` |
| [chip.md](components/chip.md) | `components/ui/chip.tsx` | `#chip` |
| [color-dot.md](components/color-dot.md) | `components/ui/color-dot.tsx` | `#color-dot` |
| [content-tabs.md](components/content-tabs.md) | `components/ui/content-tabs.tsx`（可選的 `arrowKeys`：方向鍵巡覽） | `#content-tabs` |
| [data-table.md](components/data-table.md) | `components/ui/data-table.tsx` | `#data-table` |
| [date-range-picker.md](components/date-range-picker.md) | 未實作 | 無 |
| [divider.md](components/divider.md) | `components/ui/separator.tsx` | `#separator` |
| [empty-state.md](components/empty-state.md) | `components/ui/empty.tsx` | `#states` |
| [input.md](components/input.md) | `components/ui/input.tsx`、`components/ui/textarea.tsx`（`.input-textarea`） | `#input` |
| [lang-toggle.md](components/lang-toggle.md) | `components/language-toggle.tsx` | 無 |
| [list-toolbar.md](components/list-toolbar.md) | `components/ui/list-toolbar.tsx` | `#list-toolbar` |
| [metric.md](components/metric.md) | `components/ui/metric.tsx` | `#metric` |
| [modal.md](components/modal.md) | `components/ui/dialog.tsx` | `#dialog` |
| [pagination.md](components/pagination.md) | `components/ui/pagination.tsx` | `#pagination` |
| [password-eye-toggle.md](components/password-eye-toggle.md) | `components/password-input.tsx` | 無 |
| [progress-bar.md](components/progress-bar.md) | `components/ui/progress.tsx` | `#progress` |
| [proto-toggle-bar.md](components/proto-toggle-bar.md) | 未實作 | 無 |
| [review-status-track.md](components/review-status-track.md) | `features/annotation/annotation-workspace/review/review-status-track.tsx` | 無 |
| [sheet.md](components/sheet.md) | `components/ui/sheet.tsx` | `#sheet` |
| [skeleton.md](components/skeleton.md) | `components/ui/skeleton.tsx` | `#states` |
| [spinner.md](components/spinner.md) | `components/ui/button.tsx`（`loading`） | `#button` |
| [state-panel.md](components/state-panel.md) | `features/auth/state-panel.tsx` | 無 |
| [status-pill.md](components/status-pill.md) | `components/ui/status-pill.tsx` | `#status-pill` |
| [step-indicator.md](components/step-indicator.md) | 未實作 | 無 |
| [theme-toggle.md](components/theme-toggle.md) | `components/theme-toggle.tsx` | 無 |
| [toast.md](components/toast.md) | `components/ui/toast.tsx` | `#toast` |
| [toggle-switch.md](components/toggle-switch.md) | `components/ui/switch.tsx` | `#switch` |
| [tooltip.md](components/tooltip.md) | `components/ui/tooltip.tsx` | `#tooltip` |

`components/ui/label.tsx` 與 `components/ui/popover.tsx` 在展示頁有區塊（`#label`、`#popover`），但目前沒有對應的規格檔。

### 正典區塊定義的（20）

來源是 `design/prototype/components-showcase.html:142`–`:982` 的「MASTER.md canonical component CSS」。

| 元件 | 正典章節 | b1 | b2 | b3 | b4 | 狀態 |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| [Button](components/button.md) | §Buttons | 6 | 6 | 2 | 1 | ✅ b1 完成 |
| [Input](components/input.md) | §Inputs | 6 | 2 | 1 | 0 | ✅ b1 完成 |
| [Toggle Switch](components/toggle-switch.md) | §Toggle Switch | 2 | 2 | 0 | 0 | ✅ b1 完成 |
| [Badge](components/badge.md) | §Semantic State Colors ＋ §Status Badges | 1 | 5 | 1 | 2 | ✅ b1 完成 |
| [Status Pill](components/status-pill.md) | §Status Pill | 1 | 0 | 1 | 0 | ✅ b1 完成 |
| [Alert Banner](components/alert-banner.md) | §Error / Alert Banner | 3 | 3 | 0 | 0 | ✅ b1 完成 |
| [Toast](components/toast.md) | §Toast | 2 | 5 | 1 | 1 | ✅ b1 完成 |
| [Skeleton](components/skeleton.md) | §Skeleton | 2 | 3 | 0 | 0 | ✅ b1 完成 |
| [Chip](components/chip.md) | §Chip | 1 | 2 | 0 | 1 | ✅ b1 完成 |
| [Pagination](components/pagination.md) | §Pagination | 1 | 3 | 1 | 1 | ✅ b1 完成 |
| [Breadcrumb](components/breadcrumb.md) | §Breadcrumb | 1 | 1 | 2 | 1 | ✅ b1 完成 |
| [Review Status Track](components/review-status-track.md) | §Review Status Track | 1 | 0 | 1 | 0 | ✅ b1 完成 |
| [Color Dot](components/color-dot.md) | §Color Dot | 1 | 2 | 0 | 1 | ✅ b1 完成 |
| [Divider](components/divider.md) | §Divider | 2 | 0 | 0 | 1 | ✅ b1 完成 |
| [Accordion](components/accordion.md) | §Accordion | 1 | 2 | 0 | 1 | ✅ b1 完成 |
| [Progress Bar](components/progress-bar.md) | §Progress Bar | 1 | 1 | 2 | 2 | ✅ b1 完成 |
| [Metric KPI Tile](components/metric.md) | §Metric KPI Tile | 1 | 2 | 0 | 1 | ✅ b1 完成 |
| [State Panel](components/state-panel.md) | §State Panel | 5 | 0 | 0 | 0 | ✅ b1 完成 |
| [Avatar](components/avatar.md) | §Avatar | 2 | 0 | 0 | 0 | ✅ b1 完成 |
| [Date Range Picker](components/date-range-picker.md) | 無（`shared/` 自己是來源） | 1 | 0 | 0 | 0 | ✅ b1 完成；#1432 起沒有產品頁面使用 |

### 共用 CSS 定義、但沒有進正典區塊的（5）

前三個在 `components-showcase.html` 上**看不到**，b1 沒有使用畫面（[`design-gaps.md`](design-gaps.md) G-21）；b2 補上了樣本。List Toolbar 的篩選按鈕與 Data Table 的排序表頭從 #1368 起在 showcase 有樣本（`#comp-listfilter`，`components-showcase.html:1410`；`#comp-sorthead`，`components-showcase.html:1463`）。

| 元件 | 來源 | b1 | b2 | b3 | b4 | 狀態 |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| [Empty State](components/empty-state.md) | `shared/empty-state.css`（經 `sidebar.css` 的 `@import` 散佈） | 0 | 6 | 2 | 2 | ✅ b2 補上樣本 |
| [Desktop Content Tabs](components/content-tabs.md) | `shared/content-tabs.css` | 0 | 3 | 1 | 1 | ✅ b2 補上樣本 |
| [Modal](components/modal.md) | `shared/modal.css` ＋ `shared/modal-focus.js` | 0 | 5 | 2 | 0 | ✅ b2 補上樣本 |
| [List Toolbar](components/list-toolbar.md) | `shared/list-controls.css` ＋ `shared/list-controls.js`（篩選按鈕，#1368）；`shared/list-page.css:1`–`:47`（原生下拉） | 1 | 3 | 1 | 1 | ✅ b2 補上樣本 |
| [Data Table](components/data-table.md) | `shared/list-page.css:49`–`:72`；排序在 `shared/list-controls.css:66`–`:72` ＋ `shared/list-controls.js`（#1368） | 1 | 4 | 1 | 2 | ✅ b2 補上樣本 |

### 外殼與帳號頁自己長出來的（9）

正典沒有章節，但它們真實存在而且有使用畫面。

| 元件 | 來源 | b1 | b2 | b3 | b4 | 狀態 |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| [App Shell（Sidebar）](components/app-shell.md) | `shared/sidebar.css` ＋ `sidebar.js` | 2 | 6 | 2 | 2 | ✅ b1 完成；b2 核完 token 清單（G-24） |
| [Auth Card](components/auth-card.md) | 五個帳號頁各自的 `<style>` | 5 | 0 | 0 | 0 | ✅ b1 完成（已分裂成四份，G-28） |
| [Auth Navbar](components/auth-navbar.md) | 同上 | 5 | 0 | 0 | 0 | ✅ b1 完成（已分裂成兩份，G-28） |
| [Language Toggle](components/lang-toggle.md) | 同上；正典對應 `.btn-language`；外殼的 `#langToggle`、`#mobileLangToggle` | 7 | 0 | 0 | 0 | ✅ b1 完成（五頁唯一沒分裂的）；#720 補上 `shared/app-shell` |
| [Brand Mark](components/brand-mark.md) | 五個帳號頁的 `.navbar-logo`、`.card-logo`；`shared/sidebar.css` 的 `.navbar-logo` | 6 | 0 | 0 | 0 | ✅ #720 新增 |
| [Theme Toggle](components/theme-toggle.md) | `shared/sidebar.css` ＋ `sidebar.js` 的 `#sidebarThemeToggleBtn`、`#mobileThemeToggleBtn` | 1 | 0 | 0 | 0 | ✅ #720 新增 |
| [Spinner](components/spinner.md) | 四個帳號頁各自的 `<style>` | 1 | 0 | 0 | 0 | ✅ b1 完成 |
| [Password Eye Toggle](components/password-eye-toggle.md) | 四個帳號頁各自的 `<style>` | 4 | 0 | 0 | 0 | ✅ b1 完成 |
| [Proto Toggle Bar](components/proto-toggle-bar.md) | `reset-password`、`verify-email` | 2 | 0 | 0 | 0 | ✅ b1 完成（**原型鷹架，不是產品元件**） |

### b2 新增的（3）

prototype 註解指名了章節，但 b1 沒有證據；b2 依它們的出貨實作寫成規格。

| 元件 | 正典章節（只見於註解） | b1 | b2 | b3 | b4 | 狀態 |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| [Card](components/card.md) | §Cards（`pages/dashboard/dashboard.layout.css:191`） | 0 | 3 | 2 | 1 | ✅ b2 完成（#423 抽成 `pages/shared/card.css`，G-41） |
| [Tooltip](components/tooltip.md) | §Tooltip（`pages/task-management/task-config.css:259`） | 0 | 2 | 1 | 0 | ✅ b2 完成；b3 補上審核說明變體 |
| [Step Indicator](components/step-indicator.md) | §Step Indicator（`design/system/tokens/tokens.css:21`） | 0 | 1 | 0 | 0 | ✅ b2 完成（**單頁專屬**） |

### 只「引用」、不重寫的

prototype 的註解另外指名的章節裡，這一個不是元件（b1 原列四個，§Cards、§Tooltip、§Step Indicator 已由 b2 寫成上表）：

| 章節 | 引用處 | 待 |
| :--- | :--- | :--- |
| §Changelog | `design/system/tokens/tokens.css:90` | 原件的版本紀錄，本檔從第 1 版起算 |

## 治理

token 與元件規格各有一個來源，改動的人和改完要重驗的地方如下。

| 改什麼 | 誰可以改 | 改完要重新驗證 |
| :--- | :--- | :--- |
| token（`design/system/tokens/tokens.css`、`data-palette.css`） | 改這兩個檔視同改畫面，先過 [AGENTS.md 的 Ready gate](../../AGENTS.md)，只有維護者核准的 issue 才動；`design/prototype/assets/` 的兩個同名入口檔只匯入正本，不放 token | `frontend/build/fixtures/virtual-design-tokens.css` 的基準同一個 PR 更新；同一個 PR 跑 `node scripts/compare-prototype-styles.mjs --base <合併基點>`，把差異清單附在 PR 上（[設計交接](../../docs/development/workflow/design-handoff.mdx#什麼時候重跑哪一步)），受影響的畫面看這份清單；合併後**手動觸發**重跑 `design-handoff`（正本不在 prototype 的 tree 裡，交付包的釘選檢查不會提醒；重跑只確認交付包沒漂移，不會因 token 而列出受影響的視圖）；前端跑 `frontend/src/components/ui/tokens-usage.test.ts`，並看展示頁 `#tokens` 區塊的對照仍成立（[F6](../../docs/development/rules/frontend-agent-rules.mdx#f6-視覺基準與-design-token-的映射)） |
| 元件規格（`components/<元件>.md`） | 有 open issue 的 agent，依 [`design-system-setup`](../../.claude/skills/design-system-setup/SKILL.md) 的欄位與鐵律；規格與原型對不上時記 [`design-gaps.md`](design-gaps.md)，不自行裁定 | 重新生成 [`screen-inventory.md`](screen-inventory.md)；跑 `node scripts/check-component-reuse.mjs`；更新上面的對照表 |
| 元件的 React 實作或搬動位置 | 實作該元件的 issue | 規格的「程式實作」欄、上面的對照表、展示頁的區塊與 `gallerySections`，以及 `frontend/src/pages/dev-gallery/completeness.test.tsx` |

## 批次狀態

| 批次 | 範圍 | 條目 | 視圖 | 狀態 |
| :--- | :--- | ---: | ---: | :--- |
| `b0-inventory` | 全站點名 | 19 | 140 | ✅ 已完成（[PR #401](https://github.com/label-suite/label-suite/pull/401)，第二次重跑） |
| `b1-shared-account` | `pages/shared/`、`pages/account/`、`index.html`、`components-showcase.html` | 9 | 43 | ✅ 已完成（交付包 `b1fd43c`） |
| `b2-admin-dashboard-task` | `pages/admin/`、`pages/dashboard/`、`pages/task-management/` | 6 | 45 | ✅ 已完成（交付包 `eb9a884`） |
| `b3-annotation-review` | `pages/annotation/` | 2 | 22 | ✅ 已完成（交付包 `eb9a884`） |
| `b4-dataset-sweep` | `pages/dataset/`，以及全站覆蓋複查 | 2 | 32 | ✅ 已完成（交付包 `eb9a884`）；🔁 重驗（交付包 `b16b294`，#608） |
| **第十四次重跑** | `b1`～`b4` 畫面自己的檔變了的八個畫面 | **19** | **160** | 🔁 **重驗**（交付包 `503bafa`，#854）；b1 47、b2 54、b3 27、b4 32 個視圖 |

### b1 的成果

- 元件規格 **32 份**，每份七個欄位加 shadcn 對照。
- 畫面規格 **9 份**，涵蓋交付包 b1 的全部 43 個視圖。
- 跨元件約定 **4 條寫完**（UXC-06／07／08／11），**5 條登記待補**（03／04／05／09／10），**2 格留空**（01／02）。
- 差異 **33 筆**：原型與規格差異 12、缺狀態證據 6、待重新設計 15。編號到 G-36，其中 G-16、G-32、G-35 在本批次自審時撤回（見 [`design-gaps.md`](design-gaps.md) §撤回的條目），編號不重用。
- `components/` 與 `pages/` **0 個 hex 色值**；寫死的原值只出現在 [`design-gaps.md`](design-gaps.md) 引用畫面原文時（`design-system-setup` 步驟 8.2）。

### b2 接手時要先讀的

1. [`design-gaps.md`](design-gaps.md) 的 G-01、G-03、G-28、G-33 四條**已有裁定或待裁定**的，不要重開。
2. G-21 的五個元件在 b2 第一次會有使用畫面，請補上它們的「可重現樣本」與「用到它的畫面」。
3. G-24（側欄 token 清單）與 G-10（Toast／Skeleton 的多份實作）指名由 b2 完成。
4. [`ux-conventions.md`](ux-conventions.md) 的 UXC-03、09、10 證據在 b2 的畫面上。
5. **別批的使用關係要保留**（鐵律 5）：b2 只能往 `components/<元件>.md` 的「用到它的畫面」**追加**，不得把 b1 的那幾列刪掉。

### b2 的成果

- 元件規格新增 **3 份**（Card、Tooltip、Step Indicator），共 35 份；既有 23 份追加了 b2 的「用到它的畫面」，G-21 的五份補上可重現樣本。
- 畫面規格 **6 份**，涵蓋交付包 b2 的全部 45 個視圖。找得到但沒有視圖 ID 的畫面與疊加層記在 G-40，不替它們取 ID。
- 跨元件約定新寫 **3 條**（UXC-03／09／10），共 7 條寫完；UXC-04／05 待 b3。
- 差異新增 **9 筆**（G-37～G-45），共 42 筆：原型與規格差異 17、缺狀態證據 7、待重新設計 18。G-10、G-21、G-22、G-24、G-36 追加了 b2 的核對結果，過去的裁定不動。
- 交付包有一處文字與檔案不符：`admin/user-management#modal-invite` 的說明寫本頁沒載 `modal.css`，實際有載（見 [`pages/admin-user-management.md`](pages/admin-user-management.md)）。以檔案為準，交付包不改。

### b3 接手時要先讀的

1. G-01、G-03、G-28、G-33、G-34 已有裁定，不要重開；G-37～G-45 的待決問題等維護者。
2. [`ux-conventions.md`](ux-conventions.md) 的 UXC-04、05 證據在 `annotation-workspace.config.js:917`、`:3856`；UXC-03、UXC-09 還有 b3 的引用要核對（`:2493`、`:2566`，`annotation-list.html:2356`）。
3. [Tooltip](components/tooltip.md) 的第二處（`annotation-workspace.config.js:4922`）、Toast 與 Skeleton 在 b3 的那幾份（G-10）、`annotation-workspace` 沒有定義側欄的兩個窄視窗 token（G-24）。
4. **別批的使用關係要保留**（鐵律 5）。

### b3 的成果

- 元件規格沒有新增（仍 35 份）；18 份追加了 b3 的「用到它的畫面」，[Tooltip](components/tooltip.md) 補上第二個變體（審核說明）。
- 畫面規格 **2 份**，涵蓋交付包 b3 的全部 22 個視圖；其中 `annotation/annotation-list#state-loading` 與 `annotation/annotation-workspace#state-task-goal-and-instruction` 是交付包列為**無法重現**的視圖，畫面檔照實寫明，追蹤在 label-suite/label-suite#187。
- 跨元件約定新寫 **2 條**（UXC-04／05），共 9 條寫完；UXC-03、07、09 加上 b3 的核對。
- 差異新增 **6 筆**（G-46～G-51），共 48 筆：原型與規格差異 20、缺狀態證據 8、待重新設計 20。G-02、G-04、G-10、G-13、G-22、G-23、G-24、G-36、G-37、G-41、G-43 追加了 b3 的核對結果，過去的裁定不動。
- `annotation-workspace` 的六個對話框都接了 `modal-focus.js`，但指引閘門按 Esc 就能略過（G-46，#423 已修正）。

### b4 接手時要先讀的

1. G-01、G-03、G-28、G-33、G-34 已有裁定，不要重開；G-37～G-51 的待決問題等維護者。
2. b4 除了 `pages/dataset/`，還要做**全站覆蓋複查**：交付包每個視圖都要出現在某份畫面檔，`components/` 的每份都要有使用畫面。
3. 元件檔裡還留著「b4 待補」的佔位行，寫完 b4 的畫面後要換掉。
4. **別批的使用關係要保留**（鐵律 5）。

### b4 的成果

- 元件規格沒有新增（仍 35 份）；17 份追加了 b4 的「用到它的畫面」，[Input](components/input.md) 與 [State Panel](components/state-panel.md) 核對後 b4 沒有用到，寫明原因。
- 畫面規格 **2 份**，涵蓋交付包 b4 的全部 30 個視圖，沒有無法重現的。`#state-seq-match-strict`／`-partial` 照交付包的寫法重現不了，改走實體辨識的品質監控即可，記在 G-52。
- 跨元件約定沒有新增；UXC-07、09、11 加上 b4 的核對。
- 差異新增 **5 筆**（G-52～G-56），共 53 筆：原型與規格差異 22、缺狀態證據 9、待重新設計 22。G-02、G-10、G-11、G-14、G-18、G-22、G-24、G-37、G-41 追加了 b4 的核對結果，過去的裁定不動。

### b4 重驗（交付包 `b16b294`，#608）

交付包第十三次重跑（`handoff/coverage.md` §九）點名 b4：`dataset-analysis-detail.html` 與七個 `quality-*` partial 因 #435 改了行為。

- 畫面規格更新 **2 份**：[`dataset-analysis-detail`](pages/dataset-dataset-analysis-detail.md) 補上 Partial overlap 時星號收起與「— 參考顯示」後綴、換語言保留「通過／未達」、英文模式與 `qualityListRank.aria*` 鍵，`.iaa-bar-fill` 的預設色，以及交付包已有、畫面檔還沒列的 `#param-error`；行號依 2632 行的新檔重新對齊。[`dataset-analysis-list`](pages/dataset-dataset-analysis-list.md) 只補 `#param-error`。b4 的 32 個視圖現在都在畫面檔裡。
- 元件規格更新 **11 份**的 b4 列（行號；[Progress Bar](components/progress-bar.md) 補 `.fail`／`.neutral` 與預設色，[Data Table](components/data-table.md) 補表格 `aria-label` 的翻譯鍵，[App Shell](components/app-shell.md) 兩頁視圖數改為 5 與 27，[Card](components/card.md)、[Button](components/button.md)、[Empty State](components/empty-state.md) 補上 `#param-error`）；[`ux-conventions.md`](ux-conventions.md) UXC-11 的行號。沒有新增元件，結構不變。
- 差異新增 **1 筆**：G-57（星號與「參考顯示」規格沒有寫，待維護者）。G-54 加上交付包已收 `#param-error` 的狀態。需複核的既有裁定：無。

### b1～b3 規格側複核（交付包 `b16b294`，#608）

同一次重跑點名 b1～b3 的 prototype 沒有動、但視圖指向的規格頁改過。逐條核對後只記差異，不改畫面：

- **b1**（#558，`01-account/04-profile.mdx`）：新增 **2 筆**——G-58 換 Email 的驗證連結失效面板、G-59 連結 Google 帳號時取消或不通過的狀態，原型都沒有。
- **b2**：新增 **1 筆**——G-60 沒有設定寄信服務的狀態與「信未寄出」標記（`06-admin/01-user-management.mdx`）。#551 的另外兩項與原型一致：側欄「系統管理」次選單已有「角色設定」（`pages/shared/sidebar.js:866`–`:867`），「只能查看的系統管理員」這種被刪掉的狀態原型本來就沒有。#434 的刪除確認點遮罩不關閉與原型一致，記在 G-45 的複核。
- **b3**（#434，`04-annotation/02-annotation-workspace.mdx`）：指引閘門的兩個出口、Esc 與點遮罩不關、初始焦點在確認，與原型一致，記在 G-46 的複核；沒有新差異。
- `07-shared/*` 只改來源說明與一條不洩漏存在的規則，沒有改畫面該有的東西（`handoff/coverage.md` §九 第十三次），不另記。

差異共 **57 筆**（G-57～G-60 新增）；待決問題都等維護者。#610 在標記清單加了可挑的任務清單與它的空狀態，交付包還沒有視圖，記為 G-61，共 **58 筆**。

### 第十四次重跑後重驗（交付包 `503bafa`，#854）

交付包第十四次重跑（`handoff/coverage.md` §九）把四批都標成應重驗；畫面自己的檔真的變了的只有八個畫面（另兩個只改註解）。這一輪只處理那些，其他元件、畫面與裁定一個字不動。

- **畫面規格更新 12 份**。八份是 prototype 改過的：[`account/login`](pages/account-login.md)（`#sim-no-mail`、`#sim-google-no-account`）、[`account/register`](pages/account-register.md)（`#sim-no-mail` 與說明卡 `.closed-notice`）、[`account/profile`](pages/account-profile.md)（`#sim-no-mail`：「變更」`aria-disabled` 與說明）、[`shared/app-shell`](pages/shared-app-shell.md)（標記作業連結帶 `entry=nav`）、[`dashboard/dashboard`](pages/dashboard-dashboard.md)（行動入口卡的新落點）、[`task-management/task-detail`](pages/task-management-task-detail.md)（#698 的 localStorage 寫回，沒有畫面元素變動）、[`annotation/annotation-list`](pages/annotation-annotation-list.md)（`#param-entry-nav`、`#param-view-empty` 取代原本的「無視圖 ID」兩列）、[`dataset/dataset-analysis-detail`](pages/dataset-dataset-analysis-detail.md)（風險表只剩「調整參與狀態」）。另四份（`admin/role-settings`、`admin/user-management`、`task-management/task-new`、`annotation/annotation-workspace`）是核對時發現：交付包早在第三到第六次重跑就收了 12 個視圖，畫面檔卻還寫「交付包沒有列」，這次補上 ID，元件歸屬照原文不變。
- **元件規格更新 11 份**，十份只追加「用到它的畫面」列或改視圖數，[State Panel](components/state-panel.md) 另加說明卡變體：[Alert Banner](components/alert-banner.md)、[Auth Card](components/auth-card.md)、[Input](components/input.md)、[Button](components/button.md)、[Card](components/card.md)、[Badge](components/badge.md)、[Progress Bar](components/progress-bar.md)、[Empty State](components/empty-state.md)、[App Shell](components/app-shell.md)、[Review Status Track](components/review-status-track.md)。沒有新增元件（仍 37 份）；註冊頁的說明卡依維護者 2026-11-30 的裁定收回 [State Panel](components/state-panel.md)，記為它的說明卡變體（G-10），所以 State Panel 也追加了 `account/register`。
- **差異新增 1 筆**：G-69（帳號頁兩個部署設定狀態原型叫不出來），共 **66 筆**（G-01～G-69，扣掉撤回的 G-16、G-32、G-35）。G-10、G-40、G-51、G-60、G-61、G-63 加補記；G-10 的說明卡與 G-69 已由維護者裁定（2026-11-30）；G-61 的交付包缺口已由這次重跑補上。
- **需複核的既有裁定：無**。G-63（2026-11-26 裁定以規格為準）同樣適用 `#sim-google-no-account`，結論不變。
- **沒有做的**：規格側自 `b16b294` 以來還有「規格新增、prototype 沒有跟著改」的改動（#551、#619、#623、#196、#719、#614，見 `handoff/coverage.md` §九 第十四次）。維護者 2026-11-30 裁定留作待辦：不在這一輪逐條核對，改在各功能的 Ready gate 對照規格與 prototype 時處理。

### 1105 的部分重驗（prototype tree `7188690a80fa`）

交付包落後的量太大，這一輪只補原型與產品逐頁比對第一批用到的部分；`handoff/manifest.json` 仍釘在 `a5804ff`，沒有改。受影響的視圖與還沒做的批次見 `handoff/coverage.md` §九「第二十次（未完成）」。

- **畫面規格**：[`task-management/task-list`](pages/task-management-task-list.md) 補上交付包早已收錄、畫面檔沒有列的 5 個視圖；[`task-management/task-new`](pages/task-management-task-new.md) 核對後不變；#1491 只改標記的兩頁，不影響這兩頁。新增任務自己的 HTML、CSS 與 `task-config.engine.js` 從 `a5804ff` 起沒有改過，只有 IAA 指標的名稱（`task-config.data.js`）變了，這一頁不顯示它。
- **元件規格**：[Date Range Picker](components/date-range-picker.md) 補選取中的預覽與它的 ARIA；[Skeleton](components/skeleton.md)、[Alert Banner](components/alert-banner.md) 追加任務列表；[List Toolbar](components/list-toolbar.md) 的前端現況改成已套用的頁面。
- **差異**：沒有新增或改動。

### 全站覆蓋複查

依 [`screen-inventory.md`](screen-inventory.md) 的雙向一致性：

- 交付包 19 個條目、140 個視圖，每一個都出現在某份畫面檔。交付包列為無法重現的兩個（`annotation/annotation-list#state-loading`、`annotation/annotation-workspace#state-task-goal-and-instruction`）照實寫在畫面檔，追蹤在 label-suite/label-suite#187。
- `components/` 37 份每份都有「用到它的畫面」，且至少有一個畫面用到。只用在一頁的有 [Spinner](components/spinner.md)、[Step Indicator](components/step-indicator.md)、[Theme Toggle](components/theme-toggle.md)。
- 元件檔裡「待 b4 補」的佔位行已全部換掉。

### 之後要做的

1. G-01、G-03、G-28、G-33、G-34 已有裁定，不要重開；G-37～G-56 的待決問題等維護者。
2. 交付包要補的（G-31；G-40、G-51、G-52 已由 #418 收進交付包，G-40、G-51 的視圖由 #854 寫進畫面檔；G-54 由 #608、G-61 由 #854 補上）與畫面要改的（例如 G-53，已由 #423 修正）都不在本 skill 的範圍：前者重跑 `design-handoff`，後者是畫面修正，要走 Ready gate。
3. prototype 改過的 PR 合併之後重跑交付包，再依它點名的批次重驗。CI 的 `specs` job 在 `manifest.json` 的 `prototypeTree` 落後時出警告（`scripts/check-handoff-pin.mjs`，不擋合併）。
4. 規格側的新差異（上一節「沒有做的」）在各功能的 Ready gate 對照時處理。

## 變更紀錄

| 版本 | 日期 | 變更 |
| :--- | :--- | :--- |
| 14 | 2026-12-28 | #1105：部分重驗任務列表與新增任務；Date Range Picker 補選取中的預覽；Skeleton、Alert Banner 追加任務列表；交付包沒有重新釘版本。 |
| 13 | 2026-12-08 | #978：治理的 token 列加上改 token 的 PR 要跑 `compare-prototype-styles.mjs` 並附差異清單。 |
| 12 | 2026-12-08 | #967：token 正本搬到 `design/system/tokens/`，`design/prototype/assets/` 留入口檔；行號引用改指正本或入口檔；「怎麼查」的 token 列豁免 `tokens/`；治理的 token 列改寫（視同改畫面、基準檔同 PR 更新、手動重跑交付包）。 |
| 11 | 2026-12-07 | #970：元件一覽加「規格與實作對照」表（規格檔、React 檔案、展示頁錨點，由 `check-component-reuse.mjs` 核對）；元件數改為 38；新增「治理」一節。 |
| 10 | 2026-11-30 | #854：依交付包 `503bafa`（第十四次重跑）重驗八個 prototype 改過的畫面；補上 12 個舊視圖與 6 個新視圖的 ID；11 份元件追加使用畫面（State Panel 加說明卡變體）；G-69；G-10、G-40、G-51、G-60、G-61、G-63 補記；`navigation.mdx` 補兩個 `sim_*` 參數；screen-inventory 重新生成（160 個視圖）。 |
| 9 | 2026-11-27 | #720：新增 Brand Mark、Theme Toggle 兩份元件（共 37 份）；Language Toggle 補上 `shared/app-shell` 並改「程式實作」；App Shell 的「程式實作」寫 `components/app-shell/`；五個帳號頁與 `shared/app-shell` 的畫面規格列出新元件；G-66。 |
| 8 | 2026-11-25 | #610：標記清單畫面規格登記可挑的任務清單與空狀態、`#state-no-task` 的條件排除 `entry=nav`；G-61；行號對齊。 |
| 6 | 2026-11-24 | #608 `b4-dataset-sweep` 依交付包 `b16b294` 重驗：#435 的行為改動寫進畫面規格、補 `#param-error`、行號對齊；G-57。 |
| 7 | 2026-11-24 | #608 b1～b3 規格側複核：G-58～G-60；G-45、G-46 加複核紀錄。 |
| 2 | 2026-11-18 | `b2-admin-dashboard-task`：新增 Card、Tooltip、Step Indicator 三份元件與六份畫面規格；UXC-03／09／10；G-37～G-45；元件一覽改成分批用量。 |
| 3 | 2026-11-18 | `b3-annotation-review`：兩份畫面規格；UXC-04／05；Tooltip 補審核說明變體；G-46～G-51；元件一覽加 b3 欄。 |
| 4 | 2026-11-18 | `b4-dataset-sweep`：兩份畫面規格；全站覆蓋複查；G-52～G-56；元件一覽加 b4 欄。 |
| 5 | 2026-11-18 | #420 色值複查（b1～b4，只看顏色）：寫死色值換成 token 與 `data-palette.css` 後，同步元件與畫面規格的取色說明；G-02、G-03、G-29、G-50 加修正狀態；行號依修正後的 prototype 重新對齊。 |
| 1 | 2026-11-17 | 初版。由 `b1-shared-account` 建立整個 `design/system/`：MASTER、32 份元件、9 份畫面、ux-conventions、screen-inventory、design-gaps。 |
