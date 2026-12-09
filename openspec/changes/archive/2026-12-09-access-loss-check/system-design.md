# System Design

本單是前端重構：把「是否已失去權限」的判斷收成 `frontend/src/api/api-error.ts` 的一個共用函式。**沒有後端變更**：不新增或修改任何 API 端點、錯誤碼、授權規則、資料模型，也不動 `backend/`。因此沒有 Router／Service／Repository／Model，Class Diagram 以前端模組與函式表示；「依 Scenario 的 Sequence Diagram」不適用（理由見該節）。

## 分層與類別

### 共用判斷

- 位置：`frontend/src/api/api-error.ts`，與 `isAuthError`、`classifyRejection` 同檔，屬 API 層（可被 `features/` 依賴，不反向依賴 `features/`）。
- 函式名稱：`isAccessLoss(value: unknown): boolean`，沿用既有名稱（見待決 5）。
- 規則：`isAuthError(value) || classifyRejection(value) === "denied"`，即 `kind` 為 `http` 且（`status` 為 401，或 `status` 為 403 且 `code` 為 `PERMISSION_DENIED`）。`403 CSRF_FAILED`、其他狀態、非 `http` 的 kind、非 `ApiError` 的值一律為 false。
- 純函式：不送請求、不讀快取、不決定畫整頁或去處（與 `classifyRejection` 相同的限制）；「失去權限之後的反應」仍由 `features/admin/use-access-loss.ts` 負責，本單不動它。

```mermaid
classDiagram
  class ApiErrorModule {
    <<api/api-error.ts>>
    +isApiError(value unknown) boolean
    +isAuthError(value unknown) boolean
    +classifyRejection(value unknown) RejectionKind
    +isAccessLoss(value unknown) boolean  新增
  }
  class UseRoleMatrix {
    <<role-settings/use-role-matrix.ts>>
    -isAccessLoss 匯出  刪除
  }
  class UseMatrixSave {
    <<role-settings/use-matrix-save.ts>>
  }
  class RoleAuditLogSheet {
    <<role-settings/role-audit-log-sheet.tsx>>
  }
  class UseUserList {
    <<user-management/use-user-list.ts>>
  }
  class AuditLogSheet {
    <<audit-log/audit-log-sheet.tsx>>
  }
  class UserErrorNotice {
    <<user-management/user-error-notice.ts>>
  }
  class UseAccessLoss {
    <<admin/use-access-loss.ts 不改>>
  }
  class ProfileQuery {
    <<account-profile/profile-query.ts 不在本單>>
  }
  ApiErrorModule ..> ApiErrorModule : isAccessLoss 組合 isAuthError 與 classifyRejection
  UseRoleMatrix --> ApiErrorModule : 改引用 isAccessLoss
  UseMatrixSave --> ApiErrorModule : 改引用 isAccessLoss
  RoleAuditLogSheet --> ApiErrorModule : 改引用 isAccessLoss
  UseUserList --> ApiErrorModule : 改引用 isAccessLoss
  AuditLogSheet --> ApiErrorModule : 改引用 isAccessLoss
  UserErrorNotice --> ApiErrorModule : 改引用 isAccessLoss
  UseAccessLoss ..> ApiErrorModule : 不依賴（只負責反應）
  ProfileQuery ..> ApiErrorModule : 仍自寫，留給 #989
```

沿用的既有元件：`isApiError`、`isAuthError`、`classifyRejection`（`api-error.ts`）。新增的共用元件只有 `isAccessLoss` 一個函式；搜過 `frontend/src/` 對 `isAuthError`／`classifyRejection`／`PERMISSION_DENIED` 的所有使用處，確認判斷共五份自寫（後台管理四份、`account-profile` 一份），其中一份已具名（`use-role-matrix.ts`），本單改六個呼叫點（不含 `profile-query.ts`）；未新增其他檔案或 hook（R1）。

### 各呼叫點的改動

| 檔案                                       | 現況                                                                 | 改後                                                                                                                                                                  |
| :----------------------------------------- | :------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `role-settings/use-role-matrix.ts`         | 匯出 `isAccessLoss` 並自用（第 88 行）                               | 刪除匯出，改 `import { isAccessLoss } from "@/api/api-error"`                                                                                                         |
| `role-settings/use-matrix-save.ts`         | 由 `./use-role-matrix` 引用                                          | 改由 `@/api/api-error` 引用                                                                                                                                           |
| `role-settings/role-audit-log-sheet.tsx`   | 由 `./use-role-matrix` 引用                                          | 改由 `@/api/api-error` 引用                                                                                                                                           |
| `user-management/use-user-list.ts:78`      | 行內 `classifyRejection(error) === "denied" \|\| isAuthError(error)` | `isAccessLoss(error)`；`error !== null &&` 的守衛可省（`isApiError(null)` 為 false）；該檔不再需要 `classifyRejection`、`isAuthError` 的 import（`traceIdOf` 仍需要） |
| `audit-log/audit-log-sheet.tsx:116`        | 同上行內組合                                                         | 同上                                                                                                                                                                  |
| `user-management/user-error-notice.ts:174` | 自行比對 `status` 與 `code`                                          | 以 `isAccessLoss(value)` 取代 `permissionDenied` 與 401 判斷，見待決 3                                                                                                |

