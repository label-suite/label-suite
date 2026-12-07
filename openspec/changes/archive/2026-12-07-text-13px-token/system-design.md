# System Design

本次無後端與資料變更：沒有新增或修改 Router、Service、Repository、Model 或 Pydantic schema，也沒有 Alembic migration。異動全在前端建置鏈、設計 token 檔與前端測試，因此不畫 Class Diagram 與 Sequence Diagram 於後端分層；下面改畫 token 管線與測試規則。

## 分層與類別

不適用後端分層。本變更沒有業務類別，只有一條 token 管線與一個測試檔。

### Token 管線

```mermaid
flowchart LR
  A["design/prototype/assets/tokens.css<br/>:root 新增 --text-meta: 13px"] --> B["frontend/build/extract-tokens.ts<br/>只留 :root 與 html[data-theme=dark] 的 -- 宣告"]
  C["design/prototype/assets/data-palette.css"] --> B
  B --> D["virtual:design-tokens.css<br/>（不寫入磁碟，token 在前）"]
  D --> E["frontend/src/styles/theme.css<br/>對照層（本次預期不改）"]
  D --> F["components/ui/*.tsx 與 features/**<br/>text-(length:--text-meta)"]
```

- 來源唯一：`design/prototype/assets/tokens.css` 的 Type Scale 新增一行 `--text-meta: 13px;`，放在 `--text-caption`（14px）與 `--text-label`（12px）之間。只新增變數，不更動既有變數的值，prototype 畫面不變。
- 沿用既有元件：`frontend/build/extract-tokens.ts` 已把 `:root` 的所有 `--*` 宣告送進虛擬模組 `virtual:design-tokens.css`，新變數自動進入前端，**不修改擷取外掛**（搜過：`extract-tokens.ts` 以宣告為單位擷取，沒有以名稱白名單過濾）。
- 取用方式：與既有 `text-(length:--text-caption)` 相同，寫 `text-(length:--text-meta)`；`theme.css` 沒有字級對照（既有元件直接引用 `--text-*`），故預期不改。若實作時發現 Tailwind 需要在 `theme.css` 登記才能產生 utility，才異動並在 tasks 記錄（待決問題 4 的既定條件）。
- 替換處（7 處）：`pagination.tsx`（3）、`empty.tsx`、`sheet.tsx`、`features/admin/audit-log/audit-log-entry-list.tsx`、`features/admin/user-management/user-form-fields.tsx`，`text-[13px]` 改為 `text-(length:--text-meta)`。
- 行高：不新增 `--leading-*`，除非替換後行高與原本不一致（待決問題 7）。

### 測試規則設計：`frontend/src/components/ui/tokens-usage.test.ts`

沿用既有檔案與 `sources`（`import.meta.glob("./*.tsx", ?raw)`；注意此 glob 也含 `*.test.tsx`，只有「holds exactly the nineteen primitives」的斷言會濾掉它們）。px 規則與例外過期檢查**只掃非測試的 `PRIMITIVES` 集合**（由 `sources` 以 `PRIMITIVES` 篩出，不含 test 檔）。規則以兩個純函式組成，不新增檔案：`findPxViolations(sources, exceptions): Array<{file, literal}>` 與 `validateExceptions(sources, exceptions): string[]`（回傳過期、空理由或格式錯誤的訊息）。每個失敗 Scenario 用合成輸入測這兩個函式；只有「通過」的測試以真實的 `sources` 與 `PX_EXCEPTIONS` 執行。

