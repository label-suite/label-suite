# Design

## Context

字級刻度缺 13px，前端有 7 處寫死 `text-[13px]`；`tokens-usage.test.ts` 只擋色值。token 單一來源是 `design/prototype/assets/tokens.css`，經 `frontend/build/extract-tokens.ts` 進入虛擬模組，元件以 `text-(length:--text-*)` 取用。動機見 proposal，管線與測試設計見 `system-design.md`（Token 管線、測試規則設計），逐處盤點與驗證做法見 `ui-design.md`，不在此重寫。本變更無 API、資料模型與 UI 變更（`api-contract.md`、`ui-design.md`）。

## Goals / Non-Goals

**Goals:**

- 新增 `--text-meta`（13px），7 處寫死 13px 改取 token，畫面逐像素不變。
- 測試擋下 `components/ui/` 的 `[Npx]`，例外須登記且不得過期。
- 設計文件與 `token-usage.json` 同步。

**Non-Goals:**

- 不改 prototype 畫面與 prototype 內的 13px；不改 `docs/specs/`、PRD。
- 不新增 11px 或焦點環寬度 token；不處理 Tailwind 刻度衍生值；不改 `features/`、`app-shell/` 內的 `ring-[3px]`。

## Decisions

決議編號 T1–T5 出自 `clarification.md`，其餘技術選擇對應 `system-design.md`。

1. **新增 `--text-meta` 而非把 13px 併入既有 token（T1）。** 併入 12px 或 14px 會改變畫面。#719、#720 已降為 `--text-label` 的位置維持不變，`--text-meta` 只用於原本寫死 13px 的位置。替代：全站統一成 14px，需改 prototype，已被裁定排除。（system-analysis 待決 1、2；system-design §Token 管線）
2. **測試只管 `components/ui/`，`features/` 的 13px 仍全改用 token（T2）。** `features/` 的骨架與頭像尺寸貼合內容，不適合以全域規則約束。（system-design §測試規則設計「範圍」）
3. **「寫死」定義為 `[Npx]` 任意值，無對應 token 者登記例外（T3）。** 偵測樣式 `/\[-?\d+(?:\.\d+)?px\]/g`。不就近取值，因為會改變畫面。焦點環 `ring-[3px]` 以單一例外值登記，不逐處改寫。替代：把 ring 寬度與開關幾何 token 化，需維護者另行裁定，不做。
4. **`PX_EXCEPTIONS` 結構。** 檔內具名常數，型別 `ReadonlyArray<{ file: string; literal: string; reason: string }>`。通過條件：掃到的 `[Npx]` 扣除例外後為空。過期檢查為獨立測試：每筆 `file` 須在 `sources` 內、該檔仍含 `literal`、`reason` 非空白。預期例外 `text-[11px]`、`h-[22px]`、`p-[3px]`、`translate-x-[18px]`、`ring-[3px]`；定稿以實作時的測試輸出為準，出現無法歸入既有裁定的項目才回報維護者。
5. **沿用既有檔案與取用寫法（T4）。** 在 `tokens-usage.test.ts` 的同一個 `describe` 追加，不新增檔案；沿用 `text-(length:--text-*)`，`theme.css` 只在 Tailwind 必須登記時才改，`--leading-*` 只在替換後行高不一致時才加。兩種字級寫法都只產生 `font-size`，預期都不需要。
6. **規格追溯（T5）。** delta 無 `docs/specs/` 規格可追溯（跨模組基礎建設），依 spec-migration D4 引用 #968 與維護者裁定、ADR-005 D3／D4、frontend-agent-rules F6。以 ADDED 新增兩條 Requirement，不修改既有四條（既有只談色值，與新要求不矛盾），故不使用 MODIFIED。
7. **設計文件同步在本 change 內完成。** `token-usage.json` 由 `scripts/build-design-artifact-tokens.mjs` 重產，值取自 `tokens.css`，不手寫；不改 `design/system/artifact/project/` 打包檔。`design/system/MASTER.md` 與 #970 同檔，等 #970 合併後 merge origin/main，只補字級刻度 `--text-meta` 一項（`clarification.md` 跨功能影響）。

## Risks / Trade-offs

- **畫面回歸**：替換若多帶或漏掉行高會改變畫面。緩解：兩種寫法都只產生 `font-size`；以 computed font-size 與 dev-gallery 截圖（1470、390，淺深色）對 main 逐像素比對，有差異即失敗，不得以調整其他值抵銷。
- **MASTER.md 合併衝突**：與 #970 同檔。緩解：待 #970 合併後再 merge origin/main，只加一項。
- **例外清單只增不減**：以過期檢查約束；理由靠審查把關，測試只檢查非空。
- **規則範圍不一致**：`features/` 與 `app-shell/` 仍有寫死 px，不受測試約束。已知取捨，不在本單處理。
- **遷移與回滾**：無 migration、無資料變更。回滾即還原本 PR；新增 token 為純新增變數，還原不影響其他取用者。
