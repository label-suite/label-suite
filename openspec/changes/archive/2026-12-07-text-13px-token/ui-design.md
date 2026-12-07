# UI Design

本次無 UI 變更。

理由：本 change 只把前端寫死的 13px 字級改成引用新的語意 token `--text-meta`（值 13px，與原寫死值相同），並替其餘寫死的 px 登錄對照或例外。所有畫面的字級、尺寸、位置、焦點環與動態都與現況逐像素相同；沒有新頁面、路由、元件、控制項、文案或狀態，也沒有資料來源或權限差異。#719、#720 已降為 12px（`--text-label`）的位置依 system-analysis 待決問題 2 維持不變，畫面不變。

下列各節是實作與驗證時要照著做的對照，不是畫面設計。

## 盤點與對應（寫死 px 於 `frontend/src`，不含測試檔）

### A. 13px：改用 `--text-meta`（共 7 處，寫法 `text-(length:--text-meta)`）

| 位置                                                      | 內容           | 對應          |
| :-------------------------------------------------------- | :------------- | :------------ |
| `components/ui/pagination.tsx:69`                         | 分頁資訊列     | `--text-meta` |
| `components/ui/pagination.tsx:78`                         | 頁碼按鈕       | `--text-meta` |
| `components/ui/pagination.tsx:132`                        | 省略號         | `--text-meta` |
| `components/ui/empty.tsx:62`                              | 空狀態面板     | `--text-meta` |
| `components/ui/sheet.tsx:136`                             | 側抽屜說明     | `--text-meta` |
| `features/admin/audit-log/audit-log-entry-list.tsx:61`    | 稽核紀錄項說明 | `--text-meta` |
| `features/admin/user-management/user-form-fields.tsx:105` | 表單欄位 Label | `--text-meta` |

`text-[13px]` 與 `text-(length:--text-meta)` 都只產生 `font-size`，不帶行高，替換不改變行高。新 token 加在 `design/prototype/assets/tokens.css` 的 Type Scale（`--text-meta: 13px;`，只新增變數，不動既有值；放在 `--text-caption` 與 `--text-label` 之間），前端經 token 擷取外掛自動取得，`theme.css` 不必動。不改 prototype 任何畫面。

### B. 其餘寫死的 px

間距刻度為 4／8／16／24／32／48／64，尺寸沒有對應 token；下列數值沒有任何精確相等的既有 token，一律「例外」，不就近取值（取近值會改變畫面）。

| 位置                                                                                                                  | 寫死值                                  | 處置                           | 理由（寫在程式註解）                                                                                                                                              |
| :-------------------------------------------------------------------------------------------------------------------- | :-------------------------------------- | :----------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `components/ui/data-table.tsx:98`                                                                                     | `text-[11px]` 表頭                      | 例外                           | 刻度最小為 12px，換成 `--text-label` 會變大；prototype 表頭本身是 11px（`data-table.md` 記為字面值）                                                              |
| `components/ui/switch.tsx:32`                                                                                         | `h-[22px]`、`p-[3px]`                   | 例外                           | toggle 軌道 40×22、內距 3px 是 prototype 的元件字面值（`toggle-switch.md`），無對應 token                                                                         |
| `components/ui/switch.tsx:39`                                                                                         | `translate-x-[18px]`                    | 例外                           | 由軌道 40、內距 3、滑塊 16 推得（40-16-3-3=18），與上列同組；盤點時新發現，不在 system-analysis 清單內，併入同一例外                                              |
| `components/ui/{pagination,button,input,list-toolbar,toast,dialog,sheet,content-tabs,data-table}.tsx` 的 `ring-[3px]` | 焦點環寬 3px                            | 例外（9 筆登錄，每個檔案一筆） | 沒有 ring 寬度 token；3px 是 prototype 全站共用的焦點環（`design-gaps.md` G-02、G-04）。測試允許清單以「檔名＋字面值」逐檔登錄 9 筆（共用同一則理由），不逐處改寫 |
| `features/account-profile/profile-skeleton.tsx:26,33,72`                                                              | `h-[42px]`、`w-[90px]`、`size-[72px]`   | 例外                           | 骨架尺寸貼合載入後內容，`skeleton.md` 明寫「本來就不該 token 化」                                                                                                 |
| `features/account-profile/notification-preferences/notification-matrix.tsx:47`                                        | `w-[90px]`                              | 例外                           | 矩陣欄寬，無對應 token（64 與 90 不等）                                                                                                                           |
| `features/account-profile/avatar-slot.tsx:51`                                                                         | `size-[72px]`、`outline-offset-[3px]`   | 例外                           | 頭像 72px（`avatar.md`、G-17、G-35，與骨架同值）；焦點外框偏移 3px 無 token                                                                                       |
| `components/ui/toast.tsx`                                                                                             | `w-[min(384px,calc(100vw-32px))]`       | 例外                           | 容器寬度字面值（`toast.md:41`）；沒有任何尺寸 token 等於 384px，畫面不變。盤點時新發現，登錄於允許清單                                                            |
| `components/ui/content-tabs.tsx`                                                                                      | `shadow-[inset_0_-2px_0_var(--border)]` | 例外                           | 頁籤列 2px 底線（`content-tabs.md:11,15`）；沒有邊框寬度 token，畫面不變。盤點時新發現，登錄於允許清單                                                            |

