# Clarification

## 檢查範圍

關卡模式，檢查 system-analysis、system-design、ui-design、api-contract、proposal 五份。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。`sa` 留下 6 條待決問題，逐條處理見[決議（Q）](#決議q)。

## 檢查結論

| 面向             | 結論                                                                                                                                                  | 問題數 |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過。行為不變的重構，沒有新增業務需求；規格 06-01、06-02、07-03、01-05 的條文與驗收標準一字不動，既有驗收照常要過。specs、tasks 的涵蓋檢查屬後續產物 | 0      |
| API Contract     | 通過。沒有端點、欄位、錯誤碼或權限的變動；共用判斷依據既有錯誤碼 `AUTH_REQUIRED`（401）、`PERMISSION_DENIED` 與 `CSRF_FAILED`（403）                  | 0      |
| 邏輯一致性       | 問題。proposal 寫的判斷份數與 #997 本文不一致，proposal 與 `.openspec.yaml` 對 spec delta 的處理不一致，見 P2、P3                                     | 2      |
| 可行性           | 通過。只組合既有的 `isAuthError` 與 `classifyRejection`，不新增套件，不假設還不存在的結構                                                             | 0      |
| 邊界情況         | 通過。system-design 待決 3 已逐項核對非 http 錯誤、沒有狀態碼、錯誤碼為空、`CSRF_FAILED`、404 與 5xx，共用化前後結果相同                              | 0      |
| 跨功能影響       | 問題。#998 同樣改 `frontend/src/features/admin`，proposal 寫的合併做法不符本 repo 規則，見 P1；下游 #989 的實作單會改用同一個共用判斷                 | 1      |
| 可測試性         | 後續產物。tasks 要列出共用判斷的單元測試，以及 ui-design 收掉的驗收要點，見[交給後續產出](#交給後續產出)                                              | 0      |
| 規格範圍         | 通過。不改 PRD、`design/prototype/`、`docs/specs/`；個人設定頁那一份依 #997 本文留給 #989 的實作單                                                    | 0      |
| 任務設定驅動     | 通過。判斷與任務類型無關，沒有任何任務類型的特判                                                                                                      | 0      |
| 測試集答案不外露 | 通過。只改前端判斷，不改任何回應內容，不涉及標準答案或測試集                                                                                          | 0      |

## 決議（Q）

無。`sa` 的 6 條待決問題都不需要維護者決定：

- **1、5、6**（舊匯出要刪還是轉出、函式名稱與位置、要不要 spec delta）：技術決定，system-design 已回答。
- **2**（個人設定頁那一份）：#997 本文已寫明不在本單範圍，由 #989 的實作單處理。
- **3**（`user-error-notice.ts` 是否等價）：system-design 逐項核對為等價，沒有行為差異要決定。
- **4**（agents、skills、規則文件要不要同步）：#997 本文把它列為本單的評估工作，結論寫在 PR 說明，要改的放在同一個 PR。

## 已修正（P）

| 編號 | 位置                  | 問題                                                                                                                                                                                                                                                                                    | 修正                                                                                                  |
| :--- | :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| P1   | `proposal.md` §Impact | 與 #998 的合併做法寫成「後合併者 rebase」；本 repo 跟上 `main` 用 `git merge origin/main`，不 rebase（`issue-dispatch` §守則）                                                                                                                                                          | 改成「後合併的一方先 `git merge origin/main` 解衝突、重跑檢查後再合併」。已修在 `a649cd20`（planner） |
| P2   | `proposal.md` §Why    | 寫「共有六處（其中一處在個人設定頁）」，把判斷的份數和呼叫點的個數混在一起，也和 #997 本文的「四份」對不上。實際是後台管理四份（`use-role-matrix.ts`、`use-user-list.ts`、`audit-log-sheet.tsx`、`user-error-notice.ts`），個人設定頁另有一份（`profile-query.ts`）；本單要改六個呼叫點 | 分開寫「後台管理四份、個人設定頁一份」與「本單改六個呼叫點」。已修在 `a649cd20`（planner）            |
| P3   | `.openspec.yaml`      | proposal 的 Capabilities 寫新增與修改都是「無」，但 `.openspec.yaml` 沒有 `skip_specs: true`，`openspec validate` 會因為沒有 delta 而失敗。schema 規定沒有規格層級的行為變更時設 `skip_specs: true`，不得為了通過驗證補寫 requirement                                                   | 加上 `skip_specs: true`。已修在 `a649cd20`（planner）                                                 |

## 移出本次的驗收標準

無。

## 交給後續產出

- **specs**：不寫 `specs/**`；依 P3 設 `skip_specs: true`，`pnpm exec openspec validate access-loss-check --strict` 要通過。
- **design**：寫下 system-design 的技術決定：共用判斷 `isAccessLoss` 放 `frontend/src/api/api-error.ts`；刪掉 `use-role-matrix.ts` 的舊匯出，不留轉出；`user-error-notice.ts` 逐項等價；不需要 spec delta。規則文件的評估只補新增指引，規則文件裡「檢查方式：待建置」的條目不得寫成已強制。
- **tasks**：
  - **前端**（`frontend-developer`，TDD）：先寫 `isAccessLoss` 的單元測試，涵蓋 401、403 `PERMISSION_DENIED`、403 `CSRF_FAILED`、非 http 錯誤、沒有狀態碼、錯誤碼為空、非 `ApiError` 的值與 404，再實作；六個呼叫點改用它；跑 `openspec/config.yaml` 的 `operations.apply.guidance` 列出的前端檢查。
  - **文件與工具**：依 #997 本文逐項評估 `.claude/agents/frontend-developer.md`、`.claude/agents/code-reviewer.md`、`.claude/skills/` 底下產生或審查前端程式的 skill、`docs/development/rules/frontend-agent-rules.mdx`（F1、F5）與 `security-agent-rules.mdx`；要補的就改，結論（哪些改、哪些不改、理由各一句）交給 PR 說明。
  - **驗收要點**：使用者管理、稽核抽屜、角色設定與它的操作紀錄抽屜，在 401 與 403 `PERMISSION_DENIED` 時的畫面、守門導頁與通知都和重構前一致；403 `CSRF_FAILED` 仍不算失去權限；404、5xx、網路中斷與逾時的錯誤呈現不變；個人設定頁不在本單。
  - **合併**：和 #998 先合併的一方照常合併；後合併的一方先 `git merge origin/main` 解衝突、重跑檢查後再合併。
