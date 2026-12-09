# System Analysis

## 需求依據

| 來源                   | 章節／編號                                                                                                                                                                | 摘要（一句）                                                                                                     |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------- |
| Issue #997             | 本文「預期調整」                                                                                                                                                          | 把「是否已失去權限」（登入狀態失效，或被拒絕為沒有權限；防偽驗證失敗不算）的判斷收成一份共用規則，不改行為與畫面 |
| Issue #994             | 架構審查第 2 條（經 #997 轉述）                                                                                                                                           | 判斷各頁各寫一份，只改幾份會讓各頁反應不一致；放置位置由功能目錄改為 API 層                                      |
| 規格 06-02             | §怎麼進來、誰進得來 第 8、9 條；§業務流程 E4；§已確認決議 Q37                                                                                                             | 被拒絕時內容區換成規格 07-03 的無權限畫面；系統管理員仍是系統管理員時才由頁面自己畫                              |
| 規格 06-01             | §規格 存取與分頁切換；§使用角色                                                                                                                                           | 平台成員與失去資格者對使用者管理資料沒有任何權限（`—`）                                                          |
| 規格 06-admin 模組索引 | §跨模組流程（降級把對方的下一次操作送回儀表板；停用、改 Email 送回登入頁）                                                                                                | 「失去權限」之後的去處由守門決定（登入頁或儀表板），不由各頁決定                                                 |
| 規格 07-03             | §無權限的畫面；§業務流程（不適用）                                                                                                                                        | 無權限畫面內容與返回操作的唯一來源；何時顯示由各模組規格決定                                                     |
| 規格 07-02             | §權限或資料失效                                                                                                                                                           | 工作頁籤遇到權限失效時的處理（由 07-03 引用）                                                                    |
| 規格 01-05             | §帳號被停用或重新啟用；§四種改動讓所有裝置重新登入                                                                                                                        | 登入狀態失效後下一次操作被拒絕並回到登入頁                                                                       |
| ADR／規則文件          | frontend-agent-rules F1、F5、F8（禁止把 403 當一般錯誤重試）；security-agent-rules（S 系列對 401／403 的對照）                                                            | 本單是技術重構，無新增業務需求，追溯到這些條號                                                                   |
| 既有 capability        | `openspec/specs/` 的 `frontend-api-client`、`denied-and-not-found-screens`、`permission-authorization`、`role-permission-matrix`、`audit-log`、`frontend-code-boundaries` | 需由 sd／planner 確認哪些條文提到失去權限的判斷（本分析未逐條列出）                                              |

## 範圍

- 這次包含：
  - 「失去權限」的判斷：登入狀態失效（401），或被拒絕為沒有權限（403 且錯誤碼為 PERMISSION_DENIED），都算；防偽驗證失敗（403 CSRF_FAILED）不算。把這條規則收成 API 層的單一入口，建立在既有的兩個判斷上，不另寫一套。
  - 後台管理頁四處自寫的判斷改用它：角色設定矩陣讀取（`use-role-matrix.ts:68`）、使用者列表（`use-user-list.ts:78`）、異動紀錄抽屜（`audit-log-sheet.tsx:116`）、使用者管理的錯誤反應（`user-error-notice.ts:174`）。
  - 三種情況（401、403 PERMISSION_DENIED、403 CSRF_FAILED）的單元測試。
  - 評估並（需要時）同步調整 `frontend-developer`、`code-reviewer`、`.claude/skills/`、`frontend-agent-rules.mdx`（F1、F5）、`security-agent-rules.mdx`，並在 PR 說明寫出各項結論。
- 這次不包含：
  - 任何行為、畫面、文案的改動（06-01、06-02、07-03 的條文與 Scenario 一字不動）。
  - 個人設定頁（`account-profile`）：由 #989 的實作單處理。
  - 修改 `docs/specs/`、PRD、`design/prototype/`。
  - 後端判斷或錯誤碼。

### 現況盤點（與 issue 描述的差異，供 sd 核對）