不新增 hook、不新增檔案。測試放在既有的 `frontend/src/api/api-error.test.ts`，涵蓋三種情況（401、403 PERMISSION_DENIED、403 CSRF_FAILED），並補邊界（非 http kind、無狀態碼、`code` 為 null、非 ApiError 的值、404 NOT_FOUND）。

## 關鍵情境

不適用。本單沒有後端流程，也不改任何使用者可見的行為；規格 06-01、06-02、07-03、01-05 的 Scenario 與驗收標準一字不動，判斷結果與重構前完全相同（待決 3 的逐項核對）。呼叫點如何改用共用判斷，已由上方 Class Diagram 與呼叫點表表示。

下圖只標出判斷在既有前端流程中的位置（不是新流程）：

```mermaid
sequenceDiagram
  participant Page as 後台管理頁（hook／元件）
  participant Client as API client（apiFetch）
  participant Check as isAccessLoss（api-error.ts）
  participant Loss as useAccessLoss（既有）
  Page->>Client: 讀取或寫入
  Client-->>Page: 拋出 ApiError
  Page->>Check: isAccessLoss(error)
  alt true（401，或 403 PERMISSION_DENIED）
    Page->>Loss: 通報失去權限（清快取、重問登入狀態）
  else false（含 403 CSRF_FAILED）
    Page->>Page: 走各頁自己的錯誤處理
  end
```

## 常駐文件異動

