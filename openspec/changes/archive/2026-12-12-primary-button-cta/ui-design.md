# UI Design

> **狀態更正（2026-12-22）**：本文寫「待維護者確認」的項目已經裁定，結果與依據見下方「已核可例外」一節。

本次只改三顆按鈕的變體，不改路由、版面、資料或流程。畫面以 `design/prototype/pages/` 為準；原型的 `.btn-primary` 外觀來自 `design/prototype/pages/shared/button.css:4`，用 `--color-cta` 底色與 `--color-on-cta` 文字。

## prototype 對照

| 前端按鈕                     | 前端位置                                                                   | 原型來源                                                                          | 規格編號                                                    |
| :--------------------------- | :------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- | :---------------------------------------------------------- |
| 任務列表「新增任務」         | `frontend/src/features/task-management/task-list/task-list-toolbar.tsx:90` | `design/prototype/pages/task-management/task-list.html:229`（`.btn.btn-primary`） | 03-01 S33、S54、S74（只規定有無、數量與導向，沒有規定顏色） |
| 使用者管理「新增使用者」     | `frontend/src/features/admin/user-management/user-list-toolbar.tsx:94`     | `design/prototype/pages/admin/user-management.html:312`（`.btn-primary`）         | 06-01 S18、S21 至 S24                                       |
| 新增與編輯使用者表單「儲存」 | `frontend/src/features/admin/user-management/user-form-dialog.tsx:100`     | `design/prototype/pages/admin/user-management.html:514`、`:565`（`.btn-primary`） | 06-01 S27、S30、S48                                         |

顏色只在原型與 `design/system/components/button.md`，規格沒有規定，因此原型與前端的差異屬於實作選錯變體，不是需求矛盾。

## 頁面與路由

| 路由 | 頁面                                     | 對應的規格 | 需要的角色                                   |
| :--- | :--------------------------------------- | :--------- | :------------------------------------------- |
| 不變 | 任務列表（`/task-management/task-list`） | 03-01      | 不變（有建立任務權限者才看得到「新增任務」） |
| 不變 | 使用者管理                               | 06-01      | 不變（系統管理員）                           |

進入方式、離開與返回都不變。權限與可做的事不變，不需要角色與動作矩陣。

## 常駐文件異動

本次無常駐文件異動（沒有路由、頁面元件或規格編號對應的變動，`frontend-routes.mdx` 不動）。

## 元件樹

```text
TaskListToolbar（features/task-management/task-list）
└─ 「新增任務」   button.md：沿用 frontend/src/components/ui/button.tsx，variant="cta"（原為預設的 default）

UserListToolbar（features/admin/user-management）
└─ 「新增使用者」 button.md：沿用 frontend/src/components/ui/button.tsx，variant="cta"（原為預設的 default）

UserFormDialog（features/admin/user-management）
└─ 「儲存」       button.md：沿用 frontend/src/components/ui/button.tsx，variant="cta"（原為預設的 default）
```

- `Button` 已有 `cta` 變體，不新增、不修改；各 feature 只改傳入的變體，業務元件位置不變（F1）。
- 不新建任何元件。

## 資料來源

不適用：本次不改任何資料區塊，沒有新增或變動的 operationId、查詢參數或 URL 狀態。

## 狀態管理

不變。沒有新的伺服器狀態、URL 狀態或純 UI 狀態；不需要 invalidate 任何查詢，不需要全域 store。

## 畫面狀態

三顆按鈕的狀態由 `Button` 既有行為處理，本次不改。

