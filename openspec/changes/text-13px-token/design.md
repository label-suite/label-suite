# Design

## Context

字級刻度缺 13px，前端有 7 處寫死 `text-[13px]`；`tokens-usage.test.ts` 只擋色值。token 單一來源是 `design/prototype/assets/tokens.css`，經 `frontend/build/extract-tokens.ts` 進入虛擬模組，元件以 `text-(length:--text-*)` 取用。動機見 proposal，管線與測試設計見 `system-design.md`（Token 管線、測試規則設計），逐處盤點與驗證做法見 `ui-design.md`，不在此重寫。本變更無 API、資料模型與 UI 變更（`api-contract.md`、`ui-design.md`）。

## Goals / Non-Goals

**Goals:**

- 新增 `--text-meta`（13px），7 處寫死 13px 改取 token，畫面逐像素不變。
- 測試擋下 `components/ui/` 的 `[Npx]`，例外須登記且不得過期。
- 設計文件、`token-usage.json` 與其產出 `design/system/artifact/project/tokens.json` 同步。

**Non-Goals:**

- 不改 prototype 畫面與 prototype 內的 13px；不改 `docs/specs/`、PRD。
- 不新增 11px 或焦點環寬度 token；不處理 Tailwind 刻度衍生值；不改 `features/`、`app-shell/` 內的 `ring-[3px]`。

## Decisions

決議編號 T1–T5 出自 `clarification.md`，其餘技術選擇對應 `system-design.md`。

1. **新增 `--text-meta` 而非把 13px 併入既有 token（T1）。** 併入 12px 或 14px 會改變畫面。#719、#720 已降為 `--text-label` 的位置維持不變，`--text-meta` 只用於原本寫死 13px 的位置。替代：全站統一成 14px，需改 prototype，已被裁定排除。（system-analysis 待決 1、2；system-design §Token 管線）
2. **測試只管 `components/ui/` 的非測試元件檔，`features/` 的 13px 仍全改用 token（T2）。** 既有 glob 會連 `*.test.tsx` 一起讀入（其中 `list-toolbar`、`content-tabs`、`pagination` 的測試含 `ring-[3px]`），故 px 規則與例外過期檢查只掃既有 `PRIMITIVES` 集合（排除 `.test.tsx` 的檔案），測試檔不計入。 `features/` 的骨架與頭像尺寸貼合內容，不適合以全域規則約束。（system-design §測試規則設計「範圍」）
3. **「寫死」定義為 `[Npx]` 任意值，無對應 token 者登記例外（T3）。** 偵測方式：逐一掃描每個 class token，消耗成對的方括號（含巢狀），在括號內容中去除自訂屬性名稱、`url()` 與引號字串後，不分大小寫比對數字加 `px`（因此 `calc()` 內的 px 與大寫單位也算）。不就近取值，因為會改變畫面。焦點環 `ring-[3px]` 依檔各登記一筆（見第 5 項）。替代：把 ring 寬度與開關幾何 token 化，需維護者另行裁定，不做。
4. **`PX_EXCEPTIONS` 結構與純函式。** 檔內具名常數，型別 `ReadonlyArray<{ file: string; literal: string; reason: string }>`；`file` 是元件檔的 basename（例如 `data-table.tsx`，即 `sources` 鍵去掉 `./`）。規則寫成兩個匯出於測試檔內的純函式：`findPxViolations(sources, exceptions)` 回傳未登記的 `{file, literal}`，`validateExceptions(sources, exceptions)` 回傳過期、理由為空、檔案不在非測試元件檔範圍的問題清單；兩者以合成輸入逐 Scenario 測試，只有「通過」那一條對真實清單與真實 `sources` 執行。（取代原先「不新增 helper」。）
5. **`ring-[3px]` 登記 9 筆，不另設多檔格式。** 實際含 `ring-[3px]` 的非測試檔為 `button`、`content-tabs`、`data-table`、`dialog`、`input`、`list-toolbar`、`pagination`、`sheet`、`toast` 共 9 個，各一筆、理由相同（無 ring 寬度 token，3px 是全站共用焦點環）。過期檢查因此逐檔成立：某檔移除 `ring-[3px]` 後該筆即失敗，需同步刪除。替代：多檔形式（`files: string[]`）較短，但過期檢查要定義「部分檔案過期」，不採用。偵測方式為先擷取每個任意值方括號片段，再不分大小寫比對其中的 px 值，因此 `calc()` 內的 px 與大寫單位（`PX`）也會被抓到。最終清單共 15 筆：`ring-[3px]` 9 筆、`data-table.tsx` 的 `text-[11px]`、`switch.tsx` 的 `h-[22px]`、`p-[3px]`、`translate-x-[18px]`，以及 `toast.tsx` 的 `w-[min(384px,calc(100vw-32px))]`（toast.md 的容器寬度字面值，無等於 384px 的 token，依 T3 登記），以及 `content-tabs.tsx` 的 `shadow-[inset_0_-2px_0_var(--border)]`（content-tabs.md 的 2px 頁籤底線，無 border 寬度 token）。清單的權威來源是 `frontend/src/components/ui/tokens-usage.test.ts` 的 `PX_EXCEPTIONS`，此處列舉僅供參考。
6. **沿用既有檔案與取用寫法（T4）。** 在 `tokens-usage.test.ts` 追加，不新增檔案；沿用 `text-(length:--text-*)`，`theme.css` 只在 Tailwind 必須登記時才改，`--leading-*` 只在替換後行高不一致時才加。兩種字級寫法都只產生 `font-size`，預期都不需要。
7. **規格追溯（T5）。** delta 無 `docs/specs/` 規格可追溯（跨模組基礎建設），依 spec-migration D4 引用 #968 與維護者裁定、ADR-005 D3／D4、frontend-agent-rules F6。以 ADDED 新增兩條 Requirement，不修改既有四條（既有只談色值，與新要求不矛盾），故不使用 MODIFIED。
8. **設計文件同步在本 change 內完成。** `design/system/artifact/token-usage.json` 先補 `text-meta` 的用途說明（腳本對沒有用途說明的新 token 會中止），再由 `scripts/build-design-artifact-tokens.mjs` 重產 `design/system/artifact/project/tokens.json`（維護者 2026-12-07 核准，值取自 `tokens.css`，不手寫）；`project/` 下只有這一個檔可變，其餘打包檔不動。元件規格只改實際寫了 13px／11px／42px 敘述的檔案（`empty-state.md`、`breadcrumb.md`、`data-table.md`、`skeleton.md`、`theme-toggle.md`），沒寫的不加行。**`design/system/MASTER.md` 不改**（維護者 2026-12-07 裁定）。
9. **`--text-meta` 的測試。** 新 token 由 `frontend/build/extract-tokens.test.ts` 對真實 `tokens.css` 斷言（`:root` 含 `--text-meta: 13px`，`--text-caption` 仍 14px、`--text-label` 仍 12px），先紅後綠。

## Risks / Trade-offs

- **畫面回歸**：替換若多帶或漏掉行高會改變畫面。緩解：兩種寫法都只產生 `font-size`；以 computed font-size 與 dev-gallery 截圖（1470、390，淺深色）對 main 逐像素比對，有差異即失敗，不得以調整其他值抵銷。
- **例外清單只增不減**：以過期檢查約束；理由靠審查把關，測試只檢查非空。
- **規則範圍不一致**：`features/` 與 `app-shell/` 仍有寫死 px，不受測試約束。已知取捨，不在本單處理。
- **遷移與回滾**：無 migration、無資料變更。回滾即還原本 PR；新增 token 為純新增變數，還原不影響其他取用者。
