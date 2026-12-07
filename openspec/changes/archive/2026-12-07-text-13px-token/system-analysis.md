# System Analysis

## 需求依據

| 來源                                       | 章節／編號                                                                 | 摘要（一句）                                                                                                                                         |
| :----------------------------------------- | :------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub issue #968                          | 問題描述、待辦五項                                                         | 字級刻度缺 13px，前端反覆寫死；`tokens-usage.test.ts` 只擋顏色，不擋 px 字級與尺寸。                                                                 |
| GitHub issue #968 維護者裁定（2026-12-07） | 留言 `issuecomment-7478822595`                                             | 新增一個 13px 字級 token（名稱依既有命名提議），畫面不變、prototype 不用改；前端寫死的 13px 改用新 token。                                           |
| GitHub issue #968 維護者裁定（2026-12-07） | 同上，「design/ 核准」                                                     | 本單可改 `design/prototype/assets/tokens.css`，限不改變畫面的改動；會改變畫面的部分仍先畫差異 artifact。                                             |
| `design/prototype/assets/tokens.css`       | Type Scale（第 108–115 行）                                                | 字級刻度只有 48／36／24／18／16／14／12（`--text-display`、`-h1`、`-h2`、`-h3`、`-body`、`-caption`、`-label`）；間距只有 4／8／16／24／32／48／64。 |
| `docs/specs/00-prd.mdx`                    | 範圍與模組劃分                                                             | 本需求是跨模組的設計 token 與共用元件基礎建設，不屬 PRD 任何業務模組，也沒有對應的 `docs/specs/NN-NN` 規格。                                         |
| `docs/specs/`                              | 全站搜尋                                                                   | 沒有規格規範字級刻度；`docs/specs/` 的「不得由 change 更動需求」不受影響（本單不改規格）。                                                           |
| `design/system/design-gaps.md`             | G-65（登入頁）、G-66（側欄）                                               | 13px 在 prototype 沒有 token；#719 與 #720 先前裁定「就近套用既有 token、不新增 token」，側欄 13px 取 `--text-label`（12px）。                       |
| `design/system/components/*.md`            | skeleton、toggle-switch、data-table、empty-state、breadcrumb、theme-toggle | 這些元件規格把 13px、11px、42px、90px、72px、22px 記為「字面值」。skeleton 明寫尺寸「本來就不該 token 化」。                                         |
| `openspec/specs/design-token-mapping`      | §元件只用語意變數且對照層不寫色值                                          | `components/ui/` 只用語意變數；對照層不得含色值、不得改 token 檔變數的值。只規範色值，沒有規範字級與尺寸。                                           |
| `openspec/specs/component-gallery`         | §Token 對照與對照層樣式檔一致                                              | Token 對照區塊只顯示四組色彩對照，不涉字級。                                                                                                         |
| ADR-005 D3、D4；frontend-agent-rules F6    | 既有 spec 所引來源                                                         | 元件不寫死色值、對照層是唯一對應點。                                                                                                                 |

## 範圍

- 這次包含：
  - 在字級刻度新增一個 13px 的 token（`design/prototype/assets/tokens.css` 的 Type Scale），並讓前端能以該 token 取用；`theme.css` 僅在必要時異動（待決問題 4 已決）。
  - 把前端現有 7 處寫死的 `text-[13px]` 改用新 token（`components/ui/pagination.tsx` 三處、`empty.tsx`、`sheet.tsx`，以及 `features/admin/audit-log/audit-log-entry-list.tsx`、`features/admin/user-management/user-form-fields.tsx`）。
  - 逐一處理其餘寫死的 px：`text-[11px]`（`data-table.tsx` 表頭）、`w-[90px]`（`profile-skeleton.tsx`、`notification-matrix.tsx`）、`h-[42px]`（`profile-skeleton.tsx`）、`size-[72px]`（`profile-skeleton.tsx`、`avatar-slot.tsx`）、`h-[22px]`、`p-[3px]`（`switch.tsx`）、`outline-offset-[3px]`（`avatar-slot.tsx`）、`ring-[3px]`（`pagination.tsx`、`button.tsx` 等焦點環）：能對應 token 的改用 token，確實需要例外的註明理由。
  - `tokens-usage.test.ts` 新增規則：禁止 `components/ui/` 寫死 px 的字級與尺寸。
  - 新 token 在 prototype 的增列只限不改變畫面的改動（新增變數；不更動既有變數的值）。
