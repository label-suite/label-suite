# Design

## Context

「失去權限」的判斷（401，或 403 且錯誤碼為 `PERMISSION_DENIED`；`403 CSRF_FAILED` 不算）目前由前端各處自寫，動機與範圍見 proposal。`frontend/src/api/api-error.ts` 已有兩個判斷：`isAuthError`（401）與 `classifyRejection`（403 `PERMISSION_DENIED` 分為 `denied`）。後台管理頁的呼叫點把兩者組合，`use-role-matrix.ts` 另有一個具名的 `isAccessLoss` 被兩個檔案引用，`user-error-notice.ts` 則自行比對狀態碼與錯誤碼。類別圖與各呼叫點現況見 system-design §分層與類別、§各呼叫點的改動。

本次沒有 API、資料模型、畫面與 spec 的變動（api-contract、ui-design 皆已寫明）。

## Goals / Non-Goals

**Goals:**

- 判斷只有一份，放在 API 層，之後的頁面（含 #989 的個人設定頁）直接取用。
- 六個呼叫點改用它，判定結果與現況在所有輸入上相同。
- 三種情況與邊界有單元測試。
- 評估並（需要時）補上 agents、skills、規則文件的指引，讓之後的程式不再各寫一份。

**Non-Goals:**

- 不改任何行為、畫面、文案、API、後端。
- 不改個人設定頁（`profile-query.ts`），由 #989 的實作單處理。
- 不新增 hook、不新增檔案、不改 `classifyRejection` 的三分類。
- 不把規則文件中「檢查方式：待建置」的條目寫成已強制。

## Decisions

| #   | 決策                                                                                                                                        | 取捨與替代方案                                                                                                                                                        | 依據                                              |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| D1  | 共用判斷命名 `isAccessLoss`，放在 `frontend/src/api/api-error.ts`，以 `isAuthError` 與 `classifyRejection` 組合，不另建檔案或 hook          | 替代：放 `features/admin/`（#994 原建議），其他頁面取用會反向依賴功能目錄；另建 hook，但它是無狀態純判斷，反應已由 `useAccessLoss` 負責。沿用既有名稱，改名只增加差異 | system-design 待決 5、§給使用者的介面說明         |
| D2  | 刪除 `use-role-matrix.ts` 的舊匯出，三個引用者（含它自己）改引用 `@/api/api-error`，不留轉出                                                | 替代：保留轉出以減少 diff，但會有兩條入口各自演變（F5 不留重複）。已搜尋 `frontend/src`，引用者只有三個檔案，測試未引用舊匯出                                         | system-design 待決 1                              |
| D3  | `user-error-notice.ts` 以 `isAccessLoss(value)` 取代自寫比對；其前置分支（非 `ApiError`、`aborted`）與後續 `unexpected` 分支維持不動        | 替代：保留自寫以免動它。兩者在所有輸入上布林值相同（system-design 待決 3 逐項核對），保留只會讓安全判斷多一份                                                         | system-design 待決 3                              |
| D4  | `use-user-list.ts`、`audit-log-sheet.tsx` 的行內組合換成 `isAccessLoss(error)`；`error !== null &&` 守衛可省（`isApiError(null)` 為 false） | 無                                                                                                                                                                    | system-design §各呼叫點的改動                     |
| D5  | 不產生 spec delta，`.openspec.yaml` 設 `skip_specs: true`                                                                                   | 替代：在 `frontend-api-client` 補一條 ADDED requirement。既有 requirement 沒有寫到這個判斷或其入口，補寫是為了通過驗證而捏造，故不採用                                | system-design 待決 6；clarification §交給後續產出 |
| D6  | 文件與工具只補「失去權限的判斷用 `isAccessLoss`」這類新增指引，逐項評估後有必要才改；結論寫在 PR 說明                                       | 替代：一律不改。issue 本文把評估列為本單工作，故逐項評估；替代：把審查項寫成已強制，但規則文件的檢查方式尚未建置，不得這樣寫                                          | system-design 待決 4；clarification §交給後續產出 |
| D7  | 與 #998 的檔案撞車：先合併的一方照常合併，後合併的一方先 `git merge origin/main` 解衝突、重跑檢查後再合併                                   | 替代：rebase，本 repo 跟上 `main` 用 merge，不 rebase                                                                                                                 | clarification P1、system-design §技術待決問題     |

## Risks / Trade-offs

- **行為被意外改變**：安全敏感的判斷若寫錯會讓某頁把 CSRF 失敗當成失去權限，或反之。緩解：先寫單元測試（401、403 `PERMISSION_DENIED`、403 `CSRF_FAILED`、非 http、無狀態碼、錯誤碼為空、非 `ApiError`、404）；呼叫點既有測試維持不動且必須全數通過；`user-error-notice.ts` 的等價性已逐項核對。
- **漏改呼叫點**：以 `grep` 確認 `frontend/src/features/admin` 下沒有殘留的 `classifyRejection(...) === "denied"` 與 `isAuthError` 組合，也沒有 `use-role-matrix` 的 `isAccessLoss` 引用（個人設定頁的 `profile-query.ts` 為已知例外）。
- **與 #998 衝突**：改動集中在六個檔案的 import 與判斷那一行，衝突面小；處理方式見 D7。
- **文件指引被誤讀為已強制**：規則文件只補指引並保留「檢查方式」原狀。
- **遷移與回滾**：無 migration、無資料或設定變動。回滾即還原此 PR 的 commit，前端不留舊匯出，所以不會有半套狀態。