| 位置                                             | 現況                                                                                                 | 備註                                                                              |
| :----------------------------------------------- | :--------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| `use-role-matrix.ts:68`                          | **已有**具名的 `isAccessLoss`，且已被 `role-audit-log-sheet.tsx:119`、`use-matrix-save.ts:115` 引用  | 它是共用函式的雛形，但放在角色設定目錄，API 層以外的頁面要取用得反向依賴它        |
| `use-user-list.ts:78`、`audit-log-sheet.tsx:116` | 行內重寫同一條規則（兩個既有判斷的組合）                                                             | 一般的重複                                                                        |
| `user-error-notice.ts:174`                       | **自行比對狀態碼與錯誤碼**，沒有用既有判斷；另外要求「類型為 http」                                  | 寫法與其他三處不同，但判定結果是否完全等價需 sd 核對（既有判斷同樣要求 http）     |
| `account-profile/profile-query.ts:21`            | 同一條規則的第五份（`shouldRecheckProfileSession`）                                                  | 在 `account-profile`，依 issue 不在本單範圍；應留給 #989 的實作單（見待決問題 2） |
| `use-access-loss.ts`                             | 頁面失去權限後的反應（清快取、重問登入狀態、交守門決定去處），文件已寫明「CSRF_FAILED 不會走到這裡」 | 不是判斷本身，只是判斷的使用者                                                    |

## 業務流程

規格 06-01、06-02 的業務流程描述的是帳號與矩陣的操作；「失去權限」不是它們的主流程，只是 06-02 的 E4 與跨頁連線所帶出的例外去處。本單不改任何流程，下表僅列出「失去權限」出現的位置。

| 規格       | 業務流程                                                                                  | 本次涉及                                         |
| :--------- | :---------------------------------------------------------------------------------------- | :----------------------------------------------- |
| 規格 06-01 | §業務流程「停用帳號」「停用的是自己」及三條例外流程                                       | 不改；只有被拒絕為失去權限時的前端反應與判斷有關 |
| 規格 06-02 | §業務流程「改一次角色權限」主流程第 2 步載入、儲存，與 E4（讀回不合法，含無權限畫面例外） | 不改；判斷來源收斂，結果不變                     |
| 規格 07-03 | §業務流程：不適用，依規格 07-03 §業務流程（何時顯示由各模組規格決定）                     | 不適用                                           |
| 規格 01-05 | §帳號被停用或重新啟用                                                                     | 失去權限後由守門導回登入頁／儀表板，不改         |

```mermaid
flowchart LR
  A[規格 06-01／06-02 的頁面請求被拒絕] --> B{是否已失去權限？}
  B -- 登入狀態失效 --> C[頁面不顯示錯誤、不給重試，清掉已讀資料]
  B -- 被拒絕為沒有權限 --> C
  B -- 防偽驗證失敗 --> D[一般錯誤，走各頁自己的錯誤處理]
  B -- 其他 --> D
  C -->|交給 守門重新確認登入狀態| E{還是系統管理員嗎？}
  E -- 停用或登出 --> F[回登入頁 規格 01-05]
  E -- 降級為平台成員 --> G[回儀表板]
  E -- 仍是系統管理員 --> H[規格 06-02 E4／Q37 內容區換成規格 07-03 無權限畫面]
```

此圖只用來標出「判斷」這個交界點：B 是本單要收成單一來源的決策節點，C 之後的去處皆為既有行為。

## 跨模組依賴

- 先存在、本單依賴：`frontend/src/api/api-error.ts` 既有的兩個判斷與錯誤類型；後台管理頁的「失去權限後的反應」共用邏輯；規格 07-03 的無權限畫面。
- 被誰依賴：#989 的實作單（個人設定頁改用共用判斷，並決定被擋下顯示什麼）；#998（同樣改 `features/admin`，排在後面，需注意檔案撞車）。
- 共用資料：無資料變動；只動前端判斷。
- 工具與規則文件：agents、skills、規則文件是否同步，影響之後所有產生或審查前端程式的流程。
- 既有 capability 的關係：行為不變，預期不改 `openspec/specs/` 的需求，但若某條需求把判斷的位置或入口寫死（例如 `frontend-api-client`），需 planner 以 spec delta 對齊；本分析未逐條讀完 `openspec/specs/`，由 sd 確認。

## 需求矛盾

