# Design

## Context

前端缺陷修正（issue #952）：沒有後端、API、資料模型、畫面與常駐文件異動（api-contract、ui-design 皆寫「本次無異動」）。現況與成因假說見 system-design §分層與類別、§缺陷成因假說：列表參數 hook 以「讀網址 → 合併 → 整串寫回」處理所有變更；搜尋框另有「輸入中文字」與「已套用關鍵字」兩份本地狀態，並以「網址 `q` ≠ 已套用」判斷外部改變。動機見 proposal。

## Goals / Non-Goals

**Goals:**

- 待套用期間，狀態、角色、每頁筆數、換頁、清除篩選五種觸發，都以搜尋框當下文字為關鍵字，搜尋框不被舊網址值改回（ui-design §規則）。
- 一次操作一次列表查詢；清除篩選使待套用關鍵字作廢。
- 以失敗測試先行，並讓 `[06-01-S64]` e2e 旅程成為回歸防線。

**Non-Goals:**

- 不改延遲時間、畫面、文案、i18n、樣式，不改 `docs/specs/`、PRD、prototype。
- 不改 `listUsers` 與後端（api-contract）。
- 不處理其他頁面的搜尋框。

## Decisions

1. **搜尋框當下文字是唯一的「目前關鍵字」，網址是結果不是來源。** 對應 system-design §前端狀態流設計、ui-design §名詞與規則。替代方案：在篩選變更時強制先沖出計時器（先寫舊關鍵字再寫新條件）會產生中間查詢，違反「一次操作一次查詢」，不採。
2. **非關鍵字變更與關鍵字走同一條寫入路徑，寫入時帶搜尋框當下文字；清除篩選使計時器作廢。** 對應 system-design §單一寫入路徑與 §關鍵情境。換頁元件不在搜尋框內，故待套用文字需讓 hook 與搜尋框共同可見（可提升到 hook 或 view 持有）。同一條寫入路徑還有兩個呼叫端也要帶搜尋框文字：`user-management-view.tsx` 的 `goToFirstPage`（`onCreated` 呼叫 `setPage(1)`），以及 `use-user-list.ts` 的 `onPageChange: setPage`（含超出頁數時退回最後一頁）。替代方案：各元件各自讀網址，即現況的根因，不採。
3. **「外部改變」只看網址 `q` 相對上一次渲染是否真的變了。** 對應 system-design §缺陷成因假說 2。替代方案：維持與「已套用」比較，會把自己剛寫入、網址未跟上誤判為外部改變，不採。
4. **計時器不因 setter 換身分而重置。** 對應成因假說 2 的放大因素。
5. **修在哪一層由失敗測試決定（T4，clarification）。** 候選為 `use-user-list-params.ts`（共用寫入）與 `user-list-toolbar.tsx`（鏡像比對與計時器）；決定 1–4 不要求全部採用。實作者須在 tasks 記錄實際修了哪一層與原因，以及五個測試在修正前的紅燈原因。
6. **e2e 還原（T1）。** `e2e/admin/account-deletion.spec.ts` `[06-01-S64]` 旅程清空關鍵字後直接切換「已刪除」，不再等不帶 `q` 的讀取；註解不再把等待理由寫成 S84。
7. **不改規格書（T2）。** spec delta 只在既有兩條 Requirement 補交錯情境，來源為 06-01 §帳號列表第 1–3、5、6 條與 S09–S15。

## Risks / Trade-offs

- 待套用文字提升持有後，`useUserListParams` 簽章與 `UserListToolbar` props 會變，需同步 `user-list-pagination.tsx`、`user-management-view.tsx` 與既有測試；風險限於前端內部，以既有 S10–S15、S82–S84 測試守住不倒退。
- 成因尚未重現；若失敗測試顯示與假說不同，依實際結果決定修正層，並記在 tasks。
- 無 migration；回滾即 revert 該 PR，沒有資料或 API 相容問題。