- 這次不包含：
  - 不改 prototype 任何畫面，不把 prototype 內寫死的 13px 改成引用新 token（需另行核准）。
  - 不改 `docs/specs/` 與 `docs/specs/00-prd.mdx`。
  - 不改任何畫面呈現：側欄、登入頁等先前依裁定落在其他字級的位置，維持不變（待決問題 2 已決）。
  - （更正）`design/system/` 中「13px 沒有 token」的元件規格與 `design/system/artifact/token-usage.json` 在本 change 內同步（待決問題 6 已決）；`design-gaps.md` 的 G-65、G-66 維持原裁定。
  - 不處理 Tailwind 刻度衍生值（如 `p-3.5`、`px-5`、`h-7.5`、`h-11`、`size-8`）：它們不是寫死的方括號 px，見待決問題 5。

## 涉及的角色

本變更沒有業務角色的行為差異，也沒有權限差異。受益者是開發者與審查者（共用元件只用刻度上的值，由測試擋下）。使用者看到的畫面依裁定不變。不適用角色 × 動作矩陣。

## 業務流程

不適用：本需求沒有 `docs/specs/` 規格書，也沒有使用者可見的業務流程；它是設計 token 與共用元件的基礎建設，不涉及跨規格、跨模組的交接。受影響的元件被各模組的規格頁共用，畫面依裁定不變，故不畫串接圖。

## 跨模組依賴

- **需要先存在**
  - `design/prototype/assets/tokens.css`：字級刻度的唯一來源；前端建置的 token 擷取外掛會讀它的 `:root` 變數並以虛擬模組提供，新增變數會自動進入前端，不需另一份對照。
  - 前端對照層 `frontend/src/styles/theme.css`：現有元件以 `text-(length:--text-caption)` 這類直接引用 `--text-*` 變數的寫法取用字級，新 token 沿用同一寫法（待決問題 4 已決）。
  - 既有的 `tokens-usage.test.ts`（位於 `frontend/src/components/ui/`）：目前只涵蓋 `components/ui/*.tsx` 的十九個原語，檢查 `--color-*`、`--data-*`、色值、Tailwind 色盤。
- **會被後續功能依賴**：所有使用 13px 的共用元件與 feature 畫面；之後新元件需要小字級時會用這個新 token；新增的 px 規則會約束之後所有 `components/ui/` 的變更。
- **共用資料／檔案**
  - `design/system/artifact/token-usage.json`：記錄各元件用到的 token；新 token 與替換後的使用處在本 change 內同步登錄（待決問題 6 已決）。
  - `design/system/design-gaps.md`（G-65、G-66）與 `design/system/components/{theme-toggle,empty-state,breadcrumb,skeleton,data-table}.md`：都寫「13px（或 11px、42px 等）沒有 token」，與新 token 並存後敘述會過時；其中 `design-gaps.md` 不在本 change 編修範圍（已還原），G-65、G-66 維持原文。
- **與既有 capability 的關係**
  - `design-token-mapping`：現有 requirement 只談色值，本變更預期新增字級與尺寸的要求（對 `components/ui/` 禁止寫死 px 字級與尺寸，並載明例外的登錄方式），屬於 spec delta 的候選；與既有 requirement 不矛盾。
  - `component-gallery`：不受影響（Token 對照只含四組色彩對照）。
  - `openspec/changes/` 內目前只有本 change 與 `pytest-xdist`（後端測試），沒有重疊或衝突。

## 需求矛盾

| #   | 矛盾                                                                                                                                                                                                                                                                                              | 來源                                                              |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------- |
| 1   | 先前裁定「不新增字級 token、13px 就近取 `--text-label`（12px）」（#719 登入頁 G-65、#720 側欄 G-66），與本單新增 13px token 並存。已解決：本單新增 `--text-meta` 供前端現有寫死 13px 的位置使用；#719／#720 已降為 12px 的位置維持不變（來源：issue #968 留言「規劃中的決定（2026-12-07）」Q2）。 | `design/system/design-gaps.md` G-65、G-66；issue #968 維護者裁定  |
| 2   | issue 待辦第 5 項（「如果裁定是統一改成 14px，prototype 也要改」）已因採新增 token 而不適用；issue 內文「13 處」與實際盤點的處數不一致（見待決問題 5）。                                                                                                                                          | issue #968 待辦；前端 grep                                        |
| 3   | `design/system/components/skeleton.md` 明寫骨架尺寸「本來就不該 token 化」，與 issue 要求「確實需要例外的要註明理由」同向，但測試要擋 `components/ui/` 寫死 px，而 `skeleton.tsx` 本身與 feature 的骨架（`profile-skeleton.tsx`）位置不同，已決：測試只涵蓋 `components/ui/`（待決問題 3）。      | `design/system/components/skeleton.md`；issue #968 待辦第 3、4 項 |

## 待決問題