| 狀態                            | 呈現                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading                         | 列表與表單的載入骨架不變。表單「儲存」送出中沿用 `Button` 的 `loading`：顯示旋轉圖示、`aria-busy`、`aria-disabled`，點擊與 Enter 不再送出（防重複送出），`data-variant` 仍是 `cta`，但 `aria-disabled` 規則蓋過底色，呈現靜音外觀（實測，來源 `design/system/components/button.md`）：淺色底 `rgb(248,250,252)`、字 `rgb(94,107,127)`；深色底 `rgb(31,31,40)`、字 `rgb(156,163,175)`；`aria-busy` 與 `aria-disabled` 皆為 true |
| error                           | 不變。送出失敗的訊息仍由既有表單呈現，按鈕恢復可點                                                                                                                                                                                                                                                                                                                                                                             |
| empty                           | 不變。列表空狀態不改，「新增任務」「新增使用者」維持原有的顯示條件                                                                                                                                                                                                                                                                                                                                                             |
| 無權限（403）                   | 不變。沒有權限者看不到「新增任務」，頁面導向沿用既有的無權限畫面；本次不動 `components/blocked-screen.tsx`                                                                                                                                                                                                                                                                                                                     |
| 欄位被遮蔽                      | 不適用：本次不涉及遮蔽欄位，也沒有測試集答案                                                                                                                                                                                                                                                                                                                                                                                   |
| 停用（disabled／aria-disabled） | 沿用 `Button` 的靜音外觀（`bg-control-disabled`、`text-muted-foreground`），不是 `cta` 底色                                                                                                                                                                                                                                                                                                                                    |

## 版面與控制項對照

斷點依 `design/system/brand.md`：桌面 min-width 768px、手機 max-width 767px。本次只改顏色，位置與尺寸不變，因此版面預期只寫「沒有被連帶改動」。原型視圖 ID 來自 `design/system/handoff/manifest.json`。

### 色彩預期

| 主題 | 底色 token（實際值）       | 文字 token（實際值）          | hover 底色 token（實際值）       |
| :--- | :------------------------- | :---------------------------- | :------------------------------- |
| 淺色 | `--color-cta`（`#047857`） | `--color-on-cta`（`#FFFFFF`） | `--color-cta-hover`（`#065F46`） |
| 深色 | `--color-cta`（`#34D399`） | `--color-on-cta`（`#1E1B4B`） | `--color-cta-hover`（`#10B981`） |

實際值取自 `design/system/tokens/tokens.css`（淺色第 13、14、21 行；深色第 182、183、190 行）。修正前淺色底色是 `--color-primary-strong`（issue 量測 `#4F46E5`）。issue 表格量測的原型淺色值是 `#047857`，與 `--color-cta` 相同。深色的量測值由實作者在瀏覽器量測後記在 PR，驗收時以上表為準。

### 區塊對照

| 區塊                             | 視窗寬度  | 原型視圖                                                                         | 畫面狀態 | 可驗證的預期                                                                                                                                                                                    | 已核可例外     |
| :------------------------------- | :-------- | :------------------------------------------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| 任務列表「新增任務」             | 桌面 1470 | `task-management/task-list#state-default`                                        | 已載入   | 工具列右側的「新增任務」淺色底 `#047857`、白字；深色底 `#34D399`、深色字 `#1E1B4B`；前置加號圖示與文字同色；位置與尺寸與修正前相同                                                              | 無             |
| 任務列表「新增任務」             | 手機 390  | `task-management/task-list#state-default`                                        | 已載入   | 顏色與桌面相同；排列與寬度與修正前相同，沒有因換變體而換行或溢出                                                                                                                                | 無             |
| 使用者管理「新增使用者」         | 桌面 1470 | `admin/user-management#state-default`                                            | 已載入   | 篩選列最右側（`margin-left: auto`）的「新增使用者」淺色底 `#047857`、白字；深色底 `#34D399`、深色字；hover 底色變 `--color-cta-hover`（原型 hover 是透明度 .9 加上移 1px，見「已核可例外」E-1） | 已核可例外 E-1 |
| 使用者管理「新增使用者」         | 手機 390  | `admin/user-management#state-default`                                            | 已載入   | 顏色同桌面；排列與修正前相同                                                                                                                                                                    | 無             |
| 使用者表單「儲存」（新增與編輯） | 桌面 1470 | `admin/user-management#modal-invite`、`admin/user-management#modal-edit`         | 已載入   | 對話框頁腳「儲存」與「取消」同列，儲存在右側，顏色同上表；「取消」維持原有樣式，不變綠                                                                                                          | 無             |
| 使用者表單「儲存」（新增與編輯） | 手機 390  | `admin/user-management#modal-invite`、`admin/user-management#modal-edit`         | 已載入   | 顏色同桌面；排列與修正前相同；送出中顯示旋轉圖示且按鈕不可再點；底色是靜音外觀而非綠色（淺色 `rgb(248,250,252)`、深色 `rgb(31,31,40)`，見畫面狀態），`data-variant` 仍是 `cta`                  | 無             |
| 列上「編輯」（對照用，不改）     | 桌面 1470 | `task-management/task-list#state-default`、`admin/user-management#state-default` | 已載入   | 仍是靛藍（`default` 加 `size="xs"`），與原型 `.mini-btn-primary` 同為靛藍系，色值不同（前端 `--color-primary-strong` `#4F46E5`，原型 `--color-primary` `#6366F1`）；不可被連帶改成綠色          | 無             |

