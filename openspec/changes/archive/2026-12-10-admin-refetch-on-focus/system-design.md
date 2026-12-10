# System Design

> change：`admin-refetch-on-focus`（issue #1012，分支 `fix/admin-refetch-on-focus`）。本單是前端修正，**沒有後端異動**：Router、Service、Repository、Model、Pydantic schema、資料模型、錯誤碼與端點授權都不變（見 `api-contract.md`）。以下以前端模組表示設計，不含程式碼。兩件事：一、使用者管理的帳號列表與兩個稽核抽屜，不因瀏覽器視窗重新取得焦點或網路恢復連線而重讀；二、角色設定的操作紀錄抽屜被錯誤提示蓋住時，Esc 直接關抽屜，錯誤提示留在頁面上；兩個稽核抽屜的 Esc 都只經 `onKeyDown` 關一次。程式與函式庫行為的盤點日期是 2026-12-10。

## 設計依據

| 來源                                                                                                                         | 用在哪裡                                                                                                                                                                                                                                                                                                                              |
| :--------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| issue #1012 留言「Esc 的決定更正」（維護者 2026-12-10）                                                                      | Esc 直接關抽屜、錯誤提示留著；只改角色設定，與使用者管理一致；使用者管理的四個對話框與 `design/system/components/toast.md` 不動                                                                                                                                                                                                       |
| 規格 06-01 Q21／S91、06-02 Q39／S77（#1021 寫回，已合併）                                                                    | 面板或抽屜開著、錯誤通知蓋在上面時按 Esc：面板或抽屜關閉，錯誤通知留在頁面上；06-02 另寫正在編輯的內容不受影響。Esc 情境與測試沿用 06-01-S91、06-02-S77 的名稱                                                                                                                                                                        |
| `clarification.md` D1–D5、D7（主 session 2026-12-10 依維護者授權裁定）                                                       | 採方案 A（D1）；`/dev/health` 明寫打開回焦與恢復連線重讀（D2）；接受盤點表第 5、6 列的連帶改變（D3）；離線時自己發起的讀取不算恢復連線重讀（D4）；兩頁的 Esc 測試都斷言錯誤通知仍在（D5）；「提示不分種類」是設計推論（D7）                                                                                                           |
| 規格 07-02 §權限或資料失效 第 4 條、Q12；主規格 `workspace-tabs` Requirement「切回時權限或資料失效顯示攔阻畫面且不自動關閉」 | 系統不主動推播，MUST NOT 在視窗重新取得焦點時重新檢查，狀態只在下一次切回時重新檢查                                                                                                                                                                                                                                                   |
| 規格 06-01 §卡控機制 第 3 條；06-02 §怎麼進來、誰進得來 第 5、9 條；規格 01-05 §每一次操作都用最新的身分判定                 | 被降級或停用的系統管理員在「下一次操作」才被擋下；擋下之後的去處本單不改                                                                                                                                                                                                                                                              |
| 已歸檔 `workspace-tabs` 的 `design.md`「已載入過的頁籤先顯示上次的內容、同時重新檢查」那一段                                 | 切回頁籤的重新檢查靠頁面重新掛載（`refetchOnMount` 配合 `staleTime` 0），兩個方案都不能動它。同一段把「不在回焦時重查」限定在會畫攔阻畫面的查詢，範圍比規格窄，這三處因此漏掉                                                                                                                                                         |
| 已歸檔 `frontend-skeleton` 的 `design.md` D6                                                                                 | `createQueryClient()` 目前只關 `retry`，其他維持函式庫預設                                                                                                                                                                                                                                                                            |
| `design/system/components/toast.md`、`sheet.md` §鍵盤與焦點                                                                  | 提示不因 Esc 關閉；抽屜 Esc 關閉。本單的 Esc 改法兩條都守住                                                                                                                                                                                                                                                                           |
| TanStack Query 5.108（讀 `node_modules` 裡 `query-core` 的原始碼）                                                           | `focusManager` 只聽 `window` 上的 `visibilitychange`；回焦與恢復連線只重讀「已過時」的查詢，沒有資料的查詢即使 `staleTime` 是無限也算過時（只有 `staleTime: 'static'` 例外，本專案沒用）；恢復連線時，暫停中的讀取不論 `refetchOnReconnect` 都會接續；`refetchOnMount`、`refetchOnWindowFocus`、`refetchOnReconnect` 是三個獨立的開關 |

## 分層與類別

後端分層：本次不適用。

前端涉及的模組，依採用的方案 A 畫（clarification D1；兩案的比較見下一節）。標「修改」的才有程式異動：

```mermaid
classDiagram
  class AppProviders {
    <<app/providers.tsx 不改>>
    +一個頁面載入一個 QueryClient，登入前與登入後共用
  }
  class createQueryClient {
    <<app/query-client.ts 方案 A 修改>>
    +queries.retry false
    +queries.refetchOnWindowFocus false 新增
    +queries.refetchOnReconnect false 新增
    +queries.refetchOnMount 不設，維持預設
    +mutations.retry false
  }
  class useUserList {
    <<admin/user-management/use-user-list.ts 方案 A 不改>>
    +useListUsers 帶查詢參數、enabled、placeholderData
  }
  class AuditLogSheet {
    <<admin/audit-log/audit-log-sheet.tsx 修改>>
    +onKeyDown 按 Escape 時 onClose
    +onEscapeKeyDown preventDefault 新增
    +AuditLogContent 以 useListAccountChanges 讀 100 筆
  }
  class RoleAuditLogSheet {
    <<admin/role-settings/role-audit-log-sheet.tsx 修改>>
    +onKeyDown 按 Escape 時 onClose 新增
    +onEscapeKeyDown preventDefault 新增
    +RoleAuditLogContent 以 useInfiniteQuery 讀 listRoleMatrixChanges 每批 20 筆
  }
  class RoleSettingsView {
    <<admin/role-settings/role-settings-view.tsx 不改>>
    +historyOpen boolean
    +onClose 就是 setHistoryOpen false
  }
  class SheetContent {
    <<components/ui/sheet.tsx 不改>>
    +Radix Dialog 的焦點陷阱
    +只有最上層處理 Esc
  }
  class Toast {
    <<components/ui/toast.tsx 不改>>
    +onEscapeKeyDown 一律 preventDefault
  }
  class ExplicitOptOut {
    <<已明寫 false 的讀取，不改>>
    +useRoleMatrix
    +useProfileData
    +useDashboardEntryAccess
    +sessionQueryOptions 只關回焦
    +useFixtureTask 只關回焦
  }
  class HealthStatusPanel {
    <<system-health/health-status-panel.tsx 修改>>
    +useGetHealth 的 query 選項
    +refetchOnWindowFocus true 新增
    +refetchOnReconnect true 新增
  }
  AppProviders --> createQueryClient : 建立
  useUserList ..> createQueryClient : 吃預設
  AuditLogSheet ..> createQueryClient : 吃預設
  RoleAuditLogSheet ..> createQueryClient : 吃預設
  ExplicitOptOut ..> createQueryClient : 自己覆寫，結果相同
  HealthStatusPanel ..> createQueryClient : 明寫覆寫回 true
  AuditLogSheet --> SheetContent
  RoleAuditLogSheet --> SheetContent
  RoleSettingsView --> RoleAuditLogSheet : onClose
  Toast ..> SheetContent : 後出現時成為最上層，攔下 Esc
```

