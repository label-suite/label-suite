# Skeleton

> 正典章節：`MASTER.md` §Skeleton ｜行為契約 [UXC-08](../ux-conventions.md#uxc-08-skeleton-尺寸要貼合載入後的內容)｜批次 `b1-shared-account` ｜交付包 commit `b1fd43c`
>
> 程式實作：`frontend/src/components/ui/skeleton.tsx`

## 結構

兩種互不相干的實作，正典把它們並列為 Variant A 與 Variant B。

| variant | 結構 | 依據 |
| :--- | :--- | :--- |
| A（pulse） | `.skeleton-stack` > `.skeleton-card` > `.skeleton-line` ×n，line 另帶 `.title`／`.body`／`.body.short` | `components-showcase.html:438`–`:456` |
| B（shimmer） | `.skeleton` 加一個尺寸 class：`.skel-avatar`／`.skel-line`／`.skel-input`／`.skel-btn` | `components-showcase.html:459`–`:470` |

## 變體

| variant | 動畫 | 用在哪種版面 |
| :--- | :--- | :--- |
| A pulse | `@keyframes skeleton-pulse`，`opacity` 0.55 ↔ 0.95，`--dur-normal`、`alternate` | 卡片／清單版面 |
| B shimmer | `@keyframes skeleton-shimmer`，背景漸層橫移，**固定 1.5s**（不是 token） | 表單版面 |

#420 之前 B 另有深色模式覆寫（三個寫死值，原值見 `../design-gaps.md` G-02）。#420 起 B 的漸層改用 `--color-border`／`--color-border-muted`，和 A 一樣靠 token 自己換色，深色覆寫已刪。淺色下中段的 `--color-border-muted` 比兩端亮；深色下它反而比 `--color-border` 暗，所以深色的光帶中段由亮變暗，與 #420 之前相反。

## 適用狀態

| 狀態 | 有沒有 | 依據 |
| :--- | :--- | :--- |
| 載入中 | 這就是它的唯一狀態 | `components-showcase.html:448`、`:462` |
| 預設／hover／focus／disabled／錯誤／空 | 不適用 | — |
| 減少動態 | **分頁面而定**。showcase 有全域的一條；但實際用到 Skeleton 最多的 `account/profile`（49 處）**沒有**任何 `prefers-reduced-motion` | `components-showcase.html:979`–`:981`（`* { animation: none !important }`）；`profile.html` 全檔 0 命中 → `../design-gaps.md` G-30 |

## token

A：`--color-border`、`--color-white`、`--radius-lg`、`--radius-sm`、`--space-md`、`--space-lg`、`--dur-normal`、`--ease-standard`。
B：`--radius-md`、`--radius-full`，漸層用 `--color-border` 與 `--color-border-muted`（#420，`components-showcase.html:461`）；1.5s 是字面值（`:464`）。原值見 `../design-gaps.md` G-02。

尺寸一律字面值（`.skeleton-line.title` 220×20、`.body` 12px、`.skel-avatar` 72×72、`.skel-input` 42px、`.skel-btn` 90×40）——UXC-08 要求尺寸貼合載入後的內容，所以這些值**本來就不該 token 化**，是逐處量出來的。前端 `profile-skeleton.tsx` 的 42px、90px、72px 維持字面值，以程式註解寫明例外。

## 鍵盤與焦點

不可聚焦。樣本把 `aria-live="polite"` 與 `aria-busy="true"` 放在**容器**上（`components-showcase.html:1165` 的 A、`:1173` 的 B），所以載入完成時改 `aria-busy` 就會被朗讀。

## 樣式出處

`design/prototype/components-showcase.html:438`–`:470`。`pages/shared/` 沒有 skeleton 的 CSS 檔。

## 可重現樣本

`components-showcase#state-default` → `#comp-skeleton`（`components-showcase.html:1160`）：左欄 A（一張卡三條線），右欄 B（頭像、單行、輸入框、按鈕）。

## shadcn 對照

候選原語 `Skeleton`。

- **我們有而它沒有**：兩種動畫並存，且各自對應一種版面；`aria-busy` 的使用約定。
- **它有而我們沒有**：單一 class 任意套尺寸的簡潔 API。
- **語意對不上**：shadcn 只有一個 `Skeleton`；我們的 A 是**結構化**的（stack > card > line），B 才是 shadcn 那種「任何方塊加一個 class」。兩者不能互換。

## 用到它的畫面

| 畫面 | 怎麼用 |
| :--- | :--- |
| `components-showcase#state-default` | 兩個 variant |
| `account/profile`（`state-default`） | `profile.html` 共 49 處 |
| `dashboard/dashboard#param-view-skeleton` | shimmer 變體（`dashboard.components.css:336`–`:346`），與正典逐字相同；#420 起兩份都改用 token，暗色那組漸層已刪 |
| `dataset/dataset-analysis-detail`（`?s_state=loading`、`?q_state=loading`） | pulse 變體（`dataset-analysis-detail.html:218`–`:226`），多一個與共用指標同高的 `.tile`；容器帶 `role="status"`、`aria-busy` 與 `aria-label`「載入中」 |
| `dataset/dataset-analysis-list`（`?view=skeleton`） | shimmer 變體（`dataset-analysis-list.html:151`–`:161`），表頭下五列 `.skeleton-row`，灰條高度等於各欄真實內容；`#tableContainer` 帶 `aria-busy`，`#loadingStatus`（`role="status"`）讀出「載入中」 |
| `task-management/task-detail`（載入中，交付包未列） | pulse 變體（`task-detail.html:90`–`:112`），與正典（`components-showcase.html:438` 起）逐字相同 |

另有 b2 的 `dashboard`（含 `dashboard.components.css`、`dashboard.js`）與 `task-management/task-detail`，以及 `shared/sidebar.js`、`shared/modal.css` 各自提到 skeleton，b2 已核對（見上表）：`dashboard` 與 `task-detail` 都是正典的逐字複製，各有一份 → `../design-gaps.md` G-10。`shared/sidebar.js`、`shared/modal.css` 的部分待 b3 一併看。
