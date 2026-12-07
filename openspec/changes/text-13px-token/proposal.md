# Proposal

## Why

字級刻度（`design/prototype/assets/tokens.css` Type Scale）只有 48／36／24／18／16／14／12，缺 13px，前端因此在 7 處反覆寫死 `text-[13px]`；而 `tokens-usage.test.ts` 只擋顏色，不擋 px 字級與尺寸，寫死值沒有任何防線。本單（issue #968）補上 13px 的語意 token，並讓測試擋下 `components/ui/` 再新增寫死 px，且畫面維持逐像素不變。

## What Changes

- 在 `design/prototype/assets/tokens.css` 的 Type Scale 新增 `--text-meta: 13px;`（放在 `--text-caption` 與 `--text-label` 之間）。只新增變數、不更動既有值，prototype 畫面不變；前端經既有的 token 擷取外掛自動取得，不改擷取外掛，`theme.css` 預期不改（僅在實作時發現 Tailwind 需登記才異動）。
- 前端 7 處寫死的 `text-[13px]` 改為 `text-(length:--text-meta)`：`components/ui/pagination.tsx`（3 處）、`empty.tsx`、`sheet.tsx`，以及 `features/admin/audit-log/audit-log-entry-list.tsx`、`features/admin/user-management/user-form-fields.tsx`。
- `frontend/src/components/ui/tokens-usage.test.ts` 新增規則：禁止 `components/ui/*.tsx` 出現 `[Npx]` 任意值；無對應 token 者登記於 `PX_EXCEPTIONS`（檔案、字面值、理由），例外不得過期。預期例外：`data-table.tsx` 的 `text-[11px]`、`switch.tsx` 的 `h-[22px]`／`p-[3px]`／`translate-x-[18px]`、各元件的 `ring-[3px]`。
- `features/` 內其餘寫死 px（`profile-skeleton.tsx`、`avatar-slot.tsx`、`notification-matrix.tsx`）不納入測試，確屬例外者以程式註解寫明理由。
- 同步設計文件：`design/system/artifact/token-usage.json`（以 `scripts/build-design-artifact-tokens.mjs` 重產）、`design/system/MASTER.md` 字級刻度、`design/system/components/*.md` 的 13px／11px／22px／42px 敘述、`design/system/design-gaps.md` G-65／G-66 尾端附註（原裁定不變）。
- 不改 prototype 任何畫面、不改 `docs/specs/` 與 PRD、不新增 `--leading-*`、不新增 11px token、不把焦點環寬度 token 化。無 **BREAKING** 變更。
- 無 API、資料模型與 migration 變更（api-contract、system-design 皆為「本次無」；ui-design 為「本次無 UI 變更」）。

## Capabilities

### New Capabilities

（無。本變更是既有 token 對照規範的延伸，不新增獨立 capability。）

### Modified Capabilities

- `design-token-mapping`：現有 requirement 只規範色值；新增要求 `components/ui/` 不得寫死 px 字級與尺寸（以 token 取用，無對應 token 者須登記含理由的例外，且例外不得過期），並載明字級刻度含 13px 的 `--text-meta`。與既有 requirement 不矛盾。`component-gallery` 不受影響（Token 對照只含色彩）。

## Impact

- **前端程式**：`frontend/src/components/ui/{pagination,empty,sheet}.tsx`、`frontend/src/features/admin/audit-log/audit-log-entry-list.tsx`、`frontend/src/features/admin/user-management/user-form-fields.tsx`；例外註解涉及 `data-table.tsx`、`switch.tsx`、`features/account-profile/{profile-skeleton,avatar-slot}.tsx`、`notification-preferences/notification-matrix.tsx`。
- **前端測試**：`frontend/src/components/ui/tokens-usage.test.ts`。
- **設計檔**：`design/prototype/assets/tokens.css`（已獲維護者核准，限不改變畫面）、`design/system/artifact/token-usage.json`、`design/system/MASTER.md`、`design/system/components/*.md`、`design/system/design-gaps.md`。
- **與 #970 的衝突管理**：`design/system/MASTER.md` 同時被 #970（PR 待合併）編輯。本 change 須在 #970 合併後 merge origin/main，並且在 MASTER.md 只加入字級刻度的 `--text-meta` 一項，不動 #970 的內容。
- **不受影響**：後端、API、`openapi.json`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、資料表；測試集答案隔離不涉及（不接觸回應資料）。
- **需求來源**：
  - GitHub issue #968 及維護者 2026-12-07 裁定（留言 `issuecomment-7478822595`，含「design/ 核准」與「規劃中的決定」Q1–Q8）。
  - 無對應 `docs/specs/NN-NN` 規格（`docs/specs/00-prd.mdx` 範圍外，屬跨模組設計 token 基礎建設，依 spec-migration D4 改追溯至 ADR 與規則）：ADR-005 D3、D4，frontend-agent-rules F6。
  - system-analysis 待決問題 1–8（皆已決）；`design/system/design-gaps.md` G-65、G-66（原裁定維持）。
  - 既有 `openspec/specs/design-token-mapping` §元件只用語意變數且對照層不寫色值。
