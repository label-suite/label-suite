# Card

> 正典章節：原件 `MASTER.md` §Cards（只見於 `pages/dashboard/dashboard.layout.css:191` 的註解，本 repo 無原文）｜批次 `b2-admin-dashboard-task` ｜交付包 commit `eb9a884`
>
> 程式實作：`frontend/src/components/ui/card.tsx`

## 結構

| 部分 | 必填 | 依據 |
| :--- | :--- | :--- |
| 容器：`1px solid --color-border`、`--radius-lg`、`--color-white` 底、`--space-lg` 內距 | 必填 | `pages/shared/card.css`（#423 起唯一一份）；`.panel` 是正典 class，`.form-card`、`.section-card`、`.content-card` 是同一個容器的別名 |
| `.panel-header`（標題與動作分置兩端） | 選用，只在 `dashboard` | `dashboard.layout.css:200` |
| `.panel-title`（`dashboard` 1.05rem／600；`task-detail` 16px／700，`task-detail.html:126`） | 選用；掛在 `<h2>` 上，字體不是它自己設的，是 `h2` 的襯線規則（`assets/tokens.css:31`，`--font-serif-display`）給的 → 見下「標題的字體」 | `dashboard.layout.css:207` |
| `.panel-subtitle`（`--color-ink-muted`、0.875rem） | 選用，只在 `dashboard` | `dashboard.layout.css:214` |
| `.form-card-title`（16px／600，下緣一條 `--color-border` 分隔線） | 選用，只在 `.form-card` | `task-new.html:57` |

**共用檔**：容器四條規則原本在六個頁面各寫一份（`dashboard` 與 `task-detail` 的 `.panel`、`task-new` 的 `.form-card`、`account/profile` 的 `.section-card`、`annotation-workspace` 的 `.content-card`、`dataset-analysis-detail` 的 `.panel`）。#423 依維護者 2026-11-18 裁定抽成 `pages/shared/card.css`、以 `.panel` 為準；舊的 class 名保留為別名，頁面只留自己的變體規則 → `../design-gaps.md` G-41。

## 標題的字體

卡片與區塊的標題**看原型量到的字體，不看標籤**。掛在 `<h2>` 的 `.panel-title`（與 `profile` 的 `.section-card` 標題）吃到 `h2` 的襯線規則，在瀏覽器量到 Crimson Pro；`.form-card-title`、`task-detail` 的找不到任務、載入失敗與無權限面板（`<p class="panel-title">`，`task-detail.html:2064`、`:2073`、`:2079`）、動作卡片的 `strong` 與搜尋成員的標題都是 `div`、`p`、`strong`，量到 Inter。

| 標題（原型視圖） | 量到的值 |
| :--- | :--- |
| 儀表板區塊（`dashboard/dashboard#param-scenario-super-admin-data`，`h2.panel-title`） | Crimson Pro、16.8px、600、行高 23.52px |
| 個人設定的卡片（`account/profile#state-default`，`.section-card h2`） | Crimson Pro、16px、600、22.4px |
| 任務詳情的區塊（`task-management/task-detail`，`.panel h2`） | Crimson Pro、16px、700、22.4px |

前端把襯線標題收成**一個共用樣式**，各處不自己寫字體：`heading-card`（`frontend/src/styles/index.css:29`，`@utility`）= `font-family: --heading-font`（對照到 `--font-serif-display`，`theme.css:128`）、`--text-body`（16px）、行高 `--leading-normal`（1.4）、700，不含文字色。原型寫 600 的標題在後面加 `font-semibold`；字級不同的加 `--text-h3` 之類的字級類（角色權限矩陣的 18px／600）。`CardTitle`（`card.tsx`）本身就是 `heading-card`。`font-heading`（`--font-heading`）是同一個字體的 Tailwind 名稱，給對話框與側欄的標題用。`shared-look.test.ts` 擋掉各頁自己寫這個字體。

前端對原型登記的差異：儀表板兩個區塊標題、寄出驗證信的標題與各頁頁首的字級，原型 16.8px／22px／28px，前端取最近的刻度（16px／24px／24px），已核可（例外 E1，#1176，`openspec/changes/archive/2026-12-22-prototype-headings-dialog/ui-design.md` §標題對照）。

## 變體

