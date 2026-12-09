# Proposal

## Why

「是否已失去權限」的規則是：`401`，或 `403` 且錯誤碼為 `PERMISSION_DENIED`，才算；`403 CSRF_FAILED` 不算。這條規則目前在前端各頁各寫一份：後台管理四份（`use-role-matrix.ts`、`use-user-list.ts`、`audit-log-sheet.tsx`、`user-error-notice.ts`），個人設定頁另有一份（`profile-query.ts`）。本單改六個呼叫點：上述後台管理四份，加上原本引用 `use-role-matrix.ts` 舊匯出的 `use-matrix-save.ts` 與 `role-audit-log-sheet.tsx`；個人設定頁那一份留給 #989。這是安全上敏感的判斷，只改其中幾份，各頁對同一個回應的反應就會不一致（frontend-agent-rules F1、F5）。#994 架構審查第 2 條指出此問題，維護者 2026-12-09 決定開 #997，並把共用判斷放在 API 層，讓個人設定頁等其他頁面之後也能直接取用。

## What Changes

- 在 `frontend/src/api/api-error.ts` 新增共用判斷 `isAccessLoss`，建立在既有的 `isAuthError` 與 `classifyRejection` 上，不另寫一套規則。這是純函式，任何輸入（含 `null`、非 `ApiError` 的值）都回傳 boolean。
- 後台管理頁的呼叫點改用它，判定結果與現況完全相同：
  - `features/admin/role-settings/use-role-matrix.ts`：刪除自己匯出的 `isAccessLoss`，改引用 API 層（不留轉出）。
  - `features/admin/role-settings/use-matrix-save.ts`、`role-audit-log-sheet.tsx`：由舊匯出改引用 API 層。
  - `features/admin/user-management/use-user-list.ts`、`features/admin/audit-log/audit-log-sheet.tsx`：行內的兩判斷組合換成 `isAccessLoss`。
  - `features/admin/user-management/user-error-notice.ts`：自行比對狀態碼與錯誤碼的寫法換成 `isAccessLoss`；system-design 已逐項核對兩者在所有輸入上等價。
- 在 `frontend/src/api/api-error.test.ts` 補單元測試：401、403 `PERMISSION_DENIED`、403 `CSRF_FAILED` 三種情況，以及邊界（非 http 類型、無狀態碼、錯誤碼為 `null`、非 `ApiError` 的值、404）。
- 評估是否同步調整 `.claude/agents/frontend-developer.md`、`.claude/agents/code-reviewer.md`、`.claude/skills/` 下產生或審查前端程式的 skill、`docs/development/rules/frontend-agent-rules.mdx`（F1、F5）與 `security-agent-rules.mdx`，讓之後的程式使用這個單一入口。這是本次範圍內的工作：結論（哪些要改、哪些不用改、理由各一句）寫在 PR 說明，要改的檔案在同一個 PR 處理，不屬於本單目的的另外開單。system-design 的觀察是這些文件沒有寫死舊入口，可補的只是新增指引；規則文件的「檢查方式：待建置」不得被寫成已強制。
- 無 **BREAKING** 變更：行為、畫面、文案、API、資料模型都不變。

不在本次範圍：

- 任何畫面或行為的改動（規格 06-01、06-02、07-03 的條文與 Scenario 一字不動）。
- 個人設定頁（`account-profile/profile-query.ts` 的 `shouldRecheckProfileSession`，同一條規則的第五份）：被擋下時要顯示什麼畫面等 #989 定案，改用共用判斷由 #989 的實作單處理。
- 後端判斷、錯誤碼、`docs/specs/`、PRD、`design/prototype/`。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

無。本次是行為不變的重構。system-design「待決 6」讀過 `frontend-api-client`、`frontend-code-boundaries`、`denied-and-not-found-screens`、`user-management`、`role-settings`，沒有任何一條 requirement 寫到「失去權限」的判斷或其入口；`classifyRejection` 的三分類（401 歸其他）不變，`isAccessLoss` 不是第四種分類。因此沒有要新增或修改的 requirement，本 change 不產生 spec delta，並需在 `.openspec.yaml` 設定 `skip_specs: true`（否則 `openspec validate` 會因零 delta 失敗）。

## Impact

- 程式（皆在 `frontend/src/`）：`api/api-error.ts`、`api/api-error.test.ts`，以及 `features/admin/` 下上述六個檔案；只改 import 與判斷那一行。
- 工具與規則文件：視評估結論，可能改動 `.claude/agents/frontend-developer.md`、`.claude/agents/code-reviewer.md`、`.claude/skills/`、`docs/development/rules/frontend-agent-rules.mdx`、`docs/development/rules/security-agent-rules.mdx`。
- API、資料模型、常駐文件（`backend-modules`、`error-codes`、`endpoint-authorization`、`frontend-routes`）：無異動。
- 與 #998 的檔案撞車：#998 同樣改 `features/admin`；先合併的一方照常合併，後合併的一方先 `git merge origin/main` 解衝突、重跑檢查後再合併。
- 下游：#989 的實作單把 `profile-query.ts` 改成 `isAccessLoss(error)`，規則完全相同，可直接取代。

## 引用的需求來源

- Issue #997 本文；#994 架構審查第 2 條（經 #997 轉述）。
- 規格 06-02 §怎麼進來、誰進得來 第 8、9 條、§業務流程 E4、§已確認決議 Q37；規格 06-01 §規格 存取與分頁切換；規格 06-admin 模組索引 §跨模組流程；規格 07-03 §無權限的畫面；規格 07-02 §權限或資料失效；規格 01-05 §帳號被停用或重新啟用。以上只引用，行為不變。
- 本單是技術重構，無新增業務需求，追溯到 frontend-agent-rules F1、F5、F8 與 security-agent-rules 的 401／403 對照。
- 待決問題（system-analysis）：1、2、3、5、6 已由 system-design 回答（1 刪舊匯出不留轉出；2 維持切法；3 逐項等價；5 沿用 `isAccessLoss` 放 `api-error.ts`；6 無 spec delta）。問題 4（工具與規則文件要不要同步）屬本次評估工作，結論在 PR 說明；是否需要維護者決定，留給 clarification。
