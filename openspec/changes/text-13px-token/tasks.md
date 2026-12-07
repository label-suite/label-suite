# Tasks

前置：在本 worktree 先跑 `pnpm install`，再開始任何 task。不列本機 `notecraftapp build`。

## 1. 測試先紅：寫死 px 規則與 `--text-meta`

- [x] 1.1 在 `frontend/src/components/ui/tokens-usage.test.ts` 先寫規則與測試，`PX_EXCEPTIONS` 此時為空。範圍只掃既有 `PRIMITIVES`（排除 `.test.tsx`）的非測試元件檔。以純函式 `findPxViolations(sources, exceptions)` 與 `validateExceptions(sources, exceptions)` 實作（匯出於同檔，取代「不新增 helper」）；`PX_EXCEPTIONS` 為 `{ file, literal, reason }` 陣列，`file` 為 basename（如 `data-table.tsx`）。每個 spec Scenario 一個具名測試，皆以合成輸入餵純函式：
  - 「新增寫死的 px 字級會被擋下」：合成 `text-[13px]` 未登記，斷言結果含檔名與 `text-[13px]`。
  - 「規則自證」：`text-[13px]`、`h-[22px]`、`p-[3px]`、`ring-[3px]` 匹配；`p-3.5`、`text-(length:--text-meta)`、`tracking-[0.05em]` 不匹配。
  - 「已登記的例外通過」：合成登記完整時無違規；另有一條對真實清單與真實 `sources` 執行的「通過」測試（只有這條用真實資料）。
  - 「過期的例外會失敗」：登記的檔不含該字面值，斷言訊息含「過期」及該筆。
  - 「例外理由為空會失敗」：斷言訊息指出理由為空。
  - 「例外登記的檔案不在檢查範圍會失敗」：登記測試檔名或不存在的檔名，斷言訊息指出檔案不在範圍。
  - 「測試檔內的寫死 px 不算違規」（負向）：合成的 `*.test.tsx` 來源含 `ring-[3px]`，不列為違規也不計入過期檢查。

  執行 `pnpm --dir frontend test -- tokens-usage`，確認真實「通過」測試因未登記的 `text-[13px]` 等而失敗（紅），記下輸出。[@frontend-developer]

- [x] 1.2 在 `frontend/build/extract-tokens.test.ts`（`describe("extractCustomProperties")` 內、約 :81 的真實 `tokens.css` 測試旁）新增測試：對真實 `tokens.css` 取出的結果，`:root` 區塊含 `--text-meta: 13px`，`--text-caption` 仍為 `14px`、`--text-label` 仍為 `12px`；先執行確認紅（`--text-meta` 尚未存在）。[@frontend-developer]

## 2. 新增 `--text-meta` 並替換 7 處 13px

- [x] 2.1 在 `design/prototype/assets/tokens.css` Type Scale 的 `--text-caption` 與 `--text-label` 之間新增 `--text-meta: 13px;` 與一行註解，不更動既有值、不改 prototype 畫面；不改 `frontend/build/extract-tokens.ts`。1.2 的測試轉綠。[@frontend-developer]
- [x] 2.2 將 `text-[13px]` 改為 `text-(length:--text-meta)`，各處附斷言（類別為 `text-(length:--text-meta)`、不再有 `text-[13px]`）：
  - `frontend/src/components/ui/pagination.tsx`（3 處）：`pagination.test.tsx`
  - `frontend/src/components/ui/empty.tsx`：`empty.test.tsx`
  - `frontend/src/components/ui/sheet.tsx`：`sheet.test.tsx`
  - `frontend/src/features/admin/audit-log/audit-log-entry-list.tsx`：在最近的 `audit-log-sheet.test.tsx` 加斷言
  - `frontend/src/features/admin/user-management/user-form-fields.tsx`：在最近的 `user-list.test.tsx` 加斷言（若該檔無法渲染欄位 Label，改在同目錄新增小測試）

  若 Tailwind 必須在 `frontend/src/styles/theme.css` 登記才異動並記錄原因；行高不一致才加 `--leading-*`。[@frontend-developer]

## 3. 例外清單與 features 註解