| 項目                                                                    | 設計                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :---------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 偵測樣式                                                                | 掃每個非測試 `PRIMITIVES` 的原始文字，逐個 class token 處理：消耗成對（含巢狀）方括號，取出任意值內容（含型別提示如 `text-[length:13px]`、屬性形式 `[margin:3px]`），先剔除自訂屬性名稱（`--foo-12px` 之類）、`url()` 與引號字串，再不分大小寫比對數值 px（涵蓋 `calc()`、`min()` 內、前導小數點如 `.5px`、正負號）。違規時回報整個「utility＋方括號」token 為 `literal`。抓得到：`text-[13px]`、`h-[22px]`、`ring-[3px]`、`translate-x-[18px]`、`w-[calc(100%-12px)]`、`w-[min(384px,calc(100vw-32px))]`、`mt-[-.5px]`、`text-[length:13PX]`、`[margin:3px]`。抓不到：`tracking-[0.05em]`（非 px）、`w-[50%]`、`p-3.5`、`text-(length:--text-meta)`、`bg-[url(a-12px.png)]`（url 內）、`[&_svg]:size-4`。 |
| 不算寫死                                                                | Tailwind 刻度類別（`p-3.5`、`px-5`、`size-8.5`）、`tracking-[0.05em]`（非 px）、`--space-*`／`--text-*` 引用。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 例外宣告                                                                | 檔內一個具名常數 `PX_EXCEPTIONS: ReadonlyArray<{ file: string; literal: string; reason: string }>`，每筆載明檔案、字面值與一句理由。`file` 格式為檔名（basename，例如 `switch.tsx`，不含 `./`；比對時由 `sources` 的鍵去掉 `./`），**一個「檔＋字面值」一筆**：`switch.tsx` 有 3 筆（`h-[22px]`、`p-[3px]`、`translate-x-[18px]`），`ring-[3px]` 出現在 9 個檔，登記 9 筆，理由相同。過期檢查逐筆套用：該 `file` 須在 `PRIMITIVES` 內且仍含該 `literal`，否則該筆過期。（例如焦點環寬度 `ring-[3px]` 為全站一致的無障礙規格、開關幾何 `h-[22px]`／`p-[3px]` 為元件規格字面值）。未登記的 `[Npx]` 一律失敗，失敗訊息列出檔名與字面值，提示「改用 token，或登記例外並寫理由」。                              |
| 例外不得過期                                                            | 另一個測試要求：每筆例外的 `file` 必須在 `sources` 內，且該檔仍含該 `literal`；理由字串不得為空。刪掉用法卻留下例外會失敗，避免例外清單只增不減。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 自證規則有效                                                            | 以合成輸入呼叫 `findPxViolations`：`text-[13px]`、`h-[22px]`、`w-[min(384px,calc(100vw-32px))]`、`text-[length:13PX]` 各回報 1 筆且 `literal` 為整個 token；`p-3.5`、`text-(length:--text-meta)`、`tracking-[0.05em]`、`bg-[url(a-12px.png)]` 回報 0 筆。                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 範圍                                                                    | 只涵蓋 `components/ui/`（待決問題 3）。`features/` 的 `profile-skeleton.tsx`、`avatar-slot.tsx`、`notification-matrix.tsx` 不納入測試，但其中能對應 token 者在實作時改用 token，確屬例外者以程式註解寫理由。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 預期例外（共 15 筆；以 `tokens-usage.test.ts` 的 `PX_EXCEPTIONS` 為準） | `ring-[3px]` 9 筆（button、content-tabs、dialog、data-table、input、list-toolbar、pagination、sheet、toast 的焦點環）、`switch.tsx` 3 筆（`h-[22px]`、`p-[3px]`、`translate-x-[18px]`）、`data-table.tsx` 表頭 `text-[11px]` 1 筆（無對應 token，維護者只裁定 13px，不擅自新增 11px token）、`toast.tsx` 的 `w-[min(384px,calc(100vw-32px))]` 1 筆、`content-tabs.tsx` 的 `shadow-[inset_0_-2px_0_var(--border)]` 1 筆（分頁列 2px 底線，見 content-tabs.md:11、15，沒有邊框寬度 token）。                                                                                                                                                                                                                 |
| 失敗時的行為                                                            | 純靜態文字檢查，同步、無 I/O 副作用；失敗只代表程式碼違規，與使用者資料或伺服器狀態無關。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## 關鍵情境

本需求沒有 `docs/specs/` 規格書，也沒有 API 請求流程，不畫後端 Sequence Diagram。對應 `openspec/specs/design-token-mapping` 預期新增 requirement 的 Scenario 如下，序列為建置期而非請求期。

### Scenario: 元件寫死 px 字級或尺寸會被測試擋下

```mermaid
sequenceDiagram
  participant Dev as 開發者
  participant Test as tokens-usage.test.ts
  participant Src as components/ui/*.tsx
  Dev->>Src: 新增 text-[13px]
  Dev->>Test: vitest run
  Test->>Src: 以 ?raw 讀原始文字
  Test->>Test: findPxViolations 逐 token 比對，扣除 PX_EXCEPTIONS
  alt 有未登記的 [Npx]
    Test-->>Dev: 失敗，列出檔名與字面值
  else 全部為 token 或已登記例外
    Test-->>Dev: 通過
  end
```

### Scenario: 新增 13px token 後前端自動取得

```mermaid
sequenceDiagram
  participant Dev as 開發者
  participant Tokens as tokens.css
  participant Plugin as extract-tokens.ts
  participant App as 元件（text-(length:--text-meta)）
  Dev->>Tokens: :root 新增 --text-meta: 13px
  Plugin->>Tokens: 讀取並保留 -- 宣告
  Plugin-->>App: virtual:design-tokens.css 含 --text-meta
  App-->>Dev: 渲染為 13px，畫面與原 text-[13px] 相同
```

## 常駐文件異動

本次無常駐文件異動：`docs/diagrams/architecture/backend-modules.mdx` 等後端常駐文件與後端無關。設計系統文件（`design/system/components/*.md`）的同步，`design/system/artifact/token-usage.json` 同步登錄新 token 與替換處；`design/system/artifact/project/tokens.json` 由腳本重新產生、不手改，`design/system/MASTER.md` 不更動（維護者裁定 2026-12-07）屬待決問題 6 的前端／設計文件工作，列在 tasks，不屬架構常駐文件。

## 資料模型異動

本次無資料模型異動（無表、欄位、索引或 Alembic migration；SQLite 與 PostgreSQL 無差異）。

## 給使用者的介面說明

本次無共用元件異動（未新增或修改 `backend/app/core/`）。

## 權限檢查點

不適用：沒有端點、角色或欄位遮蔽。測試集答案隔離：本變更只動字級 token 與樣式類別，不接觸任何回應資料，標記員可達的畫面不會因此多出答案或測試集辨識資訊。

## 技術待決問題

- 無。`system-analysis.md` 待決問題 1 至 8 皆已決；本設計中標示「依實際盤點定稿」的例外清單由實作時以測試輸出為準，若出現無法歸入既有裁定的項目（例如 `text-[11px]` 的處理）才回報給維護者。