權威清單是 `tokens-usage.test.ts` 的 `PX_EXCEPTIONS`；本節表格與其不一致時以測試檔為準。

測試規則（`tokens-usage.test.ts`）只掃 `components/ui/`（待決問題 3）：禁止字級類別與寬高、內距、尺寸類別的 `[Npx]` 任意值，允許清單只登錄上表 `components/ui/` 內的例外（`text-[11px]`、`h-[22px]`、`p-[3px]`、`translate-x-[18px]`、`ring-[3px]`、toast 容器寬度、content-tabs 底線），每項附理由。`features/` 與 `components/app-shell/` 內的 `ring-[3px]`（約 20 處，如 `auth/*`、`workspace-tab.tsx`、`nav-item-style.ts`）與 B 表 features 例外不在測試範圍，本 change 不改。`tracking-[0.05em]` 是 em 單位，不屬寫死 px。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`：本次無常駐文件異動（沒有路由、頁面元件或前端骨架變動）。

## 元件樹

不新增元件。受影響的既有元件皆沿用原位置，只改類別：`pagination.md`／`empty-state.md`／`data-table.md`／`toggle-switch.md`／`skeleton.md`／`avatar.md` 各自對應的 `frontend/src/components/ui/*.tsx` 與 `features/` 檔案如上表。`sheet.tsx`、`user-form-fields.tsx`、`audit-log-entry-list.tsx` 設計系統沒有獨立元件規格（`design/system/components/` 無 sheet 檔），沿用原檔。

## 資料來源與畫面狀態

不適用：不新增或變更任何查詢、mutation、loading／error／empty／無權限呈現，也沒有遮蔽欄位。

## 設計文件同步

| 檔案                                                                                    | 同步內容                                                                                                                                                                                                                                                                                                                          |
| :-------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `design/prototype/assets/tokens.css`                                                    | Type Scale 新增 `--text-meta: 13px;`，附一行註解（供前端取用 13px、不改既有值）。不改其他檔                                                                                                                                                                                                                                       |
| `design/system/artifact/token-usage.json`                                               | `tokens` 新增 `"text-meta"`：用途為「次要說明與頁碼等 13px 字級（分頁資訊、空狀態、Sheet 說明、表單欄位 Label）」；`text-label` 的說明不動。若該檔有字級刻度列舉（`fontSize` 說明、Typography 範例），補上 `text-meta` 即可，不新增排版樣式。改完跑 `scripts/build-design-artifact-tokens.mjs` 重產（值由 tokens.css 來，不手寫） |
| `design/system/components/{empty-state,breadcrumb,data-table,skeleton,theme-toggle}.md` | 將「13px 是字面值」改為「前端取 `--text-meta`；prototype 該處仍是字面值」；`data-table.md` 的 11px、`skeleton.md`、`theme-toggle.md` 的 42px 維持字面值並註明前端為登錄例外                                                                                                                                                       |

`design/system/artifact/project/` 內只有 `tokens.json` 會變（由 `scripts/build-design-artifact-tokens.mjs` 重產）；`bundle.css`、`components/`、`design-system.json` 等其他打包檔一律不動。`design/system/MASTER.md` 依維護者 2026-12-07 裁定不改。元件規格只改實際寫了 13px、11px 或 22px 字面值的檔案（不含 pagination.md、toggle-switch.md）。

## 版面與控制項對照

本次無畫面變更，不寫斷點預期。以下是「像素一致」的驗證做法，給 `frontend-developer` 自檢與 `acceptance-verifier` 比對，原型視圖欄不適用（對照基準是本 change 之前的前端畫面，不是 prototype）。

| 區塊                                                                          | 視窗寬度            | 驗證                                                                                                                                                             | 可驗證的預期                                                                                      |
| :---------------------------------------------------------------------------- | :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------ |
| `/dev/gallery` 的 `pagination`、`sheet`、`data-table`、`switch`、`empty` 區段 | 桌面 1470、手機 390 | 主證據：Playwright（`e2e/`）在 dev server 開 `/dev/gallery`，對 7 處 13px 元素讀 `getComputedStyle(el).fontSize`；並 `grep -c 'text-\[13px\]' frontend/src` 為 0 | 全部為 `13px`，與替換前相同；`line-height` 與替換前一致                                           |
| 同上                                                                          | 桌面 1470、手機 390 | 在 `main` 與本分支各截一張區段圖（同視窗、同主題，淺色與深色各一）比對                                                                                           | 逐像素無差異；若有差異即視為失敗，不得靠調整其他值抵銷                                            |
| 使用者管理表單（欄位 Label）、稽核紀錄項                                      | 桌面 1470           | 同樣讀 `fontSize` 並截圖                                                                                                                                         | Label 與說明為 `13px`、粗細與位置不變                                                             |
| `data-table` 表頭、`switch`、個人設定頁骨架與頭像                             | 桌面 1470           | 讀 `fontSize`／`height`／`width`／`padding`                                                                                                                      | 表頭 `11px`；switch 軌道高 `22px`、內距 `3px`；骨架 `42px`、`90px`、`72px`；頭像 `72px`（皆未變） |

另以單元測試鎖定：`tokens-usage.test.ts` 新規則對 `components/ui/` 通過（只剩允許清單內的例外），並有一個反向案例證明規則會抓到新增的 `text-[13px]`。

已降為 12px 的位置（側欄、登入頁）：同一支 Playwright 讀側欄導覽項與登入頁原為 13px 的文字，`fontSize` 須仍為 `12px`，證明沒被誤套 `--text-meta`。

截圖僅為輔助：用 Playwright（`e2e/playwright.config.ts`）各在 `main`（另一 worktree）與本分支啟動 Vite dev server（不同埠），同視窗、同主題各截一張比對；不作為通過的唯一依據。

## 元件與 design token

| 用途                                                            | 語意 token                                              |
| :-------------------------------------------------------------- | :------------------------------------------------------ |
| 13px 次要字級（分頁、空狀態、Sheet 說明、表單 Label、稽核說明） | `--text-meta`（新增，13px）                             |
| 已降為 12px 的側欄與登入頁字級                                  | `--text-label`（不變）                                  |
| 按鈕、內文小字                                                  | `--text-caption`（不變）                                |
| 圓角、動態、間距                                                | 沿用既有 `--radius-*`、`--dur-*`、`--space-*`，本次不動 |

圖示維持 Lucide，不涉及。

## 待決問題

- 無新的待決項。兩件盤點時的新發現併入既有決議：`switch.tsx` 的 `translate-x-[18px]` 歸入 switch 例外組；`ring-[3px]` 在 `components/ui/` 以 9 筆逐檔登錄的例外處理（共用同一則理由）（system-analysis 待決問題 5、6 的範圍內）。若維護者希望把焦點環寬度也 token 化（例如 `--ring-width`），那會是新的語意 token，需另行裁定，本 change 不做。
- `design/system/artifact/token-usage.json` 的 Typography 範例清單是否要加一筆 13px 樣式：預設不加，只登錄 token 用途。