- [x] 3.1 依 1.1 紅燈輸出定稿 `PX_EXCEPTIONS`，每筆一句理由（對應 `ui-design.md` §B 表）：`data-table.tsx` 的 `text-[11px]`；`switch.tsx` 的 `h-[22px]`、`p-[3px]`、`translate-x-[18px]`；`ring-[3px]` 為 `button.tsx`、`content-tabs.tsx`、`data-table.tsx`、`dialog.tsx`、`input.tsx`、`list-toolbar.tsx`、`pagination.tsx`、`sheet.tsx`、`toast.tsx` 共 9 筆（一檔一筆，過期檢查逐檔成立）；另加 `toast.tsx` 的 `w-[min(384px,calc(100vw-32px))]`（toast.md 容器寬度字面值，無 384px 的 token，依 T3 登記）與 `content-tabs.tsx` 的 `shadow-[inset_0_-2px_0_var(--border)]`（2px 頁籤底線，無 border 寬度 token），最終共 15 筆；權威清單是 `PX_EXCEPTIONS`（`frontend/src/components/ui/tokens-usage.test.ts`），此處列舉僅供參考。偵測為先擷取每個任意值方括號片段，再不分大小寫比對 px 值（涵蓋 `calc()` 內的 px 與大寫單位）。出現無法歸入既有裁定的項目（例如需新增 token）則停下回報。`tokens-usage.test.ts` 全數轉綠。[@frontend-developer]
- [x] 3.2 在 `frontend/src/features/account-profile/profile-skeleton.tsx`、`avatar-slot.tsx`、`notification-preferences/notification-matrix.tsx` 的 `h-[42px]`、`w-[90px]`、`size-[72px]`、`outline-offset-[3px]` 處以程式註解寫明例外理由；不改值、不納入測試。[@frontend-developer]

## 4. 設計文件同步

- [x] 4.1 先在 `design/system/artifact/token-usage.json` 的 `tokens` 加 `"text-meta"` 用途說明（腳本對沒有用途說明的新 token 會中止），再執行 `node scripts/build-design-artifact-tokens.mjs` 重產 `design/system/artifact/project/tokens.json`（維護者核准，值由 `tokens.css` 來；`project/` 下只有此檔可變，其餘打包檔不動）。[@frontend-developer]
- [x] 4.2 只更新實際寫了該敘述的檔案：`design/system/components/{empty-state,breadcrumb,theme-toggle}.md`（13px 改為「前端取 `--text-meta`；prototype 該處仍是字面值」）、`data-table.md`（11px）、`skeleton.md`（42px）維持字面值並註明前端為登錄例外；未提 13px／11px／22px 的檔（如 `pagination.md`、`toggle-switch.md`）不加行。~~`design/system/design-gaps.md` G-66 尾端加一句 `--text-meta`（13px）的說明~~（依 PR #974 審查撤除：`design-gaps.md` 不在維護者核准範圍，維持與 main 一致）。`design/system/MASTER.md` 不改。[@frontend-developer]

## 5. 驗證

- [x] 5.1 前端：`pnpm --dir frontend lint`、`pnpm --dir frontend typecheck`、`pnpm --dir frontend test`、`pnpm --dir frontend build` 全數通過；`node scripts/check-component-reuse.mjs` 通過；`node scripts/build-design-artifact-tokens.mjs --check` 通過。[@frontend-developer]
- [x] 5.2 主要證據：用 Playwright（`e2e/`，沿用 `e2e/playwright.config.ts` 的 webServer；使用者表單與稽核紀錄以 `e2e/admin/user-management.spec.ts` 同款管理員 seeder 帳號登入）對 `/dev/gallery` 的 pagination、sheet、empty 區段，及使用者管理表單 Label、稽核紀錄項，讀 `getComputedStyle(el).fontSize`，7 處皆為 `13px`、`line-height` 與 main 一致；`grep -c 'text-\[13px\]'` 對 `frontend/src` 非測試檔的結果為 0；表頭 `11px`、switch 軌道高 `22px`／內距 `3px`、骨架 `42px`／`90px`／`72px`、頭像 `72px` 未變。[@frontend-developer]
- [x] 5.3 「已降為 12px 的位置不改用新 token」：`grep -rn 'text-(length:--text-meta)' frontend/src/components/app-shell frontend/src/features/auth` 無結果，且側欄（`nav-item-style.ts`）與登入頁（`features/auth/field-error.tsx`）仍為 `text-(length:--text-label)`；記錄輸出。[@frontend-developer]
- [x] 5.4 輔助證據（非主要）：以同一 Playwright 在視窗 1470 與 390、淺色與深色截 `/dev/gallery` 相關區段；main 由主 repo 目錄（`/Users/mandy610425/project/label-suite-oss`）以同一 webServer 設定另埠啟動，本分支由本 worktree 啟動，兩者同視窗同主題比對，有差異須說明，結果記入 `acceptance.md` 所需證據。[@frontend-developer]