| 變體 | 差別 | 依據 |
| :--- | :--- | :--- |
| `dashboard` 的 `.panel` | 直向 flex、子元素間距 `--space-md`、`min-width: 0` | `dashboard.layout.css:193`–`:198` |
| `task-detail` 的 `.panel` | `margin-bottom: --space-md` | `task-detail.html:125` |
| `task-new` 的 `.form-card` | `margin-bottom: --space-md` 與帶分隔線的標題 | `task-new.html:56`–`:57` |
| `account/profile` 的 `.section-card` | `margin-bottom: --space-lg`，手機版內距縮成 16px | `profile.html:69` |
| `annotation-workspace` 的 `.content-card` | 只有容器四條 | `annotation-workspace.html:251`（只剩指向共用檔的註解） |
| `dataset-analysis-detail` 的 `.panel` | `margin-bottom: --space-md` | `dataset-analysis-detail.html:50` |

## 適用狀態

| 狀態 | 有沒有 | 依據 |
| :--- | :--- | :--- |
| 預設 | 有 | 同上 |
| hover／focus | 未觀察到（卡片本身不可互動） | 三處定義都沒有 `:hover`／`:focus` |
| 載入中 | 有，由 [Skeleton](skeleton.md) 放進卡片裡 | `dashboard.html:73`–`:85`；`task-detail.html:2048`–`:2058` 的 `.skeleton-card` 沿用同一組容器規則（`:94`–`:99`） |
| 錯誤 | 頁面自理：`dashboard` 換成 `.dashboard-error-state`（同一組容器規則，`dashboard.components.css` 的 Error state 區塊） | `dashboard.html:104` |
| 空 | 由 [Empty State](empty-state.md) 放進卡片裡 | `dashboard.js:565` |

## token

`--color-border`、`--radius-lg`、`--color-white`、`--space-lg`、`--space-md`、`--color-ink`、`--color-ink-muted`。共用檔與各頁變體都沒有寫死的值（`account/profile` 手機版的 16px 內距除外）。

## 鍵盤與焦點

不適用：卡片是容器，不可聚焦。卡片沒有標題語意的保證，`.panel-title` 用什麼標籤由頁面決定。

## 樣式出處

`design/prototype/pages/shared/card.css`（容器，#423 起）；`design/prototype/pages/dashboard/dashboard.layout.css:191`–`:221`（註解自稱 §Cards，儀表板的變體與 `.panel-header`／`-title`／`-subtitle`）。`components-showcase.html` 沒有卡片區塊。

## 可重現樣本

`dashboard/dashboard#state-default`（以及五個 `#param-scenario-*`），`task-management/task-new#state-step1`。

## shadcn 對照

候選原語 `Card`（`CardHeader`、`CardTitle`、`CardDescription`、`CardContent`、`CardFooter`）。

- **我們有而它沒有**：沒有。
- **它有而我們沒有**：`CardFooter`、`CardContent` 的固定內距分區；我們的內距在容器上，內容自己排。
- **語意對不上**：shadcn 的 Card 帶陰影；三份實作都只有邊框、沒有陰影。

## 用到它的畫面

| 畫面 | 怎麼用 |
| :--- | :--- |
| `dashboard/dashboard`（全部八個視圖） | `.panel` 是整頁的版面單位 |
| `task-management/task-detail`（`#tab-*`、`#sim-403`、`#state-panel-load-failed`） | 本頁 `.panel`，`taskForbidden`／`taskNotFound` 面板也是它 |
| `task-management/task-new`（`#state-step1`～`#state-step3`） | `.form-card` |
| `annotation/annotation-workspace`（`#role-*`、`#state-arbitration`、`#state-exception-pool`） | `.content-card`，共用檔的別名 → `../design-gaps.md` G-41 |
| `dataset/dataset-analysis-detail`（全部視圖，含十六個 partial） | `.panel`，共用檔加本頁的 `margin-bottom`；`renderPanelLoadError` 的 `.panel.panel-load-error`（`dataset-analysis-detail.html:1581`）也是它；`#param-error` 的載入失敗面板同一個函式 → `../design-gaps.md` G-41 |
| `account/profile`（全部視圖） | `.section-card`，共用檔的別名 → `../design-gaps.md` G-41 |
| `annotation/annotation-list#param-entry-nav` | 可挑的任務卡是本頁的 `.list-item`（`annotation-list.html:70`–`:80`）加 `.task-picker-card`（`:123`，整張可點），與任務資訊卡同一個 class，**不是** `card.css` → `../design-gaps.md` G-41 |
