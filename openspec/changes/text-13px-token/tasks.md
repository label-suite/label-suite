# Tasks

前置：在本 worktree 先跑 `pnpm install`（根目錄與 `frontend/` 依各自 lockfile），再開始任何 task。不列本機 `notecraftapp build`。

## 1. 寫死 px 的測試規則（先紅）

- [ ] 1.1 在 `frontend/src/components/ui/tokens-usage.test.ts` 先寫規則：`ARBITRARY_PX` 偵測、`PX_EXCEPTIONS`（file／literal／reason）、未登記即失敗的檢查（訊息含檔名與字面值）、例外過期檢查（file 在 `sources` 內、仍含 literal、reason 非空）；在既有「recognises each forbidden form」追加正例（`text-[13px]`、`h-[22px]`、`p-[3px]`、`ring-[3px]` 匹配）與反例（`p-3.5`、`text-(length:--text-meta)`、`tracking-[0.05em]` 不匹配）；此時 `PX_EXCEPTIONS` 為空，執行 `pnpm --dir frontend test -- tokens-usage` 確認因 `text-[13px]` 等未登記值而失敗（紅），並記下輸出。[@frontend-developer]

## 2. 新增 `--text-meta` 並替換 7 處 13px

- [ ] 2.1 在 `design/prototype/assets/tokens.css` Type Scale 的 `--text-caption` 與 `--text-label` 之間新增 `--text-meta: 13px;` 與一行註解，不更動既有值、不改 prototype 畫面；確認前端經 `frontend/build/extract-tokens.ts` 取得（不改擷取外掛）。[@frontend-developer]
- [ ] 2.2 將 `text-[13px]` 改為 `text-(length:--text-meta)`：`frontend/src/components/ui/pagination.tsx`（3 處）、`frontend/src/components/ui/empty.tsx`、`frontend/src/components/ui/sheet.tsx`、`frontend/src/features/admin/audit-log/audit-log-entry-list.tsx`、`frontend/src/features/admin/user-management/user-form-fields.tsx`；若 Tailwind 必須在 `frontend/src/styles/theme.css` 登記才異動並記錄原因，行高不一致才加 `--leading-*`。補或沿用各檔既有測試（`pagination.test.tsx`、`empty.test.tsx`、`sheet.test.tsx` 等同層測試）斷言字級類別為 `text-(length:--text-meta)`；`tokens-usage` 測試的 13px 失敗消失。[@frontend-developer]

## 3. 例外清單與 features 註解

- [ ] 3.1 依 1.1 紅燈輸出定稿 `PX_EXCEPTIONS`（預期 `data-table.tsx` 的 `text-[11px]`、`switch.tsx` 的 `h-[22px]`／`p-[3px]`／`translate-x-[18px]`、各元件 `ring-[3px]` 單一例外），每筆寫一句理由（對應 `ui-design.md` §B 表）；出現無法歸入既有裁定的項目（例如需新增 token）則停下回報，不自行決定。`tokens-usage.test.ts` 全數轉綠。[@frontend-developer]
- [ ] 3.2 在 `frontend/src/features/account-profile/profile-skeleton.tsx`、`avatar-slot.tsx`、`notification-preferences/notification-matrix.tsx` 的 `h-[42px]`、`w-[90px]`、`size-[72px]`、`outline-offset-[3px]` 處以程式註解寫明例外理由；不改值、不納入測試。[@frontend-developer]

## 4. 設計文件同步

- [ ] 4.1 `design/system/artifact/token-usage.json` 登錄 `text-meta` 用途並補字級刻度列舉，執行 `node scripts/build-design-artifact-tokens.mjs` 重產（值由 `tokens.css` 來，不手寫，不改 `design/system/artifact/project/`）。[@frontend-developer]
- [ ] 4.2 更新 `design/system/components/{empty-state,breadcrumb,data-table,skeleton,theme-toggle,pagination,toggle-switch}.md`：13px 改為「前端取 `--text-meta`；prototype 該處仍是字面值」，11px、22px、42px 維持字面值並註明前端為登錄例外；`design/system/design-gaps.md` G-65、G-66 尾端加一句 `--text-meta` 的說明，原裁定不變。[@frontend-developer]

## 5. MASTER.md（待 #970 合併）

- [ ] 5.1 確認 #970 已合併，執行 `git fetch origin && git merge origin/main`（解衝突時保留 #970 內容），在 `design/system/MASTER.md` 字級刻度只補 `--text-meta` 13px 一項，不動 #970 的其他內容。[@frontend-developer]

## 6. 驗證

- [ ] 6.1 前端：`pnpm --dir frontend lint`、`pnpm --dir frontend typecheck`、`pnpm --dir frontend test`、`pnpm --dir frontend build` 全數通過；`node scripts/check-component-reuse.mjs` 通過。[@frontend-developer]
- [ ] 6.2 像素驗證：在 `/dev/gallery`（pagination、sheet、data-table、switch、empty 區段）與使用者管理表單、稽核紀錄項，對 7 處 13px 元素讀 `getComputedStyle(el).fontSize` 皆為 `13px` 且 `line-height` 與 main 一致；表頭 `11px`、switch 軌道高 `22px`／內距 `3px`、骨架 `42px`／`90px`／`72px`、頭像 `72px` 未變；於視窗 1470 與 390、淺色與深色各截圖，與 main 同條件截圖逐像素比對，有差異即失敗，結果記入 `acceptance.md` 所需的證據。[@frontend-developer]