## `button.md` 對照表（實作任務，不屬本 artifact）

要在 `design/system/components/button.md` 的 §變體之後加一節「與前端 `Button` 變體的對照」。原型名稱相近但意思不同：前端 `default` 用 `--color-primary-strong`（`theme.css:21`，`#4F46E5`），對應原型 `.mini-btn-primary`（`--color-primary`，`#6366F1`），兩者同為靛藍系但色值不同，也不是 `.btn-primary`。「一致程度」欄依 `button.tsx` 的 `variantClasses`、`theme.css` 的 token 對應與 `button.css` 逐項核對（token 層級；實作者仍須依 clarification Q7 在 `/dev/gallery` 比對計算後樣式，不一致的改標「近似」，不改 `Button`）。對照依 `frontend/src/components/ui/button.tsx` 的 `variantClasses` 與 `button.css`：

| 原型 class                                 | 前端 `Button`                                                                | 一致程度                                                                                                                                                                                | 依據                             |
| :----------------------------------------- | :--------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------- |
| `.btn-primary`、`.btn-cta`                 | `variant="cta"`（`--color-cta` 底、`--color-on-cta` 字）                     | 近似：靜態底色與字色一致；hover 不同（原型透明度 .9 加上移 1px，前端 `--color-cta-hover`），見 E-1                                                                                      | `button.css:4`、`:5`、`:17`      |
| `.mini-btn-primary`                        | `variant="default"` 加 `size="xs"`（`--color-primary-strong` 底）            | 近似：同為靛藍系，色值不同（前端 `#4F46E5`，原型 `--color-primary` `#6366F1`）                                                                                                          | `button.css:100`、`theme.css:21` |
| `.btn-secondary`                           | `variant="outline"`                                                          | 近似：原型透明底、`--color-border` 框；前端 `bg-card` 底、`--color-primary-border` 框。文字（`text-primary` 即 `--color-primary-strong`）與 hover 底色（`--color-primary-soft-bg`）一致 | `button.css:30`、`:42`           |
| `.btn-ghost`                               | `variant="ghost"`                                                            | 近似：原型文字 `--color-primary-strong`、hover 加底線；前端文字 `--color-ink`（`text-foreground`）、hover 換 `--color-primary-soft-bg` 底                                               | `button.css:46`、`:58`           |
| `.btn-danger`                              | `variant="destructive"`                                                      | 近似：靜態底色與字色一致（淺色 `#B91C1C`／`#FFFFFF`，深色 `#F87171`／`#1E1B4B`）；hover 原型是整顆元件透明度 .9（文字也淡），前端只讓底色 90% 透明、文字維持不透明                      | `modal.css:80`、`:94`            |
| `.mini-btn`（無色彩 class）                | `variant="neutral-outline"` 加 `size="xs"`                                   | 近似：底、字、框與 hover 的框色與字色 token 層級一致；focus 不同（原型 2px `--color-primary` 外框，前端 3px ring）                                                                      | `button.css:66`、`:84`、`:89`    |
| `.mini-btn-success`                        | `variant="success-soft"` 加 `size="xs"`                                      | 一致（token 層級）                                                                                                                                                                      | `button.css:109`                 |
| `.mini-btn-danger`                         | `variant="error-soft"` 加 `size="xs"`                                        | 一致（token 層級）                                                                                                                                                                      | `button.css:133`                 |
| `.mini-btn-log`                            | `variant="info-soft"` 加 `size="xs"`                                         | 一致（token 層級，底色為 info 系）                                                                                                                                                      | `button.css:146`                 |
| `.mini-btn-warning`                        | 前端沒有對應變體（`buttonVariantValues` 無 warning）；標「尚無」，不在本次補 | 不適用                                                                                                                                                                                  | `button.css:121`                 |
| `.btn-oauth`、`.btn-icon`、`.btn-language` | 不在 `Button` 變體內，各有自己的元件或寫法；標「不屬 `Button` 變體」         | 不適用                                                                                                                                                                                  | `button.md` §變體                |