- 與 issue 描述不一致（非需求文件矛盾，屬事實落差）：issue 說「各頁自己寫，有四份」，實際上角色設定已有具名函式且被另外兩處引用，另在 `account-profile` 還有第五份。見「現況盤點」。
- 規格書（06-01、06-02）只寫業務面的「顯示沒有權限、不給重試」，沒有寫狀態碼與錯誤碼的判定規則；該規則的來源是 frontend-agent-rules 與 api-contract 的錯誤契約。這不是矛盾，只是依據的層級不同。
- 其餘：無。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                                                 | 影響                                                                                                          | 狀態 |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ | :--- |
| 1   | 共用函式的取代範圍：issue 列四處，但 `role-audit-log-sheet.tsx`、`use-matrix-save.ts` 目前引用的是 `use-role-matrix.ts` 匯出的 `isAccessLoss`。收成 API 層後，這個舊匯出是刪除（兩處改引用新位置），還是保留轉出？（來源：issue #997 §現況；`frontend/src/features/admin/role-settings/use-role-matrix.ts:68`）                                                                                      | 決定 tasks 要改幾個檔案；是否還有其他測試引用舊匯出；與 frontend-agent-rules F5「不留重複」的一致性           | 待決 |
| 2   | `account-profile/profile-query.ts:21`（`shouldRecheckProfileSession`）是同一條規則的第五份，本單明定不碰，由 #989 實作單處理。是否維持這個切法，還是本單順手改？（來源：issue #997 本文「不在本單範圍」；`frontend/src/features/account-profile/profile-query.ts`）                                                                                                                                  | 維持則本單完成後仍有一份重複，與「安全判斷只留一份」的目的暫時不完全達成；改則超出 issue 範圍，且與 #989 撞車 | 待決 |
| 3   | `user-error-notice.ts:174` 的判斷是否與既有兩個判斷組合完全等價？目前它是「類型為 http 且 401，或 403 且 PERMISSION_DENIED」，既有判斷同樣要求 http，預期等價，但需要 sd 逐一核對邊界（例如沒有狀態碼、錯誤碼為空）。（來源：issue #997 §預期調整第 2 項「行為不變」；`frontend/src/features/admin/user-management/user-error-notice.ts:174`）                                                       | 若有不等價，「不改行為」的前提不成立，須回報維護者而不是順手統一                                              | 待決 |
| 4   | 工具與規則文件要不要同步：`frontend-developer.md`（目前只寫 401 的處理、403 不重試）、`code-reviewer.md`（目前沒有「自己寫 401／403 判斷」的審查項）、`.claude/skills/`（`clarify`、`design-handoff` 有提到 401／403，是否與前端產生程式有關）、`frontend-agent-rules.mdx` F1／F5、`security-agent-rules.mdx`。哪些要改、哪些不用改、理由各一句要寫進 PR 說明。（來源：issue #997 §預期調整第 3 項） | 決定 tasks 是否含文件變更、是否需要另開單；若動規則文件，其「檢查方式：待建置」不得被寫成已強制               | 待決 |
| 5   | 共用函式的名稱與是否要再加一層 hook／檔案：issue 只寫「例如 `isAccessLoss`」。名稱是否沿用既有 `isAccessLoss`，由 sd 決定；這是技術設計不是需求，列此只為讓 clarification 知道不需要問維護者。（來源：issue #997 §預期調整第 1 項）                                                                                                                                                                  | 只影響 system-design 與 tasks，不影響行為或規格                                                               | 待決 |
| 6   | 本單是否需要改 `openspec/specs/` 的 spec delta？規格書沒有條文要改；若既有 capability 的需求只寫行為而不寫入口，則本單可以不產生 delta，但 schema 要求的 specs 產出需有結論。（來源：`openspec/config.yaml` context「delta 中的每條 requirement 須追溯」；`openspec/specs/frontend-api-client`、`frontend-code-boundaries`）                                                                         | 影響 planner 是否產出 `specs/**/spec.md`，與 tasks 的驗收條目                                                 | 待決 |

## 參考檔案

- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-997-access-loss-check/docs/specs/06-admin/index.mdx`
- `.../docs/specs/06-admin/01-user-management.mdx`（§使用角色、§業務流程、§規格 存取與分頁切換）
- `.../docs/specs/06-admin/02-role-settings.mdx`（§怎麼進來、誰進得來 第 8、9 條；§業務流程 E4；§已確認決議 Q30、Q31、Q37）
- `.../docs/specs/07-shared/03-denied-and-not-found.mdx`
- `.../docs/specs/01-account/05-login-state.mdx`
- `.../docs/development/rules/frontend-agent-rules.mdx`（F1、F5、F8）
- `.../docs/development/rules/security-agent-rules.mdx`
- `.../frontend/src/api/api-error.ts`
- `.../frontend/src/features/admin/use-access-loss.ts`
- `.../frontend/src/features/admin/role-settings/use-role-matrix.ts`、`role-audit-log-sheet.tsx`、`use-matrix-save.ts`
- `.../frontend/src/features/admin/user-management/use-user-list.ts`、`user-error-notice.ts`
- `.../frontend/src/features/admin/audit-log/audit-log-sheet.tsx`
- `.../frontend/src/features/account-profile/profile-query.ts`
- `.../.claude/agents/frontend-developer.md`、`code-reviewer.md`
- Issues #997、#994、#989