- `createQueryClient()`（方案 A 修改）：查詢的預設加上 `refetchOnWindowFocus: false`、`refetchOnReconnect: false`；`retry` 照舊關掉；`refetchOnMount`、`staleTime`、`gcTime` 不設，維持函式庫預設。檔頭註解「其他維持函式庫預設」改寫成新的整組規則。
- `useUserList`、`AuditLogContent`、`RoleAuditLogContent`：不改，吃預設，不另寫 `false`（D1；見「既有已個別關掉的讀取」）。
- `RoleAuditLogSheet`（修改）：`SheetContent` 加 `onKeyDown`（`event.key === "Escape"` 時呼叫 `onClose`）與 `onEscapeKeyDown`（呼叫 `event.preventDefault()`，取消 Radix 自己的 Esc 關閉），Esc 只經 `onKeyDown` 關一次（見「Esc」節）。
- `AuditLogSheet`（修改）：原本已有 `onKeyDown`，自己是最上層時 Radix 與 `onKeyDown` 各關一次；加上同一個 `onEscapeKeyDown`，改成與角色設定同一條關閉路徑。讀取不改，使用者看到的行為不變。
- `HealthStatusPanel`（修改，D2）：`useGetHealth()` 改傳 `query` 選項 `refetchOnWindowFocus: true`、`refetchOnReconnect: true`，註解寫明理由：`/dev/health` 是開發頁，不在規格 07-02 的範圍內，主規格 `dev-health-page`「等待回應時顯示載入中」以切回分頁為背景更新的例子。這是唯一明寫打開的讀取。
- 沿用、不改：`AppProviders`、`RoleSettingsView`、`components/ui/sheet.tsx`、`components/ui/toast.tsx`，以及已經明寫關掉的讀取。