本次無常駐文件異動。`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 都是後端與 API 的常駐文件，本單不涉及。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次沒有 `backend/app/core/` 的共用元件異動。`isAccessLoss` 是前端 API 層的共用函式，簡述其介面：

- 例外：不丟例外。任何輸入（含 `null`、`undefined`、非 `ApiError` 的值）都回傳 boolean，未知的值回 false。
- 同步／非同步：同步純函式，不送請求、不讀寫快取、不阻塞。
- 失敗後的重試或清理：判斷本身不重試也不清理；回 true 後由呼叫頁交給 `useAccessLoss` 清快取、重問登入狀態；回 false（含 `403 CSRF_FAILED`）照各頁的一般錯誤處理；F8 的不給重試只針對失去權限（401 或 `403 PERMISSION_DENIED`）。
- 生命週期：無狀態，沒有物件或快取，可在 render、effect、mutation callback 內呼叫。
- 下一個已知呼叫者：`account-profile/profile-query.ts` 的 `shouldRecheckProfileSession`，由 #989 的實作單改成 `isAccessLoss(error)`（可直接取代，規則完全相同）。

## 權限檢查點

- 授權仍只在後端：是否失去權限由後端的 401、403 PERMISSION_DENIED 決定，前端只是把這兩種回應收成一份判斷來決定畫面反應；不放寬任何角色，不超出 PRD §權限矩陣。
- 欄位遮蔽：不涉及。
- 測試集答案隔離：不涉及；本單不新增或改動任何回應欄位，後台管理頁亦不顯示測試集資料。

## 技術待決問題的結論

對應 system-analysis 的待決問題。

| #   | 結論                                                                                                                                                                                                                                                                                                                                                                                     | 理由                                                                                                                   |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 1   | 刪除 `use-role-matrix.ts` 的匯出；`role-audit-log-sheet.tsx`、`use-matrix-save.ts` 與 `use-role-matrix.ts` 自己都改引用 `@/api/api-error`，不留轉出                                                                                                                                                                                                                                      | 只有一個入口才不會有兩條路徑各自演變（F5 不留重複）；已搜尋 `frontend/src`，引用者只有這三個檔案，測試也沒有引用舊匯出 |
| 2   | 維持 issue 的切法：`profile-query.ts` 不在本單，由 #989 的實作單改用共用判斷；它已列為下一個呼叫者                                                                                                                                                                                                                                                                                       | issue 本文明定；規則與 `isAccessLoss` 完全相同，#989 可直接取代                                                        |
| 3   | **完全等價，共用化不改變行為**（逐項核對見下）                                                                                                                                                                                                                                                                                                                                           | 兩者在所有輸入上布林值相同                                                                                             |
| 4   | 本設計只列技術觀察，決定屬 planner 與 tasks：搜尋 `openspec/specs`、`docs/development/rules`、`.claude/agents`、`.claude/skills` 找不到 `isAuthError`、`isAccessLoss`、`use-role-matrix` 的字樣，沒有文件寫死舊入口；`frontend-agent-rules` F5 與 F8 可補一句「失去權限的判斷用 `isAccessLoss`」，`code-reviewer` 可加審查項「不自寫 401／403 判斷」，這些只是新增指引，不是修正過期內容 | 規則文件的「檢查方式：待建置」不得被寫成已強制                                                                         |
| 5   | 沿用 `isAccessLoss`，放在 `api-error.ts`，不另建檔案或 hook                                                                                                                                                                                                                                                                                                                              | 既有三個檔案已使用此名稱，改名只增加差異；它是純判斷，不需要 hook（反應已由 `useAccessLoss` 負責）                     |
| 6   | **不需要 spec delta**；建議 planner 以「本單無 spec delta」說明結論                                                                                                                                                                                                                                                                                                                      | 見下                                                                                                                   |

### 待決 3：逐項核對

`user-error-notice.ts:174` 的 `reactToError` 在判斷前已有 `if (!isApiError(value)) return unexpected(...)` 與 `if (value.kind === "aborted") return ...`，之後才是判斷：`value.kind === "http" && (value.status === 401 || (value.status === 403 && value.code === "PERMISSION_DENIED"))`。共用判斷是 `isApiError && kind === "http" && status === 401`，或 `isApiError && kind === "http" && status === 403 && code === "PERMISSION_DENIED"`。

| 輸入                                                      | 自寫判斷                                      | 共用判斷                          | 等價                             |
| :-------------------------------------------------------- | :-------------------------------------------- | :-------------------------------- | :------------------------------- |
| 非 `ApiError`（含 `null`）                                | 在前一步已回 `unexpected`，不會走到           | `false`                           | 是（前置分支仍在，呼叫順序不變） |
| `kind` 為 `aborted`                                       | 在前一步已回，不會走到                        | `false`                           | 是                               |
| `kind` 為 `network`、`timeout`                            | 非 http，`false`                              | `false`                           | 是                               |
| `kind` 為 `invalidResponse`（有 status 無 code）          | 非 http，`false`（即使 status 為 401 或 403） | `false`                           | 是                               |
| `http`，`status` 為 `null`                                | `false`                                       | `false`                           | 是                               |
| `http` 401，`code` 為 `null` 或任意字串                   | `true`                                        | `true`（`isAuthError` 不看 code） | 是                               |
| `http` 403，`code` 為 `PERMISSION_DENIED`                 | `true`                                        | `true`                            | 是                               |
| `http` 403，`code` 為 `CSRF_FAILED`、`null`、空字串或其他 | `false`                                       | `false`                           | 是                               |
| `http` 404 `NOT_FOUND`、其他 4xx／5xx                     | `false`                                       | `false`                           | 是                               |

結論：兩者在所有輸入上布林值相同，共用化不改變行為；`code === null` 時兩者都以 status 決定（401 為 true、403 為 false）。判斷之後的 `value.kind !== "http" || value.code === null` 分支屬 `unexpected` 的處理，不是本判斷，維持不動。沒有需要維護者決定的行為差異。

### 待決 6：spec delta 的判斷

讀過 `openspec/specs/frontend-api-client`（「拒絕回應分成無權限、找不到與其他」只定義 `classifyRejection` 的三分類，並明寫 401 歸其他；沒有任何一條提到 `isAuthError` 或「失去權限」的判斷與入口）、`frontend-code-boundaries`（只規範 import 方向、唯一 HTTP 出口、型別與 lint；API 層被 features 引用的方向不變，沒有條文寫死判斷的位置）與 `denied-and-not-found-screens`（只寫 `403 PERMISSION_DENIED` 時畫面如何分類）。後台管理頁的行為需求在 `user-management`、`role-settings`，行為不變，也不寫入口。兩個既有判斷本來就沒有對應的 requirement，新增的函式只是它們的組合，因此不改任何既有 requirement，也沒有必須新增的 requirement；`classifyRejection` 的分類（401 歸其他）不變，`isAccessLoss` 不是第四種分類，不應混入該 requirement。若 planner 仍想把「401、403 PERMISSION_DENIED、403 CSRF_FAILED 三種情況」記成可測契約，可在 `frontend-api-client` 以 ADDED requirement 補一條，追溯到 frontend-agent-rules F8 與 security-agent-rules 的 401／403 對照；這是可選，非必要，由 planner 決定。

## 技術待決問題

- 交易、session：不適用（無後端）。
- 效能：不適用；純函式，呼叫成本可忽略。
- 與 #998 的檔案撞車：#998 同樣改 `features/admin`，本單的改動集中在上表六個檔案，且只改 import 與判斷那一行；tasks 應註明合併順序，後合併者 rebase 時以此為準。