全部已決。決議來源：issue #968 留言「規劃中的決定（2026-12-07）」；Q1、Q6 的文件同步為維護者裁定，其餘為主 session 在常設授權下的決定。

| #   | 問題                                                             | 影響                                                                                                                                                                                                                                                                                                                                                                                               | 狀態 |
| :-- | :--------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 13px token 的名稱。                                              | 決議：`--text-meta`（維護者裁定，來源：issue #968 留言「規劃中的決定（2026-12-07）」）。tokens.css 新增此行，前端 7 處改用 `text-(length:--text-meta)`。                                                                                                                                                                                                                                           | 已決 |
| 2   | #719／#720 已降為 `--text-label`（12px）的位置是否改用新 token。 | 決議：維持不變，畫面不變（主 session 決定，來源：issue #968 留言「規劃中的決定（2026-12-07）」）。G-65、G-66 對那些位置的裁定仍有效；本單的 `--text-meta` 只用於前端現有寫死 13px 的位置。                                                                                                                                                                                                         | 已決 |
| 3   | 禁止寫死 px 的測試範圍。                                         | 決議：測試規則涵蓋 `components/ui/`；`features/` 內所有寫死的 13px（2 處）仍改用 token（主 session 決定，來源：issue #968 留言「規劃中的決定（2026-12-07）」）。                                                                                                                                                                                                                                   | 已決 |
| 4   | 新 token 在前端的取用方式。                                      | 決議：沿用既有 `text-(length:--text-*)` 寫法，只在必要時才改 `theme.css`（主 session 決定，來源：issue #968 留言「規劃中的決定（2026-12-07）」）。                                                                                                                                                                                                                                                 | 已決 |
| 5   | 「寫死 px」的判定範圍。                                          | 決議：指 `[Npx]` 任意值；Tailwind 刻度類別（`p-3.5`、`px-5`、`h-7.5`、`h-11` 等）不算（主 session 決定，來源：issue #968 留言「規劃中的決定（2026-12-07）」）。檢查實作為括號配對掃描器（排除自訂屬性名稱、`url()` 與引號字串，辨識 `/[...]` 修飾，數值 px 不分大小寫比對），共登記 15 項例外，權威清單為 `frontend/src/components/ui/tokens-usage.test.ts` 的 `PX_EXCEPTIONS`；替換處數依此界定。 | 已決 |
| 6   | 其餘寫死值的處理與文件同步。                                     | 決議：能對應 token 的改用 token；確實例外者在程式內以註解寫明理由（主 session 決定）。design/system 中「13px 沒有 token」的元件規格與 `design/system/artifact/token-usage.json` 在本 change 內同步（維護者裁定，來源：issue #968 留言「規劃中的決定（2026-12-07）」）。                                                                                                                            | 已決 |
| 7   | 是否補 `--leading-*`、是否在 prototype 加註。                    | 決議：只在行高必須一致時才加 `--leading-*`；不在 prototype 加註（主 session 決定，來源：issue #968 留言「規劃中的決定（2026-12-07）」）。                                                                                                                                                                                                                                                          | 已決 |
| 8   | spec delta 的來源追溯。                                          | 決議：來源引用 #968 與上述裁定，不先補 ADR 條文（主 session 決定，來源：issue #968 留言「規劃中的決定（2026-12-07）」）。                                                                                                                                                                                                                                                                          | 已決 |

## 參考檔案

- `openspec/config.yaml`（context、規則）
- `openspec/schemas/label-suite-sdd/templates/system-analysis.md`
- issue #968 及維護者 2026-12-07 裁定
- `design/prototype/assets/tokens.css`
- `frontend/src/styles/theme.css`
- `frontend/build/extract-tokens.ts`
- `frontend/src/components/ui/tokens-usage.test.ts`（issue 所稱 `frontend/src/styles/tokens-usage.test.ts` 實際位於此路徑）
- 寫死 px 的位置：`frontend/src/components/ui/{pagination,empty,sheet,data-table,switch,button}.tsx`、`frontend/src/features/admin/audit-log/audit-log-entry-list.tsx`、`frontend/src/features/admin/user-management/user-form-fields.tsx`、`frontend/src/features/account-profile/{profile-skeleton,avatar-slot}.tsx`、`frontend/src/features/account-profile/notification-preferences/notification-matrix.tsx`
- `design/system/design-gaps.md`（G-65、G-66）
- `design/system/components/{skeleton,toggle-switch,data-table,empty-state,breadcrumb,theme-toggle,pagination,avatar}.md`
- `design/system/artifact/token-usage.json`
- `openspec/specs/design-token-mapping/spec.md`、`openspec/specs/component-gallery/spec.md`
- `AGENTS.md`（Hard Rules、Ready gate）