搜尋紀錄（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- 在 `frontend/src` 與 `e2e` 搜 `refetchOnWindowFocus`、`refetchOnReconnect`、`focusManager`、`onlineManager`、`visibilitychange`：明寫關掉的有 `use-role-matrix.ts`、`use-profile-data.ts`、`use-dashboard-entry-access.ts`（兩個都關），以及 `session-query.ts`、`fixture-store.ts`（只關回焦）。沒有任何共用的「不重讀」設定或 helper；能一次涵蓋全部讀取的地方只有既有的 `createQueryClient()`，所以方案 A 不新增元件。
- 在 `frontend/src/features/admin` 搜 `Escape`：`audit-log-sheet.tsx` 與 `user-management/dialog-lock.ts` 的 `closeEvents` 已用 `onKeyDown` 處理「錯誤提示蓋著也照樣關」。兩個抽屜改用同一寫法（`onKeyDown` 加上取消 Radix 關閉的 `onEscapeKeyDown`），不新增 helper：每個抽屜只有兩個事件處理，抽出來多一層間接，收益不夠（[R4](../../../docs/development/rules/agent-rules.mdx#r4-不過度抽象)、[F5](../../../docs/development/rules/frontend-agent-rules.mdx#f5-重用與不過度抽象)）。
- 產品程式只有一個 `QueryClient`（`app/providers.tsx`），登入前與登入後的頁面共用。測試約 30 個檔以 `createQueryClient()` 建 client，與正式執行同一組預設；`pages/dev-tab-fixtures/fixture-store.test.tsx` 與 `lib/use-access-loss.test.ts` 直接 `new QueryClient()`，不吃這組預設。

### 讀取盤點

產品程式裡的每一個查詢 observer（不含測試與 `api/generated/`）：

| #   | 讀取（operationId）                                                     | 位置                                                                                                                                          | 現在的設定                                                | 回焦、恢復連線時現在會不會重讀                                     | 方案 A（改預設）                                                                                      | 方案 B（只改三處） |
| :-- | :---------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------- | :----------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- | :----------------- |
| 1   | 帳號列表（`listUsers`）                                                 | `features/admin/user-management/use-user-list.ts:74`                                                                                          | `enabled`、`placeholderData`；其餘是預設（`staleTime` 0） | 兩種都重讀；被降級的系統管理員因此被帶離頁面，就是本單的缺陷       | 都不重讀；檔案不改                                                                                    | 都不重讀；檔案要改 |
| 2   | 異動紀錄（`listAccountChanges`）                                        | `features/admin/audit-log/audit-log-sheet.tsx:112`                                                                                            | 全是預設                                                  | 兩種都重讀                                                         | 都不重讀；讀取不改，檔案只為 Esc 而改                                                                 | 同上               |
| 3   | 操作紀錄（`listRoleMatrixChanges`，infinite query）                     | `features/admin/role-settings/role-audit-log-sheet.tsx:105`                                                                                   | 全是預設                                                  | 兩種都重讀，而且把已載入的每一批依序重讀一次                       | 同上；檔案只為 Esc 而改                                                                               | 同上               |
| 4   | 健康檢查（`getHealth`）                                                 | `features/system-health/health-status-panel.tsx:198`（`/dev/health`，只在開發模式）                                                           | 全是預設                                                  | 兩種都重讀                                                         | 明寫打開，兩種照舊重讀（D2）                                                                          | 不變               |
| 5   | 登入頁設定（`getAuthOptions`）                                          | `features/auth/login/login-view.tsx:51`、`features/auth/registration/register-view.tsx:26`、`features/account-profile/use-profile-data.ts:85` | `staleTime` 無限                                          | 平常不重讀；只有讀取失敗（沒有資料）或被標為失效之後，兩種都會再讀 | 失敗後不再自動補讀（見「登入與註冊頁」；D3 接受）                                                     | 不變               |
| 6   | 已儲存的頭像（`getCurrentProfileAvatar`）                               | `features/account-profile/use-saved-avatar.ts:17`（外殼側欄、個人設定）                                                                       | `staleTime` 無限、`gcTime` 0                              | 平常不重讀；下載失敗後兩種都會再試                                 | 下載失敗後不自動再試，照沒有頭像資料時的樣子顯示，直到頭像換版或重新整理；規格沒寫何時再試（D3 接受） | 不變               |
| 7   | 登入狀態（`getCurrentSession`）                                         | `features/auth/session-query.ts:86`（守門、外殼、登入頁、Google 回調頁）                                                                      | `staleTime` 無限、回焦已關                                | 回焦不重讀；恢復連線只在「被標為失效、重查又沒完成」時補讀         | 不補讀；失效後的重查是立刻送出，不靠恢復連線，實際流程沒有差異                                        | 不變               |
| 8   | 夾具任務（`useFixtureTask`，不送請求）                                  | `pages/dev-tab-fixtures/fixture-store.ts:125`（只在開發模式）                                                                                 | `staleTime` 0、回焦已關                                   | 回焦不重讀；恢復連線會重讀，可能提早露出「背景恢復」的結果         | 都不重讀，正好符合夾具頁要示範的「不主動推播」                                                        | 不變               |
| 9   | 權限矩陣（`getRoleMatrix`）                                             | `features/admin/role-settings/use-role-matrix.ts:72`                                                                                          | 兩個都已明寫 `false`                                      | 不重讀                                                             | 不變，明寫的 `false` 保留                                                                             | 不變               |
| 10  | 個人資料、通知設定（`getCurrentProfile`、`getNotificationPreferences`） | `features/account-profile/use-profile-data.ts:72`                                                                                             | 同上                                                      | 不重讀                                                             | 同上                                                                                                  | 不變               |
| 11  | 卡 A 的兩格（`getDashboardEntryAccess`）                                | `features/dashboard/use-dashboard-entry-access.ts:61`                                                                                         | 同上                                                      | 不重讀                                                             | 同上                                                                                                  | 不變               |

兩個方案都不影響的讀取時機：

1. **頁面重新掛載**（進入頁面、切回頁籤）：`refetchOnMount` 維持預設，配合 `staleTime` 0，切回時先畫快取、同時重讀（規格 07-02 §切換頁籤與狀態還原 第 3 條、§權限或資料失效 第 5 條）。修正後，這是三處讀取唯一會自動發生的重新檢查。
2. **使用者的操作**：換查詢鍵（搜尋、篩選、換頁、每頁筆數、開面板或抽屜）、按「重試」（`refetch()`）、捲到底（`fetchNextPage()`）、寫入成功後的失效（`invalidateQueries`，例：`use-user-actions.ts`、`use-matrix-save.ts`）。
3. **命令式的讀取**：`queryClient.query()`（登入狀態重查、個人資料重查、換 Email 重寄），不經 observer。
4. **離線時自己發起的讀取與寫入**：TanStack 先暫停，恢復連線時接續原本那一次（`Query.onOnline` 的 `continue`），不看 `refetchOnReconnect`；暫停中的寫入照舊在恢復連線時送出（`resumePausedMutations`）。這些是使用者自己的操作，結果依後端當下的身分判定。

## 待決問題 4 的提案：改全站讀取的預設

> 已定案：clarification D1 採方案 A；子題由 D2（`/dev/health` 明寫打開）、D3（接受盤點表第 5、6 列的連帶改變）定案。以下保留兩案的比較與理由。

### 兩種做法

|              | 方案 A：改全站讀取的預設                                                                                                                                             | 方案 B：只改三處                                                                       |
| :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| 改哪裡       | `frontend/src/app/query-client.ts` 的 `createQueryClient()` 加兩個 `false`；三個功能檔不必為此改                                                                     | `use-user-list.ts`、`audit-log-sheet.tsx`、`role-audit-log-sheet.tsx` 各加兩個 `false` |
| 涵蓋範圍     | 每一個登入後頁面，包括之後的頁面（例：#730 任務列表）；規格 07-02 §權限或資料失效 第 4 條本來就適用於所有頁籤                                                        | 只有這三處；之後每個新頁面都要自己記得關                                               |
| 連帶改變     | 盤點表第 4–8 列：登入前頁面與頭像在讀取失敗後不再自動補讀，兩個開發頁不再回焦或恢復連線時重讀；其中 `/dev/health` 依 D2 明寫打開，照舊重讀                           | 無                                                                                     |
| 共用層與派工 | 動到 `frontend/src/app/`；依 AGENTS.md「Project Board and Dispatch」的 Dispatch，本單不能與其他產品單同一波平行                                                      | 只動 `features/admin/`，可與模組、功能目錄不重疊的產品單同一波                         |
| 既有測試     | `frontend/src/app/query-client.test.ts:119`「keeps the other TanStack Query defaults」以等值鎖住整組預設，要改成新的整組值；盤點時沒有其他測試依賴回焦或恢復連線重讀 | 不用改                                                                                 |
| 文件         | `query-client.ts` 的檔頭註解；`frontend-routes.mdx` §前端骨架 › 單一 HTTP 邊界 那一句（兩案都要的兩個頁面元件列，ui-ux 已改好；見「常駐文件異動」）                  | 兩個頁面元件列，ui-ux 已改好                                                           |
| 漏掉的風險   | 要回焦更新的讀取得明寫 `true`，預設本身由測試鎖住                                                                                                                    | 新頁面忘了關，沒有任何測試或檢查會發現；這三處就是這樣漏掉的                           |

### 登入與註冊頁

- 登入頁與註冊頁只有兩個讀取：登入頁設定（`getAuthOptions`）與登入狀態（`getCurrentSession`），都設 `staleTime` 無限，平常回焦、恢復連線本來就不重讀。改預設只改變一種情況：開頁時登入頁設定讀取失敗（沒有資料）之後。
- **登入頁**：讀取失敗時不畫 Google 按鈕、「或」分隔線與「前往註冊」整列，也不顯示橫幅（`login-view.tsx` 的註解）。現在回焦或恢復連線會再讀一次，讀到時這三樣會自己出現；改預設後要重新進入或重新整理才出現。Email 與密碼登入不受影響。主規格 `account-login`「登入頁依部署能力顯示入口」沒有寫讀取失敗後何時再讀，所以這是規格之外的自動恢復被拿掉。
- **註冊頁**：讀取失敗時先顯示四欄表單，由送出的結果決定後續（主規格 `self-registration`「註冊頁依部署設定顯示表單或說明卡」）。現在回焦或恢復連線再讀成功、而這個部署沒有寄信服務時，表單會在使用者填到一半時換成「目前不開放自行註冊」說明卡，已填的內容跟著不見。改預設後不會發生，與「由送出的結果決定後續」一致。
- 忘記密碼、重設密碼、兩個驗證信落地頁沒有查詢 observer（只有寫入；驗證信落地頁另有命令式的登入狀態重查，不受預設影響）；Google 回調頁只讀登入狀態（盤點表第 7 列）。這幾頁不受影響。
- 結論：登入前頁面不在規格 07-02 的範圍內，但改預設對它們的影響只剩「讀取失敗後的自動補讀」，註冊頁還因此更貼近自己的規格。跟著新預設，不另開例外（技術待決 3，clarification D3 接受）。

### 既有已個別關掉的讀取

- 盤點表第 9–11 列，以及第 7、8 列的明寫設定都保留，不改那些檔：
  - 方案 A 下它們變成多餘但無害，留著也就地記下「這裡刻意不重讀」與理由；
  - 刪掉會讓改動擴散到個人設定、儀表板、登入與開發頁，增加與其他單撞檔的機會，也不在 issue 的工作項裡（[R3](../../../docs/development/rules/agent-rules.mdx#r3-最小變更)）；
  - `fixture-store.test.tsx` 直接 `new QueryClient()`，驗的正是 `fixture-store.ts` 明寫的 `false`，刪掉會讓那支測試失去意義。
- 方案 A 下，三個目標讀取**不**另外明寫 `false`：預設由 `query-client.test.ts` 鎖住，各頁的效果由各自先失敗的測試證明；兩處都寫，就有兩個真相。

### 建議：方案 A（D1 採用）

1. **規則本來就是全站的**：規格 07-02 §權限或資料失效 第 4 條、Q12 與主規格 `workspace-tabs` 的 MUST NOT 適用於每一個頁籤，預設就該表達它，要例外的讀取再明寫打開。
2. **它堵住的是漏掉的機制，不只這三個**：當初的實作規則只要求「會畫攔阻畫面的查詢」自己關，於是這三處漏掉；方案 B 修好三處，下一個新頁面仍會漏，而且沒有任何檢查會發現。
3. **連帶改變小、可以逐一列出**：盤點表第 4–8 列就是全部。登入前頁面只剩讀取失敗後的補讀；註冊頁因此更符合它的規格；夾具頁因此更符合它要示範的規則。
4. **代價可控**：要改的既有測試只有一條等值斷言；動到共用層的代價是這一波不與其他產品單平行。

方案 B 的寫法（D1 未採用，留作比較）：三處各加 `refetchOnWindowFocus: false`、`refetchOnReconnect: false`，分別放在 `useListUsers` 第二個參數的 `query`（與 `enabled`、`placeholderData` 並列）、`useListAccountChanges(userId, params, { query })` 的第三個參數、`useInfiniteQuery` 的選項。各頁測試與方案 A 相同，`query-client.test.ts` 不動；之後的頁面只能靠審查記得。

### issue 工作項的對應

依 issue 目前的工作項順序；做法照 D1 採用的方案 A。

| 工作項                                                               | 做法                                                                                                             | 證明                                                                                                    |
| :------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| 全站讀取預設改成回焦、恢復連線都不重讀，`/dev/health` 明寫保留原行為 | `createQueryClient()` 加兩個 `false`；`HealthStatusPanel` 明寫兩個 `true`（D2）；連帶改變見盤點表第 5–8 列（D3） | `query-client.test.ts` 的預設值與三支行為測試；`health-status-panel.test.tsx` 的守門測試                |
| 使用者列表關掉回焦與恢復連線時的重讀                                 | 由新預設做到，`use-user-list.ts` 不改                                                                            | `user-list.test.tsx` 先失敗的測試                                                                       |
| 操作紀錄抽屜關掉回焦與恢復連線時的重讀                               | 同上，`role-audit-log-sheet.tsx` 的讀取不改                                                                      | `role-audit-log-sheet.test.tsx` 先失敗的測試                                                            |
| 異動紀錄抽屜確認讀取設定並關掉                                       | 同上，`audit-log-sheet.tsx` 的讀取不改（確認結果：全用預設）                                                     | `audit-log-sheet.test.tsx` 先失敗的測試                                                                 |
| 操作紀錄抽屜被錯誤提示蓋住時 Esc 直接關抽屜                          | `RoleAuditLogSheet` 加 `onKeyDown` 與取消 Radix 關閉的 `onEscapeKeyDown`；`AuditLogSheet` 改成同一條關閉路徑     | `role-audit-log-sheet.test.tsx` 先失敗的 06-02-S77 測試；兩個抽屜的 Esc 測試都鎖住 `onClose` 只呼叫一次 |
| 修正兩個沒有真的驗到「回焦不重讀」的既有測試                         | 改成讓 `window` 收到 `visibilitychange`（技術待決 4）                                                            | 先失敗的證明方式見 clarification §交給後續產出 › design                                                 |
| 每一項都有先失敗、修正後通過的測試                                   | 見「失敗測試先行計畫」                                                                                           | —                                                                                                       |

「用 spec-writing 把 Esc 規則寫回規格 06-01、06-02」那一項已由 #1021 完成並合併（06-01 Q21／S91、06-02 Q39／S77），不在本設計。

## Esc：錯誤提示蓋在操作紀錄抽屜上

### 現況的成因

- Radix 的疊層（`DismissableLayer`）只讓**最上層**處理 Esc：最上層在 `document` 的擷取階段聽 `keydown`。
- 錯誤提示也是一層。它在抽屜之後掛上時就是最上層；`components/ui/toast.tsx` 依 toast.md §鍵盤與焦點 在 `onEscapeKeyDown` 呼叫 `preventDefault`，提示不關；抽屜不是最上層，Radix 不替它處理，所以什麼都沒關。
- 使用者管理的面板（`audit-log-sheet.tsx`）與四個對話框（`dialog-lock.ts` 的 `closeEvents`）另外在內容元素上掛 `onKeyDown`：`keydown` 從抽屜裡的焦點冒泡上來時照樣呼叫 `onClose`，所以提示蓋著也關得掉。角色設定的 `RoleAuditLogSheet` 少了這一段。
- 使用者管理的面板在自己是最上層時（沒有提示，或提示先出現），Radix 以 `onOpenChange(false)` 關一次，同一個 `keydown` 冒泡到 `onKeyDown` 再關一次，一次 Esc 呼叫兩次 `onClose`。`onClose` 只把 state 設回關閉，畫面上看不出來。

### 改法

- `RoleAuditLogSheet` 的 `SheetContent` 加上兩個處理：`onKeyDown` 在 `event.key === "Escape"` 時呼叫 `onClose`；`onEscapeKeyDown` 呼叫 `event.preventDefault()`，取消 Radix 自己的 Esc 關閉。Esc 只經 `onKeyDown` 這一條路徑關抽屜。
- `AuditLogSheet` 加上同一個 `onEscapeKeyDown`，與角色設定走同一條路徑，不再一次 Esc 關兩次；使用者看到的行為不變。
- **單一路徑，兩種先後順序都只關一次**：
  - 提示後出現（提示是最上層）：提示的 `onEscapeKeyDown` 擋下 Esc，抽屜不是最上層，Radix 不處理它；同一個 `keydown` 冒泡到 `onKeyDown` 關抽屜。
  - 提示先出現、再開抽屜，或沒有提示（抽屜是最上層）：Radix 先呼叫抽屜的 `onEscapeKeyDown`，它呼叫 `preventDefault`，Radix 就不經 `onOpenChange` 關抽屜；同一個 `keydown` 冒泡到 `onKeyDown` 關一次。
  - 不論哪一種，同一次 Esc 只呼叫一次 `onClose`；提示都留著，錯誤提示只能用它自己的關閉鈕關掉。
- **不用 `event.defaultPrevented` 判斷 Radix 關過沒有**：抽屜是最上層時，Radix 處理後自己會 `preventDefault`；提示是最上層時，提示的 `onEscapeKeyDown` 也會 `preventDefault`。兩種情況到了 `onKeyDown` 都是 true，分不出 Radix 有沒有關過（design.md D4）。
- **不分提示種類**：`onKeyDown` 不看上面是哪一種提示；會自動消失的成功、提示、警告在顯示期間同樣是最上層，結果與錯誤提示相同。這與使用者管理現在的處理一樣，也與 `ui-design.md` §互動：Esc 與提示 一致。這一點是設計推論，不是維護者決議：留言「Esc 的決定更正」與 06-01 Q21、06-02 Q39 都只寫錯誤通知（clarification D7）。
- **焦點與草稿**：抽屜卸載時 `onCloseAutoFocus` 把焦點交回「操作紀錄」，與點「關閉」相同；關抽屜不碰草稿與編輯狀態（規格 06-02 §操作紀錄抽屜 第 8 條、06-02-S63 照舊成立）。
- **前提**：Esc 在焦點位於抽屜內時按，`onKeyDown` 才收得到。抽屜開著時 Radix 的焦點陷阱讓焦點留在裡面；Radix 自己的關閉已取消，這也是 Esc 能關抽屜的唯一條件。

### 不改的部分

- `components/ui/toast.tsx`：提示照舊不因 Esc 關閉，toast.md 不改。
- `components/ui/sheet.tsx`：不把這個行為推到所有抽屜，只改兩個稽核抽屜。
- 使用者管理的四個對話框（`dialog-lock.ts` 的 `closeEvents`）：維護者裁定不動，提示蓋著時 Esc 本來就會關。它們沒有提示時同樣由 Radix 與 `onKeyDown` 各關一次；`onClose` 只把 state 設回關閉，畫面上看不出來。要不要比照兩個抽屜改，不在本單決定。

## 關鍵情境

情境標題沿用既有的 Scenario 名稱：回焦用主規格 `workspace-tabs` 的「視窗回焦時不重新檢查」，恢復連線用主規格 `account-profile` 的「恢復連線時不重讀」，切回頁籤用規格 07-02-S28。planner 寫 `user-management`、`role-settings` 的 delta 時，建議沿用同名，並在 Then 寫出各頁的結果。Esc 用 #1021 寫回的驗收標準名稱：06-02-S77「錯誤通知蓋在操作紀錄抽屜上時按 Esc」；使用者管理的對應條 06-01-S91「錯誤通知蓋在異動紀錄面板上時按 Esc」畫面行為現況已符合；面板改成與下圖同一條關閉路徑，不另畫圖。圖畫到讀取 hook 或頁面狀態為止，不畫畫面。

### Scenario: 視窗回焦時不重新檢查

```mermaid
sequenceDiagram
  participant W as 瀏覽器視窗
  participant FM as focusManager（TanStack）
  participant QC as QueryClient（createQueryClient）
  participant H as 讀取 hook（帳號列表、異動紀錄、操作紀錄）
  participant API as apiFetch（唯一出口）
  participant BE as 後端
  Note over H,BE: 畫面已顯示資料，面板或抽屜可能開著，快取的資料已過時（staleTime 0）
  W->>FM: window 收到 visibilitychange，文件可見
  FM->>QC: onFocus
  QC->>H: 逐一詢問 observer 的 shouldFetchOnWindowFocus
  alt 修正前：refetchOnWindowFocus 是函式庫預設 true
    H->>API: 重讀 listUsers、listAccountChanges，或 listRoleMatrixChanges 已載入的每一批
    API->>BE: GET /api/v1/...
    opt 這個人已被降為平台成員
      BE-->>API: 403 PERMISSION_DENIED
      API-->>H: ApiError
      H->>H: isAccessLoss 為真，onAccessLost：清快取、使 getCurrentSession 失效，守門把人導回儀表板
    end
  else 修正後：refetchOnWindowFocus 為 false（D1 採用的全站預設）
    QC-->>H: 不重讀
    Note over H: 沒有送出任何請求，畫面、面板與抽屜維持原樣
  end
```

### Scenario: 恢復連線時不重讀

```mermaid
sequenceDiagram
  participant W as 瀏覽器
  participant OM as onlineManager（TanStack）
  participant QC as QueryClient（createQueryClient）
  participant H as 讀取 hook（帳號列表、異動紀錄、操作紀錄）
  participant API as apiFetch（唯一出口）
  W->>OM: window 收到 offline
  W->>OM: window 收到 online
  OM->>QC: onOnline，先送出暫停中的寫入
  QC->>H: 逐一檢查查詢
  opt 有離線時使用者自己發起、被暫停的讀取（例：開面板、換頁、按重試）
    QC->>API: 接續原本那一次讀取，不看 refetchOnReconnect
    API-->>H: 結果，依後端當下的身分判定
  end
  alt 修正前：refetchOnReconnect 是函式庫預設 true，資料已過時
    H->>API: 重讀
  else 修正後：refetchOnReconnect 為 false
    Note over H: 不重讀；先前讀取失敗的畫面維持錯誤說明與「重試」，等使用者自己按
  end
```

### Scenario: 切回已載入過的頁籤時發現失去權限

這條路徑兩個方案都不動，畫出來是為了標明修正後它仍是三處讀取唯一會自動發生的重新檢查。

```mermaid
sequenceDiagram
  actor A as 系統管理員 A
  participant Tabs as 工作頁籤（AppShellLayout）
  participant P as UserManagementView
  participant H as useUserList
  participant QC as QueryClient
  participant API as apiFetch
  participant BE as 後端 listUsers
  participant G as RequireSystemAdminRoute（守門）
  Note over A,BE: A 停在別的頁籤時被降為平台成員。使用者管理頁沒有掛載，快取還在（gcTime 內）
  A->>Tabs: 切回「使用者管理」頁籤
  Tabs->>P: 重新掛載
  P->>H: useListUsers，同一個查詢鍵
  H->>QC: 先交出快取裡上次的列表
  QC->>API: refetchOnMount（staleTime 0，兩個方案都不動）
  API->>BE: GET /api/v1/users
  BE-->>API: 403 PERMISSION_DENIED
  API-->>H: ApiError
  H->>H: isAccessLoss 為真，onAccessLost
  H->>QC: 清掉 listUsers、listAccountChanges 的快取，使 getCurrentSession 失效
  QC->>G: 重查登入狀態，系統角色已是平台成員
  G-->>A: 以取代歷史紀錄的方式導回儀表板（06-01 §卡控機制 第 3 條）
  Note over P,G: 角色設定頁同一條路徑；仍是系統管理員卻被角色設定拒絕時改畫無權限畫面（06-02 §怎麼進來、誰進得來 第 9 條）
```

### Scenario: 錯誤通知蓋在操作紀錄抽屜上時按 Esc

```mermaid
sequenceDiagram
  actor U as 系統管理員
  participant DL as Radix 疊層（DismissableLayer）
  participant T as 錯誤提示（Toast）
  participant SC as 抽屜內容（RoleAuditLogSheet 的 SheetContent）
  participant V as RoleSettingsView
  Note over U,V: 操作紀錄抽屜開著，焦點在抽屜內（Radix 焦點陷阱）
  U->>DL: 按下 Esc，document 擷取階段只交給最上層
  alt 錯誤提示在抽屜之後出現（提示是最上層）
    DL->>T: onEscapeKeyDown
    T->>T: preventDefault，提示不關（toast.md §鍵盤與焦點）
    Note over DL,SC: 抽屜不是最上層，Radix 不替它處理；修正前到這裡為止，什麼都沒關
  else 沒有提示，或提示比抽屜先出現（抽屜是最上層）
    DL->>SC: onEscapeKeyDown
    SC->>SC: preventDefault，Radix 不經 onOpenChange 關抽屜（本次新增）
  end
  U->>SC: 同一個 keydown 從抽屜裡的焦點冒泡上來
  SC->>V: onKeyDown，key 是 Escape 時呼叫 onClose（本次新增），兩種情況都只有這一次
  V->>V: setHistoryOpen(false)
  Note over T: 錯誤提示留在頁面上，只能用它的關閉鈕關掉
  Note over V: 抽屜卸載，onCloseAutoFocus 把焦點交回「操作紀錄」，草稿與編輯狀態不受影響
```

## 失敗測試先行計畫

每一列標「修正前失敗」的測試，都要先在修正前的程式上跑一次、確認失敗，再修。兩條 Esc 用規格的正式名稱（06-01-S91、06-02-S77），其餘案例名稱是暫名，依 planner 的 Scenario 名稱定稿。

| 測試檔                                                                    | 案例                                            | 操作                                                                                                                                                                                                                                    | 斷言                                                                                                                                             | 修正前                                                            |
| :------------------------------------------------------------------------ | :---------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| `frontend/src/app/query-client.test.ts`（方案 A）                         | 預設值                                          | 取 `getDefaultOptions()`                                                                                                                                                                                                                | 等於 `{ queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false }, mutations: { retry: false } }`（改寫第 119 行那一條） | 失敗                                                              |
| 同上                                                                      | 回焦不重讀                                      | 以 `createQueryClient()` 讀健康檢查，讀到後派送回焦                                                                                                                                                                                     | 完成的請求仍是 1 次                                                                                                                              | 失敗                                                              |
| 同上                                                                      | 恢復連線不重讀                                  | 派送 `offline` 再 `online`                                                                                                                                                                                                              | 完成的請求仍是 1 次                                                                                                                              | 失敗                                                              |
| 同上                                                                      | 重新掛載照常重讀                                | 卸載後以同一個 client 再掛載                                                                                                                                                                                                            | 完成的請求變成 2 次                                                                                                                              | 通過（守門用，防止連 `refetchOnMount` 一起關掉）                  |
| `frontend/src/features/system-health/health-status-panel.test.tsx`        | 回焦、恢復連線照舊重讀（D2）                    | 面板讀到結果後，分別派送回焦與 `offline` 再 `online`                                                                                                                                                                                    | 每派送一次，健康檢查的請求多 1 次                                                                                                                | 通過（守門用：只改預設、漏了明寫的 `true` 時會失敗）              |
| `frontend/src/features/admin/user-management/user-list.test.tsx`          | 被降級的系統管理員視窗回焦時不被帶離頁面        | 比照同檔 06-01-S06 那支：第一次回列表，之後的讀取回 `403 PERMISSION_DENIED`；不改篩選，改派送回焦                                                                                                                                       | 沒有新的 `/api/v1/users` 請求、列表還在、`getCurrentSession` 沒有被標為失效、沒有提示                                                            | 失敗                                                              |
| 同上                                                                      | 恢復連線時不重讀帳號列表                        | 派送 `offline` 再 `online`                                                                                                                                                                                                              | 同上                                                                                                                                             | 失敗                                                              |
| 同上                                                                      | 讀取失敗後恢復連線，停在錯誤與重試              | 第一次讀取回 `500 INTERNAL_ERROR`、之後回列表（比照同檔「shows ST-02 with 重試」那支）；錯誤說明與「重試」出現後，對 `window` 派送 `offline` 再 `online`                                                                                | 沒有新的 `/api/v1/users` 請求；錯誤說明與「重試」仍在，沒有換成列表                                                                              | 失敗                                                              |
| `frontend/src/features/admin/audit-log/audit-log-sheet.test.tsx`          | 異動紀錄面板回焦、恢復連線時不重讀              | 開面板、等紀錄出現，分別派送兩種事件                                                                                                                                                                                                    | `historyRequests` 不增加、紀錄還在                                                                                                               | 失敗                                                              |
| 同上                                                                      | 讀取失敗後恢復連線，停在錯誤與重試              | 開面板，第一次讀取回 `500 INTERNAL_ERROR`、之後回紀錄（比照同檔「shows ST-02 with 重試」那支）；錯誤說明與「重試」出現後，對 `window` 派送 `offline` 再 `online`                                                                        | `historyRequests` 不增加；面板開著，錯誤說明與「重試」仍在，沒有換成紀錄                                                                         | 失敗                                                              |
| 同上                                                                      | 沒有提示時按 Esc 只關一次                       | 面板開著、沒有提示，焦點在面板的「關閉」上按 Esc                                                                                                                                                                                        | `onClose` 只被呼叫一次                                                                                                                           | 失敗（Radix 與 `onKeyDown` 各關一次）                             |
| 同上                                                                      | 錯誤通知蓋在異動紀錄面板上時按 Esc（06-01-S91） | 既有「the panel under an error toast」那支（提示後出現）補上 Scenario ID；同一個 harness 另加「提示先出現、再開面板」；另有一支走真實頁面（提示後出現）                                                                                 | 面板關閉、錯誤通知仍在（D5）；harness 兩支另斷言 `onClose` 只被呼叫一次                                                                          | 提示後出現的兩支：通過；提示先出現：失敗（關兩次）                |
| `frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx` | 操作紀錄抽屜回焦、恢復連線時不重讀              | 開抽屜、捲到底讀第二批，分別派送兩種事件                                                                                                                                                                                                | `historyReads` 不增加（修正前會把兩批都重讀）、紀錄還在                                                                                          | 失敗                                                              |
| 同上                                                                      | 讀取失敗後恢復連線，停在錯誤與重試              | 開抽屜，第一批讀取回 `500 INTERNAL_ERROR`（比照同檔 06-02-S63 那支的錯誤回應）、之後回紀錄；錯誤說明、追蹤碼與「重試」出現後，對 `window` 派送 `offline` 再 `online`                                                                    | `historyReads` 不增加；抽屜開著，錯誤說明、追蹤碼與「重試」仍在                                                                                  | 失敗                                                              |
| 同上                                                                      | 下一批讀取失敗後恢復連線，停在錯誤與重試        | 比照同檔「keeps the loaded records and puts the error at the list's end when the next page fails」：第一批 20 筆讀到後捲到底，第二批回 `500 INTERNAL_ERROR`；列表末端的錯誤說明與「重試」出現後，對 `window` 派送 `offline` 再 `online` | `historyReads` 不增加；已載入的 20 筆、列表末端的錯誤說明與「重試」仍在                                                                          | 失敗                                                              |
| 同上                                                                      | 沒有提示時按 Esc 只關一次                       | 抽屜開著、沒有提示，焦點在抽屜的「關閉」上按 Esc                                                                                                                                                                                        | `onClose` 只被呼叫一次                                                                                                                           | 通過（守門用：只加 `onKeyDown`、沒有取消 Radix 的關閉時會關兩次） |
| 同上                                                                      | 錯誤通知蓋在操作紀錄抽屜上時按 Esc（06-02-S77） | 比照 `audit-log-sheet.test.tsx`「the panel under an error toast」的寫法：抽屜開著、錯誤通知後出現，焦點在抽屜的「關閉」上按 Esc                                                                                                         | `onClose` 只被呼叫一次、錯誤通知仍在（D5）                                                                                                       | 失敗                                                              |
| 同上（建議）                                                              | 同上，走真實頁面                                | `renderRoleSettings`：儲存進行中開抽屜（「操作紀錄」在儲存中仍可按），儲存失敗、錯誤提示出現後按 Esc                                                                                                                                    | 抽屜關閉、錯誤提示仍在、焦點回到「操作紀錄」、編輯中的格子還在                                                                                   | 失敗                                                              |
| 同上（守門）                                                              | 錯誤通知先出現、再開抽屜時按 Esc（06-02-S77）   | 先讓錯誤提示出現，再開抽屜、按 Esc；harness 與真實頁面各一支                                                                                                                                                                            | 抽屜關閉、錯誤提示仍在；harness 那支另斷言 `onClose` 只被呼叫一次                                                                                | 通過（守門用：同上）                                              |

讀取失敗那四列在修正前失敗的原因：讀取失敗、沒有資料的查詢一律算過時，函式庫預設在恢復連線時就重讀，錯誤說明先換成載入中；下一批失敗時，已載入的批次也已過時（`staleTime` 0），會整個重讀，讀到後列表末端的錯誤說明跟著消失。兩種情況請求數都會增加。

事件的派送方式。新測試一律照這樣寫；先失敗的那一次也證明事件真的送到了 TanStack：

- **回焦**：`window.dispatchEvent(new Event("visibilitychange"))`，jsdom 的 `document.visibilityState` 是 `visible`。TanStack 5 只聽 `window` 上的 `visibilitychange`：在 `document` 上派送不帶 `bubbles: true` 的事件到不了 `window`，`window` 的 `focus`、`blur` TanStack 也不聽，用這些寫的測試永遠通過。2026-12-10 以本 repo 的 jsdom 31 驗證過：`document` 上不冒泡的 `visibilitychange` 不會觸發 `window` 的監聽，帶 `bubbles: true` 或直接派送到 `window` 才會。
- **恢復連線**：`window.dispatchEvent(new Event("offline"))` 再派送 `online`；`onlineManager` 是模組層級的單例，`afterEach` 以 `onlineManager.setOnline(true)` 還原（比照 `frontend/src/app/profile-page.test-helper.tsx`）。
- **數請求**：派送後先等一個巨集任務（比照 `frontend/src/pages/dashboard/dashboard-page.test.tsx` 的 60 毫秒），再以 MSW 的 `request:start` 計數斷言沒有增加；三個系統管理的測試檔與 `health-status-panel.test.tsx` 都已經這樣數請求。

既有測試照舊要通過：06-01-S06、S07 的元件與端對端測試（觸發是改篩選與停用帳號）、工作頁籤的切回測試、個人設定與儀表板的回焦測試。技術待決 4 改好的兩支回焦測試修正後照樣通過，它們的先失敗另外證明，做法見 clarification §交給後續產出 › design。

## 常駐文件異動

本次無常駐文件異動：sd 負責的 `docs/diagrams/architecture/backend-modules.mdx` 不動，沒有後端模組變更。

前端常駐文件 `docs/diagrams/architecture/frontend-routes.mdx` 依它的「誰改、什麼時候改」歸 ui-ux（規劃）與 frontend-developer（依實作校正）。ui-ux 已在 ed5cad25 改好兩個方案都需要的部分：§頁面與功能元件 的 `UserManagementPage`、`RoleSettingsPage` 兩列寫明讀取時機與 Esc。剩下的只有方案 A 才需要：§前端骨架 › 單一 HTTP 邊界「`createQueryClient()` 把查詢與寫入的 `retry` 都關掉」那一句補上兩個新預設，由改 `query-client.ts` 的實作 task 同步，與 `ui-design.md` §常駐文件異動 的說法一致。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無 `backend/app/core/` 共用元件異動。方案 A 會改前端共用層 `frontend/src/app/query-client.ts` 的 `createQueryClient()`，比照這一節的五個欄位說明它的介面：

- **例外**：不丟例外，只回一個設好預設的 `QueryClient`。讀取本身的失敗照舊由 `apiFetch` 轉成 `ApiError`，與這組預設無關。
- **同步或非同步**：同步的工廠函式。兩個新預設只決定 observer 在瀏覽器事件（`window` 的 `visibilitychange`、`online`）發生時要不要自己重讀。
- **失敗後誰負責再讀**：讀取失敗後，不會因回焦或恢復連線自動再讀；再讀由使用者（「重試」）、頁面重新掛載（進入或切回頁籤）或寫入成功後的失效負責。離線時自己發起的讀取由 TanStack 暫停、恢復連線時接續，不受預設影響。
- **生命週期與邊界**：正式執行時一個頁面載入一個 client（`app/providers.tsx`），登入前與登入後的頁面共用；測試以 `createQueryClient()` 各自建立，直接 `new QueryClient()` 的測試不吃這組預設。observer 的選項可以覆寫預設：某個讀取真的需要回焦更新時，在自己的 hook 明寫 `true`，並在註解寫出理由。
- **下一個已知呼叫者**：之後的登入後頁面直接沿用，例如 #730 任務列表的讀取不必再逐處關掉（交接見 clarification P4）。`/dev/health` 依 D2 明寫打開，是目前唯一的例外。

## 權限檢查點

- **授權不變，仍在後端**：三個讀取端點都由後端在 Router 之前以 `require_permission` 判定，以資料庫當下的角色為準：`listUsers`、`listAccountChanges` 要 `admin.user_management.view`；`listRoleMatrixChanges` 同時要 `admin.role_settings.view` 與 `admin.role_settings.manage`。對到 PRD §權限矩陣「06 使用者管理」系統管理員 `R`、「06 角色設定」系統管理員 `R/E`，平台成員都是 `—`。本單不新增也不放寬任何權限。
- **「下一次操作」才擋**：前端只是少送背景的重讀，後端每一次請求照樣驗（規格 06-01 §卡控機制 第 3 條、06-02 §怎麼進來、誰進得來 第 5 條、01-05 §每一次操作都用最新的身分判定）。被降級者畫面上留著的，是他降級前合法讀到的內容，直到他下一次操作或切回頁籤才被擋下，這正是規格要的時機，不是新的資料外露。
- **欄位遮蔽**：不變，三個端點的遮蔽依 `docs/diagrams/architecture/endpoint-authorization.mdx` 各自那一列。
- **Esc**：與角色無關；兩個稽核抽屜都只有系統管理員進得來。
- **測試集答案**：不涉及。系統管理頁標記員到不了（PRD 平台成員 `—`），三個回應都不讀任務、資料集或答案。

## system-analysis 待決問題的處理

| #   | 狀態                                                                                  | 本檔的處理                                                                                                                          |
| :-- | :------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 已定案（維護者 2026-12-10，issue #1012 留言「Esc 的決定更正」；06-01 Q21、06-02 Q39） | Esc 直接關抽屜，錯誤提示留在頁面上，提示照舊不吃 Esc；行為上只改角色設定，使用者管理的面板只在程式上改成同一條關閉路徑。見「Esc」節 |
| 2   | 已定案（同上）                                                                        | 不分先後：提示先出現或後出現，Esc 都關抽屜、提示留著                                                                                |
| 3   | 已定案（同上）                                                                        | 使用者管理的四個對話框不動，本來就是這個行為                                                                                        |
| 4   | 已定案（clarification D1：方案 A）                                                    | 採方案 A，見「待決問題 4 的提案」；子題依 D2（`/dev/health` 明寫打開）、D3（接受連帶改變）定案，見技術待決 2、3                     |
| 5   | 已定案（#1021 已合併）                                                                | Esc 規則已寫回 06-01 Q21／S91、06-02 Q39／S77；本檔 Esc 情境與測試用 06-02-S77 的正式名稱「錯誤通知蓋在操作紀錄抽屜上時按 Esc」     |

## 技術待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                           | 建議                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 影響                                                                                                                                                                             | 狀態                                                     |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| 1   | 待決 4：改全站讀取的預設，還是只改三處                                                                                                                                                                                                                                                                         | 方案 A：`createQueryClient()` 預設 `refetchOnWindowFocus: false`、`refetchOnReconnect: false`；三個目標讀取不另寫 `false`，既有已明寫的保留                                                                                                                                                                                                                                                                                                                                                | 改動位置、能否與其他產品單同一波平行、`query-client.test.ts`、`frontend-routes.mdx`                                                                                              | 已決：方案 A（clarification D1）                         |
| 2   | 方案 A 下，`/dev/health` 的健康檢查要不要明寫打開回焦與恢復連線重讀                                                                                                                                                                                                                                            | 明寫 `refetchOnWindowFocus: true`、`refetchOnReconnect: true`，保留原行為；`dev-health-page` 不出 delta。理由：它是開發頁，不在登入後外殼與規格 07-02 的範圍內；主規格 `dev-health-page`「等待回應時顯示載入中」舉的背景更新例子就是「切回分頁」，保留就不必改那份規格                                                                                                                                                                                                                     | 多改 `features/system-health/health-status-panel.tsx`；`health-status-panel.test.tsx` 加守門測試，鎖住回焦與恢復連線照舊重讀；`frontend-api-client` 的新條文容許單一讀取明寫例外 | 已決：明寫打開（clarification D2）                       |
| 3   | 方案 A 下登入前頁面與頭像的行為改變（盤點表第 5、6 列）                                                                                                                                                                                                                                                        | 接受：登入頁設定讀取失敗後，登入頁的 Google 按鈕與「前往註冊」不再自己出現，要重新進入或重新整理；註冊頁的表單不再填到一半被換成說明卡；頭像下載失敗後不再自動重試。PR 說明列出這些連帶改變                                                                                                                                                                                                                                                                                                | 登入頁少一個規格沒寫的自動恢復；註冊頁更貼近 `self-registration`；頭像要等換版或重新整理                                                                                         | 已決：接受（clarification D3）                           |
| 4   | 既有兩支「回焦不重查」測試的事件到不了 TanStack：`frontend/src/app/app-shell-layout.test.tsx:260` 與 `e2e/app-shell/workspace-tabs.spec.ts:741` 在 `document` 上派送不冒泡的 `visibilitychange`，另外的 `window` `focus`、`blur` TanStack 不聽。兩支其實沒有觸發回焦，被測的查詢設定改成會回焦重讀時也不會失敗 | 不論方案都在本單修：issue 已列為工作項「修正兩個沒有真的驗到『回焦不重讀』的既有測試」。改成派送到 `window`（或在 `document` 上帶 `bubbles: true`），各一行；端對端的「視窗回焦時不重新檢查」改完才真的守住 07-02 §權限或資料失效 第 4 條。被測的讀取本來就不回焦重讀，修好的測試照樣通過，先失敗的證明方式見 clarification §交給後續產出 › design                                                                                                                                         | 多改兩個測試檔，不影響產品程式                                                                                                                                                   | 已決：不論方案都修（issue 工作項；clarification P6）     |
| 5   | system-analysis 有幾處仍是更正前的 Esc 描述：§需求依據「§併入」那一列、§範圍 第 3 點、§業務流程 最後的「Esc 順序」段（「第一次 Esc 先關通知、第二次才關抽屜」「改使用者管理那邊」）、§需求矛盾 第 1–3 點；待決 1–3、5 也仍標「待決」                                                                           | 明確問題，交回 sa 依留言「Esc 的決定更正」回修                                                                                                                                                                                                                                                                                                                                                                                                                                             | proposal 與 specs 引用 system-analysis 時不會抄到舊的決定                                                                                                                        | 已解決：sa 已在 674dbe27 回修                            |
| 6   | 情境標題與 specs 的落點                                                                                                                                                                                                                                                                                        | 回焦、恢復連線、切回頁籤沿用既有名稱；Esc 用 #1021 寫回的正式名稱：06-02-S77「錯誤通知蓋在操作紀錄抽屜上時按 Esc」，使用者管理對應 06-01-S91「錯誤通知蓋在異動紀錄面板上時按 Esc」。依 D1，planner 在 `frontend-api-client` 新增一條與「伺服器資料快取不自動重試」並列的 requirement（來源：07-02 §權限或資料失效 第 4 條、Q12、clarification D1；條文容許單一讀取明寫例外，D2），`user-management`、`role-settings` 各補回焦、恢復連線與「讀取失敗後恢復連線，停在錯誤與重試」的 Scenario | specs delta 的 capability 與 Scenario 名稱                                                                                                                                       | 交 planner（細節見 clarification §交給後續產出 › specs） |
| 7   | 使用者管理「the panel under an error toast」只斷言 `onClose` 被呼叫，沒斷言錯誤提示仍在                                                                                                                                                                                                                        | 兩頁的 Esc 測試都斷言錯誤通知仍留在頁面上，06-01-S91、06-02-S77 的 Then 都這樣要求。使用者管理那支是既有測試補斷言，名稱補上 `[06-01-S91]`；見「失敗測試先行計畫」                                                                                                                                                                                                                                                                                                                         | 測試多一行                                                                                                                                                                       | 已決：兩頁都斷言（clarification D5），交 tasks           |
| 8   | `ui-design.md` 待決 3：離線時使用者自己觸發的讀取（進頁、開抽屜、按「重試」）先暫停，恢復連線時才送出，算不算「恢復連線重讀」                                                                                                                                                                                  | sd 確認：不算，維持現況，查詢的網路模式（`networkMode` 預設 `online`）不改。那是使用者那一次操作延後送出，結果依後端當下的身分判定，不是重新檢查；改成 `always` 會讓離線時的讀取直接失敗，連帶改變每一頁的離線行為，超出本單                                                                                                                                                                                                                                                               | 無；與「關鍵情境」的恢復連線圖一致                                                                                                                                               | 已決：不算（clarification D4）                           |
| 9   | 交易、session 生命週期、效能                                                                                                                                                                                                                                                                                   | 交易與 session 不適用（沒有後端）。效能只會變好：回焦時不再送帳號列表與異動紀錄，也不再把操作紀錄已載入的每一批重讀                                                                                                                                                                                                                                                                                                                                                                        | —                                                                                                                                                                                | 不需決定                                                 |