`.mini-btn-icon` 是縮內距的修飾，不是獨立變體，不列入對照。

### 已核可例外

原由主 session 代為裁定。[維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 4 題接受，前端維持現狀。這是前端 token 行為與原型不同，不是一致。

| 編號 | 與原型的差異                                                                                                                                     | 理由                                                                                                                  | 裁定者與日期                             | 狀態   |
| :--- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- | :----- |
| E-1  | 三顆 `cta` 按鈕 hover：原型 `.btn-primary:hover` 是透明度 .9 加上移 1px，底色不變；前端 `cta` 是 `bg-cta-hover`（`--color-cta-hover`），沒有上移 | `Button` 所有變體統一用 hover token 表達，`tokens.css` 另有 `--color-cta-hover`；為對齊原型而改動共用元件超出本次範圍 | 主 session，依維護者夜間授權，2026-12-12 | 已核可 |

## 元件與 design token

| 用途                       | 語意 token                                 |
| :------------------------- | :----------------------------------------- |
| 三顆按鈕底色               | `--color-cta`（Tailwind 的 `bg-cta`）      |
| 三顆按鈕文字與圖示         | `--color-on-cta`（`text-cta-foreground`）  |
| hover 底色                 | `--color-cta-hover`                        |
| 靛藍的列上「編輯」（不改） | `--color-primary-strong`、`--color-on-cta` |

不新增 token，不寫色碼；上面表格的十六進位值只是驗收時量測的預期值，實作一律引用 token。圖示沿用 Lucide，三顆按鈕的既有圖示不變。

## 響應式與無障礙

- 響應式：換變體不改尺寸與內距，桌面與手機的排列都不變。
- 對比：`--color-on-cta` 在 `--color-cta` 上淺色 5.48:1、深色 8.32:1（依 `tokens.css` 註解），都達 WCAG AA；這也是原型與 token 把底色從較淺的綠換成 `#047857` 的原因。
- 鍵盤與焦點：沿用 `Button` 的 `focus-visible` ring；Tab、Enter、Space 行為不變；送出中維持焦點在按鈕上（`aria-disabled`，不用原生 `disabled`）。
- 標籤：按鈕文字不變，仍有可見文字，不需要額外 `aria-label`。

## 測試預期

單元測試各驗一次：三顆按鈕渲染後帶 `data-variant="cta"`。淺色與深色的實際量測值記在 PR，不寫進自動測試（system-analysis 待決 3，已決議）。

## 待決問題

| #   | 問題                                                                                                              | 狀態                           |
| :-- | :---------------------------------------------------------------------------------------------------------------- | :----------------------------- |
| 1   | `components/blocked-screen.tsx:61` 的「返回」維持 `default`，不改，範圍維持三顆按鈕                               | 已決（issue #1040 夜間決議 1） |
| 2   | 不改變體命名，只在 `button.md` 補對照表                                                                           | 已決（夜間決議 2）             |
| 3   | `.mini-btn-warning` 在前端沒有對應變體，要不要之後補 `warning-soft`？目前沒有前端畫面使用，建議等有畫面需要再開卡 | 待決，不影響本次               |
| 4   | 原型 `task-detail` 各面板的 `.btn-primary` 對應的前端畫面尚未實作；實作時要用 `cta`，不可沿用預設變體             | 提醒，不屬本次                 |
