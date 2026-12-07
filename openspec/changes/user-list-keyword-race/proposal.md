# Proposal

## Why

使用者管理頁的帳號列表，在搜尋框的關鍵字還在 300ms 延遲內（尚未套用）時，若管理員立即變更狀態、角色等條件，已清空的舊關鍵字會回到搜尋框並一併送出查詢，與規格 06-01 §帳號列表 要求「條件可並存、換頁與切換每頁筆數保留目前條件」不符（GitHub issue #952）。這是 #942 新增「已刪除」篩選後被撞到的缺陷，當時 `e2e/admin/account-deletion.spec.ts` 加了繞過寫法而未根治，現在要修掉並讓該旅程成為回歸防線。

## What Changes

- 修正前端帳號列表的關鍵字與篩選交錯行為：任何非關鍵字的條件變更（狀態、角色、每頁筆數、換頁），都以搜尋框當下顯示的文字（修剪後）為「目前的關鍵字」；搜尋框已清空就不帶 `q`；網址上的舊 `q` 不得在待套用期間改寫搜尋框。
- 「清除篩選」使待套用的關鍵字作廢，延遲到點後不得把舊文字寫回。
- 一次使用者操作只送出一次對應的列表查詢，不出現「舊關鍵字加新條件」的中間查詢。
- 修共用的「讀網址後整串寫回」路徑這個根因（system-analysis 待決 3），不只修「關鍵字 × 狀態」一種組合。修在列表參數 hook 或搜尋框，由 system-design 的失敗測試先行結果決定（待決 5）。
- 補元件測試（狀態、角色、每頁筆數、換頁、清除篩選五種交錯，皆先於修正前失敗）；還原 `e2e/admin/account-deletion.spec.ts` `[06-01-S64]` 旅程的繞過寫法並改寫註解（待決 1）。
- 無 **BREAKING**：沒有 API、資料模型、畫面、文案、i18n 鍵、權限、常駐文件異動（api-contract、ui-design 皆為「本次無異動」，system-design 無後端異動）。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `user-management`：「以關鍵字搜尋帳號」與「列表分頁並保留查詢條件」兩條既有 Requirement 補上「待套用的關鍵字與立即套用的條件交錯時，以搜尋框當下文字為準、不被舊值覆蓋」的行為與 Scenario。需求本身沒有改變（待決 2：不改規格書，追溯到既有條文），delta 只把規格書原本就有的規則寫成可測的交錯情境。

## Impact

- 程式：`frontend/src/features/admin/user-management/use-user-list-params.ts`、`user-list-toolbar.tsx`；若待套用文字提升持有，連帶 `user-list-pagination.tsx`、`user-management-view.tsx` 的呼叫（前端內部介面，不影響 API）。
- 測試：`user-list.test.tsx`、`use-user-list-params.test.tsx`（視修正位置）、`e2e/admin/account-deletion.spec.ts`。
- API、`openapi.json`、`frontend/src/api/generated/`、後端、資料表、migration、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、`backend-modules.mdx`：皆不動。
- 權限不變：僅系統管理員可進入此頁；無遮蔽欄位，不涉及測試集答案（Hard Rule 6）；未寫死任務類型（Hard Rule 5）。

## 需求來源

- 規格 06-01（`docs/specs/06-admin/01-user-management.mdx`）§規格 帳號列表 第 1、4、5 條與條下註「關鍵字搜尋比對不到已刪除的帳號」（「以關鍵字搜尋帳號」），第 5、6 條（「列表分頁並保留查詢條件」），交錯情境另引第 2、3 條（角色、狀態篩選）；§驗收標準 06-01-S09～S15、S82～S84、§邊界情況「篩選後無結果」（S11、S83）、§已確認決議 Q15。
- `docs/specs/00-prd.mdx` §權限矩陣（不變）。
- 前端實作層行為（延遲 300ms、網址狀態）：封存的 `openspec/changes/archive/2026-12-04-user-management/ui-design.md` 與 `.../2026-12-07-account-deletion/ui-design.md` §URL 狀態（UXC-11、UI-12），不在 `docs/specs/`。
- 待決問題：system-analysis 待決 1（還原 e2e 繞過）、2（不改規格書）、3（修共用根因）、4（以搜尋框當下文字為準，由第 5、6 條推得）、5（先重現再決定修在 hook 或搜尋框），皆已決；ui-design 無待決；system-design 技術待決「修在 hook 或搜尋框」留待失敗測試結果，於 tasks 記錄。
- GitHub issue #952。
